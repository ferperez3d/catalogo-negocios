import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {RESERVED_SLUGS,slugError,catalogPath,publicRoute,publicOrigin,legacyRedirectTarget} from '../src/links.js';

test('custom addresses accept clear names and reject malformed or reserved input',()=>{
  for(const value of ['lino-y-luz','negocio123','abc','x'.repeat(60)])assert.equal(slugError(value),'');
  for(const value of ['',null,'ab','x'.repeat(61),'Mi-tienda','mi--tienda','-mi-tienda','mi tienda','café','mi/tienda','mi?tienda','mi_tienda','panel','api'])assert.ok(slugError(value),String(value));
});
test('client and database reserve the same platform paths',async()=>{
  const sql=await readFile(new URL('../supabase/migrations/20261202051408_business_slugs_and_aliases.sql',import.meta.url),'utf8');
  const list=sql.match(/if p_slug=any\(array\[([\s\S]*?)\]::text\[\]\)/)[1];
  const server=[...list.matchAll(/'([^']+)'/g)].map(x=>x[1]);
  assert.deepEqual([...RESERVED_SLUGS].sort(),server.sort());
});
test('share routes are short and older long routes remain readable',()=>{
  assert.equal(catalogPath('lino-y-luz'),'/lino-y-luz');
  assert.equal(catalogPath('a'.repeat(61)),'/c/'+'a'.repeat(61));
  assert.deepEqual(publicRoute('/c/mi-negocio'),{slug:'mi-negocio',legacy:true});
  assert.deepEqual(publicRoute('/mi-negocio'),{slug:'mi-negocio',legacy:false});
  for(const path of ['/panel','/accesos','/auth','//evil.test','/mi%2Fnegocio','/c/../panel','/a/b'])assert.equal(publicRoute(path),null,path);
});
test('the public origin excludes credentials and unrelated paths',()=>{
  const fallback='http://127.0.0.1:5175';
  assert.equal(publicOrigin('https://mostrador-catalogos.pages.dev',fallback),'https://mostrador-catalogos.pages.dev');
  for(const value of ['http://example.com','https://user:pass@example.com','https://example.com/path','https://example.com/?q=1','javascript:alert(1)'])assert.equal(publicOrigin(value,fallback),fallback);
});
test('old-domain visits preserve path, query and product fragment',()=>{
  const old=new URL('https://mostrador-ferperez3d.pages.dev/c/mi-negocio?origen=red#producto/123/456');
  assert.equal(legacyRedirectTarget(old,'https://mostrador-catalogos.pages.dev'),'https://mostrador-catalogos.pages.dev/c/mi-negocio?origen=red#producto/123/456');
  assert.equal(legacyRedirectTarget(new URL('http://127.0.0.1:5175/mi-negocio'),'https://mostrador-catalogos.pages.dev'),'');
});
test('pending OAuth callbacks never forward codes or tokens to another origin',()=>{
  for(const part of ['?code=test','#access_token=test&refresh_token=mock','?error=access_denied','#error_code=403','?token_hash=mock'])assert.equal(legacyRedirectTarget(new URL('https://mostrador-ferperez3d.pages.dev/panel'+part),'https://mostrador-catalogos.pages.dev'),'');
});
