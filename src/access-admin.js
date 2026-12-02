const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

export async function startAccessAdmin({client, access, mount}) {
  document.title = 'Correos autorizados · Mostrador';
  mount.innerHTML = `<main class="access-page"><header><a href="/panel">← Volver a mis negocios</a><button class="cloud-button" type="button" data-action="logout">Cerrar sesión</button></header><p class="cloud-eyebrow">MOSTRADOR · ADMINISTRACIÓN</p><h1>Correos autorizados</h1><p>Agrega el correo que cada persona usará para entrar con Google. Cada cuenta administra sus propios negocios.</p><form id="access-form"><label for="access-email">Correo de Google</label><div class="access-add"><input id="access-email" type="email" name="email" maxlength="254" autocomplete="off" placeholder="nombre@gmail.com" required><button class="cloud-button cloud-primary" type="submit">Autorizar correo</button></div><small>Agregar un correo habilita el acceso; no envía un mensaje ni crea una tienda.</small></form><p id="access-feedback" role="status" aria-live="polite"></p><section aria-label="Lista de correos autorizados" id="access-list" aria-busy="true">Cargando correos…</section><p class="access-note">Si retiras un acceso, esa cuenta deja de poder administrar sus negocios. Sus catálogos publicados siguen disponibles para sus clientes.</p></main>`;
  mount.inert = false; mount.setAttribute('aria-busy', 'false');
  const feedback = (message, error = false) => {const el = mount.querySelector('#access-feedback'); el.textContent = message; el.className = error ? 'access-error' : '';};
  let busy = false;
  function setBusy(value) {busy = value; mount.querySelectorAll('#access-form input,#access-form button,#access-list button').forEach(el => {el.disabled = value;});}
  async function load() {
    const {data,error} = await client.rpc('list_allowed_accounts');
    if (error || !Array.isArray(data)) throw error || new Error();
    const list = mount.querySelector('#access-list');
    list.setAttribute('aria-busy','false');
    list.innerHTML = data.length ? data.map(row => `<article class="access-row"><div><strong>${escape(row.email)}</strong><span>${row.isAdmin ? 'Administrador' : row.enabled ? 'Acceso habilitado' : 'Acceso retirado'}</span></div>${row.isAdmin || row.email === access.email ? '<span class="access-admin-badge">Administrador</span>' : `<button class="cloud-button" type="button" data-access-email="${escape(row.email)}" data-access-enabled="${!row.enabled}">${row.enabled ? 'Retirar acceso' : 'Habilitar acceso'}</button>`}</article>`).join('') : '<p>Aún no hay correos autorizados.</p>';
  }
  async function save(email, enabled) {
    if (busy) return;
    setBusy(true); feedback('Guardando…');
    try {
      const {error} = await client.rpc('set_account_access',{p_email:email,p_enabled:enabled});
      if (error) throw error;
      await load();
      feedback(enabled ? 'Correo autorizado. Podrá entrar con Google cuando esté habilitado.' : 'Acceso retirado.');
      if (enabled) mount.querySelector('#access-form').reset();
    } catch {feedback('No pudimos guardar el cambio. Revisa tu conexión y vuelve a intentarlo.',true);}
    finally {setBusy(false);}
  }
  mount.querySelector('#access-form').addEventListener('submit', event => {event.preventDefault(); if(event.target.reportValidity()) void save(event.target.elements.email.value.trim().toLowerCase(),true);});
  mount.querySelector('#access-list').addEventListener('click', event => {const button=event.target.closest('button[data-access-email]'); if(button && !button.disabled) void save(button.dataset.accessEmail,button.dataset.accessEnabled === 'true');});
  try {await load();} catch {mount.querySelector('#access-list').textContent='No se pudo cargar la lista.'; feedback('Vuelve a cargar la página para intentarlo de nuevo.',true);}
}
