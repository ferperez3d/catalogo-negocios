const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));

export async function accountAccess(client) {
  const {data, error} = await client.rpc('get_account_access');
  if (error) throw error;
  return {email: String(data?.email || ''), allowed: data?.allowed === true, isAdmin: data?.isAdmin === true};
}

export function startAuth({client, url, key, onSession, mount = document.getElementById('app')} = {}) {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  if (!['/entrar', '/recuperar'].includes(path)) return {handled:false, ready:Promise.resolve(), destroy() {}};
  const state = {google:null, busy:false, disposed:false, notified:false};
  const query = new URLSearchParams(location.search), hash = new URLSearchParams(location.hash.slice(1));
  const callbackError = query.has('error') || hash.has('error');
  const find = selector => mount.querySelector(selector);
  function feedback(message = '') { const el = find('#auth-feedback'); if (el) el.textContent = message; }
  function busy(value) {
    state.busy = value;
    mount.setAttribute('aria-busy', String(value));
    mount.querySelectorAll('button,input').forEach(el => { el.disabled = value || (el.id === 'auth-google' && state.google !== true); });
  }
  function render() {
    document.title = 'Entra a tu negocio · Mostrador';
    mount.innerHTML = `<div class="auth-shell"><aside class="auth-story"><a class="auth-brand" href="/"><span class="auth-brand-mark" aria-hidden="true">m.</span>mostrador<span>.</span></a><div class="auth-story-copy"><p class="auth-eyebrow">PARA LO QUE HACES</p><h2>Un negocio pequeño.<br>Un mundo por mostrar.</h2><p>Fotos, detalles y una conversación para empezar.</p><ul><li>Tu catálogo a tu manera</li><li>Productos y servicios en un lugar</li><li>Consultas directas por WhatsApp</li></ul></div><p class="auth-story-footer">Hecho para quienes emprenden.</p></aside><main class="auth-main"><div class="auth-card"><h1 id="auth-heading">Entra a tu negocio.</h1><p class="auth-intro-copy">Usa la cuenta de Google con el correo que fue autorizado para tu negocio.</p><button id="auth-google" type="button" class="auth-button auth-google" ${state.google === true ? '' : 'disabled'}><svg aria-hidden="true" viewBox="0 0 24 24"><path fill="#4285f4" d="M21.8 12.2c0-.7-.1-1.4-.2-2.1H12v4h5.5a4.7 4.7 0 0 1-2 3.1v2.6h3.4c2-1.8 2.9-4.4 2.9-7.6Z"/><path fill="#34a853" d="M12 22c2.8 0 5.2-.9 6.9-2.5l-3.4-2.6c-.9.6-2.1.9-3.5.9-2.7 0-5-1.8-5.8-4.3H2.7v2.7A10.4 10.4 0 0 0 12 22Z"/><path fill="#fbbc05" d="M6.2 13.5a6.2 6.2 0 0 1 0-3.9V6.9H2.7a10 10 0 0 0 0 9.3l3.5-2.7Z"/><path fill="#ea4335" d="M12 5.2c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 2.7 6.9l3.5 2.7C7 7 9.3 5.2 12 5.2Z"/></svg>Continuar con Google</button><p class="auth-field-help" id="auth-provider-note">${state.google === null ? 'Comprobando el acceso…' : state.google ? 'No necesitas crear una contraseña de Mostrador.' : 'Estamos terminando de habilitar el acceso con Google.'}</p><div id="auth-feedback" class="auth-feedback" role="alert" aria-live="polite"></div>${state.google === false ? `<details class="auth-temporary"><summary>Acceso temporal del administrador</summary><p class="auth-field-help">Disponible mientras se termina la conexión con Google.</p><form id="auth-form" class="auth-form"><div class="auth-field"><label for="auth-email">Correo del administrador</label><input id="auth-email" name="email" type="email" autocomplete="username" maxlength="254" required></div><div class="auth-field"><label for="auth-password">Contraseña actual</label><input id="auth-password" name="password" type="password" autocomplete="current-password" required></div><button class="auth-button auth-primary" type="submit">Entrar</button></form></details>` : ''}<p class="auth-bottom-note">El acceso se habilita por invitación. Tus clientes ven el catálogo sin iniciar sesión.</p></div></main></div>`;
    mount.setAttribute('aria-busy', 'false');
    if (callbackError) feedback('No se pudo completar el acceso. Usa el correo autorizado y vuelve a intentarlo.');
  }
  async function notify(session, temporary = false) {
    if (state.disposed || state.notified || !session?.user) return;
    state.notified = true;
    try {
      const access = await accountAccess(client);
      if (!access.allowed || (temporary && !access.isAdmin)) {
        await client.auth.signOut({scope:'local'});
        state.notified = false;
        feedback('Este correo no tiene acceso. Pide al administrador que autorice tu correo de Google.');
        return;
      }
      if (onSession) await onSession(session, {access});
      else location.replace('/panel');
    } catch {
      state.notified = false;
      feedback('No pudimos comprobar el acceso. Revisa tu conexión y vuelve a intentarlo.');
    }
  }
  async function click(event) {
    if (!event.target.closest('#auth-google') || state.busy || state.google !== true) return;
    busy(true); feedback();
    try {
      const {error} = await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin + '/panel',queryParams:{prompt:'select_account'}}});
      if (error) throw error;
    } catch { feedback('No pudimos abrir Google. Vuelve a intentarlo.'); busy(false); }
  }
  async function submit(event) {
    if (event.target.id !== 'auth-form') return;
    event.preventDefault();
    if (state.busy || state.google !== false || !event.target.reportValidity()) return;
    busy(true); feedback();
    try {
      const {data,error} = await client.auth.signInWithPassword({email:event.target.elements.email.value.trim(),password:event.target.elements.password.value});
      event.target.elements.password.value = '';
      if (error || !data?.session) throw error || new Error();
      await notify(data.session, true);
    } catch { feedback('No pudimos entrar. Revisa el correo y la contraseña del administrador.'); }
    finally { if (!state.disposed) busy(false); }
  }
  mount.addEventListener('click', click); mount.addEventListener('submit', submit);
  render();
  const ready = (async () => {
    try {
      const response = await fetch(url.replace(/\/$/, '') + '/auth/v1/settings', {headers:{apikey:key},signal:AbortSignal.timeout(15000)});
      if (!response.ok) throw new Error();
      state.google = (await response.json()).external?.google === true;
      if (state.disposed) return;
      render();
      const {data,error} = await client.auth.getUser();
      if (!error && data?.user) {
        const session = await client.auth.getSession();
        await notify(session.data?.session);
      }
    } catch { if (!state.disposed) feedback('No pudimos comprobar la conexión. Recarga la página para volver a intentarlo.'); }
  })();
  return {handled:true,ready,destroy() {state.disposed = true; mount.removeEventListener('click',click); mount.removeEventListener('submit',submit);}};
}
