// Accept raster uploads and signed images from this project's private bucket.
export function safeMedia(value, origin) {
  if (typeof value !== 'string' || value.length > 4000000) return '';
  if (/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/]+={0,2}$/i.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.origin !== origin || url.username || url.password) return '';
    if (url.protocol !== 'https:' && !(['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:')) return '';
    const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
    if (!new RegExp('^/storage/v1/object/sign/catalog-media/' + uuid + '/' + uuid + '/' + uuid + '\\.(png|jpg|jpeg|webp)$', 'i').test(url.pathname)) return '';
    return url.searchParams.get('token') ? url.href : '';
  } catch (_) { return ''; }
}

