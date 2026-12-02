/* Public catalog rendering. Routing, media authorization and persistence belong to app.js. */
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
      const raw = String(value || '').trim();
      if (/[\u0000-\u001f\u007f\\]/.test(raw)) return '';
      const url = new URL(raw);
      if (url.username || url.password || !['https:', 'http:'].includes(url.protocol)) return '';
      if (allowedDomains && (url.protocol !== 'https:' || !allowedDomains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain)))) return '';
      return url.href;
    } catch (_) { return ''; }
  }

  function mark(name) {
    const paths = {
      back: '<path d="m14 6-6 6 6 6M8 12h13"/>',
      arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
      pin: '<path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
      link: '<path d="M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/>',
      plus: '<path d="M12 5v14M5 12h14"/>'
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name] || paths.arrow}</svg>`;
  }

  function socialIcon(name) {
    const paths = {
      instagram: '<rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.5" cy="6.5" r="1.1"/>',
      facebook: '<path d="M14.2 22v-9.1h3.1l.5-3.5h-3.6V7.2c0-1 .3-1.7 1.8-1.7h1.9V2.4c-.3 0-1.5-.2-2.8-.2-2.8 0-4.7 1.7-4.7 4.8v2.4H7.3v3.5h3.1V22z"/>',
      tiktok: '<path d="M16.5 2c.2 2.5 1.6 4 4.1 4.2v3.5a9 9 0 0 1-4.1-1.2v7.2a6.2 6.2 0 1 1-5.4-6.1v3.6a2.7 2.7 0 1 0 1.8 2.5V2z"/>',
      youtube: '<path d="M22 7.2a3 3 0 0 0-2.1-2.1C18 4.6 12 4.6 12 4.6s-6 0-7.9.5A3 3 0 0 0 2 7.2a32 32 0 0 0 0 9.6 3 3 0 0 0 2.1 2.1c1.9.5 7.9.5 7.9.5s6 0 7.9-.5a3 3 0 0 0 2.1-2.1 32 32 0 0 0 0-9.6Z"/><path d="m10 15.5 6-3.5-6-3.5z" fill="var(--sf-social-cutout, #fff)"/>'
    };
    return `<svg class="sf-social-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${paths[name] || ''}</svg>`;
  }

  function render(context) {
    const {
      products = [], settings = {}, selectedId, photoIndex = 0,
      formatPrice, formatAvailability, contactHref, escape, icon
    } = context;
    const esc = value => escape(String(value ?? ''));
    const copy = (key, fallback = '', limit = 80) => {
      const value = settings[key];
      const text = value == null ? fallback : String(value).trim().slice(0, limit);
      return ['aboutTitle', 'contactTitle', 'socialTitle'].includes(key) ? text || fallback : text;
    };
    const headerNote = copy('headerNote', 'Bienvenido a nuestro catálogo.');
    const heroEyebrow = copy('heroEyebrow', 'Nuestro catálogo');
    const footerNote = copy('footerNote', 'Gracias por visitarnos.', 160);
    const visible = products.filter(product => product && product.visible === true);
    const businessName = String(settings.name || '').trim() || 'Nuestro catálogo';
    const initial = [...businessName][0]?.toLocaleUpperCase('es') || 'M';
    const photosOf = product => Array.isArray(product.photos) ? product.photos.filter(photo => photo && safeImage(photo.data)) : [];
    const hash = (value, fallback) => typeof value === 'string' && (value.startsWith('#') || /^\/c\/[a-z0-9-]+(?:#.*)?$/.test(value) || value === '/panel') ? value : fallback;
    const storeHash = hash(context.storeHash, '#catalogo');
    const adminHash = hash(context.adminHash, '#administrar');
    const productHref = product => hash(typeof context.productHash === 'function' ? context.productHash(product.id) : '', `#producto/${encodeURIComponent(String(product.id))}`);
    const primary = safeColor(settings.primaryColor, '#3d5b50');
    const accent = safeColor(settings.accentColor, '#f3ede4');
    const link = textColor(primary);
    const brandingStyle = `--sf-green:${primary};--sf-green-dark:${link};--sf-link:${link};--sf-soft:${accent};--sf-on-primary:${foreground(primary)};--sf-on-soft:${foreground(accent)}`;
    const logoImage = safeImage(settings.logo);
    const logo = footer => logoImage ? `<img class="sf-logo-image${footer ? ' sf-footer-logo' : ''}" src="${esc(logoImage)}" alt="${esc(`Logo de ${businessName}`)}">` : `<span class="sf-logomark" aria-hidden="true">${esc(initial)}<span>.</span></span>`;
    const price = product => `<p class="sf-price">${esc(formatPrice(product))}${product.priceType === 'quote' ? '' : '<small>MXN</small>'}</p>`;
    const availability = product => `<span class="sf-availability${product.availability === 'unavailable' ? ' sf-unavailable' : ''}">${esc(formatAvailability(product))}</span>`;
    const imagePlaceholder = () => `<div class="sf-image-placeholder">${icon('image')}<span>Foto por agregar</span></div>`;
    const selected = selectedId !== null && selectedId !== undefined && selectedId !== '';
    const product = selected ? visible.find(item => String(item.id) === String(selectedId)) : null;
    const about = String(settings.about || '').trim();
    const address = String(settings.address || '').trim();
    const hours = String(settings.hours || '').trim();
    const emailValue = String(settings.email || '').trim();
    const email = emailValue.length <= 254 && /^[a-z\d.!#$%&'*+/=?^_`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)+$/i.test(emailValue) ? emailValue : '';
    const website = safeUrl(settings.website);
    const phone = String(settings.whatsapp || '').trim();
    const phoneReady = /^\d{8,15}$/.test(phone);
    const socials = [
      ['instagram', 'Instagram', ['instagram.com']],
      ['facebook', 'Facebook', ['facebook.com', 'fb.com', 'fb.me']],
      ['tiktok', 'TikTok', ['tiktok.com']],
      ['youtube', 'YouTube', ['youtube.com', 'youtu.be']]
    ].map(([key, label, domains]) => ({ key, label, href: safeUrl(settings.socials?.[key], domains) })).filter(social => social.href);

    function weeklySchedule() {
      const weekly = settings.weeklyHours;
      if (!weekly || weekly.version !== 1 || !Array.isArray(weekly.days) || weekly.days.length !== 7) return '';
      const days = new Map();
      for (const day of weekly.days) {
        if (!day || !Number.isInteger(day.day) || day.day < 0 || day.day > 6 || days.has(day.day) || typeof day.open !== 'boolean') return '';
        if (day.open && (!/^([01]\d|2[0-3]):[0-5]\d$/.test(day.start || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(day.end || '') || day.start === day.end)) return '';
        days.set(day.day, day);
      }
      const names = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
      return `<table class="sf-weekly-hours"><caption class="sf-sr-only">Horario semanal de atención</caption><tbody>${[1, 2, 3, 4, 5, 6, 0].map(number => {
        const day = days.get(number);
        return `<tr${day.open ? '' : ' class="sf-day-closed"'}><th scope="row">${names[number]}</th><td>${day.open ? `<time>${esc(day.start)}</time><span aria-hidden="true"> – </span><span class="sf-sr-only"> a </span><time>${esc(day.end)}</time>${day.end < day.start ? '<small>día siguiente</small>' : ''}` : 'Cerrado'}</td></tr>`;
      }).join('')}</tbody></table>${String(weekly.note || '').trim() ? `<p class="sf-schedule-note">${esc(String(weekly.note).trim().slice(0, 120))}</p>` : ''}`;
    }

    const schedule = weeklySchedule();
    const hasContact = Boolean(address || schedule || hours || email || website || phoneReady);
    const backLink = className => `<a class="sf-back ${className || ''}" href="${esc(storeHash)}">${mark('back')}<span>Volver al catálogo</span></a>`;
    const jumpLink = (id, label, className = '') => `<a class="${className}" href="#${id}" data-scroll-target="${id}">${label}</a>`;

    function card(item, featured = false) {
      const photo = photosOf(item)[0];
      return `<article class="storefront-card sf-product${featured ? ' sf-product-featured' : ''}">
        <a class="sf-artwork" href="${esc(productHref(item))}" aria-label="${esc(`Ver detalles de ${item.name}`)}">${photo ? `<img src="${esc(photo.data)}" alt="${esc(item.name)}" loading="lazy">` : imagePlaceholder()}</a>
        <div class="sf-product-info">${featured ? '<span class="sf-feature-label">Una primera mirada</span>' : ''}${item.category ? `<p class="sf-category">${esc(item.category)}</p>` : ''}
          <h3><a href="${esc(productHref(item))}">${esc(item.name)}</a></h3>${price(item)}
          ${item.description ? `<p class="sf-product-description">${esc(item.description)}</p>` : ''}
          ${item.availability !== 'available' ? availability(item) : ''}
          <a class="sf-button${featured ? ' sf-button-primary' : ''}" href="${esc(productHref(item))}" aria-label="${esc(`Ver detalles de ${item.name}`)}"><span>Ver detalles</span>${mark('arrow')}</a>
        </div>
      </article>`;
    }

    function catalog() {
      if (!visible.length) return `<main class="sf-empty"><span class="sf-empty-icon" aria-hidden="true">${icon('shop')}</span>${heroEyebrow ? `<p class="sf-eyebrow">${esc(heroEyebrow)}</p>` : ''}<h1>Algo bueno está por llegar.</h1><p>Todavía no hay productos o servicios publicados. Vuelve pronto.</p></main>`;
      const firstPhoto = photosOf(visible[0])[0];
      const cover = safeImage(settings.cover) || firstPhoto?.data;
      const description = String(settings.description || '').trim();
      const categories = new Map();
      visible.slice(1).forEach(item => {
        const category = String(item.category || '').trim() || 'Más para descubrir';
        if (!categories.has(category)) categories.set(category, []);
        categories.get(category).push(item);
      });
      const collections = [...categories].map(([name, items], index) => ({ name, items, id: `sf-category-${index}` }));
      return `<section class="sf-hero${cover ? '' : ' sf-hero-text-only'}" aria-labelledby="sf-hero-heading"><div class="sf-hero-copy">${heroEyebrow ? `<p class="sf-eyebrow">${esc(heroEyebrow)}</p>` : ''}<h1 id="sf-hero-heading">${esc(String(settings.tagline || '').trim() || businessName)}</h1>${description ? `<p class="sf-hero-description">${esc(description)}</p>` : ''}<div class="sf-hero-actions">${jumpLink('sf-catalog', `Explorar el catálogo ${mark('arrow')}`, 'sf-button sf-button-primary')}${about ? jumpLink('sf-about', esc(copy('aboutTitle', 'Nuestra historia')), 'sf-text-link') : ''}</div></div>${cover ? `<figure class="sf-hero-art"><img src="${esc(cover)}" alt="${esc(safeImage(settings.cover) ? businessName : visible[0].name)}" fetchpriority="high"><figcaption>${esc(businessName)}<span aria-hidden="true"> / </span>Catálogo</figcaption></figure>` : ''}</section>
        <main class="sf-main" id="sf-catalog"><div class="sf-section-heading"><div><p class="sf-eyebrow">Para descubrir</p><h2>${esc(String(settings.catalogTitle || '').trim() || 'En nuestro catálogo')}</h2></div><span class="sf-catalog-count">${visible.length} ${visible.length === 1 ? 'opción' : 'opciones'}</span></div>
          ${collections.length > 1 ? `<nav class="sf-category-nav" aria-label="Categorías del catálogo">${jumpLink('sf-first-look', 'Primera mirada')}${collections.map(group => jumpLink(group.id, esc(group.name))).join('')}</nav>` : ''}
          <section class="sf-first-look" id="sf-first-look" aria-label="Primera mirada al catálogo">${card(visible[0], true)}</section>
          ${collections.map(group => `<section class="sf-collection" id="${group.id}" aria-labelledby="${group.id}-heading"><div class="sf-collection-heading"><h2 id="${group.id}-heading">${esc(group.name)}</h2><span>${group.items.length} ${group.items.length === 1 ? 'opción' : 'opciones'}</span></div><div class="sf-products${group.items.length === 1 ? ' sf-products-single' : group.items.length === 2 ? ' sf-products-pair' : ''}">${group.items.map(item => card(item)).join('')}</div></section>`).join('')}
        </main>`;
    }

    function detail(item) {
      const photos = photosOf(item);
      const index = Math.max(0, Math.min(photos.length - 1, Number.isInteger(Number(photoIndex)) ? Number(photoIndex) : 0));
      const mainPhoto = photos[index];
      const isService = item.kind === 'service';
      const specs = [[isService ? 'Duración o alcance' : 'Medidas', item.measurements], [isService ? 'Qué incluye' : 'Materiales', item.materials]].filter(([, value]) => String(value ?? '').trim());
      const isAvailable = item.availability !== 'unavailable';
      const canContact = phoneReady && isAvailable;
      const contactLabel = item.priceType === 'quote' ? 'Cotizar por WhatsApp' : 'Me interesa por WhatsApp';
      const pendingLabel = !isAvailable ? isService ? 'Sin disponibilidad' : 'Agotado por ahora' : 'Contacto pendiente';
      const help = canContact ? 'Tu consulta se abrirá en WhatsApp para revisar y enviar.' : !isAvailable ? isService ? 'Este servicio no tiene disponibilidad en este momento.' : 'Este producto está agotado en este momento.' : 'El negocio todavía está preparando su contacto por WhatsApp.';
      return `<main class="storefront-detail sf-detail"><div class="sf-detail-navigation">${backLink('sf-detail-back')}<span>Catálogo <span aria-hidden="true">/</span> ${esc(item.category || (isService ? 'Servicio' : 'Producto'))}</span></div><div class="sf-detail-grid">
        <section class="sf-gallery" aria-label="${esc(`Fotos de ${item.name}`)}"><div class="sf-detail-art">${mainPhoto ? `<img class="storefront-main-photo" src="${esc(mainPhoto.data)}" alt="${esc(`${item.name} · Foto ${index + 1}`)}">` : imagePlaceholder()}</div>${photos.length > 1 ? `<div class="sf-thumbnails" role="group" aria-label="Elegir foto">${photos.map((photo, i) => `<button class="sf-thumbnail${i === index ? ' sf-selected' : ''}" type="button" data-store-photo="${i}" aria-pressed="${i === index}" aria-label="${esc(`Ver foto ${i + 1} de ${item.name}`)}"><img src="${esc(photo.data)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}<p class="sf-gallery-caption">${esc(businessName)}${photos.length > 1 ? ` <span aria-hidden="true">·</span> ${index + 1} de ${photos.length} fotos` : ''}</p></section>
        <section class="sf-detail-content" aria-labelledby="sf-product-title">${item.category ? `<p class="sf-eyebrow">${esc(item.category)}</p>` : ''}<h1 id="sf-product-title">${esc(item.name)}</h1><div class="sf-price-panel"><div><span class="sf-price-label">${item.priceType === 'quote' ? 'Cotización personalizada' : 'Precio'}</span>${price(item)}</div>${availability(item)}</div>
          ${item.description ? `<p class="sf-detail-description">${esc(item.description)}</p>` : ''}
          ${specs.length ? `<section class="sf-specification-section" aria-labelledby="sf-specification-heading"><h2 id="sf-specification-heading">${isService ? 'Sobre el servicio' : 'La pieza, en detalle'}</h2><dl class="sf-specs">${specs.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl></section>` : ''}
          ${item.details ? `<section class="sf-extra-details"><h2>Más detalles</h2><p>${esc(item.details)}</p></section>` : ''}
          <div class="sf-purchase-actions">${backLink('sf-mobile-back')}${canContact ? `<a class="storefront-contact sf-button sf-button-primary" href="${esc(contactHref(item))}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')}<span>${contactLabel}</span></a>` : `<button class="storefront-contact sf-button sf-button-primary" type="button" disabled>${icon('whatsapp')}<span>${pendingLabel}</span></button>`}</div><p class="sf-contact-help">${help}</p>
        </section>
      </div></main>`;
    }

    function unavailable() {
      return `<main class="storefront-unavailable sf-empty"><span class="sf-empty-icon" aria-hidden="true">${icon('shop')}</span><h1>Esta publicación no está disponible.</h1><p>Vuelve al catálogo para ver las opciones disponibles.</p>${backLink('sf-unavailable-back')}</main>`;
    }

    function socialLinks() {
      return `<div class="sf-social-links">${socials.map(social => `<a class="sf-social-link" data-social="${social.key}" href="${esc(social.href)}" target="_blank" rel="noopener noreferrer">${socialIcon(social.key)}<span>${social.label}</span>${mark('arrow')}</a>`).join('')}</div>`;
    }

    function contactDetails(compact) {
      const location = address ? `<div class="sf-info-block sf-address">${mark('pin')}<div><h3>Dirección y entregas</h3><p>${esc(address)}</p></div></div>` : '';
      const emailBlock = email ? `<div class="sf-info-block">${mark('mail')}<div><h3>Correo electrónico</h3><a class="sf-email" href="mailto:${esc(encodeURIComponent(email))}">${esc(email)}</a></div></div>` : '';
      const webBlock = website ? `<div class="sf-info-block">${mark('link')}<div><h3>Sitio web</h3><a class="sf-website" href="${esc(website)}" target="_blank" rel="noopener noreferrer">${esc(website.replace(/^https?:\/\//, '').replace(/\/$/, ''))}${mark('arrow')}</a></div></div>` : '';
      const scheduleContent = schedule || (hours ? `<p class="sf-legacy-hours">${esc(hours)}</p>` : '');
      const scheduleBlock = scheduleContent ? compact ? `<details class="sf-compact-schedule"><summary>${mark('clock')}<span>Horario de atención</span>${mark('plus')}</summary><div>${scheduleContent}</div></details>` : `<section class="sf-schedule-card" aria-labelledby="sf-hours-heading"><h3 id="sf-hours-heading">${mark('clock')}Horario de atención</h3>${scheduleContent}</section>` : '';
      return `<div class="sf-contact-layout"><div class="sf-contact-details">${location}${emailBlock}${webBlock}${phoneReady ? `<a class="sf-general-contact" href="https://wa.me/${esc(phone)}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')}<span>Escríbenos por WhatsApp</span>${mark('arrow')}</a>` : ''}</div>${scheduleBlock}</div>`;
    }

    function businessSections() {
      if (selected) {
        if (!about && !hasContact && !socials.length) return '';
        return `<aside class="sf-business-compact" aria-label="Información del negocio">${about ? `<details class="sf-about-compact" id="sf-about"><summary><span>${esc(copy('aboutTitle', 'Nuestra historia'))}</span>${mark('plus')}</summary><div><p>${esc(about)}</p></div></details>` : ''}${hasContact ? `<section class="sf-compact-contact" id="sf-contact" aria-labelledby="sf-info-heading"><h2 id="sf-info-heading">${esc(copy('contactTitle', 'Hablemos'))}</h2>${contactDetails(true)}</section>` : ''}${socials.length ? `<section class="sf-compact-socials" aria-labelledby="sf-social-heading"><h2 id="sf-social-heading">${esc(copy('socialTitle', 'También estamos aquí'))}</h2>${socialLinks()}</section>` : ''}</aside>`;
      }
      const aboutSection = about ? `<section class="sf-about sf-business-section" id="sf-about" aria-labelledby="sf-about-heading"><div class="sf-story-heading"><p class="sf-eyebrow">${esc(businessName)}</p><h2 id="sf-about-heading">${esc(copy('aboutTitle', 'Nuestra historia'))}</h2><span class="sf-story-line" aria-hidden="true"></span></div><div class="sf-story-copy"><p>${esc(about)}</p>${hasContact ? jumpLink('sf-contact', `Conversemos ${mark('arrow')}`, 'sf-text-link') : ''}</div></section>` : '';
      const contactSection = hasContact ? `<section class="sf-business-info sf-business-section" id="sf-contact" aria-labelledby="sf-info-heading"><div class="sf-contact-heading"><p class="sf-eyebrow">Contacto y atención</p><h2 id="sf-info-heading">${esc(copy('contactTitle', 'Hablemos'))}</h2></div>${contactDetails(false)}</section>` : '';
      const socialSection = socials.length ? `<section class="sf-socials sf-business-section" aria-labelledby="sf-social-heading"><div><p class="sf-eyebrow">En redes</p><h2 id="sf-social-heading">${esc(copy('socialTitle', 'También estamos aquí'))}</h2></div>${socialLinks()}</section>` : '';
      return aboutSection || contactSection || socialSection ? `<div class="sf-business-sections">${aboutSection}${contactSection}${socialSection}</div>` : '';
    }

    return `<div class="storefront-shell${selected ? ' sf-product-view' : ''}" lang="es" style="${brandingStyle}">${context.publicMode ? '' : `<div class="sf-local-toolbar"><span>${icon('eye')}Vista previa de tu catálogo</span><a href="${esc(adminHash)}">Volver al formulario</a></div>`}<div class="sf-page"><header class="sf-header"><a class="sf-identity" href="${esc(storeHash)}" aria-label="${esc(`Catálogo de ${businessName}`)}">${logo(false)}<span class="sf-brand">${esc(businessName)}<small>CATÁLOGO</small></span></a><div class="sf-header-end">${selected ? backLink('sf-header-back') : `${headerNote ? `<p class="sf-header-note">${esc(headerNote)}</p>` : ''}${hasContact ? jumpLink('sf-contact', 'Contacto', 'sf-header-contact') : ''}`}</div></header>${selected ? product ? detail(product) : unavailable() : catalog()}${businessSections()}<footer class="sf-footer"><a class="sf-footer-identity" href="${esc(storeHash)}">${logo(true)}<span class="sf-footer-name">${esc(businessName)}</span></a>${footerNote ? `<p>${esc(footerNote)}</p>` : ''}<small>Hecho con Mostrador</small></footer></div></div>`;
  }

  window.MostradorStorefront = { render };
})();
