export const RESERVED_SLUGS = Object.freeze(['admin','administrar','administracion','entrar','panel','accesos','recuperar','c','assets','api','auth','login','logout','registro','registrar','signup','signin','signout','callback','oauth','reset-password','verify','confirm','account','accounts','cuenta','cuentas','negocio','negocios','catalogo','catalogos','producto','productos','media','storage','supabase','mostrador','www','app','static','public','index','health','status','robots','sitemap','favicon','legal','privacidad','terminos','ayuda','soporte']);
const reserved = new Set(RESERVED_SLUGS);
const slugShape = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugError(value) {
  if (typeof value !== 'string' || value.length < 3 || value.length > 60 || !slugShape.test(value)) return 'Usa entre 3 y 60 letras minúsculas, números o guiones simples.';
  if (reserved.has(value)) return 'Ese enlace está reservado para Mostrador. Elige otro.';
  return '';
}

export function catalogPath(slug) {
  if (!slugError(slug)) return '/' + slug;
  // The original generator could produce 61 characters. Keep such historical
  // records reachable without weakening the rules for newly chosen addresses.
  return typeof slug === 'string' && slug.length >= 3 && slug.length <= 100 && slugShape.test(slug) && !reserved.has(slug) ? '/c/' + slug : '';
}

export function publicRoute(pathname) {
  const legacy = /^\/c\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(pathname);
  if (legacy && legacy[1].length <= 100 && legacy[1].length >= 3 && !reserved.has(legacy[1])) return {slug:legacy[1],legacy:true};
  const clean = /^\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(pathname);
  return clean && !slugError(clean[1]) ? {slug:clean[1],legacy:false} : null;
}

export function publicOrigin(value, fallback) {
  try {
    const url = new URL(value);
    const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if ((url.protocol === 'https:' || (url.protocol === 'http:' && local)) && !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash) return url.origin;
  } catch { /* A missing build setting uses the current host. */ }
  return fallback;
}

export function hasAuthCallback(search = '', hash = '') {
  const fields = ['code','error','error_code','error_description','access_token','refresh_token','token','token_hash','id_token'];
  return [new URLSearchParams(search),new URLSearchParams(hash.replace(/^#/,''))].some(parameters => fields.some(field => parameters.has(field)));
}

export function legacyRedirectTarget(current, preferredOrigin) {
  if (current.hostname !== 'mostrador-ferperez3d.pages.dev' || !preferredOrigin || preferredOrigin === current.origin || hasAuthCallback(current.search,current.hash)) return '';
  return preferredOrigin + current.pathname + current.search + current.hash;
}
