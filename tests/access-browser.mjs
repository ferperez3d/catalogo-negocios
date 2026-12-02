import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

// Run against the local Vite server. Every nonlocal request is intercepted;
// neither Google/Supabase nor any email service receives a real request.
const require=createRequire(import.meta.url);
const modules='C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/';
const dependency=name=>{try{return require(name);}catch{return require(modules+name);}};
const {chromium}=dependency('playwright');
const base=new URL(process.env.MOSTRADOR_TEST_URL||'http://127.0.0.1:5175');
assert.ok(['localhost','127.0.0.1','[::1]'].includes(base.hostname),'Only a local app is allowed');
const checks=[],errors=[],unexpected=[],blocked=[];
const clone=value=>JSON.parse(JSON.stringify(value));
const check=(label,value=true)=>{assert.ok(value,label);checks.push(label);console.log('PASS '+label);};
const password='Mock-access-password-2026!';
const users={
  admin:{id:'11111111-1111-4111-8111-111111111111',email:'admin@example.invalid',name:'Administrador QA'},
  approved:{id:'22222222-2222-4222-8222-222222222222',email:'approved@example.invalid',name:'Negocio QA'},
  blocked:{id:'33333333-3333-4333-8333-333333333333',email:'blocked@example.invalid',name:'Sin acceso QA'}
};
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
function session(identity,provider='google'){
  const iat=Math.floor(Date.now()/1000),exp=iat+3600;
  const user={id:identity.id,aud:'authenticated',role:'authenticated',email:identity.email,email_confirmed_at:new Date().toISOString(),created_at:new Date().toISOString(),updated_at:new Date().toISOString(),app_metadata:{provider,providers:[provider]},user_metadata:{name:identity.name},identities:[]};
  return{access_token:encode({alg:'HS256',typ:'JWT'})+'.'+encode({sub:user.id,email:user.email,aud:'authenticated',role:'authenticated',iat,exp,aal:'aal1',session_id:'44444444-4444-4444-8444-444444444444'})+'.'+encode('mock-not-a-real-signature'),token_type:'bearer',expires_in:3600,expires_at:exp,refresh_token:'mock-refresh-'+identity.id,user};
}
function tokenUser(header=''){
  try{const claims=JSON.parse(Buffer.from(header.replace(/^Bearer\s+/i,'').split('.')[1]||'','base64url'));return Object.values(users).find(user=>user.id===claims.sub)||null;}catch{return null;}
}
const privatePaths=new Set(['/rest/v1/businesses','/rest/v1/rpc/create_business','/rest/v1/rpc/save_business_records','/rest/v1/rpc/list_allowed_accounts','/rest/v1/rpc/set_account_access']);
const emailOrSignupPath=path=>/\/auth\/v1\/(?:signup|recover|otp|resend|invite|admin\/users)(?:\/|$)/.test(path);

async function mockContext(browser,label,{google=true,settingsFailure='',accessFailure=false,seed,seedProvider='google'}={}){
  const context=await browser.newContext({viewport:{width:1024,height:950},serviceWorkers:'block'});
  const log=[],oauth=[],rows=[
    {email:users.admin.email,enabled:true,isAdmin:true},
    {email:users.approved.email,enabled:true,isAdmin:false},
    {email:users.blocked.email,enabled:false,isAdmin:false}
  ];
  let projectRef='';
  context.on('page',page=>page.on('pageerror',error=>errors.push({label,message:error.message})));
  if(seed)await context.addInitScript(({key,value,origin})=>{if(location.origin===origin)localStorage.setItem(key,JSON.stringify(value));},{key:'sb-'+detectedProjectRef+'-auth-token',value:session(seed,seedProvider),origin:base.origin});
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===base.origin)return route.continue();
    if(!url.hostname.endsWith('.supabase.co')){blocked.push({label,url:request.url()});return route.abort();}
    projectRef=url.hostname.split('.')[0];
    const headers={'access-control-allow-origin':base.origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,PUT,DELETE,OPTIONS','cache-control':'no-store'};
    const json=(data,status=200)=>route.fulfill({status,contentType:'application/json',headers,body:JSON.stringify(data)});
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    let body={};try{body=request.postDataJSON()||{};}catch{/* No body. */}
    const user=tokenUser(request.headers().authorization);
    log.push({method:request.method(),path:url.pathname,user:user?.email||null,body:clone(body)});
    if(url.pathname==='/auth/v1/settings'){
      if(settingsFailure==='network')return route.abort('failed');
      if(settingsFailure==='http')return json({message:'Simulated settings outage'},503);
      return json({external:{google}});
    }
    if(url.pathname==='/auth/v1/authorize'){
      oauth.push({provider:url.searchParams.get('provider'),redirectTo:url.searchParams.get('redirect_to'),prompt:url.searchParams.get('prompt')});
      return route.fulfill({status:200,headers,contentType:'text/html',body:'<!doctype html><title>OAuth interceptado</title><p>Destino simulado; no se abrió Google.</p>'});
    }
    if(url.pathname==='/auth/v1/user')return user?json(session(user,user.id===users.admin.id?'email':'google').user):json({code:'session_not_found',message:'No session'},401);
    if(url.pathname==='/auth/v1/token'){
      const identity=Object.values(users).find(user=>user.email===String(body.email||'').toLowerCase());
      if(!identity||body.password!==password)return json({code:'invalid_credentials',message:'Invalid login credentials'},400);
      return json(session(identity,'email'));
    }
    if(url.pathname==='/auth/v1/logout')return route.fulfill({status:204,headers});
    if(url.pathname==='/rest/v1/rpc/get_account_access'){
      if(accessFailure)return json({code:'MOCK_UNAVAILABLE',message:'Simulated access outage'},503);
      const row=rows.find(row=>row.email===user?.email);
      return user?json({email:user.email,allowed:row?.enabled===true,isAdmin:row?.isAdmin===true}):json({code:'42501',message:'No session'},403);
    }
    if(url.pathname==='/rest/v1/businesses'){
      if(!user)return json({code:'42501',message:'No session'},403);
      assert.equal(url.searchParams.get('owner_id'),'eq.'+user.id,'Owner-scoped business query');
      return json([]);
    }
    if(url.pathname==='/rest/v1/rpc/list_allowed_accounts'){
      if(user?.id!==users.admin.id)return json({code:'42501',message:'Admin only'},403);
      return json(rows);
    }
    if(url.pathname==='/rest/v1/rpc/set_account_access'){
      if(user?.id!==users.admin.id)return json({code:'42501',message:'Admin only'},403);
      assert.equal(typeof body.p_email,'string');assert.equal(typeof body.p_enabled,'boolean');
      assert.notEqual(body.p_email,users.admin.email,'The UI must not revoke its administrator');
      const old=rows.find(row=>row.email===body.p_email);
      if(old)old.enabled=body.p_enabled;else rows.push({email:body.p_email,enabled:body.p_enabled,isAdmin:false});
      return json({email:body.p_email,enabled:body.p_enabled});
    }
    unexpected.push({label,method:request.method(),path:url.pathname});
    return json({code:'MOCK_UNHANDLED',message:'Network blocked by access test'},500);
  });
  return{context,log,oauth,rows,getProjectRef:()=>projectRef};
}

async function login(page,identity){
  await page.locator('.auth-temporary').evaluate(element=>{element.open=true;});
  await page.locator('#auth-email').fill(identity.email);
  await page.locator('#auth-password').fill(password);
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
}
function noPrivateCalls(mock,label){check(label,!mock.log.some(item=>privatePaths.has(item.path)));}
async function pageAt(mock,path){const page=await mock.context.newPage();await page.goto(new URL(path,base).href);return page;}

let detectedProjectRef='';
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  // Discover only the public client project ref via an intercepted settings
  // request. No environment file or real account credential is read.
  const probe=await mockContext(browser,'probe');
  const probePage=await pageAt(probe,'/entrar');
  await probePage.locator('#auth-google:not([disabled])').waitFor();
  detectedProjectRef=probe.getProjectRef();assert.ok(detectedProjectRef,'Local Vite app requires its public Supabase configuration');
  await probe.context.close();

  const google=await mockContext(browser,'google-button');
  try{
    const page=await pageAt(google,'/entrar');
    await page.locator('#auth-google:not([disabled])').waitFor();
    check('Google enabled presents one sign-in button',await page.locator('.auth-card button').count()===1);
    check('Google enabled exposes no password, signup or recovery form',await page.locator('#auth-form,input[type="password"],input[type="email"]').count()===0&&!/crear cuenta|olvidé|recuperar contraseña/i.test(await page.locator('.auth-card').innerText()));
    await page.locator('#auth-google').click();
    await page.waitForURL(url=>url.pathname==='/auth/v1/authorize');
    assert.deepEqual(google.oauth,[{provider:'google',redirectTo:base.origin+'/panel',prompt:'select_account'}]);
    check('OAuth specifies Google, local /panel redirect and account selection without opening Google');
  }finally{await google.context.close();}

  const unapproved=await mockContext(browser,'unapproved',{seed:users.blocked});
  try{
    const page=await pageAt(unapproved,'/panel');
    await page.getByRole('heading',{name:'Tu correo necesita autorización.',exact:true}).waitFor();
    noPrivateCalls(unapproved,'An authenticated unapproved session cannot query businesses or private RPCs');
    check('Unapproved session does not initialize the catalog adapter',await page.evaluate(()=>window.MostradorCloud===undefined));
  }finally{await unapproved.context.close();}

  const nonAdmin=await mockContext(browser,'nonadmin-access-page',{seed:users.approved});
  try{
    const page=await pageAt(nonAdmin,'/accesos');
    await page.getByRole('heading',{name:'Esta sección es del administrador.',exact:true}).waitFor();
    noPrivateCalls(nonAdmin,'An approved nonadmin cannot enter /accesos or call access-management RPCs');
    check('Nonadmin access rejection offers its own panel',await page.getByRole('link',{name:'Ir a mis negocios',exact:true}).getAttribute('href')==='/panel');
  }finally{await nonAdmin.context.close();}

  const admin=await mockContext(browser,'admin-access-page',{seed:users.admin});
  try{
    const page=await pageAt(admin,'/accesos');
    await page.getByRole('heading',{name:'Correos autorizados',exact:true}).waitFor();
    await page.locator('#access-list[aria-busy="false"]').waitFor();
    const own=page.locator('.access-row').filter({hasText:users.admin.email});
    check('The administrator cannot revoke its own row through the UI',await own.locator('button').count()===0);
    await page.locator('#access-email').fill('Invitado@Example.invalid');
    await page.getByRole('button',{name:'Autorizar correo',exact:true}).click();
    await page.locator('#access-feedback').filter({hasText:'Correo autorizado.'}).waitFor();
    const invited=page.locator('.access-row').filter({hasText:'invitado@example.invalid'});
    await invited.getByRole('button',{name:'Retirar acceso',exact:true}).click();
    await page.locator('#access-feedback').filter({hasText:'Acceso retirado.'}).waitFor();
    assert.deepEqual(admin.log.filter(item=>item.path==='/rest/v1/rpc/set_account_access').map(item=>item.body),[
      {p_email:'invitado@example.invalid',p_enabled:true},{p_email:'invitado@example.invalid',p_enabled:false}
    ]);
    check('Admin enables and revokes access only through the intended RPC and without sending emails');
    check('Revoked email remains visible with a re-enable action',await invited.getByRole('button',{name:'Habilitar acceso',exact:true}).count()===1);
  }finally{await admin.context.close();}

  for(const failure of ['http','network']){
    const unavailable=await mockContext(browser,'settings-'+failure,{settingsFailure:failure});
    try{
      const page=await pageAt(unavailable,'/entrar');
      await page.locator('#auth-feedback').filter({hasText:'No pudimos comprobar la conexión.'}).waitFor();
      check('Settings '+failure+' failure leaves Google disabled and exposes no temporary password fallback',await page.locator('#auth-google').isDisabled()&&await page.locator('#auth-form,input[type="password"]').count()===0);
      noPrivateCalls(unavailable,'Settings '+failure+' failure never reaches private catalog data');
      check('Settings '+failure+' failure makes no password request',!unavailable.log.some(item=>item.path==='/auth/v1/token'));
    }finally{await unavailable.context.close();}
  }

  const fallbackDenied=await mockContext(browser,'temporary-nonadmin',{google:false});
  try{
    const page=await pageAt(fallbackDenied,'/entrar');await page.locator('#auth-form').waitFor({state:'attached'});
    await login(page,users.approved);
    await page.locator('#auth-feedback').filter({hasText:'Este correo no tiene acceso.'}).waitFor();
    check('A new temporary password login rejects even an approved nonadmin',new URL(page.url()).pathname==='/entrar');
    noPrivateCalls(fallbackDenied,'Rejected temporary nonadmin never queries business data');
    check('Rejected temporary login clears the submitted password and signs out locally',await page.locator('#auth-password').inputValue()===''&&fallbackDenied.log.some(item=>item.path==='/auth/v1/logout'));
  }finally{await fallbackDenied.context.close();}

  const fallbackAdmin=await mockContext(browser,'temporary-admin',{google:false});
  try{
    const page=await pageAt(fallbackAdmin,'/entrar');await page.locator('#auth-form').waitFor({state:'attached'});await login(page,users.admin);
    await page.waitForURL(url=>url.pathname==='/panel');await page.locator('#first-business-name').waitFor();
    check('A new temporary password login permits the approved administrator');
    check('Permitted admin catalog queries remain scoped to the authenticated owner',fallbackAdmin.log.some(item=>item.path==='/rest/v1/businesses'&&item.user===users.admin.email));
  }finally{await fallbackAdmin.context.close();}

  const transition=await mockContext(browser,'existing-approved-session',{google:false,seed:users.approved,seedProvider:'email'});
  try{
    const page=await pageAt(transition,'/entrar');await page.waitForURL(url=>url.pathname==='/panel');await page.locator('#first-business-name').waitFor();
    check('A pre-existing approved session continues during the Google transition without a new password login',!transition.log.some(item=>item.path==='/auth/v1/token'));
  }finally{await transition.context.close();}

  const accessOutage=await mockContext(browser,'access-check-outage',{seed:users.admin,accessFailure:true});
  try{
    const page=await pageAt(accessOutage,'/panel');await page.getByRole('heading',{name:'No pudimos abrir Mostrador.',exact:true}).waitFor();
    noPrivateCalls(accessOutage,'Failure to verify the account allowlist fails closed before any business data');
  }finally{await accessOutage.context.close();}

  check('No signup, password-recovery or email endpoints were requested',!unexpected.some(item=>emailOrSignupPath(item.path)));
  check('No unexpected Supabase endpoints were reached',unexpected.length===0);
  check('No Google or other external host was contacted',blocked.length===0);
  check('No browser execution errors',errors.length===0);
  console.log(JSON.stringify({checks:checks.length,errors,unexpected,blocked,remoteWrites:false,realEmails:false},null,2));
}finally{await browser.close();}
