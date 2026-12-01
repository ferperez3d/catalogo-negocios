/* Public-facing catalog view. Rendering only; routing and data belong to app.js. */
(function () {
  'use strict';

  function safeColor(value, fallback) {
    const color = String(value || '').trim();
    if (!/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)) return fallback;
    return (color.length === 4 ? '#' + [...color.slice(1)].map(part => part + part).join('') : color).toLowerCase();
  }

  function luminance(color) {
    const channels = color.slice(1).match(/../g).map(channel => {
      const value = parseInt(channel, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  }

  function foreground(color) {
    const value = luminance(color);
    return (value + 0.05) / 0.05 > 1.05 / (value + 0.05) ? '#000000' : '#ffffff';
  }

  function textColor(color) {
    let channels = color.slice(1).match(/../g).map(channel => parseInt(channel, 16));
    let candidate = color;
    while (1.05 / (luminance(candidate) + 0.05) < 4.7) {
      channels = channels.map(channel => Math.floor(channel * 0.88));
      candidate = '#' + channels.map(channel => channel.toString(16).padStart(2, '0')).join('');
    }
    return candidate;
  }

  function safeImage(value) {
    if (window.MostradorSafeMedia) return window.MostradorSafeMedia(value);
    const data = String(value || '');
    return /^data:image\/(?:png|webp|jpeg);base64,[a-z\d+/]+={0,2}$/i.test(data) ? data : '';
  }

  function safeUrl(value, allowedDomains) {
    try {
      const url = new URL(String(value || '').trim());
      if (url.username || url.password || !['https:', 'http:'].includes(url.protocol)) return '';
      if (allowedDomains && (url.protocol !== 'https:' || !allowedDomains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain)))) return '';
      return url.href;
    } catch (_) { return ''; }
  }

  function render(context) {
    const {
      products = [], settings = {}, selectedId, photoIndex = 0,
      formatPrice, formatAvailability, contactHref, escape, icon
    } = context;
    const esc = value => escape(String(value ?? ''));
    const visible = products.filter(product => product && product.visible === true);
    const businessName = String(settings.name || '').trim() || 'Nuestro catálogo';
    const initial = [...businessName][0]?.toLocaleUpperCase('es') || 'M';
    const photosOf = product => Array.isArray(product.photos) ? product.photos.filter(photo => photo && safeImage(photo.data)) : [];
    const hash = (value, fallback) => typeof value === 'string' && (value.startsWith('#') || /^\/c\/[a-z0-9-]+(?:#.*)?$/.test(value) || value === '/panel') ? value : fallback;
    const storeHash = hash(context.storeHash, '#catalogo');
    const adminHash = hash(context.adminHash, '#administrar');
    const productHref = product => hash(typeof context.productHash === 'function' ? context.productHash(product.id) : '', `#producto/${encodeURIComponent(String(product.id))}`);
    const primary = safeColor(settings.primaryColor, '#08755c');
    const accent = safeColor(settings.accentColor, '#f0f5f1');
    const link = textColor(primary);
    const brandingStyle = `--sf-green:${primary};--sf-green-dark:${link};--sf-link:${link};--sf-soft:${accent};--sf-on-primary:${foreground(primary)};--sf-on-soft:${foreground(accent)}`;
    const logoImage = safeImage(settings.logo);
    const logo = footer => logoImage ? `<img class="sf-logo-image${footer ? ' sf-footer-logo' : ''}" src="${esc(logoImage)}" alt="${esc(`Logo de ${businessName}`)}">` : `<span class="sf-logomark" aria-hidden="true">${esc(initial)}<span>.</span></span>`;
    const price = product => `<p class="sf-price">${esc(formatPrice(product))}${product.priceType === 'quote' ? '' : '<small>MXN</small>'}</p>`;
    const availability = product => `<span class="sf-availability${product.availability === 'unavailable' ? ' sf-unavailable' : ''}">${esc(formatAvailability(product))}</span>`;
    const imagePlaceholder = () => `<div class="sf-image-placeholder">${icon('image')}<span>Foto por agregar</span></div>`;

    function card(product) {
      const photo = photosOf(product)[0];
      return `<article class="storefront-card sf-product">
        <a class="sf-artwork" href="${esc(productHref(product))}" aria-label="${esc(`Ver detalles de ${product.name}`)}">${photo ? `<img src="${esc(photo.data)}" alt="${esc(product.name)}" loading="lazy">` : imagePlaceholder()}</a>
        <div class="sf-product-info">${product.category ? `<p class="sf-category">${esc(product.category)}</p>` : ''}
          <h3>${esc(product.name)}</h3>${price(product)}
          ${product.description ? `<p class="sf-product-description">${esc(product.description)}</p>` : ''}
          ${product.availability !== 'available' ? availability(product) : ''}
          <a class="sf-button" href="${esc(productHref(product))}" aria-label="${esc(`Ver detalles de ${product.name}`)}">Ver detalles</a>
        </div>
      </article>`;
    }

    function catalog() {
      if (!visible.length) {
        return `<main class="sf-empty"><span class="sf-empty-icon" aria-hidden="true">${icon('shop')}</span><p class="sf-eyebrow">NUESTRO CATÁLOGO</p><h1>Algo bueno está por llegar.</h1><p>Todavía no hay productos o servicios publicados. Vuelve pronto para conocer lo que ofrecemos.</p></main>`;
      }
      const firstPhoto = photosOf(visible[0])[0];
      const cover = safeImage(settings.cover) || firstPhoto?.data;
      return `<section class="sf-hero${cover ? '' : ' sf-hero-text-only'}" aria-labelledby="sf-hero-heading"><div class="sf-hero-copy"><p class="sf-eyebrow">BIENVENIDO A NUESTRO CATÁLOGO</p><h1 id="sf-hero-heading">${esc(String(settings.tagline || '').trim() || 'Encuentra algo para ti.')}</h1><p>${esc(String(settings.description || '').trim() || 'Conoce nuestros productos y servicios. Explora los detalles y conversemos sobre lo que necesitas.')}</p></div>${cover ? `<div class="sf-hero-art"><img src="${esc(cover)}" alt="${esc(safeImage(settings.cover) ? businessName : visible[0].name)}" fetchpriority="high"></div>` : ''}</section>
        <main class="sf-main"><div class="sf-section-heading"><h2>${esc(String(settings.catalogTitle || '').trim() || 'Descubre lo que ofrecemos')}</h2><span>${visible.length} ${visible.length === 1 ? 'opción para ti' : 'opciones para ti'}</span></div><div class="sf-products">${visible.map(card).join('')}</div></main>`;
    }

    function detail(product) {
      const photos = photosOf(product);
      const index = Math.max(0, Math.min(photos.length - 1, Number.isInteger(Number(photoIndex)) ? Number(photoIndex) : 0));
      const mainPhoto = photos[index];
      const isService = product.kind === 'service';
      const specs = [
        [isService ? 'Duración o alcance' : 'Medidas', product.measurements],
        [isService ? 'Qué incluye' : 'Materiales', product.materials]
      ].filter(([, value]) => String(value ?? '').trim());
      const phoneReady = Boolean(String(settings.whatsapp || '').trim());
      const isAvailable = product.availability !== 'unavailable';
      const canContact = phoneReady && isAvailable;
      const contactLabel = product.priceType === 'quote' ? 'Cotizar por WhatsApp' : 'Me interesa por WhatsApp';
      const pendingLabel = !isAvailable ? isService ? 'Sin disponibilidad' : 'Agotado por ahora' : 'Contacto pendiente';
      const help = canContact
        ? 'Se abrirá WhatsApp con tu consulta lista para revisar y enviar.'
        : !isAvailable
          ? isService ? 'Este servicio no tiene disponibilidad en este momento.' : 'Este producto está agotado en este momento.'
          : 'El negocio todavía está preparando su contacto por WhatsApp.';
      return `<main class="storefront-detail sf-detail"><a class="sf-back" href="${esc(storeHash)}">Volver al catálogo</a><div class="sf-detail-grid">
        <section class="sf-gallery" aria-label="${esc(`Fotos de ${product.name}`)}"><div class="sf-detail-art">${mainPhoto ? `<img class="storefront-main-photo" src="${esc(mainPhoto.data)}" alt="${esc(`${product.name} · Foto ${index + 1}`)}">` : imagePlaceholder()}</div>${photos.length > 1 ? `<div class="sf-thumbnails" role="group" aria-label="Elegir foto">${photos.map((photo, i) => `<button class="sf-thumbnail${i === index ? ' sf-selected' : ''}" type="button" data-store-photo="${i}" aria-pressed="${i === index}" aria-label="${esc(`Ver foto ${i + 1} de ${product.name}`)}"><img src="${esc(photo.data)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}</section>
        <section class="sf-detail-content" aria-labelledby="sf-product-title">${product.category ? `<p class="sf-eyebrow">${esc(product.category)}</p>` : ''}<h1 id="sf-product-title">${esc(product.name)}</h1>${price(product)}${availability(product)}
          ${product.description ? `<p class="sf-detail-description">${esc(product.description)}</p>` : ''}
          ${specs.length ? `<dl class="sf-specs">${specs.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>` : ''}
          ${product.details ? `<section class="sf-extra-details"><h2>Más detalles</h2><p>${esc(product.details)}</p></section>` : ''}
          ${canContact ? `<a class="storefront-contact sf-button sf-button-primary" href="${esc(contactHref(product))}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')}${contactLabel}</a>` : `<button class="storefront-contact sf-button sf-button-primary" type="button" disabled>${icon('whatsapp')}${pendingLabel}</button>`}<p class="sf-contact-help">${help}</p>
        </section>
      </div></main>`;
    }

    function unavailable() {
      return `<main class="storefront-unavailable sf-empty"><span class="sf-empty-icon" aria-hidden="true">${icon('shop')}</span><h1>Esta publicación no está disponible.</h1><p>Puedes volver al catálogo para conocer los productos y servicios disponibles.</p><a class="sf-button sf-button-primary" href="${esc(storeHash)}">Ver catálogo</a></main>`;
    }

    function businessSections() {
      const about = String(settings.about || '').trim();
      const address = String(settings.address || '').trim();
      const hours = String(settings.hours || '').trim();
      const emailValue = String(settings.email || '').trim();
      const email = emailValue.length <= 254 && /^[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)+$/i.test(emailValue) ? emailValue : '';
      const website = safeUrl(settings.website);
      const socials = [
        ['instagram', 'Instagram', ['instagram.com']],
        ['facebook', 'Facebook', ['facebook.com', 'fb.com', 'fb.me']],
        ['tiktok', 'TikTok', ['tiktok.com']],
        ['youtube', 'YouTube', ['youtube.com', 'youtu.be']]
      ].map(([key, label, domains]) => ({ key, label, href: safeUrl(settings.socials?.[key], domains) })).filter(social => social.href);
      const aboutSection = about ? `<section class="sf-about sf-business-section" aria-labelledby="sf-about-heading"><h2 id="sf-about-heading">Sobre nosotros</h2><p>${esc(about)}</p></section>` : '';
      const contactSection = address || hours || email || website ? `<section class="sf-business-info sf-business-section" aria-labelledby="sf-info-heading"><h2 id="sf-info-heading">Encuéntranos</h2><div class="sf-info-grid">${address ? `<div class="sf-info-block sf-address"><h3>Dirección</h3><p>${esc(address)}</p></div>` : ''}${hours ? `<div class="sf-info-block sf-hours"><h3>Horario de atención</h3><p>${esc(hours)}</p></div>` : ''}${email ? `<div class="sf-info-block"><h3>Correo electrónico</h3><a class="sf-email" href="mailto:${esc(encodeURIComponent(email))}">${esc(email)}</a></div>` : ''}${website ? `<div class="sf-info-block"><h3>Sitio web</h3><a class="sf-website" href="${esc(website)}" target="_blank" rel="noopener noreferrer">${esc(website.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></div>` : ''}</div></section>` : '';
      const socialSection = socials.length ? `<section class="sf-socials sf-business-section" aria-labelledby="sf-social-heading"><h2 id="sf-social-heading">Síguenos</h2><div class="sf-social-links">${socials.map(social => `<a class="sf-social-link" data-social="${social.key}" href="${esc(social.href)}" target="_blank" rel="noopener noreferrer">${social.label}</a>`).join('')}</div></section>` : '';
      return aboutSection || contactSection || socialSection ? `<div class="sf-business-sections">${aboutSection}${contactSection}${socialSection}</div>` : '';
    }

    const selected = selectedId !== null && selectedId !== undefined && selectedId !== '';
    const product = selected ? visible.find(item => String(item.id) === String(selectedId)) : null;
    return `<div class="storefront-shell" lang="es" style="${brandingStyle}">${context.publicMode ? '' : `<div class="sf-local-toolbar"><span>${icon('eye')}Vista previa de tu catálogo</span><a href="${esc(adminHash)}">Volver al formulario</a></div>`}<div class="sf-page"><header class="sf-header"><a class="sf-identity" href="${esc(storeHash)}" aria-label="${esc(`Catálogo de ${businessName}`)}">${logo(false)}<span class="sf-brand">${esc(businessName)}<small>CATÁLOGO</small></span></a><p class="sf-header-note">Conoce lo que hacemos.</p></header>${selected ? product ? detail(product) : unavailable() : catalog()}${businessSections()}<footer class="sf-footer"><a class="sf-footer-identity" href="${esc(storeHash)}">${logo(true)}<span class="sf-footer-name">${esc(businessName)}</span></a><span>Productos, servicios y atención de persona a persona.</span><small>Hecho con Mostrador</small></footer></div></div>`;
  }

  window.MostradorStorefront = { render };
})();

