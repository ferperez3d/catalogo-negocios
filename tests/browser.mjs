import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const modules = 'C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/';
// Outside Codex, install only the test tools: npm install --no-save playwright sharp
// Microsoft Edge must be installed for the msedge channel used below.
const dependency = name => { try { return require(name); } catch (_) { return require(modules + name); } };
const {chromium} = dependency('playwright');
const sharp = dependency('sharp');
const base = new URL(process.env.MOSTRADOR_TEST_URL || 'http://127.0.0.1:5175');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname),'Only a local app is allowed');
const out = path.join(path.dirname(fileURLToPath(import.meta.url)),'screenshots');
await mkdir(out,{recursive:true});
const checks = [], errors = [], unhandled = [], blocked = [];
const clone = value => JSON.parse(JSON.stringify(value));
const check = (name,value = true) => { assert.ok(value,name); checks.push(name); console.log('PASS ' + name); };
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
async function until(read,predicate,label) {
  const deadline = Date.now()+15000; let value;
  do { value=await read(); if(predicate(value))return value; await pause(50); } while(Date.now()<deadline);
  assert.fail(label+': '+JSON.stringify(value));
}
const blank = () => ({id:'',kind:'product',name:'',description:'',category:'',priceType:'fixed',price:'',priceMax:'',measurements:'',materials:'',details:'',availability:'available',visible:true,photos:[]});
const settings = name => ({name,tagline:'',description:'',logo:'',cover:'',primaryColor:'#08755c',accentColor:'#f0f5f1',catalogTitle:'',about:'',whatsapp:'',email:'',website:'',address:'',hours:'',socials:{instagram:'',facebook:'',tiktok:'',youtube:''}});
const users = {
  a:{id:'11111111-1111-4111-8111-111111111111',email:'owner-a@example.invalid',name:'Cuenta A QA'},
  b:{id:'22222222-2222-4222-8222-222222222222',email:'owner-b@example.invalid',name:'Cuenta B QA'}
};
const password = 'Mock-password-2026!';
const encode = object => Buffer.from(JSON.stringify(object)).toString('base64url');
function session(user) {
  const now = Math.floor(Date.now()/1000), exp=now+3600;
  return {access_token:encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:user.id,aud:'authenticated',role:'authenticated',email:user.email,iat:now,exp,aal:'aal1',session_id:'33333333-3333-4333-8333-333333333333'})+'.'+Buffer.from('mock-not-a-real-signature').toString('base64url'),token_type:'bearer',expires_in:3600,expires_at:exp,refresh_token:'mock-refresh-'+user.id,user:{id:user.id,aud:'authenticated',role:'authenticated',email:user.email,email_confirmed_at:new Date().toISOString(),created_at:new Date().toISOString(),updated_at:new Date().toISOString(),app_metadata:{provider:'email',providers:['email']},user_metadata:{name:user.name},identities:[]}};
}
const businesses = new Map(), media = new Map(), slugClaims = new Map();
const faults = {slugSave:false};
function createBusiness(user,name,id = randomUUID()) {
  const row={id,owner_id:user.id,name,slug:'mock-catalog-'+id.slice(0,8),published:true,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),settings_json:settings(name),products_json:[],draft_json:blank()};
  businesses.set(id,row); slugClaims.set(row.slug,id); return row;
}
const bBusiness = createBusiness(users.b,'Negocio exclusivo de B QA','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
const metadata = row => ({id:row.id,name:row.name,slug:row.slug,published:row.published,createdAt:row.created_at});
const dto = row => ({business:metadata(row),settings:clone(row.settings_json),products:clone(row.products_json),draft:clone(row.draft_json)});
const whitelist = (value,keys) => Object.fromEntries(keys.filter(key=>Object.hasOwn(value,key)).map(key=>[key,clone(value[key])]));
const settingsKeys=['name','tagline','description','logo','cover','primaryColor','accentColor','catalogTitle','about','whatsapp','email','website','address','hours','socials'];
const productKeys=['id','kind','name','description','category','priceType','price','priceMax','measurements','materials','details','availability','visible','photos'];
function publicDto(row) { return {business:{id:row.id,name:row.name,slug:row.slug},settings:whitelist(row.settings_json,settingsKeys),products:row.products_json.filter(product=>product.visible===true).map(product=>whitelist(product,productKeys))}; }
const png=await sharp({create:{width:800,height:650,channels:3,background:'#ba8b67'}}).png().toBuffer();
const png2=await sharp({create:{width:650,height:800,channels:3,background:'#7b9d91'}}).png().toBuffer();
const coverPng=await sharp({create:{width:3200,height:1800,channels:3,background:'#d5e3d8'}}).png().toBuffer();
const coverWebp=await sharp({create:{width:2048,height:1152,channels:3,background:'#e3d4c5'}}).webp().toBuffer();
function jwtUser(header='') {
  try { const claims=JSON.parse(Buffer.from(header.replace(/^Bearer\s+/i,'').split('.')[1]||'','base64url').toString()); return Object.values(users).find(user=>user.id===claims.sub)||null; } catch { return null; }
}
function canReadMedia(key,user) {
  const row=businesses.get(key.split('/')[1]);
  if(!row||!media.has(key)||key.split('/')[0]!==row.owner_id)return false;
  if(user?.id===row.owner_id)return true;
  if(!row.published)return false;
  const ref='storage:catalog-media/'+key;
  return row.settings_json.logo===ref||row.settings_json.cover===ref||row.products_json.some(product=>product.visible===true&&product.photos?.some(photo=>photo.data===ref));
}

async function mockedContext(browser,label) {
  const log=[];
  const context=await browser.newContext({viewport:{width:1024,height:950},serviceWorkers:'block'});
  context.on('page',page=>page.on('pageerror',error=>errors.push({context:label,message:error.message})));
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===base.origin)return route.continue();
    if(!url.hostname.endsWith('.supabase.co')) { blocked.push({label,host:url.hostname}); return route.abort(); }
    const method=request.method(),user=jwtUser(request.headers().authorization);
    log.push({method,path:url.pathname,owner:user?.id||null});
    const headers={'access-control-allow-origin':base.origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS','cache-control':'no-store'};
    const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',headers,body:JSON.stringify(body)});
    const fail=(message,code='42501',status=403)=>json({message,code},status);
    let body={}; try { body=request.postDataJSON()||{}; } catch { /* Binary upload. */ }
    if(method==='OPTIONS')return route.fulfill({status:204,headers});
    if(url.pathname==='/auth/v1/settings') return json({external:{google:false}});
    if(url.pathname==='/rest/v1/rpc/get_account_access') return user ? json({email:user.email,allowed:true,isAdmin:true}) : fail('Authentication required');
    if(url.pathname==='/auth/v1/token') {
      const identity=Object.values(users).find(item=>item.email===body.email);
      if(!identity||body.password!==password)return json({code:'invalid_credentials',message:'Invalid login credentials'},400);
      return json(session(identity));
    }
    if(url.pathname==='/auth/v1/user')return user?json(session(user).user):json({code:'session_not_found',message:'No session'},401);
    if(url.pathname==='/auth/v1/logout')return route.fulfill({status:204,headers});
    if(url.pathname==='/rest/v1/businesses') {
      if(!user)return fail('Authentication required');
      let rows=[...businesses.values()].filter(row=>row.owner_id===user.id);
      const id=url.searchParams.get('id'),owner=url.searchParams.get('owner_id');
      if(id)rows=rows.filter(row=>id==='eq.'+row.id);
      if(owner)rows=rows.filter(row=>owner==='eq.'+row.owner_id);
      const keys=(url.searchParams.get('select')||'*').split(',');
      const values=rows.map(row=>keys[0]==='*'?clone(row):whitelist(row,keys));
      return json((request.headers().accept||'').includes('object+json')?(values[0]||null):values);
    }
    if(url.pathname==='/rest/v1/rpc/create_business') {
      if(!user)return fail('Authentication required');
      if(typeof body.p_name!=='string'||!body.p_name.trim())return fail('Completa el nombre.','22023',400);
      return json(metadata(createBusiness(user,body.p_name.trim())));
    }
    if(url.pathname==='/rest/v1/rpc/set_business_slug') {
      const row=businesses.get(body.p_business_id);
      if(!user||row?.owner_id!==user.id)return fail('No encontramos ese negocio.','P0002',404);
      await pause(200);
      if(faults.slugSave){faults.slugSave=false;return fail('No pudimos guardar el enlace. Vuelve a intentarlo.','MOCK_FAILURE',503);}
      if(slugClaims.has(body.p_slug)&&slugClaims.get(body.p_slug)!==row.id)return fail('Ese enlace ya está reservado. Elige otro.','23505',409);
      slugClaims.set(body.p_slug,row.id);row.slug=body.p_slug;
      return json(metadata(row));
    }
    if(url.pathname==='/rest/v1/rpc/save_business_records') {
      const row=businesses.get(body.p_business_id);
      if(!user||row?.owner_id!==user.id)return fail('No encontramos ese negocio.','P0002',404);
      for(const [key,value] of body.p_entries||[]) {
        if(!['settings','products','draft'].includes(key))return fail('Invalid record','22023',400);
        row[key+'_json']=clone(value);
        if(key==='settings')row.name=value.name;
      }
      return json(dto(row));
    }
    if(url.pathname==='/rest/v1/rpc/get_public_catalog') {
      const row=businesses.get(slugClaims.get(body.p_slug));
      return row?.published?json(publicDto(row)):fail('No encontramos ese catálogo.','P0002',404);
    }
    const sign='/storage/v1/object/sign/catalog-media';
    if(url.pathname===sign&&method==='POST')return json((body.paths||[]).map(key=>canReadMedia(key,user)?{path:key,error:null,signedURL:'/object/sign/catalog-media/'+key+'?token=mock-token'}:{path:key,error:'Not found',signedURL:null}));
    if(url.pathname.startsWith(sign+'/')&&method==='GET') {
      const key=decodeURIComponent(url.pathname.slice(sign.length+1));
      return media.has(key)?route.fulfill({status:200,contentType:'image/png',headers,body:media.get(key)}):json({message:'Not found'},404);
    }
    const object='/storage/v1/object/catalog-media/';
    if(url.pathname.startsWith(object)&&method==='POST') {
      const key=decodeURIComponent(url.pathname.slice(object.length)),row=businesses.get(key.split('/')[1]);
      if(!user||key.split('/')[0]!==user.id||row?.owner_id!==user.id)return fail('Upload denied');
      media.set(key,media.size%2?png2:png);
      return json({Id:randomUUID(),Key:'catalog-media/'+key});
    }
    unhandled.push({label,method,path:url.pathname});
    return json({message:'Unmocked endpoint (network blocked)',code:'MOCK_UNHANDLED'},500);
  });
  return {context,log};
}

async function login(page,user,pass=password) {
  await page.locator('.auth-temporary').evaluate(el=>{el.open=true;});
  await page.locator('#auth-email').fill(user.email);
  await page.locator('#auth-password').fill(pass);
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
}
async function noOverflow(page,label) { check(label,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)); }

const browser=await chromium.launch({channel:'msedge',headless:true});
try {
  const adminMock=await mockedContext(browser,'admin'),admin=await adminMock.context.newPage();
  await admin.goto(new URL('/',base).href);
  await admin.getByRole('heading',{name:'Un lugar para lo que haces.',exact:true}).waitFor();
  for(const width of [320,390,1024]) { await admin.setViewportSize({width,height:950}); await noOverflow(admin,'Landing adaptable a '+width); }
  await admin.setViewportSize({width:390,height:844});
  await admin.screenshot({path:path.join(out,'mock-landing-390.png'),fullPage:true});
  await admin.getByRole('link',{name:'Entrar a mi negocio',exact:true}).click();
  await admin.locator('#auth-form').waitFor({state:'attached'});
  for(const width of [320,390,1024]) { await admin.setViewportSize({width,height:950}); await noOverflow(admin,'Acceso adaptable a '+width); }
  await login(admin,users.a,'wrong-password');
  await admin.locator('#auth-feedback').filter({hasText:'Revisa el correo y la contraseña'}).waitFor();
  check('Error de acceso explicado sin salir del formulario');
  await login(admin,users.a);
  await admin.waitForURL(url=>url.pathname==='/panel');
  await admin.locator('#first-business-name').waitFor();
  check('Cuenta vacía muestra creación del primer negocio');
  check('Sesión simulada se conserva con el SDK',await admin.evaluate(()=>JSON.parse(localStorage.getItem('sb-xmigcrwsttukaqbexkct-auth-token')||'null')?.user?.id)==users.a.id);
  await admin.locator('#first-business-name').fill('Taller café QA');
  await admin.getByRole('button',{name:'Crear mi negocio',exact:true}).click();
  await admin.locator('#settings-form').waitFor();
  const businessId=await admin.locator('#business-switcher').inputValue(),row=businesses.get(businessId);
  check('Crear negocio sólo modifica el servidor ficticio en memoria',row?.owner_id===users.a.id);
  await admin.getByRole('button',{name:'Mi negocio',exact:true}).click();
  await admin.locator('#business-name').fill('Barro & Café QA');
  await admin.locator('#business-tagline').fill('Piezas hechas a mano');
  await admin.locator('#business-description').fill('Cerámica para disfrutar todos los días.');
  await admin.locator('#business-whatsapp').fill('+52 55 0000 0000');
  await admin.getByRole('button',{name:'Guardar datos del negocio',exact:true}).click();
  await until(()=>row.settings_json.name,value=>value==='Barro & Café QA','Marca guardada');
  check('Personalización se guarda usando RPC simulado',row.settings_json.whatsapp==='525500000000');

  // Cover changes use only this in-memory business and intercepted Storage.
  // The prepared data URL is inspected before any mock upload, then the UI is
  // reloaded to verify the persisted reference rather than the current draft.
  await admin.locator('#business-cover').waitFor();
  const coverInput=admin.locator('#business-cover');
  const coverAccept=await coverInput.getAttribute('accept');
  check('El campo de portada admite JPG, PNG y WebP',await coverInput.getAttribute('name')==='coverFile' && ['image/jpeg','image/png','image/webp'].every(type=>String(coverAccept).includes(type)));
  check('Mi negocio no añade un campo de subtítulo de bienvenida',await admin.locator('[name="heroEyebrow"]').count()===0);
  await coverInput.setInputFiles({name:'portada-inicial.png',mimeType:'image/png',buffer:coverPng});
  await admin.locator('.branding-cover-preview img').waitFor();
  const preparedCover=await admin.locator('.branding-cover-preview img').getAttribute('src');
  const preparedBytes=Buffer.from(preparedCover.split(',')[1]||'','base64');
  const preparedMetadata=await sharp(preparedBytes).metadata();
  check('La portada PNG se prepara como JPEG horizontal de hasta 1600 px y menos de 2 MiB',preparedCover.startsWith('data:image/jpeg;base64,')&&preparedMetadata.format==='jpeg'&&preparedMetadata.width===1600&&preparedMetadata.height===900&&preparedBytes.length<2*1024*1024);
  const liveCover=admin.locator('img.branding-preview-cover,.branding-preview-cover img');
  check('La nueva portada aparece también en la vista previa del negocio',await liveCover.count()===1&&await liveCover.getAttribute('src')===preparedCover);
  await coverInput.setInputFiles({name:'portada-invalida.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>')});
  await admin.locator('#business-cover-error').filter({hasText:/JPG|PNG|WebP/}).waitFor();
  check('Una portada SVG muestra el error junto al campo y conserva la vista previa anterior',await admin.locator('#business-cover-error').getAttribute('role')==='alert'&&await admin.locator('.branding-cover-preview img').getAttribute('src')===preparedCover&&await liveCover.getAttribute('src')===preparedCover&&await coverInput.inputValue()==='');
  await coverInput.setInputFiles({name:'portada-grande.jpg',mimeType:'image/jpeg',buffer:Buffer.alloc(12*1024*1024+1)});
  await admin.locator('#business-cover-error').filter({hasText:/12\s?MB/}).waitFor();
  check('Una portada de más de 12 MB se rechaza sin reemplazar la imagen anterior',await admin.locator('.branding-cover-preview img').getAttribute('src')===preparedCover&&await liveCover.getAttribute('src')===preparedCover&&await coverInput.inputValue()==='');
  await admin.getByRole('button',{name:'Guardar datos del negocio',exact:true}).click();
  await until(()=>row.settings_json.cover,value=>String(value).startsWith('storage:catalog-media/'+users.a.id+'/'+businessId+'/'),'Portada guardada');
  const firstCoverRef=row.settings_json.cover;
  check('La portada guardada pertenece al negocio y no contiene tokens',!firstCoverRef.includes('token=')&&bBusiness.settings_json.cover==='');
  await until(()=>admin.locator('#settings-form button[type="submit"]').isEnabled(),Boolean,'Guardado de portada terminado');
  await admin.reload();
  await admin.locator('.branding-cover-preview img').waitFor();
  const restoredCover=await admin.locator('.branding-cover-preview img').getAttribute('src');
  check('Recargar recupera la portada guardada desde el Storage simulado',restoredCover.includes('/storage/v1/object/sign/catalog-media/'+firstCoverRef.slice('storage:catalog-media/'.length)));
  await admin.locator('#business-cover').setInputFiles({name:'portada-nueva.webp',mimeType:'image/webp',buffer:coverWebp});
  await until(()=>admin.locator('.branding-cover-preview img').getAttribute('src'),value=>String(value).startsWith('data:image/jpeg;base64,'),'Portada reemplazada en borrador');
  const replacementCover=await admin.locator('.branding-cover-preview img').getAttribute('src');
  check('Reemplazar por WebP actualiza ambas vistas previas sin cambiar aún el registro guardado',replacementCover!==preparedCover&&await liveCover.getAttribute('src')===replacementCover&&row.settings_json.cover===firstCoverRef);
  await admin.getByRole('button',{name:'Guardar datos del negocio',exact:true}).click();
  await until(()=>row.settings_json.cover,value=>value!==firstCoverRef&&String(value).startsWith('storage:catalog-media/'+users.a.id+'/'+businessId+'/'),'Reemplazo de portada guardado');
  const replacementCoverRef=row.settings_json.cover;
  check('El reemplazo usa una referencia nueva y retira la anterior del acceso público simulado',replacementCoverRef!==firstCoverRef&&!canReadMedia(firstCoverRef.slice('storage:catalog-media/'.length),null));
  await until(()=>admin.locator('#settings-form button[type="submit"]').isEnabled(),Boolean,'Guardado del reemplazo terminado');
  await admin.locator('[data-action="remove-cover"]').click();
  check('Quitar portada limpia ambas vistas previas antes de guardar',await admin.locator('.branding-cover-preview img').count()===0&&await liveCover.count()===0&&row.settings_json.cover===replacementCoverRef);
  await admin.getByRole('button',{name:'Guardar datos del negocio',exact:true}).click();
  await until(()=>row.settings_json.cover,value=>value==='','Portada vacía guardada');
  await until(()=>admin.locator('#settings-form button[type="submit"]').isEnabled(),Boolean,'Eliminación de portada terminada');
  await admin.reload();
  await admin.locator('#settings-form').waitFor();
  check('La portada permanece vacía al recargar y no se hereda a otra cuenta',await admin.locator('.branding-cover-preview img').count()===0&&await liveCover.count()===0&&bBusiness.settings_json.cover===''&&!canReadMedia(replacementCoverRef.slice('storage:catalog-media/'.length),null));
  await admin.getByRole('button',{name:'Agregar',exact:true}).click();
  await admin.locator('#name').fill('Jarrón café & barro QA');
  await admin.locator('#description').fill('Pieza artesanal. Colores y envío por confirmar.');
  await admin.locator('#photo-input').setInputFiles([{name:'frente.png',mimeType:'image/png',buffer:png},{name:'detalle.png',mimeType:'image/png',buffer:png2}]);
  await until(()=>admin.locator('.photo-tile').count(),value=>value===2,'Fotos preparadas');
  await admin.getByRole('button',{name:'Continuar',exact:true}).click();
  await admin.locator('input[name="priceType"][value="range"]').check();
  await admin.locator('#price').fill('250');
  await admin.locator('#priceMax').fill('450');
  await admin.locator('#measurements').fill('25 cm de alto');
  await admin.locator('#materials').fill('Cerámica esmaltada');
  await admin.getByRole('button',{name:'Continuar',exact:true}).click();
  await admin.getByRole('heading',{name:'Todo listo para revisar',exact:true}).waitFor();
  check('Revisión muestra el rango elegido',/\$250[\s\S]*\$450/.test(await admin.locator('.review-summary').innerText()));
  await admin.setViewportSize({width:390,height:844});
  await noOverflow(admin,'Revisión del producto adaptable a celular');
  await admin.getByRole('button',{name:'Guardar en mi catálogo',exact:true}).click();
  await admin.locator('.catalog-card').waitFor();
  await until(()=>row.products_json.length,value=>value===1,'Producto guardado');
  check('El producto se publica con referencias duraderas sin tokens',row.products_json[0].photos.every(photo=>photo.data.startsWith('storage:catalog-media/'+users.a.id+'/'+businessId+'/')&&!photo.data.includes('token=')));
  check('Se subieron fotos sólo al mock',media.size>=2);
  await admin.screenshot({path:path.join(out,'mock-admin-390.png'),fullPage:true});
  await admin.reload();
  await admin.locator('.catalog-card').waitFor();
  check('Recargar recupera producto y marca del mock',await admin.locator('.catalog-card').count()===1&&(await admin.locator('.breadcrumb').innerText()).includes('Barro & Café QA'));

  const legacySlug=row.slug;
  await admin.getByRole('button',{name:'Mi negocio',exact:true}).click();
  await admin.locator('#business-public-slug').waitFor();
  await admin.locator('#business-name').fill('Nombre sin guardar QA');
  const slugInput=admin.locator('#business-public-slug');
  const slugButton=admin.locator('[data-action="save-public-link"]');
  const beforeInvalid=adminMock.log.filter(item=>item.path.endsWith('/set_business_slug')).length;
  await slugInput.fill('Mi--enlace');await slugButton.click();
  await admin.locator('#business-slug-error').filter({hasText:'minúsculas'}).waitFor();
  check('Un enlace inválido se explica sin llamar al servidor',adminMock.log.filter(item=>item.path.endsWith('/set_business_slug')).length===beforeInvalid);
  await slugInput.fill(bBusiness.slug);await slugButton.click();
  await admin.locator('#business-slug-error').filter({hasText:'reservado'}).waitFor();
  check('Un enlace ocupado mantiene el enlace actual y los cambios del perfil',row.slug===legacySlug&&await admin.locator('#business-name').inputValue()==='Nombre sin guardar QA');
  await slugInput.fill('barro-cafe-enlace-qa');faults.slugSave=true;await slugButton.click();
  await admin.locator('#business-slug-error').filter({hasText:'Vuelve a intentarlo'}).waitFor();
  check('Un fallo temporal conserva el enlace escrito para reintentar',row.slug===legacySlug&&await slugInput.inputValue()==='barro-cafe-enlace-qa'&&await admin.locator('#business-name').inputValue()==='Nombre sin guardar QA');
  const pendingSlug=admin.waitForRequest(request=>new URL(request.url()).pathname==='/rest/v1/rpc/set_business_slug');
  await slugButton.click();await pendingSlug;
  check('Durante el guardado se protege el campo del enlace',await slugInput.isDisabled());
  await admin.locator('#business-slug-status').filter({hasText:'Enlace guardado:'}).waitFor();
  check('Guardar el enlace actualiza su URL y conserva el perfil sin guardar',row.slug==='barro-cafe-enlace-qa'&&await slugInput.inputValue()===row.slug&&await admin.locator('#business-name').inputValue()==='Nombre sin guardar QA'&&row.name==='Barro & Café QA');
  const publicCopy=new URL(await admin.locator('[data-action="copy-public-link"]').getAttribute('data-public-url'),base);
  check('El enlace compartido utiliza el nombre elegido y no incluye el identificador del negocio',publicCopy.pathname==='/barro-cafe-enlace-qa'&&!publicCopy.hash&&!publicCopy.search);
  const beforeNoop=adminMock.log.filter(item=>item.path.endsWith('/set_business_slug')).length;
  await slugButton.click();
  await admin.locator('#business-slug-status').filter({hasText:'Este ya es tu enlace público.'}).waitFor();
  check('Guardar el mismo enlace no repite la operación',adminMock.log.filter(item=>item.path.endsWith('/set_business_slug')).length===beforeNoop);
  await noOverflow(admin,'Campo de enlace adaptable a celular');
  await admin.locator('#business-name').fill('Barro & Café QA');
  await admin.getByRole('button',{name:'Mi catálogo',exact:true}).click();

  const product=row.products_json[0];
  row.products_json.push({...clone(product),id:randomUUID(),name:'HIDDEN_QA_NO_PUBLICAR',visible:false});
  row.draft_json={...blank(),name:'DRAFT_QA_NO_PUBLICAR'};
  const publicMock=await mockedContext(browser,'public'),visitor=await publicMock.context.newPage();
  await visitor.goto(new URL('/c/'+legacySlug+'?qa=legacy',base).href);
  await visitor.locator('.storefront-card').waitFor();
  check('El enlace anterior adopta el nuevo nombre y conserva la consulta',new URL(visitor.url()).pathname==='/'+row.slug&&new URL(visitor.url()).search==='?qa=legacy');
  check('Visitante sin sesión ve únicamente producto visible',await visitor.locator('.storefront-card').count()===1&&!(await visitor.locator('#app').innerText()).includes('NO_PUBLICAR'));
  check('La portada pública omite el subtítulo de bienvenida retirado',await visitor.locator('.sf-hero .sf-eyebrow').count()===0);
  for(const width of [320,390,1024]) { await visitor.setViewportSize({width,height:950}); await noOverflow(visitor,'Catálogo público adaptable a '+width); }
  await visitor.setViewportSize({width:390,height:844});
  await visitor.screenshot({path:path.join(out,'mock-public-390.png'),fullPage:true});
  await visitor.evaluate(()=>{window.__catalogDocumentMarker='same-document';});
  check('Cada producto tiene un botón visible para ver sus detalles',await visitor.locator('.sf-card-details').count()===1&&await visitor.locator('.sf-card-details').isVisible());
  await visitor.locator('.sf-card-details').first().click();
  await visitor.locator('.storefront-detail').getByRole('heading',{name:product.name,exact:true}).waitFor();
  await visitor.waitForFunction(()=>{const image=document.querySelector('.storefront-main-photo');return image?.complete&&image.naturalWidth>0;});
  const firstImage=await visitor.locator('.storefront-main-photo').getAttribute('src');
  await visitor.locator('[data-store-photo]').nth(1).click();
  await visitor.waitForFunction(previous=>document.querySelector('.storefront-main-photo')?.getAttribute('src')!==previous,firstImage);
  check('Detalle permite cambiar entre fotos firmadas por el mock');
  const contact=new URL(await visitor.locator('a.storefront-contact').getAttribute('href'));
  check('WhatsApp prepara destino y producto, sin abrirlo',contact.hostname==='wa.me'&&contact.pathname==='/525500000000'&&contact.searchParams.get('text').includes(product.name));
  await noOverflow(visitor,'Detalle público adaptable a celular');
  await visitor.locator('.sf-header-back').click();
  await visitor.locator('.storefront-card').waitFor();
  check('Volver al catálogo conserva el documento y la memoria de imágenes',await visitor.evaluate(()=>window.__catalogDocumentMarker)==='same-document');
  await visitor.evaluate(()=>{window.__catalogImage=document.querySelector('.storefront-card img');});
  const unchangedRefresh=visitor.waitForResponse(response=>new URL(response.url()).pathname==='/rest/v1/rpc/get_public_catalog');
  await visitor.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await unchangedRefresh; await pause(100);
  check('Actualizar datos iguales conserva las imágenes en pantalla',await visitor.evaluate(()=>window.__catalogImage===document.querySelector('.storefront-card img')));
  row.settings_json.tagline='Actualización remota QA';
  const changedRefresh=visitor.waitForResponse(response=>new URL(response.url()).pathname==='/rest/v1/rpc/get_public_catalog');
  await visitor.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await changedRefresh;
  await visitor.getByRole('heading',{name:'Actualización remota QA',exact:true}).waitFor();
  check('Los cambios reales del negocio siguen apareciendo al actualizar');
  await visitor.evaluate(()=>{location.hash='#administrar';});
  await visitor.locator('.storefront-card').waitFor();
  check('Cambiar hash a administrar mantiene el modo público',await visitor.locator('#product-form,#settings-form,.sidebar,#business-switcher').count()===0);
  check('El modo público no consulta auth ni tablas privadas',publicMock.log.every(item=>!item.path.startsWith('/auth/')&&!item.path.startsWith('/rest/v1/businesses')&&!item.path.includes('/rpc/save_business_records')&&!item.path.includes('/rpc/create_business')));

  await admin.getByRole('button',{name:'Cerrar sesión',exact:true}).click();
  await admin.waitForURL(url=>url.pathname==='/entrar');
  await admin.locator('#auth-form').waitFor({state:'attached'});
  check('Cerrar sesión retira la interfaz y sesión privada',new URL(admin.url()).pathname==='/entrar'&&await admin.locator('.catalog-card,.app-shell').count()===0&&await admin.evaluate(()=>!localStorage.getItem('sb-xmigcrwsttukaqbexkct-auth-token')));
  await login(admin,users.b);
  await admin.waitForURL(url=>url.pathname==='/panel');
  await admin.locator('#business-switcher').waitFor();
  check('Entrar con otra cuenta recupera únicamente sus negocios',await admin.locator('#business-switcher option').count()===1&&await admin.locator('#business-switcher').inputValue()===bBusiness.id);
  check('La nueva cuenta no hereda marca ni productos previos',!(await admin.locator('#app').innerText()).includes('Barro & Café QA')&&!(await admin.locator('#app').innerText()).includes(product.name));
  await admin.evaluate(id=>{location.hash='#productos/'+id;},businessId);
  await pause(200);
  check('Una ruta de otra cuenta no revela sus productos',await admin.locator('.catalog-card').filter({hasText:product.name}).count()===0);
  check('No hubo solicitudes Supabase sin interceptar',unhandled.length===0);
  check('No se navegó a servicios externos ni WhatsApp',blocked.length===0);
  check('Sin errores de ejecución',errors.length===0);
  await writeFile(path.join(out,'mock-results.json'),JSON.stringify({checks,errors,unhandled,blocked,requests:{admin:adminMock.log,public:publicMock.log}},null,2));
  console.log(JSON.stringify({checks:checks.length,screenshots:out},null,2));
} catch(error) {
  await writeFile(path.join(out,'mock-failure.json'),JSON.stringify({message:error.message,errors,unhandled,blocked},null,2));
  for(const [index,page]of browser.contexts().flatMap(context=>context.pages()).entries())await page.screenshot({path:path.join(out,'mock-failure-'+index+'.png'),fullPage:true}).catch(()=>{});
  throw error;
} finally { await browser.close(); }

