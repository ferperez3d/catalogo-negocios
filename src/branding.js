/* Business identity editor. Persistence and events are handled by app.js. */
(function () {
  'use strict';

  const defaults = {primaryColor: '#08755c', accentColor: '#f0f5f1'};
  const escapeText = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
  const validColor = value => /^#[0-9a-f]{6}$/i.test(String(value || ''));
  const safeLogo = value => window.MostradorSafeMedia ? window.MostradorSafeMedia(value) : typeof value === 'string' && value.length < 4000000 && /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(value) ? value : '';

  function contrast(color) {
    const rgb = color.slice(1).match(/.{2}/g).map(part => parseInt(part, 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    const luminance = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
    return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
  }

  function renderPreview(settings = {}) {
    const name = String(settings.name || '').trim() || 'Tu negocio';
    const logo = safeLogo(settings.logo);
    const primary = validColor(settings.primaryColor) ? settings.primaryColor : defaults.primaryColor;
    const accent = validColor(settings.accentColor) ? settings.accentColor : defaults.accentColor;
    const socialNames = [['instagram','Instagram'],['facebook','Facebook'],['tiktok','TikTok'],['youtube','YouTube']].filter(([key]) => String(settings.socials?.[key] || '').trim());
    return `<div class="branding-preview-sample" style="--branding-primary:${primary};--branding-on-primary:${contrast(primary)};--branding-accent:${accent};--branding-on-accent:${contrast(accent)}"><header class="branding-preview-header">${logo ? `<img class="branding-preview-logo" src="${escapeText(logo)}" alt="Logo de ${escapeText(name)}">` : `<span class="branding-preview-initial" aria-hidden="true">${escapeText([...name][0].toLocaleUpperCase('es'))}</span>`}<span class="branding-preview-name">${escapeText(name)}<small>CATÁLOGO</small></span></header><div class="branding-preview-hero"><p>BIENVENIDO A NUESTRO CATÁLOGO</p><h3>${escapeText(settings.tagline?.trim() || 'Encuentra algo para ti.')}</h3><span>${escapeText(settings.description?.trim() || 'Este es el lugar para presentar lo que haces.')}</span></div><div class="branding-preview-content"><strong>${escapeText(settings.catalogTitle?.trim() || 'Descubre lo que ofrecemos')}</strong><div class="branding-preview-product"><span class="branding-preview-photo" aria-hidden="true"></span><span>Tus productos y servicios<small>Con sus fotos, precios y detalles</small></span></div><button class="branding-preview-contact" type="button" disabled>Consultar por WhatsApp</button>${socialNames.length ? `<div class="branding-preview-socials">${socialNames.map(([, label]) => `<span>${label}</span>`).join('')}</div>` : ''}</div></div>`;
  }

  function render(settings = {}, helpers = {}) {
    const esc = helpers.escape || escapeText;
    const icon = helpers.icon || (() => '');
    const logo = safeLogo(settings.logo);
    const primary = validColor(settings.primaryColor) ? settings.primaryColor : defaults.primaryColor;
    const accent = validColor(settings.accentColor) ? settings.accentColor : defaults.accentColor;
    const field = (name, id, label, value, extra = '') => `<div class="field"><label for="${id}">${label}</label><input id="${id}" name="${name}" value="${esc(value || '')}" ${extra}></div>`;
    const area = (name, id, label, value, max, placeholder) => `<div class="field"><label for="${id}">${label}</label><textarea id="${id}" name="${name}" rows="3" maxlength="${max}" placeholder="${esc(placeholder)}">${esc(value || '')}</textarea></div>`;
    return `<div class="branding-page"><div class="page-heading"><p class="eyebrow">HAZ QUE SE SIENTA TUYO</p><h1>La identidad de tu negocio.</h1><p class="muted">Presenta tu marca y facilita que tus clientes te encuentren.</p></div><div class="branding-columns"><form id="settings-form" class="branding-form" novalidate><section class="branding-card" aria-labelledby="branding-identity-title"><div class="branding-section-heading"><h2 id="branding-identity-title">Identidad</h2><p>Tu nombre, tu logo y lo que te hace especial.</p></div>${field('businessName', 'business-name', 'Nombre del negocio <span class="required">*</span>', settings.name, 'maxlength="100" required autocomplete="organization"')}${field('tagline', 'business-tagline', 'Frase de presentación', settings.tagline, 'maxlength="100" placeholder="Ej. Pequeños detalles, grandes momentos"')}${area('businessDescription', 'business-description', 'Presentación breve', settings.description, 300, 'Qué ofreces y por qué elegir tu negocio')}<div class="field"><label for="business-logo">Logo del negocio</label><div class="branding-logo-row"><div class="branding-logo-preview">${logo ? `<img src="${esc(logo)}" alt="Logo actual del negocio">` : `<span aria-hidden="true">${icon('shop')}</span>`}</div><div class="branding-logo-controls"><input id="business-logo" name="logoFile" type="file" accept="image/png,image/jpeg,image/webp" aria-describedby="business-logo-help"><p class="field-help" id="business-logo-help">PNG, JPG o WebP · Hasta 5 MB. Un fondo transparente suele verse mejor.</p>${logo ? '<button type="button" class="btn btn-ghost" data-action="remove-logo">Quitar logo</button>' : ''}</div></div></div></section><section class="branding-card" aria-labelledby="branding-look-title"><div class="branding-section-heading"><h2 id="branding-look-title">Apariencia</h2><p>Elige los colores que acompañan tu marca.</p></div><div class="branding-color-grid"><div class="field"><label for="business-primary-color">Color principal</label><input type="color" id="business-primary-color" name="primaryColor" value="${primary}" aria-describedby="primary-color-help"><p class="field-help" id="primary-color-help">Para botones y detalles de tu página.</p></div><div class="field"><label for="business-accent-color">Color de fondo destacado</label><input type="color" id="business-accent-color" name="accentColor" value="${accent}" aria-describedby="accent-color-help"><p class="field-help" id="accent-color-help">Para la presentación de tu catálogo.</p></div></div>${field('catalogTitle','business-catalog-title','Título de la sección del catálogo',settings.catalogTitle,'maxlength="100" placeholder="Ej. Descubre nuestra colección"')}</section><section class="branding-card" aria-labelledby="branding-about-title"><div class="branding-section-heading"><h2 id="branding-about-title">Sobre tu negocio</h2><p>Comparte la historia detrás de lo que haces.</p></div>${area('about','business-about','Sobre nosotros',settings.about,2000,'Cómo comenzó tu negocio, qué te inspira o cómo trabajas. Este texto aparece en su propia sección de la página.')}</section><section class="branding-card" aria-labelledby="branding-contact-title"><div class="branding-section-heading"><h2 id="branding-contact-title">Contacto y ubicación</h2><p>Agrega las formas en que tus clientes pueden encontrarte.</p></div>${field('whatsapp','business-whatsapp','WhatsApp para recibir consultas',settings.whatsapp,'type="tel" inputmode="tel" maxlength="30" autocomplete="tel" placeholder="Ej. +52 55 1234 5678" aria-describedby="whatsapp-help"')}<p class="field-help branding-contact-note" id="whatsapp-help">Incluye el código de país. Para México: 52 y los 10 dígitos. Puedes dejarlo vacío si aún no quieres mostrar contacto por WhatsApp.</p><div class="branding-contact-grid">${field('email','business-email','Correo electrónico',settings.email,'type="email" maxlength="254" autocomplete="email" placeholder="hola@tunegocio.com"')}${field('website','business-website','Otro sitio web',settings.website,'type="url" maxlength="500" placeholder="https://tunegocio.com"')}</div>${area('address','business-address','Dirección o zona de atención',settings.address,400,'Ej. Centro, Ciudad de México · Entregas en toda la ciudad')}${area('hours','business-hours','Horarios de atención',settings.hours,400,'Ej. Lunes a viernes de 9:00 a 18:00. Sábados de 10:00 a 14:00.')}</section><section class="branding-card" aria-labelledby="branding-social-title"><div class="branding-section-heading"><h2 id="branding-social-title">Redes sociales</h2><p>Pega los enlaces completos de tus perfiles. Sólo aparecerán las redes que agregues.</p></div><div class="branding-social-grid">${field('instagram','business-instagram','Instagram',settings.socials?.instagram,'type="url" inputmode="url" maxlength="500" placeholder="https://www.instagram.com/tunegocio"')}${field('facebook','business-facebook','Facebook',settings.socials?.facebook,'type="url" inputmode="url" maxlength="500" placeholder="https://www.facebook.com/tunegocio"')}${field('tiktok','business-tiktok','TikTok',settings.socials?.tiktok,'type="url" inputmode="url" maxlength="500" placeholder="https://www.tiktok.com/@tunegocio"')}${field('youtube','business-youtube','YouTube',settings.socials?.youtube,'type="url" inputmode="url" maxlength="500" placeholder="https://www.youtube.com/@tunegocio"')}</div></section><div class="branding-save-bar"><p class="branding-save-note">Los cambios se aplican al guardar. La vista previa te ayuda a probarlos.</p><p class="error-text" id="settings-error" role="alert"></p><div class="branding-save-actions"><button type="submit" class="btn btn-primary">Guardar datos del negocio</button><a class="btn btn-secondary" href="#catalogo" data-action="view-business">Ver página del negocio</a></div></div></form><aside class="branding-preview-panel" aria-label="Vista previa de la identidad del negocio"><div class="branding-preview-heading">${icon('eye')}<span>Así se verá tu marca</span></div><div class="branding-preview" id="branding-preview">${renderPreview(settings)}</div><p class="branding-preview-note">Una muestra de tus colores y presentación. Tus productos se conservan en el catálogo.</p></aside></div></div>`;
  }

  function collect(form, currentSettings = {}) {
    const input = name => form.elements.namedItem(name);
    const text = name => String(input(name)?.value || '').trim();
    const fail = (error, field) => ({error, field});
    const name = text('businessName');
    if (!name) return fail('Escribe el nombre del negocio.', 'businessName');
    const limits = {businessName:100,tagline:100,businessDescription:300,catalogTitle:100,about:2000,address:400,hours:400,email:254,website:500,instagram:500,facebook:500,tiktok:500,youtube:500,whatsapp:30};
    for (const [key, max] of Object.entries(limits)) if (text(key).length > max) return fail(`Este dato es demasiado largo. Usa hasta ${max} caracteres.`, key);
    const rawPhone = text('whatsapp');
    const phone = rawPhone.replace(/[\s()+.-]/g, '');
    if (rawPhone && (!/^\+?[\d\s().-]+$/.test(rawPhone) || !/^[1-9]\d{7,14}$/.test(phone) || (phone.startsWith('52') && phone.length !== 12))) return fail('Revisa el WhatsApp e incluye el código de país. Para México son 52 y los 10 dígitos del número.', 'whatsapp');
    const primaryColor = text('primaryColor');
    const accentColor = text('accentColor');
    if (!validColor(primaryColor)) return fail('Elige un color principal válido.', 'primaryColor');
    if (!validColor(accentColor)) return fail('Elige un color de fondo válido.', 'accentColor');
    const email = text('email');
    if (email && !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)) return fail('Escribe un correo electrónico válido, por ejemplo hola@tunegocio.com.', 'email');
    const urlValue = (raw, domains, httpsOnly) => {
      if (!raw) return '';
      try {
        if (/[\u0000-\u0020\u007f]/.test(raw)) return null;
        const url = new URL(raw);
        if (url.username || url.password || !url.hostname || (httpsOnly ? url.protocol !== 'https:' : !['http:','https:'].includes(url.protocol))) return null;
        const host = url.hostname.toLowerCase();
        if (domains && !domains.some(domain => host === domain || host.endsWith('.' + domain))) return null;
        return url.href;
      } catch (_) { return null; }
    };
    const website = urlValue(text('website'), null, false);
    if (website === null) return fail('Pega un enlace completo que comience con https:// o http://.', 'website');
    const platforms = {instagram:{label:'Instagram',domains:['instagram.com']},facebook:{label:'Facebook',domains:['facebook.com','fb.com']},tiktok:{label:'TikTok',domains:['tiktok.com']},youtube:{label:'YouTube',domains:['youtube.com','youtu.be']}};
    const socials = {};
    for (const [platform, config] of Object.entries(platforms)) {
      const value = urlValue(text(platform), config.domains, true);
      if (value === null) return fail(`Pega un enlace completo de ${config.label} que comience con https://.`, platform);
      socials[platform] = value;
    }
    if (currentSettings.logo && !safeLogo(currentSettings.logo)) return fail('El logo no tiene un formato compatible. Vuelve a subirlo como PNG, JPG o WebP.', 'logoFile');
    return {settings:{...currentSettings,name,tagline:text('tagline'),description:text('businessDescription'),logo:safeLogo(currentSettings.logo),primaryColor:primaryColor.toLowerCase(),accentColor:accentColor.toLowerCase(),catalogTitle:text('catalogTitle'),about:text('about'),whatsapp:phone,email,website,address:text('address'),hours:text('hours'),socials}};
  }

  async function prepareImage(file) {
    if (!file || !['image/png','image/jpeg','image/webp'].includes(file.type)) throw new Error('Elige un logo en PNG, JPG o WebP. Los archivos SVG o HEIC no son compatibles.');
    if (file.size > 5 * 1024 * 1024) throw new Error('El logo es demasiado grande. Elige una imagen de hasta 5 MB.');
    if (!file.size) throw new Error('El archivo del logo está vacío. Elige otra imagen.');
    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => img.naturalWidth && img.naturalHeight ? resolve(img) : reject(new Error('No pudimos abrir ese logo. Prueba con otra imagen.'));
        img.onerror = () => reject(new Error('No pudimos abrir ese logo. Prueba con otra imagen PNG, JPG o WebP.'));
        img.src = url;
      });
      const scale = Math.min(1,512/Math.max(image.naturalWidth,image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height = Math.max(1,Math.round(image.naturalHeight*scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Este navegador no pudo preparar el logo. Prueba con otro navegador.');
      context.drawImage(image,0,0,canvas.width,canvas.height);
      const data = canvas.toDataURL(file.type === 'image/png' ? 'image/png' : 'image/webp',0.9);
      if (!safeLogo(data)) throw new Error('No pudimos preparar ese logo. Intenta con una imagen más pequeña.');
      return data;
    } finally { URL.revokeObjectURL(url); }
  }

  window.MostradorBranding = {render,renderPreview,collect,prepareImage};
})();

