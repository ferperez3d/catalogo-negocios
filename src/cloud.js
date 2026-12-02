/* Account and catalog adapter. Supabase RLS/RPCs authorize every operation. */
(function () {
  'use strict';
  const config = window.MOSTRADOR_CLOUD || {};
  const mode = config.mode === 'public' ? 'public' : 'admin';
  const bucket = 'catalog-media';
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[character]));
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const referencePattern = new RegExp('^storage:catalog-media/(' + uuid + ')/(' + uuid + ')/(' + uuid + '\\.(?:png|webp|jpe?g))$', 'i');
  const snapshots = new Map(), writeQueues = new Map(), uploads = new Map();
  const signatures = new Map(), displayReferences = new Map();
  let user = null, businesses = [], initialized = false, initialization = null;
  let indexRequest = null, publicRequest = null, revision = 0, accountRevision = 0, activePreference = null;

  function client() {
    if (!window.MostradorSupabase) throw cloudError('Falta configurar la conexión de tu catálogo.');
    return window.MostradorSupabase;
  }
  function cloudError(message, status = 0, code = '') {
    const error = new Error(message); error.status = status; error.code = code; error.isMostradorCloud = true;
    return error;
  }
  function readableError(error, fallback = 'No pudimos guardar los cambios. Tus datos siguen en el formulario; vuelve a intentarlo.') {
    if (error?.isMostradorCloud) return error;
    const code = String(error?.code || '');
    const status = Number(error?.status || error?.statusCode || 0);
    if (status === 401 || ['PGRST301', 'PGRST302', 'session_not_found', 'refresh_token_not_found'].includes(code)) return cloudError('Tu sesión terminó. Inicia sesión de nuevo para guardar tus cambios.', 401, code);
    if (status === 403 || code === '42501') return cloudError('No tienes permiso para realizar este cambio en este negocio.', 403, code);
    if (status === 404 || ['PGRST116', 'P0002'].includes(code)) return cloudError(mode === 'public' ? 'Este catálogo no está disponible.' : 'No encontramos este negocio.', 404, code);
    if (status === 413) return cloudError('La imagen supera el máximo de 2 MB. Cárgala con un tamaño menor.', 413, code);
    if (status === 429) return cloudError('Hay varias actualizaciones en proceso. Espera un momento y vuelve a intentarlo.', 429, code);
    if (code === '23505') return cloudError('Ese enlace ya está reservado. Elige otro.',409,code);
    const message = String(error?.message || '');
    if (/fetch|network|conex|failed to/i.test(message)) return cloudError('No pudimos conectar. Tus datos siguen en el formulario; revisa tu conexión y vuelve a intentarlo.', status, code);
    if (['P0001', '22023'].includes(code) && message && !/[<>]/.test(message)) return cloudError(message, 400, code);
    return cloudError(fallback, status, code);
  }
  async function result(operation, fallback) {
    try {
      const response = await operation;
      if (response?.error) throw readableError(response.error, fallback);
      return response?.data;
    } catch (error) { throw readableError(error, fallback); }
  }
  function metadata(value) {
    if (!value || typeof value.id !== 'string') return null;
    return {id: value.id, name: String(value.name || ''), slug: String(value.slug || ''), createdAt: value.createdAt || value.created_at || null, ...(typeof value.published === 'boolean' ? {published: value.published} : {})};
  }
  function replaceBusiness(value) {
    const business = metadata(value);
    if (business) businesses = businesses.some(item => item.id === business.id) ? businesses.map(item => item.id === business.id ? business : item) : [...businesses, business];
  }
  function recordSnapshot(data) {
    return {business: metadata(data?.business || data), settings: clone(data?.settings ?? data?.settings_json), products: clone(data?.products ?? data?.products_json ?? []), draft: clone(data?.draft ?? data?.draft_json)};
  }
  function preferenceKey() { return user?.id ? 'mostrador-active:' + encodeURIComponent(user.id) : ''; }
  function activeBusinessId() {
    if (businesses.some(business => business.id === activePreference)) return activePreference;
    let stored;
    try { stored = localStorage.getItem(preferenceKey()); } catch (_) { /* Device preference only. */ }
    return businesses.some(business => business.id === stored) ? stored : businesses[0]?.id || null;
  }
  function setActive(id) {
    if (!user || !businesses.some(business => business.id === id)) return;
    activePreference = id;
    try { localStorage.setItem(preferenceKey(), id); } catch (_) { /* Server records are unaffected. */ }
  }
  function parseReference(value) {
    const match = referencePattern.exec(String(value || ''));
    return match ? {owner: match[1], businessId: match[2], path: match[1] + '/' + match[2] + '/' + match[3]} : null;
  }

  async function signedReferences(references) {
    const unique = [...new Set(references)];
    const missing = unique.filter(reference => !signatures.has(reference) || signatures.get(reference).expiresAt <= Date.now());
    if (missing.length) {
      const generation = accountRevision;
      const paths = missing.map(reference => parseReference(reference).path);
      const batch = result(client().storage.from(bucket).createSignedUrls(paths, 60), 'No pudimos abrir las fotos del catálogo. Vuelve a intentarlo.').then(data => {
        if (generation !== accountRevision) throw cloudError('La cuenta cambió. Vuelve a abrir tu catálogo.', 401);
        if (!Array.isArray(data)) throw cloudError('No pudimos abrir las fotos del catálogo. Vuelve a intentarlo.');
        return data;
      });
      missing.forEach((reference, index) => {
        const entry = {expiresAt: Date.now() + 55000, promise: null};
        entry.promise = batch.then(data => {
          const item = data.find(item => item?.path === paths[index]) || data[index];
          if (item?.error || !item?.signedUrl) throw readableError(item?.error, 'No pudimos abrir una imagen del catálogo. Vuelve a intentarlo.');
          let url;
          try { url = new URL(item.signedUrl); } catch (_) { throw cloudError('No pudimos confirmar el enlace de una imagen.'); }
          if (!['https:', 'http:'].includes(url.protocol) || (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname))) throw cloudError('No pudimos confirmar el enlace de una imagen.');
          displayReferences.set(url.href, reference);
          return url.href;
        }).catch(error => { if (signatures.get(reference) === entry) signatures.delete(reference); throw error; });
        // Every shared promise has a rejection observer, including when one of
        // the other batch entries fails before a caller awaits this entry.
        entry.promise.catch(() => {});
        signatures.set(reference, entry);
      });
    }
    return new Map(await Promise.all(unique.map(async reference => [reference, await signatures.get(reference).promise])));
  }

  async function displayRecord(key, value) {
    const record = clone(value);
    const slots = [];
    const image = (object, field) => { if (object && parseReference(object[field])) slots.push([object, field, object[field]]); };
    const product = item => { if (Array.isArray(item?.photos)) item.photos.forEach(photo => image(photo, 'data')); };
    if (key === 'settings' && record) { image(record, 'logo'); image(record, 'cover'); }
    if (key === 'products' && Array.isArray(record)) record.forEach(product);
    if (key === 'draft' && record) product(record);
    if (slots.length) {
      const urls = await signedReferences(slots.map(([, , reference]) => reference));
      slots.forEach(([object, field, reference]) => { object[field] = urls.get(reference); });
    }
    return record;
  }

  async function loadIndex() {
    if (!user) throw cloudError('Inicia sesión para administrar tus negocios.', 401);
    if (!indexRequest) {
      const owner = user.id, started = revision;
      const pending = result(client().from('businesses').select('id,name,slug,created_at,published').eq('owner_id', owner).order('created_at', {ascending: true}), 'No pudimos cargar tus negocios. Vuelve a intentarlo.').then(data => {
        if (owner !== user?.id) throw cloudError('La cuenta cambió. Vuelve a abrir tus negocios.', 401);
        if (started !== revision || indexRequest !== pending) return loadIndex();
        businesses = (Array.isArray(data) ? data : []).map(metadata).filter(Boolean);
        return clone(businesses);
      }).catch(error => { if (indexRequest === pending) indexRequest = null; throw error; });
      indexRequest = pending;
    }
    return clone(await indexRequest);
  }
  async function loadPrivate(id) {
    if (!user) throw cloudError('Inicia sesión para abrir tu negocio.', 401);
    if (!id) throw cloudError('Elige un negocio para continuar.', 400);
    if (!snapshots.has(id)) {
      const owner = user.id;
      const pending = result(client().from('businesses').select('id,name,slug,created_at,published,settings_json,products_json,draft_json').eq('id', id).eq('owner_id', owner).maybeSingle(), 'No pudimos abrir este negocio. Vuelve a intentarlo.').then(data => {
        if (owner !== user?.id) throw cloudError('La cuenta cambió. Vuelve a abrir tu negocio.', 401);
        if (snapshots.get(id) !== pending) return loadPrivate(id);
        if (!data) throw cloudError('No encontramos este negocio.', 404);
        const snapshot = recordSnapshot(data); replaceBusiness(snapshot.business); return snapshot;
      }).catch(error => { if (snapshots.get(id) === pending) snapshots.delete(id); throw error; });
      snapshots.set(id, pending);
    }
    return clone(await snapshots.get(id));
  }
  async function loadPublic() {
    if (!publicRequest) {
      const slug = String(config.slug || '').trim(), started = revision;
      if (!slug) throw cloudError('Este catálogo no está disponible.', 404);
      const pending = result(client().rpc('get_public_catalog', {p_slug: slug}), 'No pudimos abrir el catálogo. Vuelve a intentarlo.').then(data => {
        if (started !== revision || publicRequest !== pending) return loadPublic();
        if (!data?.business?.id) throw cloudError('Este catálogo no está disponible.', 404);
        const snapshot = {business: metadata(data.business), settings: clone(data.settings), products: clone((Array.isArray(data.products) ? data.products : []).filter(product => product?.visible === true))};
        businesses = [snapshot.business];
        const canonical = window.MostradorLinks?.catalogPath(snapshot.business.slug);
        if (!canonical) throw cloudError('Este catálogo no está disponible.',404);
        config.slug = snapshot.business.slug;
        if (location.pathname !== canonical) history.replaceState(history.state,'',canonical + location.search + location.hash);
        return snapshot;
      }).catch(error => { if (publicRequest === pending) publicRequest = null; throw error; });
      publicRequest = pending;
    }
    return clone(await publicRequest);
  }
  async function publicBootstrap() {
    const raw = await loadPublic();
    const [settings, products] = await Promise.all([displayRecord('settings', raw.settings), displayRecord('products', raw.products)]);
    return {user: null, businesses: clone(businesses), activeBusinessId: raw.business.id, publicSnapshot: {business: raw.business, settings, products}};
  }
  async function init() {
    if (initialized) return mode === 'public' ? publicBootstrap() : {user: clone(user), businesses: clone(businesses), activeBusinessId: user ? activeBusinessId() : null};
    if (initialization) return clone(await initialization);
    const generation = accountRevision;
    const pending = (async () => {
      if (mode === 'public') { const bootstrap = await publicBootstrap(); initialized = true; return bootstrap; }
      let data;
      try {
        const session = await client().auth.getUser();
        const absent = session.error?.name === 'AuthSessionMissingError' || ['session_not_found', 'refresh_token_not_found'].includes(session.error?.code) || [401, 403].includes(Number(session.error?.status));
        if (session.error && !absent) throw readableError(session.error, 'No pudimos abrir tu cuenta. Vuelve a intentarlo.');
        data = absent ? null : session.data?.user;
      } catch (error) { throw readableError(error, 'No pudimos abrir tu cuenta. Vuelve a intentarlo.'); }
      if (generation !== accountRevision) throw cloudError('La cuenta cambió. Vuelve a iniciar sesión.', 401);
      user = data?.id ? {id: data.id, email: String(data.email || ''), name: String(data.user_metadata?.full_name || data.user_metadata?.name || '')} : null;
      if (user) await loadIndex(); else businesses = [];
      initialized = true;
      return {user: clone(user), businesses: clone(businesses), activeBusinessId: user ? activeBusinessId() : null};
    })();
    initialization = pending;
    try { return clone(await pending); } catch (error) { if (initialization === pending) initialization = null; throw error; }
  }

  async function read(key, businessId) {
    if (!initialized) await init();
    if (mode === 'public') {
      const snapshot = await loadPublic();
      if (key === 'businesses') return clone([snapshot.business]);
      if (key === 'active-business') return snapshot.business.id;
      if (businessId !== snapshot.business.id || !['settings', 'products'].includes(key)) return undefined;
      return displayRecord(key, snapshot[key]);
    }
    if (!user) throw cloudError('Inicia sesión para administrar tu negocio.', 401);
    if (key === 'businesses') return loadIndex();
    if (key === 'active-business') return activeBusinessId();
    if (!['settings', 'products', 'draft'].includes(key)) return undefined;
    return displayRecord(key, (await loadPrivate(businessId))[key]);
  }

  async function durableImage(value, businessId, owner) {
    if (!value) return value;
    const known = displayReferences.get(value) || value;
    const reference = parseReference(known);
    if (reference) {
      if (reference.owner !== owner || reference.businessId !== businessId) throw cloudError('Esta imagen pertenece a otro negocio. Vuelve a cargarla en el negocio actual.', 400);
      return known;
    }
    const match = /^data:image\/(png|webp|jpeg);base64,([a-z\d+/]+={0,2})$/i.exec(String(value));
    if (!match) throw cloudError('No pudimos preparar una foto. Vuelve a cargarla como JPG, PNG o WebP.', 400);
    let bytes;
    try { bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0)); }
    catch (_) { throw cloudError('La imagen no se pudo abrir. Vuelve a cargarla.', 400); }
    if (bytes.byteLength > 2 * 1024 * 1024) throw cloudError('La foto supera 2 MB. Vuelve a cargarla con un tamaño menor.', 413);
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
    const type = match[1].toLowerCase(), key = owner + ':' + businessId + ':' + type + ':' + digest;
    if (!uploads.has(key)) {
      const extension = type === 'jpeg' ? 'jpg' : type;
      const path = owner + '/' + businessId + '/' + crypto.randomUUID() + '.' + extension;
      const pending = result(client().storage.from(bucket).upload(path, new Blob([bytes], {type: 'image/' + type}), {contentType: 'image/' + type, upsert: false, cacheControl: '60'}), 'No pudimos guardar una foto. Tus datos siguen en el formulario.').then(data => {
        if (!data || data.path !== path) throw cloudError('No pudimos confirmar el guardado de una foto. Vuelve a intentarlo.');
        return 'storage:' + bucket + '/' + path;
      }).catch(error => { if (uploads.get(key) === pending) uploads.delete(key); throw error; });
      uploads.set(key, pending);
    }
    return uploads.get(key);
  }
  async function prepareRecord(key, value, businessId, owner) {
    const record = clone(value);
    const product = async item => { if (Array.isArray(item?.photos)) item.photos = await Promise.all(item.photos.map(async photo => ({...photo, data: await durableImage(photo.data, businessId, owner)}))); return item; };
    if (key === 'settings' && record) {
      if (record.logo) record.logo = await durableImage(record.logo, businessId, owner);
      if (record.cover) record.cover = await durableImage(record.cover, businessId, owner);
    }
    if (key === 'products' && Array.isArray(record)) await Promise.all(record.map(product));
    if (key === 'draft' && record) await product(record);
    return record;
  }
  async function write(entries, businessId) {
    if (mode === 'public') throw cloudError('Este catálogo sólo permite consultar publicaciones.', 403);
    if (!Array.isArray(entries) || entries.some(entry => !Array.isArray(entry) || entry.length !== 2 || !['settings', 'products', 'draft', 'active-business'].includes(entry[0]))) throw cloudError('No pudimos reconocer los datos que quieres guardar.', 400);
    const snapshot = clone(entries);
    if (!initialized) await init();
    if (!user) throw cloudError('Inicia sesión para guardar tus cambios.', 401);
    const records = snapshot.filter(([key]) => key !== 'active-business');
    if (!records.length) { snapshot.forEach(([, value]) => setActive(value)); return; }
    if (!businessId || typeof businessId !== 'string') throw cloudError('Elige un negocio para guardar tus cambios.', 400);
    const owner = user.id, generation = accountRevision;
    const previous = writeQueues.get(businessId) || Promise.resolve();
    const pending = previous.catch(() => {}).then(async () => {
      if (generation !== accountRevision || owner !== user?.id) throw cloudError('La cuenta cambió. Vuelve a abrir tu negocio.', 401);
      const prepared = await Promise.all(records.map(async ([key, value]) => [key, await prepareRecord(key, value, businessId, owner)]));
      if (generation !== accountRevision || owner !== user?.id) throw cloudError('La cuenta cambió. Vuelve a abrir tu negocio.', 401);
      const data = await result(client().rpc('save_business_records', {p_business_id: businessId, p_entries: prepared}));
      if (generation !== accountRevision || owner !== user?.id) throw cloudError('La cuenta cambió. Vuelve a abrir tu negocio.', 401);
      snapshots.delete(businessId); revision++; indexRequest = null;
      const saved = recordSnapshot(data); replaceBusiness(saved.business);
      snapshot.forEach(([key, value]) => { if (key === 'active-business') setActive(value); });
      return clone(data);
    });
    writeQueues.set(businessId, pending);
    try { return await pending; } finally { if (writeQueues.get(businessId) === pending) writeQueues.delete(businessId); }
  }
  async function createBusiness(name) {
    if (mode === 'public') throw cloudError('Inicia sesión para crear un negocio.', 403);
    if (!initialized) await init();
    if (!user) throw cloudError('Inicia sesión para crear tu negocio.', 401);
    const cleanName = String(name || '').trim();
    if (!cleanName) throw cloudError('Escribe el nombre de tu negocio.', 400);
    const owner = user.id, generation = accountRevision;
    const data = await result(client().rpc('create_business', {p_name: cleanName}), 'No pudimos crear el negocio. Vuelve a intentarlo.');
    if (generation !== accountRevision || owner !== user?.id) throw cloudError('La cuenta cambió. Vuelve a abrir tus negocios.', 401);
    const business = metadata(data?.business || data);
    if (!business) throw cloudError('No pudimos confirmar el nuevo negocio. Recarga antes de volver a intentarlo.');
    replaceBusiness(business); revision++; indexRequest = null; setActive(business.id); return clone(business);
  }
  async function setBusinessSlug(businessId, slug) {
    if (mode === 'public') throw cloudError('Inicia sesión para cambiar el enlace.',403,'42501');
    if (!initialized) await init();
    if (!user || !businesses.some(business => business.id === businessId)) throw cloudError('No tienes permiso para cambiar el enlace de este negocio.',403,'42501');
    const invalid = window.MostradorLinks?.slugError(slug);
    if (invalid) throw cloudError(invalid,400,'22023');
    const owner = user.id, generation = accountRevision;
    const previous = writeQueues.get(businessId) || Promise.resolve();
    const pending = previous.catch(() => {}).then(async () => {
      if (generation !== accountRevision || owner !== user?.id) throw cloudError('La cuenta cambió. Vuelve a abrir tu negocio.',401);
      const data = await result(client().rpc('set_business_slug',{p_business_id:businessId,p_slug:slug}),'No pudimos guardar el enlace. Vuelve a intentarlo.');
      if (generation !== accountRevision || owner !== user?.id) throw cloudError('La cuenta cambió. Vuelve a abrir tu negocio.',401);
      const business = metadata(data);
      if (!business || business.id !== businessId || business.slug !== slug) throw cloudError('No pudimos confirmar el nuevo enlace. Recarga antes de volver a intentarlo.');
      replaceBusiness(business); snapshots.delete(businessId); revision++; indexRequest = null;
      return clone(business);
    });
    writeQueues.set(businessId,pending);
    try { return await pending; } finally { if (writeQueues.get(businessId) === pending) writeQueues.delete(businessId); }
  }
  function refresh() { revision++; snapshots.clear(); indexRequest = null; publicRequest = null; }
  function reset() {
    accountRevision++; refresh(); user = null; businesses = []; initialized = false; initialization = null; activePreference = null;
    signatures.clear(); displayReferences.clear(); uploads.clear(); writeQueues.clear();
  }
  function getBusiness(id) { return clone(businesses.find(business => business.id === id) || null); }
  function mediaIdentity(value) { return typeof value === 'string' ? displayReferences.get(value) || value : value; }
  function publicHref(id) { const business = getBusiness(id); return business?.slug ? window.MostradorLinks?.catalogPath(business.slug) || '' : ''; }
  function productHref(id, productId) { const href = publicHref(id); return href ? href + '#producto/' + encodeURIComponent(id) + '/' + encodeURIComponent(productId) : ''; }
  function publicUrl(id, productId) { const href = productId ? productHref(id,productId) : publicHref(id); return href ? new URL(href,window.MostradorPublicOrigin || location.origin).href : ''; }
  function renderAccount(account = user) {
    if (!account) return `<div class="cloud-account cloud-account-guest"><p>Un lugar para mostrar lo que haces.</p><a class="cloud-button cloud-primary" href="/panel">Iniciar sesión</a></div>`;
    const name = account.name || account.email || 'Tu cuenta', href = publicUrl(activeBusinessId());
    return `<div class="cloud-account"><div class="cloud-account-person"><span class="cloud-avatar" aria-hidden="true">${escape([...name][0]?.toLocaleUpperCase('es') || 'M')}</span><div class="cloud-account-identity"><strong>${escape(name)}</strong>${account.email ? `<span>${escape(account.email)}</span>` : ''}</div></div><nav class="cloud-account-actions" aria-label="Tu cuenta"><a href="/panel">Mis negocios</a>${window.MostradorAccess?.isAdmin ? '<a href="/accesos">Correos autorizados</a>' : ''}${href ? `<a class="cloud-public-link" data-public-link href="${escape(href)}" target="_blank" rel="noopener noreferrer">Ver catálogo público</a><button class="cloud-button" type="button" data-action="copy-public-link" data-public-url="${escape(href)}">Copiar enlace público</button>` : ''}<button class="cloud-button cloud-signout" type="button" data-action="logout">Cerrar sesión</button></nav></div>`;
  }
  function renderNoBusinesses(account = user) {
    if (!account) return `<section class="cloud-onboarding"><span class="cloud-onboarding-mark" aria-hidden="true">m.</span><p class="cloud-eyebrow">MOSTRADOR</p><h1>Un lugar para tu negocio.</h1><p>Crea tu catálogo, muestra lo que haces y recibe consultas por WhatsApp.</p><a class="cloud-button cloud-primary" href="/panel">Iniciar sesión</a></section>`;
    return `<section class="cloud-onboarding"><span class="cloud-onboarding-mark" aria-hidden="true">m.</span><p class="cloud-eyebrow">TU PRIMER NEGOCIO</p><h1>Empieza por ponerle nombre.</h1><p>Después podrás agregar tu logo, tus productos o servicios y el WhatsApp donde quieres recibir consultas.</p><form id="create-first-business" class="cloud-first-business"><label for="first-business-name">Nombre del negocio</label><input id="first-business-name" name="name" maxlength="100" autocomplete="organization" placeholder="Así conocerán tu negocio" required><p class="cloud-form-error" id="first-business-error" role="alert"></p><button class="cloud-button cloud-primary" type="submit">Crear mi negocio</button></form></section>`;
  }
  window.MostradorCloud = {mode, init, read, write, refresh, reset, createBusiness, setBusinessSlug, getBusiness, mediaIdentity, publicHref, productHref, publicUrl, renderAccount, renderNoBusinesses};
})();

