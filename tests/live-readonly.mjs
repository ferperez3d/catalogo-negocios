import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Real published-site checks. No mocks, accounts, emails, form submissions, or
// data mutations. The only POST allowed is the read-only public-catalog RPC.
// Optional tools outside Codex: npm install --no-save playwright
// Run: node tests/live-readonly.mjs
// Optional LIVE_URL=https://e9032236.mostrador-ferperez3d.pages.dev
const require=createRequire(import.meta.url);
let playwright;
try { playwright=require('playwright'); }
catch { playwright=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright'); }
const base=new URL(process.env.LIVE_URL||'https://mostrador-ferperez3d.pages.dev');
const allowedHosts=new Set(['mostrador-ferperez3d.pages.dev','e9032236.mostrador-ferperez3d.pages.dev']);
assert.ok(base.protocol==='https:'&&allowedHosts.has(base.hostname)&&base.pathname==='/'&&!base.username&&!base.password,'LIVE_URL must name an explicitly allowed Mostrador Pages deployment');
const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.join(projectRoot,'tests','screenshots','live');
await mkdir(out,{recursive:true});
const checks=[],http=[],errors=[],blocked=[],requests=[],assetFailures=[];
const check=(label,value=true)=>{assert.ok(value,label);checks.push(label);console.log('PASS '+label);};

function parseEnv(source) {
  const values={};
  for(const match of source.matchAll(/^\s*(VITE_SUPABASE_URL|VITE_SUPABASE_PUBLISHABLE_KEY)\s*=\s*(.*?)\s*$/gm)) {
    let value=match[2];
    if((value.startsWith('"')&&value.endsWith('"'))||(value.startsWith("'")&&value.endsWith("'")))value=value.slice(1,-1);
    values[match[1]]=value;
  }
  return values;
}
const env=parseEnv(await readFile(path.join(projectRoot,'.env.local'),'utf8'));
const supabase=new URL(env.VITE_SUPABASE_URL);
const publishableKey=env.VITE_SUPABASE_PUBLISHABLE_KEY||'';
assert.equal(supabase.origin,'https://xmigcrwsttukaqbexkct.supabase.co','Only this application database may be read');
let publicKey=publishableKey.startsWith('sb_publishable_');
if(!publicKey) {
  try { publicKey=JSON.parse(Buffer.from(publishableKey.split('.')[1]||'','base64url').toString()).role==='anon'; } catch { /* Not a public JWT. */ }
}
assert.ok(publicKey&&!publishableKey.startsWith('sb_secret_'),'A publishable/anon key is required; secret/service-role keys are prohibited');

function safeHeaders(headers,label) {
  check(label+' nosniff',headers.get('x-content-type-options')==='nosniff');
  check(label+' anti-frame',headers.get('x-frame-options')?.toUpperCase()==='DENY');
  check(label+' referrer policy',headers.get('referrer-policy')==='strict-origin-when-cross-origin');
  check(label+' permissions policy',/geolocation=\(\)/.test(headers.get('permissions-policy')||'')&&/microphone=\(\)/.test(headers.get('permissions-policy')||''));
}
async function fetchRead(url,method='GET',headers={}) {
  assert.ok(['HEAD','GET'].includes(method),'HTTP helper cannot write');
  const response=await fetch(url,{method,headers,redirect:'manual',signal:AbortSignal.timeout(30000)});
  http.push({method,path:new URL(url).pathname,status:response.status});
  console.log('HTTP '+method+' '+new URL(url).pathname+' '+response.status);
  return response;
}

for(const pathname of ['/','/entrar','/recuperar','/panel','/c/catalogo-inexistente']) {
  const response=await fetchRead(new URL(pathname,base),'HEAD');
  check('SPA route HEAD '+pathname,response.status===200&&!response.headers.get('location'));
}
const landing=await fetchRead(base);
check('Landing GET disponible',landing.status===200);
safeHeaders(landing.headers,'Landing');
const html=await landing.text();
const assets=[...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)].map(match=>new URL(match[1],base)).filter(url=>url.origin===base.origin&&/\.(js|css|svg|ico)(?:$|\?)/.test(url.pathname));
check('El HTML referencia sus archivos compilados',assets.some(url=>url.pathname.endsWith('.js'))&&assets.some(url=>url.pathname.endsWith('.css')));
for(const asset of [...new Map(assets.map(url=>[url.href,url])).values()]) {
  const response=await fetchRead(asset);
  check('Archivo publicado '+asset.pathname,response.status===200);
  const source=await response.text();
  check('Sin semillas de pruebas en '+asset.pathname,!['owner-a@example.invalid','HIDDEN_QA_NO_PUBLICAR','DRAFT_QA_NO_PUBLICAR','local_seedy'].some(marker=>source.includes(marker)));
  check('Sin claves secretas en '+asset.pathname,!/sb_secret_[A-Za-z0-9_-]{16,}/.test(source));
}

// No bearer session is used. This verifies the deployed table grant denies
// anonymous reads, using only the application's public browser key.
const privateRead=await fetchRead(new URL('/rest/v1/businesses?select=id&limit=1',supabase),'GET',{apikey:publishableKey});
check('La tabla de negocios rechaza lectura anónima',[401,403].includes(privateRead.status));

const browser=await playwright.chromium.launch({channel:'msedge',headless:true});
try {
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url()),method=request.method();
    const read=['GET','HEAD','OPTIONS'].includes(method);
    const sameSite=url.origin===base.origin;
    const sameDatabase=url.origin===supabase.origin;
    let publicRpc=false;
    if(sameDatabase&&method==='POST'&&url.pathname==='/rest/v1/rpc/get_public_catalog') {
      try { publicRpc=request.postDataJSON()?.p_slug==='catalogo-inexistente'; } catch { /* Reject unexpected body. */ }
    }
    if((sameSite&&read)||(sameDatabase&&(read||publicRpc))) {
      requests.push({method,path:url.pathname});
      return route.continue();
    }
    blocked.push({method,path:url.pathname});
    return route.abort('blockedbyclient');
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',response=>{
    const url=new URL(response.url());
    if(url.origin===base.origin&&url.pathname.startsWith('/assets/')&&response.status()>=400)assetFailures.push({path:url.pathname,status:response.status()});
  });
  await page.goto(base.href);
  await page.getByRole('heading',{name:'Un lugar para lo que haces.',exact:true}).waitFor();
  check('Landing real renderiza el servicio');
  for(const width of [320,390,1024]) {
    await page.setViewportSize({width,height:950});
    check('Landing real adaptable a '+width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:path.join(out,'landing-390.png'),fullPage:true});
  await page.goto(new URL('/entrar',base).href);
  await page.locator('#auth-form').waitFor();
  check('Acceso real disponible sin iniciar sesión',await page.locator('#auth-email').inputValue()===''&&await page.locator('#auth-password').inputValue()==='');
  for(const width of [320,390,1024]) {
    await page.setViewportSize({width,height:950});
    check('Acceso real adaptable a '+width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:path.join(out,'entrar-390.png'),fullPage:true});
  await page.goto(new URL('/recuperar',base).href);
  await page.getByRole('heading',{name:'Pide un nuevo enlace.',exact:true}).waitFor();
  check('Recuperar sin token no intenta cambiar contraseña',await page.locator('#auth-password').count()===0);
  await page.screenshot({path:path.join(out,'recuperar-390.png'),fullPage:true});
  await page.goto(new URL('/panel',base).href);
  await page.waitForURL(url=>url.pathname==='/entrar');
  await page.locator('#auth-form').waitFor();
  check('Panel real redirige a entrar sin mostrar datos privados',await page.locator('.app-shell,.catalog-card,#business-switcher').count()===0);
  await page.goto(new URL('/c/catalogo-inexistente',base).href);
  await page.getByRole('alert').filter({hasText:/catálogo no está disponible/i}).waitFor();
  check('Catálogo inexistente real informa que no está disponible',await page.locator('.storefront-card,#product-form,#settings-form').count()===0);
  await page.screenshot({path:path.join(out,'catalogo-inexistente-390.png'),fullPage:true});
  check('El catálogo inexistente usó sólo su RPC de lectura',requests.some(request=>request.method==='POST'&&request.path==='/rest/v1/rpc/get_public_catalog'));
  check('Ninguna autenticación ni escritura fue intentada',blocked.length===0&&!requests.some(request=>request.path.startsWith('/auth/v1/token')||request.path.startsWith('/auth/v1/signup')||request.path.startsWith('/auth/v1/recover')||request.path.startsWith('/rest/v1/rpc/save_business_records')||request.path.startsWith('/rest/v1/rpc/create_business')));
  check('Archivos dinámicos cargaron correctamente',assetFailures.length===0);
  check('Sin errores JavaScript',errors.length===0);
  await writeFile(path.join(out,'results.json'),JSON.stringify({site:base.origin,checks,http,requests,errors,blocked,assetFailures},null,2));
  console.log(JSON.stringify({site:base.origin,checks:checks.length,privateReadStatus:privateRead.status,screenshots:out},null,2));
} catch(error) {
  await writeFile(path.join(out,'failure.json'),JSON.stringify({message:error.message,checks,http,requests,errors,blocked,assetFailures},null,2));
  for(const [index,page]of browser.contexts().flatMap(context=>context.pages()).entries())await page.screenshot({path:path.join(out,'failure-'+index+'.png'),fullPage:true}).catch(()=>{});
  throw error;
} finally { await browser.close(); }

