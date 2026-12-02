(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const escape = (value = '') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icons = {
    shop: '<path d="M3 10h18M4 10v11h16V10M2 10l3-7h14l3 7M9 21v-7h6v7M2 10a3 3 0 0 0 5 2 3 3 0 0 0 5 0 3 3 0 0 0 5 0 3 3 0 0 0 5-2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12"/><circle cx="12" cy="12" r="3"/>',
    settings: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M9 3h6l1 3 3 1 2 5-2 3-1 4-5 2-3-2-4-1-3-5 2-3 1-4z"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 16 5-5 5 5 3-3 5 5"/>',
    camera: '<path d="M8 5l2-2h4l2 2h4a2 2 0 0 1 2 2v12H2V7a2 2 0 0 1 2-2z"/><circle cx="12" cy="12" r="4"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    edit: '<path d="m15 4 5 5M4 15 16 3a2 2 0 0 1 3 3L7 18l-4 1z"/>',
    trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
    whatsapp: '<path d="M20.5 11.5a8.5 8.5 0 0 1-12.8 7.3L3 20l1.2-4.5a8.5 8.5 0 1 1 16.3-4z"/><path d="M8 7c-2 3 3 8 6 8l2-2-3-1-1 1-3-3 1-1z"/>',
    bag: '<path d="M5 7h14l1 14H4L5 7zM8 8V6a4 4 0 0 1 8 0v2"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>'
  };
  const icon = (name, cls = '') => `<svg class="${cls}" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.bag}</svg>`;
  const blank = () => ({id: '', kind: 'product', name: '', description: '', category: '', priceType: 'fixed', price: '', priceMax: '', measurements: '', materials: '', details: '', availability: 'available', visible: true, photos: []});
  const defaultSettings = (name = 'Mi negocio', phone = '') => ({name, whatsapp: phone, tagline: '', description: '', logo: '', primaryColor: '#08755c', accentColor: '#f0f5f1', about: '', email: '', website: '', address: '', hours: '', catalogTitle: '', socials: {instagram: '', facebook: '', tiktok: '', youtube: ''}});
  const cloud = window.MostradorCloud;
  const publicMode = cloud?.mode === 'public';
  let resolveAppReady;
  window.MostradorAppReady = new Promise(resolve => { resolveAppReady = resolve; });
  let autosaveTimer, toastTimer, draftRevision = 0, savedRevision = 0, refreshRevision = 0, routeRevision = 0, pendingDraftSave = null, closeActiveDialog = null;
  const brandingDrafts = new Map();
  const brandingDirty = new Set();
  const slugDrafts = new Map(), slugFeedback = new Map();
  let catalogRefreshInFlight = false;
  let catalogChannel;
  try { catalogChannel = new BroadcastChannel('mostrador-cloud-catalog-v1'); } catch (_) { /* A visible catalog also refreshes periodically. */ }
  const state = {view: publicMode ? 'store' : 'editor', step: 1, draft: blank(), products: [], settings: defaultSettings(), user: null, businesses: [], businessId: null, activeBusinessId: null, routeError: false, switching: false, selectedId: null, photoIndex: 0, ready: false, errors: {}, busy: false, photoBusy: false, catalogBusy: false, query: '', filter: 'all', storageError: '', draftStatus: ''};
  const money = value => new Intl.NumberFormat('es-MX', {style: 'currency', currency: 'MXN', maximumFractionDigits: Number(value) % 1 ? 2 : 0}).format(Number(value));
  const priceLabel = p => p.priceType === 'quote' ? 'Precio a cotizar' : p.price === '' ? 'Agrega un precio' : p.priceType === 'from' ? `Desde ${money(p.price)}` : p.priceType === 'range' ? `${money(p.price)} – ${p.priceMax === '' ? '…' : money(p.priceMax)}` : money(p.price);
  const availability = p => ({available: p.kind === 'service' ? 'Disponible' : 'Disponible', order: 'Por encargo', unavailable: p.kind === 'service' ? 'Sin disponibilidad' : 'Agotado'}[p.availability]);
  const clone = value => JSON.parse(JSON.stringify(value));

  const routeHashes = {editor: '#administrar', catalog: '#productos', settings: '#negocio', store: '#catalogo'};
  const businessHash = (view, id = state.businessId) => `${routeHashes[view]}${id ? '/' + encodeURIComponent(id) : ''}`;
  const productHash = id => publicMode ? cloud.publicHref(state.businessId) + location.search + `#producto/${encodeURIComponent(state.businessId)}/${encodeURIComponent(id)}` : `#producto/${encodeURIComponent(state.businessId)}/${encodeURIComponent(id)}`;
  function rememberRoute(replace = false) {
    const hash = state.view === 'store' && state.selectedId ? `#producto/${encodeURIComponent(state.businessId)}/${encodeURIComponent(state.selectedId)}` : businessHash(publicMode ? 'store' : state.view);
    if (location.hash !== hash) history[replace ? 'replaceState' : 'pushState'](null, '', hash);
  }
  function parseRoute() {
    let parts;
    try { parts = location.hash.slice(1).split('/').map(decodeURIComponent); } catch (_) { return {view: 'store', businessId: 'invalid-business', selectedId: null}; }
    const fallback = state.businessId || state.activeBusinessId || state.businesses[0]?.id;
    if (publicMode) {
      const id = state.businesses[0]?.id || fallback;
      if (parts[0] === 'producto') return {view:'store', businessId:id, selectedId:parts.length >= 3 ? parts[1] === id ? parts[2] : 'invalid-product' : parts[1] || 'invalid-product'};
      return {view:'store', businessId:id, selectedId:null};
    }
    if (parts[0] === 'producto') return {view: 'store', businessId: parts.length >= 3 ? parts[1] : fallback, selectedId: parts.length >= 3 ? parts[2] : parts[1] || 'invalid'};
    return {view: ({administrar:'editor', productos:'catalog', negocio:'settings', catalogo:'store'})[parts[0]] || 'editor', businessId: parts[1] || fallback, selectedId: null};
  }
  async function applyRoute() {
    if (state.busy || state.photoBusy || state.catalogBusy) { rememberRoute(true); return; }
    const revision = ++routeRevision;
    const route = parseRoute();
    closeActiveDialog?.();
    state.switching = true; $('#app').inert = true; $('#app').setAttribute('aria-busy','true'); syncCatalogControls();
    try {
      if (!state.businesses.length) { state.businessId = null; state.routeError = false; state.view = publicMode ? 'store' : 'editor'; render(); return; }
      if (!state.businesses.some(b => b.id === route.businessId)) { state.routeError = true; state.view = 'store'; render(); return; }
      const changing = route.businessId !== state.businessId;
      if (changing && pendingDraftSave && !await saveDraft()) { rememberRoute(true); toast('Guarda tu borrador antes de cambiar de negocio.', true); return; }
      const data = await Promise.all([read('products', route.businessId), read('settings', route.businessId), changing && !publicMode ? read('draft', route.businessId) : Promise.resolve(null)]);
      if (revision !== routeRevision) return;
      if (!publicMode) await write([['active-business', route.businessId]]);
      if (revision !== routeRevision) return;
      state.products = data[0] || [];
      if (!brandingDirty.has(route.businessId)) state.settings = {...defaultSettings(), ...data[1]};
      if (changing) {
        state.businessId = route.businessId;
        state.settings = {...defaultSettings(), ...data[1]}; state.draft = publicMode ? blank() : {...blank(), ...data[2]};
        state.step = 1; draftRevision = savedRevision = 0;
        state.draftStatus = state.draft.name || state.draft.photos.length ? 'Retomaste tu borrador guardado' : '';
        if (!brandingDirty.has(route.businessId)) brandingDrafts.delete(route.businessId);
      }
      if (!publicMode) state.activeBusinessId = route.businessId;
      state.routeError = false; state.view = route.view; state.selectedId = route.selectedId; state.photoIndex = 0;
      state.query = ''; state.filter = 'all'; state.errors = {}; state.switching = false;
      rememberRoute(true); render(); focusHeading();
      if (state.view === 'store') refreshCatalog();
    } finally {
      if (revision === routeRevision) { state.switching = false; $('#app').inert = false; $('#app').setAttribute('aria-busy','false'); syncCatalogControls(); }
    }
  }
  function announceCatalogChange(businessId = state.businessId) {
    catalogChannel?.postMessage({type: 'catalog-updated', businessId});
  }
  function catalogContents(products, settings, businesses) {
    const identity = value => cloud.mediaIdentity?.(value) ?? value;
    return JSON.stringify([
      products.map(product => ({...product, photos: product.photos?.map(photo => ({...photo, data: identity(photo.data)}))})),
      {...settings, logo: identity(settings.logo), cover: identity(settings.cover)},
      businesses
    ]);
  }
  function refreshUnloadedImages(products, settings) {
    const fresh = new Map();
    const add = value => { if (value) fresh.set(cloud.mediaIdentity?.(value) ?? value, value); };
    add(settings.logo); add(settings.cover);
    products.forEach(product => product.photos?.forEach(photo => add(photo.data)));
    document.querySelectorAll('.storefront-shell img,.catalog-image img').forEach(image => {
      const source = image.getAttribute('src');
      const latest = fresh.get(cloud.mediaIdentity?.(source) ?? source);
      // Keep already displayed pixels; refresh lazy or failed requests without
      // replacing the page when only an image authorization URL has changed.
      if (latest && latest !== source && (!image.complete || image.naturalWidth === 0)) image.src = latest;
    });
  }
  async function refreshCatalog() {
    if (catalogRefreshInFlight || window.MostradorAuthLeaving || !cloud || !state.ready || !state.businessId || document.visibilityState !== 'visible' || state.busy || state.photoBusy || state.catalogBusy || state.switching || state.routeError) return;
    catalogRefreshInFlight = true;
    const revision = ++refreshRevision;
    const businessId = state.businessId;
    try {
      cloud.refresh();
      const [products, settings, businesses] = await Promise.all([read('products', businessId), read('settings', businessId), read('businesses')]);
      if (window.MostradorAuthLeaving || revision !== refreshRevision || state.businessId !== businessId) return;
      const nextProducts = products || [];
      const nextSettings = brandingDirty.has(businessId) ? state.settings : {...state.settings, ...settings};
      const nextBusinesses = businesses || state.businesses;
      const changed = catalogContents(state.products, state.settings, state.businesses) !== catalogContents(nextProducts, nextSettings, nextBusinesses);
      state.products = nextProducts;
      state.settings = nextSettings;
      state.businesses = nextBusinesses;
      if (!brandingDirty.has(businessId)) brandingDrafts.delete(businessId);
      if (state.view === 'store' || state.view === 'catalog') {
        if (changed) render();
        else refreshUnloadedImages(nextProducts, nextSettings);
      }
    } catch (error) { if (!window.MostradorAuthLeaving && state.view === 'store') toast(error.message || 'No pudimos actualizar el catálogo. Vuelve a intentarlo.', true); }
    finally { catalogRefreshInFlight = false; }
  }
  if (catalogChannel) catalogChannel.onmessage = event => { if (event.data?.type === 'catalog-updated') refreshCatalog(); };
  window.addEventListener('focus', refreshCatalog);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshCatalog(); });
  window.addEventListener('hashchange', () => { if (state.ready) applyRoute().catch(error => { state.switching = false; toast(error.message || 'No pudimos abrir este negocio. Vuelve a intentarlo.', true); }); });
  window.setInterval(() => { if (state.ready && state.view === 'store' && document.visibilityState === 'visible') refreshCatalog(); }, 30000);

  async function openDatabase() {
    if (!cloud) throw new Error('No pudimos conectar con tu cuenta. Recarga la página.');
    return cloud.init();
  }
  function read(key, businessId = state.businessId) {
    if (publicMode && !['products','settings','businesses','active-business'].includes(key)) return Promise.resolve(undefined);
    return cloud.read(key, businessId);
  }
  async function write(entries, businessId = state.businessId) {
    if (window.MostradorAuthLeaving) throw new Error('Tu sesión terminó. Inicia sesión de nuevo para continuar.');
    if (publicMode) throw new Error('Este catálogo sólo permite consultar publicaciones.');
    const saved = await cloud.write(entries, businessId);
    if (saved?.business) state.businesses = state.businesses.map(business => business.id === saved.business.id ? {...business, ...saved.business} : business);
    if (entries.some(([key]) => ['products','settings'].includes(key))) announceCatalogChange(businessId);
    return saved;
  }
  async function ensureBusinesses(bootstrap) {
    state.user = bootstrap.user || null;
    state.businesses = Array.isArray(bootstrap.businesses) ? bootstrap.businesses : [];
    state.activeBusinessId = bootstrap.activeBusinessId || state.businesses[0]?.id || null;
    if (publicMode && bootstrap.publicSnapshot) {
      state.businessId = bootstrap.publicSnapshot.business.id;
      state.settings = {...defaultSettings(), ...bootstrap.publicSnapshot.settings};
      state.products = bootstrap.publicSnapshot.products || [];
    }
  }
  function businessBar() {
    return `<div class="business-bar"><div class="business-picker"><label for="business-switcher">Negocio que estás administrando</label><select id="business-switcher" ${state.busy || state.photoBusy || state.catalogBusy || state.switching ? 'disabled' : ''}>${state.businesses.map(b => `<option value="${escape(b.id)}" ${b.id === state.businessId ? 'selected' : ''}>${escape(b.name)}</option>`).join('')}</select></div><button class="btn btn-secondary" type="button" data-action="add-business">${icon('plus')} Agregar negocio</button><p class="field-help">Cada negocio conserva su propia marca, productos y contacto.</p></div>`;
  }
  async function createBusiness(name) {
    if (publicMode) throw new Error('Inicia sesión para crear tu negocio.');
    const business = await cloud.createBusiness(name);
    state.businesses = [...state.businesses.filter(item => item.id !== business.id), business];
    state.activeBusinessId = business.id;
    announceCatalogChange(business.id);
    return business.id;
  }
  function showBusinessDialog() {
    const oldFocus = document.activeElement;
    $('#modal-root').innerHTML = `<div class="dialog-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="new-business-title"><h2 id="new-business-title">Agrega otro negocio</h2><p>Tendrá su propio catálogo, identidad y número de WhatsApp.</p><form id="create-business-form" novalidate><div class="field"><label for="new-business-name">Nombre del negocio</label><input id="new-business-name" name="newBusinessName" maxlength="100" autocomplete="organization" required></div><p class="error-text" id="new-business-error" role="alert"></p><div class="dialog-actions"><button type="button" class="btn btn-secondary" id="new-business-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Crear negocio</button></div></form></section></div>`;
    let creating = false;
    const close = () => { $('#modal-root').innerHTML = ''; document.removeEventListener('keydown', keys); if (closeActiveDialog === close) closeActiveDialog = null; oldFocus?.focus(); };
    closeActiveDialog = close;
    const keys = event => { if (event.key === 'Escape' && !creating) close(); if (event.key === 'Tab') { const first = $('#new-business-name'), last = $('#create-business-form button[type="submit"]'); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } } };
    document.addEventListener('keydown', keys);
    $('#new-business-cancel').onclick = close;
    $('#create-business-form').onsubmit = async event => {
      event.preventDefault(); event.stopPropagation(); if (creating) return;
      const name = $('#new-business-name').value.trim();
      if (!name) { $('#new-business-error').textContent = 'Escribe un nombre para este negocio.'; $('#new-business-name').focus(); return; }
      creating = true; state.busy = true; syncCatalogControls(); $('#create-business-form button[type="submit"]').disabled = true; $('#new-business-cancel').disabled = true;
      try { if (pendingDraftSave && !await saveDraft()) throw new Error('draft'); const id = await createBusiness(name); state.busy = false; close(); location.hash = businessHash('settings', id); toast('Negocio creado. Personaliza su página.'); }
      catch (error) { if (window.MostradorAuthLeaving) return; creating = false; state.busy = false; syncCatalogControls(); $('#new-business-error').textContent = storageMessage(error); $('#create-business-form button[type="submit"]').disabled = false; $('#new-business-cancel').disabled = false; }
    };
    $('#new-business-name').focus();
  }
  function brandingDraft() {
    if (!brandingDrafts.has(state.businessId)) brandingDrafts.set(state.businessId, clone(state.settings));
    return brandingDrafts.get(state.businessId);
  }
  function publicLinkModel() {
    const business = cloud.getBusiness(state.businessId);
    if (!business) return null;
    if (!slugDrafts.has(business.id)) slugDrafts.set(business.id,business.slug);
    return {prefix:(window.MostradorPublicOrigin || location.origin)+'/',slug:slugDrafts.get(business.id),busy:state.busy,...slugFeedback.get(business.id)};
  }
  function showSlugFeedback() {
    const feedback = slugFeedback.get(state.businessId) || {};
    const input = $('#business-public-slug');
    if ($('#business-slug-error')) $('#business-slug-error').textContent = feedback.error || '';
    if ($('#business-slug-status')) $('#business-slug-status').textContent = feedback.status || '';
    if (input) { if (feedback.error) input.setAttribute('aria-invalid','true'); else input.removeAttribute('aria-invalid'); }
  }
  function captureSlug(input) {
    slugDrafts.set(state.businessId,input.value); slugFeedback.delete(state.businessId); showSlugFeedback();
  }
  async function savePublicLink() {
    if (publicMode || state.busy || state.photoBusy || state.catalogBusy || state.switching) return;
    const input = $('#business-public-slug'); if (!input) return;
    const id = state.businessId, slug = input.value;
    slugDrafts.set(id,slug);
    const invalid = window.MostradorLinks.slugError(slug);
    if (invalid) { slugFeedback.set(id,{error:invalid}); showSlugFeedback(); input.focus(); return; }
    if (cloud.getBusiness(id)?.slug === slug) { slugFeedback.set(id,{status:'Este ya es tu enlace público.'}); showSlugFeedback(); return; }
    slugFeedback.set(id,{status:'Guardando enlace…'}); showSlugFeedback();
    state.busy = true; syncCatalogControls();
    try {
      const business = await cloud.setBusinessSlug(id,slug);
      if (window.MostradorAuthLeaving) return;
      state.businesses = state.businesses.map(item=>item.id===id?business:item);
      slugDrafts.set(id,business.slug); input.value=business.slug;
      slugFeedback.set(id,{status:'Enlace guardado: '+cloud.publicUrl(id)});
      const account = $('.cloud-account'); if (account) account.outerHTML = cloud.renderAccount(state.user);
      announceCatalogChange(id);
    } catch (error) { if (!window.MostradorAuthLeaving) slugFeedback.set(id,{error:storageMessage(error)}); }
    finally { state.busy = false; if (!window.MostradorAuthLeaving) {syncCatalogControls();showSlugFeedback();} }
  }
  function captureBranding(form) {
    const draft = brandingDraft();
    Object.assign(draft, window.MostradorBranding.captureDraft(form, draft));
    brandingDirty.add(state.businessId);
    const preview = $('#branding-preview'); if (preview && window.MostradorBranding) preview.innerHTML = window.MostradorBranding.renderPreview(draft);
  }
  function toast(message, error = false) {
    clearTimeout(toastTimer);
    const el = $('#toast');
    el.textContent = message;
    el.className = `toast show${error ? ' error' : ''}`;
    toastTimer = setTimeout(() => el.classList.remove('show'), 4200);
  }
  function storageMessage(error) { return error?.message || 'No pudimos guardar los cambios. Revisa tu conexión e inténtalo de nuevo. Tus datos siguen en el formulario.'; }
  function updateDraftStatus(text) { state.draftStatus = text; const el = $('#draft-status'); if (el) el.textContent = text; }
  function queueDraft() {
    if (publicMode || !state.businessId) return;
    draftRevision++;
    pendingDraftSave = {businessId: state.businessId, draft: state.draft, revision: draftRevision};
    updateDraftStatus('Guardando borrador…');
    clearTimeout(autosaveTimer);
    const pending = pendingDraftSave;
    autosaveTimer = setTimeout(() => saveDraft(pending), 450);
  }
  async function saveDraft(pending = pendingDraftSave) {
    if (publicMode) return true;
    if (!pending) return true;
    const snapshot = clone(pending.draft);
    try {
      await write([['draft', snapshot]], pending.businessId);
      if (pendingDraftSave === pending) pendingDraftSave = null;
      if (state.businessId === pending.businessId) { savedRevision = pending.revision; if (savedRevision === draftRevision) updateDraftStatus('Borrador guardado en tu cuenta'); }
      return true;
    } catch (error) { if (state.businessId === pending.businessId) updateDraftStatus(storageMessage(error)); return false; }
  }
  function field(name, label, placeholder = '', extra = '') {
    const error = state.errors[name];
    return `<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" value="${escape(state.draft[name])}" placeholder="${escape(placeholder)}" ${extra} ${error ? `class="field-invalid" aria-invalid="true" aria-describedby="${name}-error"` : ''}>${error ? `<p class="error-text" id="${name}-error">${error}</p>` : ''}</div>`;
  }
  function textarea(name, label, placeholder, max = 1200) {
    return `<div class="field"><label for="${name}">${label}</label><textarea id="${name}" name="${name}" rows="${name === 'description' ? 4 : 3}" maxlength="${max}" placeholder="${escape(placeholder)}">${escape(state.draft[name])}</textarea></div>`;
  }
  function syncCatalogControls() {
    document.querySelectorAll('.catalog-page button, .nav-btn, #business-switcher, #business-public-slug, [data-action="add-business"], [data-action="save-public-link"], #settings-form button[type="submit"]').forEach(button => { button.disabled = state.catalogBusy || state.busy || state.photoBusy || state.switching; });
    const productForm = $('#product-form'), settingsForm = $('#settings-form');
    if (productForm) productForm.inert = state.busy || state.switching;
    if (settingsForm) settingsForm.inert = state.busy || state.switching;
  }
  function render() {
    if (window.MostradorAuthLeaving) return;
    if (publicMode) state.view = 'store';
    const selected = state.products.find(product => product.id === state.selectedId && product.visible);
    document.title = state.view === 'store' ? `${selected ? selected.name + ' · ' : ''}${state.settings.name} · Catálogo` : 'Mostrador · Tu catálogo, a tu manera';
    document.body.classList.toggle('view-storefront', state.view === 'store');
    if (state.storageError && !state.businessId) { $('#app').innerHTML = `<main class="cloud-onboarding"><h1>No pudimos abrir ${publicMode ? 'este catálogo' : 'tu cuenta'}.</h1><p role="alert">${escape(state.storageError)}</p><button class="cloud-button cloud-primary" type="button" data-action="retry-load">Volver a intentar</button></main>`; $('#app').setAttribute('aria-busy','false'); return; }
    if (!publicMode && !state.businesses.length) { $('#app').innerHTML = `${state.user ? cloud.renderAccount(state.user) : ''}${cloud.renderNoBusinesses(state.user)}`; $('#app').setAttribute('aria-busy','false'); return; }
    if (state.routeError) { $('#app').innerHTML = `<div class="storefront-shell"><main class="sf-empty"><h1>Este negocio no está disponible.</h1><p>Revisa el enlace o vuelve a intentarlo.</p><a class="sf-button" href="${publicMode ? '/' : escape(businessHash('editor', state.activeBusinessId))}">${publicMode ? 'Ir al inicio' : 'Volver al formulario'}</a></main></div>`; $('#app').setAttribute('aria-busy','false'); return; }
    if (state.view === 'store' && window.MostradorStorefront) {
      $('#app').innerHTML = window.MostradorStorefront.render({products: state.products, settings: state.settings, selectedId: state.selectedId, photoIndex: state.photoIndex, formatPrice: priceLabel, formatAvailability: availability, contactHref: whatsappUrl, escape, icon, publicMode, publicUrl: cloud.publicUrl(state.businessId), storeHash: publicMode ? cloud.publicHref(state.businessId) + location.search + businessHash('store') : businessHash('store'), productHash, adminHash: publicMode ? '/panel' : businessHash('editor')});
      if (state.storageError) { const warning = document.createElement('p'); warning.className = 'notice'; warning.setAttribute('role','alert'); warning.textContent = state.storageError; $('#app').prepend(warning); }
      $('#app').setAttribute('aria-busy', 'false');
      return;
    }
    const nav = [['editor', 'plus', 'Agregar'], ['catalog', 'grid', 'Mi catálogo'], ['store', 'eye', 'Ver catálogo'], ['settings', 'settings', 'Mi negocio']];
    $('#app').innerHTML = `<div class="app-shell"><aside class="sidebar"><div class="brand"><span class="brand-icon">${icon('shop')}</span><span>mostrador<span style="color:#08755c">.</span></span></div><nav class="nav" aria-label="Navegación principal">${nav.map(([view, i, label]) => `<button class="nav-btn${state.view === view ? ' active' : ''}" data-nav="${view}" ${state.view === view ? 'aria-current="page"' : ''}>${icon(i)}<span>${label}</span></button>`).join('')}</nav>${cloud.renderAccount(state.user)}</aside><main class="workspace"><header class="topbar"><span class="breadcrumb">${escape(state.settings.name)} <span aria-hidden="true">/</span> ${state.view === 'editor' ? 'Nuevo contenido' : state.view === 'settings' ? 'Configuración' : 'Catálogo'}</span><span class="local-badge">Tu cuenta</span></header>${state.storageError ? `<div class="notice" role="alert">${escape(state.storageError)}</div>` : ''}<div id="view">${state.view === 'editor' ? editor() : state.view === 'settings' ? settingsView() : catalogView(state.view === 'store')}</div></main></div>`;
    $('#app').setAttribute('aria-busy', String(state.catalogBusy));
    const view = $('#view');
    if (view) view.insertAdjacentHTML('beforebegin', businessBar());
    document.querySelectorAll('a[href="#catalogo"]').forEach(link => link.setAttribute('href', businessHash('store')));
    const publicUrl = cloud.publicHref(state.businessId);
    document.querySelectorAll('[data-public-link]').forEach(link => { link.setAttribute('href', publicUrl); link.hidden = !publicUrl; });
    document.querySelectorAll('[data-public-url]').forEach(button => { button.setAttribute('data-public-url', publicUrl); button.hidden = !publicUrl; });
    syncCatalogControls();
  }
  function editor() {
    const p = state.draft;
    return `<div class="page-heading"><div><p class="eyebrow">HECHO PARA LO QUE HACES</p><h1>${p.id ? 'Dale un nuevo toque.' : state.products.length ? 'Suma algo a tu catálogo.' : 'Tu primer producto empieza aquí.'}</h1><p class="muted">Una foto, unos detalles y listo. Vamos paso a paso.</p></div></div><div class="editor-layout${state.step === 3 ? ' review-mode' : ''}"><section class="editor-card" aria-label="Formulario de producto"><ol class="stepper" aria-label="Pasos del formulario">${['Lo esencial', 'Los detalles', 'Revisar'].map((label, index) => `<li class="step${state.step === index + 1 ? ' active' : state.step > index + 1 ? ' done' : ''}" ${state.step === index + 1 ? 'aria-current="step"' : ''}><span class="step-number">${state.step > index + 1 ? icon('check') : index + 1}</span><span>${label}</span></li>`).join('')}</ol><form id="product-form" novalidate>${state.step === 1 ? firstStep() : state.step === 2 ? secondStep() : thirdStep()}<div class="editor-footer"><span class="footer-note" id="draft-status" aria-live="polite">${escape(state.draftStatus || 'Tu borrador se guarda mientras escribes')}</span><div class="footer-actions">${state.step > 1 ? '<button type="button" class="btn btn-secondary" data-action="previous">Atrás</button>' : '<button type="button" class="btn btn-ghost" data-action="discard">Limpiar</button>'}<button class="btn btn-primary" type="submit" ${state.busy || state.photoBusy ? 'disabled' : ''}>${state.busy ? 'Guardando…' : state.step === 3 ? p.id ? 'Guardar cambios' : 'Guardar en mi catálogo' : 'Continuar'}</button></div></div></form></section><aside class="preview-panel" aria-label="Vista previa del producto"><div class="preview-header"><span>${icon('eye')} Así lo verán tus clientes</span><span class="pill">Vista previa</span></div><div id="live-preview">${previewCard(p)}</div><p class="preview-footnote">Los detalles ayudan a que tus clientes encuentren justo lo que buscan.</p></aside></div>`;
  }
  function firstStep() {
    const p = state.draft;
    return `<div class="form-section"><div class="section-heading"><h2>Empecemos por lo esencial</h2><p class="muted">Cuéntanos qué quieres mostrar.</p></div><div class="field"><label>¿Qué vas a agregar?</label><div class="type-switch" role="group" aria-label="Tipo de publicación"><button type="button" class="seg-btn${p.kind === 'product' ? ' active' : ''}" data-kind="product" aria-pressed="${p.kind === 'product'}">${icon('bag')} Un producto</button><button type="button" class="seg-btn${p.kind === 'service' ? ' active' : ''}" data-kind="service" aria-pressed="${p.kind === 'service'}">${icon('shop')} Un servicio</button></div></div><div class="field"><label for="photo-input">Fotos <span class="required">*</span></label><div class="upload-zone"><span class="upload-icon">${icon('camera')}</span><strong class="upload-title">Dale una cara a lo que ofreces</strong><span class="muted">Elige fotos de tu galería o toma una con tu celular.</span><label for="photo-input" class="btn btn-secondary">${icon('plus')} Agregar fotos</label><input class="sr-only" id="photo-input" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-describedby="photo-help${state.errors.photos ? ' photos-error' : ''}" ${state.photoBusy ? 'disabled' : ''}><small id="photo-help" class="field-help">Recomendado: foto cuadrada (1:1), de 1200 × 1200 px. Deja espacio alrededor del producto para que se vea bien en el catálogo.<br>Hasta 6 fotos · JPG, PNG o WebP · Máximo 12 MB por archivo. Optimizamos el tamaño al subirlas.</small></div>${state.errors.photos ? `<p id="photos-error" class="error-text" role="alert">${state.errors.photos}</p>` : ''}${state.photoBusy ? '<p class="field-help" role="status">Preparando tus fotos…</p>' : ''}<div class="photo-grid">${p.photos.map((photo, i) => `<div class="photo-tile"><img src="${photo.data}" alt="${escape(photo.name)}"><button class="photo-remove" type="button" data-remove-photo="${i}" aria-label="Quitar foto ${i + 1}">${icon('close')}</button>${i === 0 ? '<span class="cover-label">Portada</span>' : `<button class="cover-label" type="button" data-cover-photo="${i}">Usar de portada</button>`}</div>`).join('')}</div></div>${field('name', `${p.kind === 'service' ? 'Nombre del servicio' : 'Nombre del producto'} <span class="required">*</span>`, p.kind === 'service' ? 'Ej. Sesión de fotografía de producto' : 'Ej. Taza de cerámica artesanal', 'maxlength="100" autocomplete="off"')}${textarea('description', 'Descripción <span class="field-help">(opcional)</span>', '¿Qué lo hace especial? Cuéntalo con tus palabras.')}</div>`;
  }
  function secondStep() {
    const p = state.draft;
    const types = [['fixed', 'Precio fijo', 'Una cantidad definida'], ['from', 'Desde', 'Un precio de entrada'], ['range', 'Rango', 'Mínimo y máximo'], ['quote', 'A cotizar', 'Cada pedido es distinto']];
    return `<div class="form-section"><div class="section-heading"><h2>Los detalles hacen la diferencia</h2><p class="muted">Agrega lo que tus clientes necesitan saber.</p></div><fieldset class="field" style="border:0;padding:0;margin-inline:0"><legend>¿Cómo quieres mostrar el precio?</legend><div class="price-options">${types.map(([value, label, help]) => `<label class="price-option${p.priceType === value ? ' selected' : ''}"><input type="radio" name="priceType" value="${value}" ${p.priceType === value ? 'checked' : ''}><span><strong>${label}</strong><small>${help}</small></span></label>`).join('')}</div></fieldset><div class="conditional-fields">${p.priceType === 'quote' ? '<div class="notice info">El cliente te contactará para conocer el precio según lo que necesita.</div>' : `<div class="field-row">${field('price', `${p.priceType === 'range' ? 'Precio mínimo' : p.priceType === 'from' ? 'Precio desde' : 'Precio'} (MXN) <span class="required">*</span>`, '0.00', 'type="number" min="0" max="999999999" step="0.01" inputmode="decimal"')}${p.priceType === 'range' ? field('priceMax', 'Precio máximo (MXN) <span class="required">*</span>', '0.00', 'type="number" min="0" max="999999999" step="0.01" inputmode="decimal"') : ''}</div>`}</div><div class="details-grid">${field('category', 'Categoría <span class="field-help">(opcional)</span>', 'Ej. Hogar, regalos, fotografía', 'maxlength="60"')}${field('measurements', `${p.kind === 'service' ? 'Duración o alcance' : 'Medidas'} <span class="field-help">(opcional)</span>`, p.kind === 'service' ? 'Ej. 1 hora · 10 fotografías' : 'Ej. 10 cm de alto · 350 ml', 'maxlength="150"')}${field('materials', `${p.kind === 'service' ? 'Qué incluye' : 'Materiales'} <span class="field-help">(opcional)</span>`, p.kind === 'service' ? 'Ej. Edición y entrega digital' : 'Ej. Cerámica esmaltada', 'maxlength="180"')}</div>${textarea('details', 'Otros detalles <span class="field-help">(opcional)</span>', 'Colores, personalización, tiempos de entrega…', 800)}<div class="field"><label for="availability">Disponibilidad</label><select id="availability" name="availability"><option value="available" ${p.availability === 'available' ? 'selected' : ''}>Disponible</option><option value="order" ${p.availability === 'order' ? 'selected' : ''}>Por encargo</option><option value="unavailable" ${p.availability === 'unavailable' ? 'selected' : ''}>${p.kind === 'service' ? 'Sin disponibilidad' : 'Agotado'}</option></select></div></div>`;
  }
  function thirdStep() {
    const p = state.draft;
    return `<div class="form-section"><div class="section-heading"><h2>Todo listo para revisar</h2><p class="muted">Comprueba tu ficha antes de guardarla.</p></div><div class="review-summary"><div class="review-line"><span>Publicación</span><strong>${p.kind === 'service' ? 'Servicio' : 'Producto'}</strong></div><div class="review-line"><span>Nombre</span><strong>${escape(p.name)}</strong></div><div class="review-line"><span>Precio</span><strong>${escape(priceLabel(p))}</strong></div><div class="review-line"><span>Fotos</span><strong>${p.photos.length} ${p.photos.length === 1 ? 'foto' : 'fotos'}</strong></div><div class="review-line"><span>Disponibilidad</span><strong>${availability(p)}</strong></div></div><label class="check-label"><input type="checkbox" name="visible" ${p.visible ? 'checked' : ''}><span><strong>Mostrar en mi catálogo</strong><small>Puedes ocultarlo o editarlo cuando quieras.</small></span></label><div class="notice info">${icon('info')}<span>Al guardar, tu publicación aparecerá en el catálogo público si está marcada como visible. Tus cambios se guardan en la cuenta de este negocio.</span></div>${!state.settings.whatsapp ? '<p class="field-help">Agrega tu número en “Mi negocio” para que tus clientes puedan abrir el chat de WhatsApp desde esta publicación.</p>' : ''}<button class="btn btn-ghost" type="button" data-action="edit-essential">${icon('edit')} Editar fotos y nombre</button></div>`;
  }
  function whatsappUrl(p) {
    const href = p.id ? cloud.publicUrl(state.businessId, p.id) : '';
    const text = `Hola, me interesa ${p.kind === 'service' ? 'este servicio' : 'este producto'} de ${state.settings.name}: ${p.name}.\n${p.priceType === 'quote' ? 'Quisiera una cotización.' : `Vi el precio ${priceLabel(p)} MXN y quisiera más información.`}${p.measurements ? `\n${p.kind === 'service' ? 'Duración o alcance' : 'Medidas'}: ${p.measurements}.` : ''}${href ? `\nVer producto: ${new URL(href, location.origin).href}` : ''}`;
    return `https://wa.me/${state.settings.whatsapp}?text=${encodeURIComponent(text)}`;
  }
  function previewCard(p, live = true) {
    const details = [[p.kind === 'service' ? 'Duración / alcance' : 'Medidas', p.measurements], [p.kind === 'service' ? 'Incluye' : 'Materiales', p.materials]];
    const canContact = Boolean(state.settings.whatsapp) && p.availability !== 'unavailable';
    return `<article class="preview-card"><div class="preview-image">${p.photos[0] ? `<img src="${p.photos[0].data}" alt="${escape(p.name || 'Foto de tu publicación')}">` : `<div class="image-placeholder">${icon('image')}<span>Aquí brillará tu foto</span></div>`}</div><div class="preview-content">${p.category ? `<span class="pill">${escape(p.category)}</span>` : '<span class="pill">Hecho con dedicación</span>'}<h2 class="product-title">${escape(p.name || 'Eso que haces tan bien')}</h2><p class="product-price">${escape(priceLabel(p))}<small>${p.priceType === 'quote' || p.price === '' ? '' : ' MXN'}</small></p><span class="status-badge${p.availability === 'unavailable' ? ' unavailable' : ''}">${availability(p)}</span>${p.description ? `<p class="product-description">${escape(p.description)}</p>` : '<p class="product-description muted">Tu descripción aparecerá aquí. Comparte los detalles que hacen especial lo que ofreces.</p>'}<div class="product-details">${details.filter(([, value]) => value).map(([label, value]) => `<div class="detail-item"><span>${label}</span><strong>${escape(value)}</strong></div>`).join('')}</div>${p.details ? `<p class="product-description">${escape(p.details)}</p>` : ''}${live ? `<button class="whatsapp-btn disabled" type="button" disabled>${icon('whatsapp')} ${p.priceType === 'quote' ? 'Cotizar por WhatsApp' : 'Me interesa'}</button>` : canContact ? `<a class="whatsapp-btn" href="${whatsappUrl(p)}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')} ${p.priceType === 'quote' ? 'Cotizar por WhatsApp' : 'Me interesa'}</a>` : `<button type="button" class="whatsapp-btn disabled" disabled>${icon('whatsapp')} ${p.availability === 'unavailable' ? 'Sin disponibilidad' : 'WhatsApp por configurar'}</button>`}</div></article>`;
  }
  function catalogView(store) {
    const products = state.products.filter(p => (!store || p.visible) && (state.filter === 'all' || p.kind === state.filter) && `${p.name} ${p.description} ${p.category}`.toLocaleLowerCase().includes(state.query.toLocaleLowerCase()));
    return `<div class="catalog-page"><div class="page-heading"><div><p class="eyebrow">${store ? 'UNA VITRINA PARA LO QUE HACES' : 'TODO EN SU LUGAR'}</p><h1>${store ? escape(state.settings.name) : 'Tu catálogo, a tu manera.'}</h1><p class="muted">${store ? 'Vista del catálogo que estás preparando.' : 'Cada cambio que guardes se refleja en la página de tu negocio.'}</p>${store ? '' : '<div class="heading-actions"><a class="btn btn-secondary" href="#catalogo">Ver página del negocio</a></div>'}</div>${store ? '' : `<button class="btn btn-primary" data-action="add-new">${icon('plus')} Agregar producto o servicio</button>`}</div>${store ? '<div class="notice info">Esta es la vista de tu catálogo. El contacto por WhatsApp usa el número que configuraste para este negocio.</div>' : ''}<div class="catalog-toolbar"><div class="type-switch" role="group" aria-label="Filtrar catálogo">${[['all','Todo'],['product','Productos'],['service','Servicios']].map(([value,label]) => `<button class="seg-btn${state.filter === value ? ' active' : ''}" data-filter="${value}" aria-pressed="${state.filter === value}">${label}</button>`).join('')}</div><label class="sr-only" for="catalog-search">Buscar en el catálogo</label><input id="catalog-search" type="search" placeholder="Buscar en tu catálogo" value="${escape(state.query)}"><span class="count-badge">${products.length}</span></div><div id="catalog-results">${products.length ? `<div class="catalog-grid">${products.map(p => store ? `<div>${previewCard(p, false)}${p.photos.length > 1 ? `<div class="photo-grid gallery">${p.photos.slice(1).map(photo => `<div class="photo-tile"><img src="${photo.data}" alt="${escape(p.name)}" loading="lazy"></div>`).join('')}</div>` : ''}</div>` : `<article class="catalog-card"><div class="catalog-image"><img src="${p.photos[0]?.data || ''}" alt="${escape(p.name)}" loading="lazy"><span class="status-badge">${p.visible ? 'Visible' : 'Oculto'}</span></div><div class="catalog-content"><span class="field-help">${p.kind === 'service' ? 'Servicio' : 'Producto'}${p.category ? ' · ' + escape(p.category) : ''}</span><h2>${escape(p.name)}</h2><p class="product-price">${escape(priceLabel(p))}</p><p class="field-help">${availability(p)}</p><div class="catalog-card-actions"><button class="btn btn-secondary" data-edit="${p.id}">${icon('edit')} Editar</button><button class="btn btn-ghost" data-toggle="${p.id}">${p.visible ? 'Ocultar' : 'Mostrar'}</button><button class="btn btn-ghost" data-delete="${p.id}" aria-label="Eliminar ${escape(p.name)}">${icon('trash')}</button></div></div></article>`).join('')}</div>` : `<div class="empty-state"><span class="empty-icon">${icon('shop')}</span><h2>${state.query || state.filter !== 'all' ? 'No encontramos coincidencias' : store ? 'Tu vitrina está por estrenarse' : 'Algo bueno está por empezar'}</h2><p class="muted">${state.query || state.filter !== 'all' ? 'Prueba otra búsqueda o cambia el filtro.' : store ? 'Guarda un producto y márcalo como visible para verlo aquí.' : 'Agrega tu primer producto o servicio. Nosotros te guiamos.'}</p><button class="btn btn-primary" data-action="add-new">${icon('plus')} Agregar al catálogo</button></div>`}</div></div>`;
  }
  function settingsView() {
    if (window.MostradorBranding) return window.MostradorBranding.render(brandingDraft(), {icon, escape, publicLink:publicLinkModel()});
    return '<div class="notice" role="alert">No pudimos abrir las opciones de tu negocio. Recarga la página.</div>';
  }
  function validate(step) {
    const p = state.draft, errors = {};
    if (step === 1 || step === 3) {
      if (!p.photos.length) errors.photos = 'Agrega al menos una foto para mostrar lo que ofreces.';
      if (!p.name.trim()) errors.name = 'Escribe el nombre del producto o servicio.';
    }
    if ((step === 2 || step === 3) && p.priceType !== 'quote') {
      const validPrice = value => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 999999999 && Math.abs(Number(value) * 100 - Math.round(Number(value) * 100)) < 0.0001;
      if (!validPrice(p.price)) errors.price = 'Escribe un precio válido, con hasta 2 decimales.';
      if (p.priceType === 'range' && !validPrice(p.priceMax)) errors.priceMax = 'Escribe un precio máximo válido.';
      else if (p.priceType === 'range' && !errors.price && Number(p.priceMax) < Number(p.price)) errors.priceMax = 'El máximo debe ser igual o mayor que el mínimo.';
    }
    state.errors = errors;
    return !Object.keys(errors).length;
  }
  function focusHeading() { requestAnimationFrame(() => { const el = $('.section-heading h2') || $('h1'); if (el) { el.setAttribute('tabindex', '-1'); el.focus({preventScroll: true}); } window.scrollTo({top: 0, behavior: 'instant'}); }); }
  async function submitProduct() {
    if (publicMode) return;
    if (state.busy || state.photoBusy || state.switching) return;
    if (!validate(state.step)) { render(); const invalid = $('[aria-invalid="true"]') || $('#photo-input'); invalid?.focus(); return; }
    if (state.step < 3) { state.step++; render(); focusHeading(); return; }
    state.busy = true;
    clearTimeout(autosaveTimer);
    render();
    const product = {...clone(state.draft), id: state.draft.id || crypto.randomUUID(), name: state.draft.name.trim(), updatedAt: new Date().toISOString()};
    if (product.priceType === 'quote') { product.price = ''; product.priceMax = ''; }
    else if (product.priceType !== 'range') product.priceMax = '';
    const products = state.products.some(p => p.id === product.id) ? state.products.map(p => p.id === product.id ? product : p) : [...state.products, product];
    try {
      await write([['products', products], ['draft', blank()]]);
      state.products = products; state.draft = blank(); state.step = 1; state.view = 'catalog'; state.draftStatus = ''; state.query = ''; state.filter = 'all';
      pendingDraftSave = null;
      savedRevision = draftRevision;
      rememberRoute();
      toast('Listo. Tu catálogo está actualizado.');
    } catch (error) { queueDraft(); toast(storageMessage(error), true); }
    finally { state.busy = false; render(); focusHeading(); }
  }
  async function preparePhoto(file) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error(`${file.name}: usa una imagen JPG, PNG o WebP.`);
    if (file.size > 12 * 1024 * 1024) throw new Error(`${file.name}: el máximo es 12 MB por foto.`);
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error(`No pudimos abrir ${file.name}. Prueba con otra imagen.`)); image.src = url; });
      const scale = Math.min(1, 1440 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas'); canvas.width = Math.round(img.naturalWidth * scale); canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d'); ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let data = canvas.toDataURL('image/jpeg', 0.82);
      for (const quality of [0.72, 0.6, 0.48]) { if ((data.length - data.indexOf(',') - 1) * 0.75 <= 2 * 1024 * 1024) break; data = canvas.toDataURL('image/jpeg', quality); }
      if ((data.length - data.indexOf(',') - 1) * 0.75 > 2 * 1024 * 1024) throw new Error(`${file.name}: no pudimos reducir la foto a 2 MB. Elige una imagen más pequeña.`);
      return {name: file.name, data};
    } finally { URL.revokeObjectURL(url); }
  }
  async function addPhotos(files) {
    const remaining = 6 - state.draft.photos.length;
    if (remaining <= 0) return toast('Ya tienes 6 fotos. Quita alguna para agregar otra.', true);
    state.photoBusy = true; render();
    const errors = [];
    if (files.length > remaining) errors.push('Solo se agregarán las fotos que caben en el límite de 6.');
    for (const file of files.slice(0, remaining)) {
      try { state.draft.photos.push(await preparePhoto(file)); } catch (error) { errors.push(error.message); }
    }
    state.photoBusy = false; delete state.errors.photos; queueDraft(); render();
    if (errors.length) toast(errors.join(' '), true);
  }
  function confirmDialog(title, body, actionLabel, action) {
    const previousFocus = document.activeElement;
    const businessId = state.businessId;
    $('#modal-root').innerHTML = `<div class="dialog-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title"><h2 id="dialog-title">${escape(title)}</h2><p>${escape(body)}</p><div class="dialog-actions"><button class="btn btn-secondary" id="dialog-cancel">Cancelar</button><button class="btn btn-primary" id="dialog-confirm">${escape(actionLabel)}</button></div></section></div>`;
    const close = () => { $('#modal-root').innerHTML = ''; document.removeEventListener('keydown', keyHandler); if (closeActiveDialog === close) closeActiveDialog = null; previousFocus?.focus(); };
    closeActiveDialog = close;
    const keyHandler = event => { if (event.key === 'Escape') close(); if (event.key === 'Tab') { const first = $('#dialog-cancel'), last = $('#dialog-confirm'); if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } } };
    $('#dialog-cancel').onclick = close;
    $('#dialog-confirm').onclick = async () => { close(); if (state.businessId === businessId && !state.switching) await action(); };
    document.addEventListener('keydown', keyHandler); $('#dialog-cancel').focus();
  }
  async function resetDraft() { clearTimeout(autosaveTimer); pendingDraftSave = null; state.draft = blank(); state.step = 1; state.errors = {}; state.draftStatus = ''; state.view = 'editor'; rememberRoute(); try { await write([['draft', blank()]]); savedRevision = draftRevision; } catch (error) { toast(storageMessage(error), true); } render(); focusHeading(); }
  async function saveSettings(form) {
    if (publicMode) return;
    if (state.busy || state.photoBusy || state.switching) return;
    const result = window.MostradorBranding.collect(form, brandingDraft());
    const error = $("#settings-error");
    if (result.error) { error.textContent = result.error; form.elements[result.field]?.focus(); return; }
    state.busy = true; syncCatalogControls();
    const button = $("button[type=submit]", form); button.disabled = true;
    let saved = false;
    try {
      await write([["settings", result.settings]]);
      state.settings = result.settings; brandingDrafts.delete(state.businessId); brandingDirty.delete(state.businessId);
      saved = true;
      toast("Datos del negocio guardados.");
    } catch (failure) { error.textContent = storageMessage(failure); }
    finally { state.busy = false; if (saved) render(); else { button.disabled = false; syncCatalogControls(); } }
  }
  async function createFirstBusiness(form) {
    if (publicMode || state.busy || window.MostradorAuthLeaving) return;
    const input = form.elements.namedItem('name');
    const name = String(input?.value || '').trim();
    const error = $('#first-business-error', form);
    if (!name) { error.textContent = 'Escribe el nombre de tu negocio.'; input?.focus(); return; }
    state.busy = true;
    const button = $('button[type="submit"]', form); button.disabled = true;
    input.disabled = true;
    try {
      const id = await createBusiness(name);
      if (window.MostradorAuthLeaving) return;
      state.busy = false;
      location.hash = businessHash('settings', id);
      toast('Tu negocio está listo. Personaliza su página.');
    } catch (failure) {
      if (!window.MostradorAuthLeaving) { error.textContent = storageMessage(failure); button.disabled = false; input.disabled = false; }
    } finally { state.busy = false; }
  }
  document.addEventListener('submit', event => {
    if (publicMode || window.MostradorAuthLeaving) return;
    if (event.target.id === 'create-first-business') { event.preventDefault(); createFirstBusiness(event.target); }
    if (event.target.id === 'product-form') { event.preventDefault(); submitProduct(); }
    if (event.target.id === 'settings-form') { event.preventDefault(); saveSettings(event.target); }
  });
  document.addEventListener('input', event => {
    if (publicMode || window.MostradorAuthLeaving) return;
    const el = event.target;
    if (state.switching || state.busy) return;
    if (el.id === 'business-public-slug') { captureSlug(el); return; }
    if (el.closest('#settings-form') && el.type !== 'file') { captureBranding(el.closest('form')); return; }
    if (el.id === 'catalog-search') { const position = el.selectionStart; state.query = el.value; $('#catalog-results').innerHTML = new DOMParser().parseFromString(catalogView(state.view === 'store'), 'text/html').querySelector('#catalog-results').innerHTML; $('.count-badge').textContent = state.products.filter(p => (state.view !== 'store' || p.visible) && (state.filter === 'all' || p.kind === state.filter) && `${p.name} ${p.description} ${p.category}`.toLocaleLowerCase().includes(state.query.toLocaleLowerCase())).length; syncCatalogControls(); el.setSelectionRange(position, position); return; }
    if (!el.closest('#product-form') || !el.name || ['priceType','visible'].includes(el.name) || el.type === 'file') return;
    state.draft[el.name] = el.value;
    if (state.errors[el.name]) { delete state.errors[el.name]; el.classList.remove('field-invalid'); el.removeAttribute('aria-invalid'); $(`#${el.name}-error`)?.remove(); }
    queueDraft(); const preview = $('#live-preview'); if (preview) preview.innerHTML = previewCard(state.draft);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.id === 'business-public-slug') { event.preventDefault(); void savePublicLink(); }
  });
  document.addEventListener('change', async event => {
    if (publicMode || window.MostradorAuthLeaving) return;
    const el = event.target;
    if (state.switching || state.busy) return;
    if (el.id === 'business-public-slug') { captureSlug(el); return; }
    if (el.id === 'business-switcher') {
      if (state.busy || state.photoBusy || state.catalogBusy || state.switching) { el.value = state.businessId; return; }
      location.hash = businessHash(state.view === 'store' ? 'settings' : state.view, el.value); return;
    }
    if (el.id === 'business-logo' || el.id === 'business-cover') {
      const file = el.files[0]; if (!file || state.photoBusy) return;
      captureBranding(el.closest('form'));
      const id = state.businessId, draft = brandingDraft();
      const isCover = el.id === 'business-cover';
      const status = isCover ? $('[data-cover-status]') : null;
      if (status) status.textContent = 'Preparando tu portada…';
      const feedback = isCover ? $('#business-cover-error') : $('#settings-error');
      if (feedback) feedback.textContent = '';
      state.photoBusy = true; syncCatalogControls();
      let success = false;
      try { draft[isCover ? 'cover' : 'logo'] = await window.MostradorBranding[isCover ? 'prepareCover' : 'prepareImage'](file); brandingDirty.add(id); success = true; }
      catch (error) { if (feedback) feedback.textContent = error.message; el.value = ''; }
      finally { state.photoBusy = false; if (status) status.textContent = ''; if (success && state.businessId === id) render(); else syncCatalogControls(); }
      return;
    }
    if (el.closest('#settings-form')) { captureBranding(el.closest('form')); return; }
    if (el.id === 'photo-input') { addPhotos(Array.from(el.files)); return; }
    if (el.name === 'priceType') { state.draft.priceType = el.value; state.errors = {}; queueDraft(); render(); $(`input[name="priceType"][value="${el.value}"]`)?.focus(); }
    if (el.name === 'visible') { state.draft.visible = el.checked; queueDraft(); }
  });
  document.addEventListener('click', async event => {
    const scrollLink = event.target.closest('[data-scroll-target]');
    if (scrollLink && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && event.button === 0) {
      const target = document.getElementById(scrollLink.dataset.scrollTarget);
      if (target) { event.preventDefault(); target.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'}); return; }
    }
    const el = event.target.closest('button');
    if (el?.dataset.action === 'retry-load') { location.reload(); return; }
    if (window.MostradorAuthLeaving) return;
    if (!el || el.disabled || state.busy || state.photoBusy || state.catalogBusy || state.switching) return;
    if (el.dataset.storePhoto !== undefined) { state.photoIndex = Number(el.dataset.storePhoto); render(); $(`[data-store-photo="${state.photoIndex}"]`)?.focus({preventScroll:true}); return; }
    if (publicMode) return;
    if (el.dataset.action === 'save-public-link') { await savePublicLink(); return; }
    if (el.dataset.action === 'add-business') { showBusinessDialog(); return; }
    if (el.dataset.action === 'remove-logo' || el.dataset.action === 'remove-cover') { brandingDraft()[el.dataset.action === 'remove-cover' ? 'cover' : 'logo'] = ''; brandingDirty.add(state.businessId); render(); return; }
    if (el.dataset.nav) { state.view = el.dataset.nav; state.selectedId = null; state.photoIndex = 0; state.errors = {}; state.query = ''; state.filter = 'all'; rememberRoute(); render(); focusHeading(); return; }
    if (el.dataset.kind) { state.draft.kind = el.dataset.kind; queueDraft(); render(); return; }
    if (el.dataset.filter) { state.filter = el.dataset.filter; render(); return; }
    if (el.dataset.removePhoto !== undefined) { state.draft.photos.splice(Number(el.dataset.removePhoto), 1); queueDraft(); render(); return; }
    if (el.dataset.coverPhoto !== undefined) { const [photo] = state.draft.photos.splice(Number(el.dataset.coverPhoto), 1); state.draft.photos.unshift(photo); queueDraft(); render(); return; }
    if (el.dataset.edit) { const product = state.products.find(p => p.id === el.dataset.edit); const startEdit = () => { state.draft = clone(product); state.step = 1; state.view = 'editor'; state.errors = {}; rememberRoute(); queueDraft(); render(); focusHeading(); }; if (state.draft.name || state.draft.photos.length) confirmDialog('¿Abrir otra publicación?', 'El borrador actual se reemplazará. Tus productos guardados se conservarán.', 'Abrir publicación', startEdit); else startEdit(); return; }
    if (el.dataset.toggle) {
      const products = state.products.map(p => p.id === el.dataset.toggle ? {...p, visible: !p.visible} : p);
      state.catalogBusy = true; render();
      try { await write([['products', products]]); state.products = products; toast('Visibilidad actualizada.'); }
      catch (error) { toast(storageMessage(error), true); }
      finally { state.catalogBusy = false; render(); }
      return;
    }
    if (el.dataset.delete) {
      const p = state.products.find(p => p.id === el.dataset.delete);
      confirmDialog('¿Eliminar esta publicación?', `Se eliminará “${p.name}” de tu catálogo.`, 'Eliminar', async () => {
        const products = state.products.filter(item => item.id !== p.id);
        state.catalogBusy = true; render();
        try {
          const entries = [['products', products]];
          if (state.draft.id === p.id) { clearTimeout(autosaveTimer); entries.push(['draft', blank()]); }
          await write(entries); state.products = products;
          if (state.draft.id === p.id) { pendingDraftSave = null; state.draft = blank(); state.step = 1; savedRevision = draftRevision; }
          toast('Publicación eliminada.');
        } catch (error) { if (state.draft.id === p.id) queueDraft(); toast(storageMessage(error), true); }
        finally { state.catalogBusy = false; render(); }
      });
      return;
    }
    const action = el.dataset.action;
    if (action === 'previous') { state.step--; state.errors = {}; render(); focusHeading(); }
    if (action === 'edit-essential') { state.step = 1; render(); focusHeading(); }
    if (action === 'discard') confirmDialog('¿Limpiar el borrador?', 'Se quitarán las fotos y los datos de este formulario. Tus publicaciones guardadas se conservarán.', 'Limpiar', resetDraft);
    if (action === 'add-new') { if (state.draft.name || state.draft.photos.length) { state.view = 'editor'; rememberRoute(); render(); focusHeading(); toast('Retomamos tu borrador. Puedes limpiarlo para empezar otro.'); } else await resetDraft(); }
  });
  window.addEventListener('beforeunload', event => { if (publicMode || window.MostradorAuthLeaving) return; if (state.photoBusy || state.busy || state.catalogBusy || state.switching || brandingDirty.size || pendingDraftSave || (draftRevision !== savedRevision && (state.draft.name || state.draft.photos.length))) { event.preventDefault(); event.returnValue = ''; } });
  async function init() {
    try {
      const bootstrap = await openDatabase();
      await ensureBusinesses(bootstrap);
      state.ready = true;
      await applyRoute();
    } catch (error) {
      state.storageError = error.message || 'No pudimos abrir tus datos. Revisa tu conexión y vuelve a intentarlo.';
      state.ready = true; state.switching = false; render();
    } finally {
      const detail = {mode: publicMode ? 'public' : 'admin', businessId: state.businessId, error: state.storageError || null};
      resolveAppReady(detail);
      window.dispatchEvent(new CustomEvent('mostrador:ready', {detail}));
    }
  }
  init();
})();

