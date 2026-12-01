const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[character]));

function errorMessage(error) {
  const code = String(error?.code || ''), message = String(error?.message || '');
  if (code === 'invalid_credentials' || /invalid login credentials/i.test(message)) return 'El correo o la contraseña no son correctos.';
  if (code === 'email_not_confirmed') return 'Confirma tu correo con el enlace que recibiste antes de entrar.';
  if (['email_address_invalid', 'validation_failed'].includes(code)) return 'Revisa que el correo esté bien escrito.';
  if (['over_email_send_rate_limit', 'over_request_rate_limit'].includes(code) || Number(error?.status) === 429) return 'Espera unos minutos antes de volver a intentarlo.';
  if (code === 'weak_password') return 'Prueba una contraseña más larga, con letras, números y símbolos.';
  if (code === 'same_password') return 'Elige una contraseña diferente a la anterior.';
  if (['otp_expired', 'flow_state_expired', 'flow_state_not_found', 'session_not_found', 'reauthentication_needed'].includes(code)) return 'El enlace venció o no es válido. Pide un nuevo enlace para recuperar tu acceso.';
  if (['user_already_exists', 'email_exists'].includes(code)) return 'No pudimos crear la cuenta con esos datos. Intenta entrar o recuperar tu contraseña.';
  if (code === 'signup_disabled') return 'El registro no está disponible por ahora. Vuelve a intentarlo más tarde.';
  if (/fetch|network|conex|failed to/i.test(message)) return 'No pudimos conectar. Revisa tu conexión y vuelve a intentarlo.';
  return 'No pudimos completar la solicitud. Tus datos siguen en el formulario; vuelve a intentarlo.';
}

/**
 * Mount only on /entrar or /recuperar. The caller owns the Supabase client and
 * navigation. onSession(session, {event}) runs outside the auth event lock.
 * No password or token is written to application storage or logs.
 */
export function startAuth({client, onSession, mount = document.getElementById('app')} = {}) {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const handled = path === '/entrar' || path === '/recuperar';
  if (!handled) return {handled: false, ready: Promise.resolve(), destroy() {}, show() {}};
  if (!client?.auth || !mount) throw new Error('Falta la conexión o el espacio para mostrar el acceso.');

  const originalTitle = document.title;
  const recoveryRoute = path === '/recuperar';
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);
  const callbackError = Boolean(hash.get('error') || hash.get('error_code') || query.get('error') || query.get('error_code'));
  const state = {view: recoveryRoute ? 'checking' : 'login', email: '', name: '', busy: false, disposed: false, recovery: recoveryRoute, recoveryReady: false, session: null, successKind: '', notifiedUser: null};
  const scheduled = new Set();
  const titles = {login: 'Entra a tu negocio.', register: 'Tu negocio empieza aquí.', forgot: 'Recupera tu acceso.', checking: 'Estamos abriendo tu enlace.', reset: 'Elige una contraseña nueva.', expired: 'Pide un nuevo enlace.', sent: 'Revisa tu correo.', updated: 'Tu contraseña está lista.'};
  const submitLabels = {login: 'Entrar', register: 'Crear mi cuenta', forgot: 'Enviar enlace', reset: 'Guardar contraseña'};
  const tick = action => { const timer = setTimeout(() => { scheduled.delete(timer); if (!state.disposed) action(); }, 0); scheduled.add(timer); };
  const find = selector => mount.querySelector(selector);

  function feedback(message = '', success = false) {
    const element = find('#auth-feedback');
    if (!element) return;
    element.textContent = message;
    element.className = 'auth-feedback' + (success ? ' auth-success' : '');
    element.setAttribute('role', success ? 'status' : 'alert');
  }
  function busy(value) {
    state.busy = value;
    const form = find('#auth-form');
    if (form) {
      form.setAttribute('aria-busy', String(value));
      const fields = form.querySelector('fieldset'); if (fields) fields.disabled = value;
    }
    mount.querySelectorAll('button').forEach(button => { button.disabled = value; });
    const submit = find('[data-auth-submit]');
    if (submit) submit.textContent = value ? 'Un momento…' : submitLabels[state.view] || 'Continuar';
  }
  function invalid(field, message) {
    feedback(message);
    const input = find('#auth-' + field);
    if (input) { input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', 'auth-feedback'); input.focus(); }
    return false;
  }
  function rememberIdentity() {
    const email = find('#auth-email'), name = find('#auth-name');
    if (email) state.email = email.value.trim();
    if (name) state.name = name.value.trim();
  }
  function show(view, focus = true) {
    if (state.disposed || state.busy) return;
    if (!['login', 'register', 'forgot', 'reset', 'checking', 'expired', 'sent', 'updated'].includes(view)) return;
    rememberIdentity(); state.view = view; render();
    if (focus) find('#auth-heading')?.focus({preventScroll: true});
  }
  async function notify(session, event) {
    if (state.disposed || !session?.user?.id || state.notifiedUser === session.user.id) return;
    state.notifiedUser = session.user.id;
    try {
      if (onSession) await onSession(session, {event});
      else window.location.assign('/panel');
    } catch (_) {
      state.notifiedUser = null;
      feedback('Ya entraste a tu cuenta, pero no pudimos abrir tu panel. Vuelve a intentarlo.');
    }
  }
  function passwordFields(confirm) {
    return `<div class="auth-field"><label for="auth-password">${state.view === 'reset' ? 'Nueva contraseña' : 'Contraseña'}</label><input id="auth-password" name="password" type="password" autocomplete="${state.view === 'login' ? 'current-password' : 'new-password'}" ${state.view === 'login' ? '' : 'minlength="8" aria-describedby="auth-password-help"'} maxlength="128" required>${state.view !== 'login' ? '<p class="auth-field-help" id="auth-password-help">Usa al menos 8 caracteres.</p>' : ''}</div>${confirm ? '<div class="auth-field"><label for="auth-password-confirm">Repite la contraseña</label><input id="auth-password-confirm" name="passwordConfirm" type="password" autocomplete="new-password" minlength="8" maxlength="128" required></div>' : ''}<label class="auth-show-password"><input id="auth-show-password" type="checkbox">Mostrar ${confirm ? 'contraseñas' : 'contraseña'}</label>`;
  }
  function formMarkup() {
    const isRegister = state.view === 'register', isReset = state.view === 'reset', isForgot = state.view === 'forgot';
    return `<form id="auth-form" class="auth-form" novalidate><fieldset><legend class="auth-sr-only">${escape(titles[state.view])}</legend>${isRegister ? `<div class="auth-field"><label for="auth-name">Tu nombre <span>(opcional)</span></label><input id="auth-name" name="name" type="text" maxlength="100" autocomplete="name" value="${escape(state.name)}"></div>` : ''}${!isReset ? `<div class="auth-field"><label for="auth-email">Correo electrónico</label><input id="auth-email" name="email" type="email" inputmode="email" autocomplete="${isRegister || isForgot ? 'email' : 'username'}" maxlength="254" spellcheck="false" autocapitalize="none" value="${escape(state.email)}" placeholder="tu@correo.com" required></div>` : ''}${!isForgot ? passwordFields(isRegister || isReset) : ''}<div id="auth-feedback" class="auth-feedback" role="alert" aria-live="polite"></div><button class="auth-button auth-primary" data-auth-submit type="submit">${submitLabels[state.view]}</button>${state.view === 'login' ? '<button class="auth-link-button" data-auth-view="forgot" type="button">Olvidé mi contraseña</button>' : isForgot || isReset ? '<button class="auth-link-button" data-auth-view="login" type="button">Volver a entrar</button>' : ''}</fieldset></form>`;
  }
  function contentMarkup() {
    if (state.view === 'checking') return '<p class="auth-intro-copy" role="status">Espera un momento mientras comprobamos el enlace de recuperación.</p><div id="auth-feedback" class="auth-feedback" role="alert"></div>';
    if (state.view === 'expired') return '<p class="auth-intro-copy">Abre el enlace que recibiste en tu correo. Si ya venció o lo usaste antes, puedes solicitar otro.</p><div id="auth-feedback" class="auth-feedback" role="alert"></div><button class="auth-button auth-primary" data-auth-view="forgot" type="button">Solicitar otro enlace</button><button class="auth-link-button" data-auth-view="login" type="button">Volver a entrar</button>';
    if (state.view === 'sent') return `<div class="auth-mail-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m3 7 9 6 9-6"/></svg></div><p class="auth-intro-copy">${state.successKind === 'register' ? 'Si el registro puede completarse con este correo, recibirás un enlace para confirmar tu cuenta. Ábrelo para continuar.' : 'Si hay una cuenta con este correo, recibirás un enlace para elegir una contraseña nueva.'}</p>${state.email ? `<p class="auth-email-reminder">${escape(state.email)}</p>` : ''}<p class="auth-field-help">Puede tardar unos minutos. Revisa también la carpeta de correo no deseado.</p><div id="auth-feedback" class="auth-feedback" role="alert"></div><button class="auth-button auth-primary" data-auth-view="login" type="button">Volver a entrar</button><button class="auth-link-button" data-auth-view="forgot" type="button">Usar otro correo</button>`;
    if (state.view === 'updated') return '<p class="auth-intro-copy">Guardamos tu nueva contraseña. Ya puedes continuar con tu negocio.</p><div id="auth-feedback" class="auth-feedback" role="status"></div><a class="auth-button auth-primary" href="/panel">Ir a mi panel</a>';
    const description = state.view === 'login' ? 'Administra tu catálogo y comparte lo que haces.' : state.view === 'register' ? 'Crea tu cuenta con tu correo. Te enviaremos un enlace para confirmarlo.' : state.view === 'forgot' ? 'Escribe el correo de tu cuenta y te ayudamos a volver.' : 'Guárdala en un lugar seguro para entrar a tu negocio.';
    return `<p class="auth-intro-copy">${description}</p>${formMarkup()}`;
  }
  function render() {
    if (state.disposed) return;
    document.title = `${state.view === 'register' ? 'Crea tu cuenta' : state.view === 'reset' || state.recovery ? 'Recupera tu acceso' : 'Entra a tu cuenta'} · Mostrador`;
    mount.setAttribute('aria-busy', 'false');
    mount.innerHTML = `<div class="auth-shell"><aside class="auth-story"><a class="auth-brand" href="/"><span class="auth-brand-mark" aria-hidden="true">m.</span>mostrador<span>.</span></a><div class="auth-story-copy"><p class="auth-eyebrow">PARA LO QUE HACES</p><h2>Un negocio pequeño.<br>Un mundo por mostrar.</h2><p>Fotos, detalles y una conversación para empezar.</p><ul><li>Tu catálogo a tu manera</li><li>Productos y servicios en un lugar</li><li>Consultas directas por WhatsApp</li></ul></div><p class="auth-story-footer">Hecho para quienes emprenden.</p></aside><main class="auth-main"><div class="auth-card">${['login', 'register'].includes(state.view) ? `<div class="auth-tabs" role="tablist" aria-label="Acceso a tu cuenta"><button id="auth-login-tab" type="button" role="tab" aria-selected="${state.view === 'login'}" aria-controls="auth-content" data-auth-view="login">Entrar</button><button id="auth-register-tab" type="button" role="tab" aria-selected="${state.view === 'register'}" aria-controls="auth-content" data-auth-view="register">Crear cuenta</button></div>` : ''}<section id="auth-content" ${['login', 'register'].includes(state.view) ? `role="tabpanel" aria-labelledby="auth-${state.view}-tab"` : ''}><h1 id="auth-heading" tabindex="-1">${titles[state.view]}</h1>${contentMarkup()}</section><p class="auth-bottom-note">Tus clientes podrán ver el catálogo sin crear una cuenta.</p></div></main></div>`;
  }

  async function submit(event) {
    const form = event.target;
    if (form.id !== 'auth-form' || state.disposed) return;
    event.preventDefault();
    if (state.busy) return;
    const view = state.view;
    rememberIdentity();
    const email = state.email, password = form.elements.password?.value || '', passwordConfirm = form.elements.passwordConfirm?.value || '';
    if (view !== 'reset' && (!email || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))) return invalid('email', 'Escribe un correo electrónico válido.');
    if (view !== 'forgot' && !password) return invalid('password', 'Escribe tu contraseña.');
    if (['register', 'reset'].includes(view) && password.length < 8) return invalid('password', 'Usa una contraseña de al menos 8 caracteres.');
    if (['register', 'reset'].includes(view) && password !== passwordConfirm) return invalid('password-confirm', 'Las contraseñas no coinciden. Escríbelas de nuevo.');
    if (view === 'reset' && !state.recoveryReady) { show('expired'); return; }
    feedback(); busy(true);
    try {
      if (view === 'login') {
        const {data, error} = await client.auth.signInWithPassword({email, password});
        if (error) throw error;
        if (!data?.session?.user) throw new Error('No session');
        form.reset(); state.session = data.session;
        feedback('Entraste a tu cuenta. Estamos abriendo tu panel.', true);
        tick(() => notify(data.session, 'SIGNED_IN'));
      } else if (view === 'register') {
        const {data, error} = await client.auth.signUp({email, password, options: {emailRedirectTo: window.location.origin + '/panel', ...(state.name ? {data: {name: state.name}} : {})}});
        if (error) throw error;
        if (data?.session?.user) { form.reset(); state.session = data.session; feedback('Tu cuenta está lista. Estamos abriendo tu panel.', true); tick(() => notify(data.session, 'SIGNED_IN')); }
        else { state.busy = false; state.successKind = 'register'; show('sent'); }
      } else if (view === 'forgot') {
        const {error} = await client.auth.resetPasswordForEmail(email, {redirectTo: window.location.origin + '/recuperar'});
        if (error) throw error;
        state.busy = false; state.successKind = 'forgot'; show('sent');
      } else if (view === 'reset') {
        const {error} = await client.auth.updateUser({password});
        if (error) throw error;
        form.reset(); state.busy = false; state.recoveryReady = false; show('updated');
        const {data} = await client.auth.getSession();
        if (data?.session) tick(() => notify(data.session, 'PASSWORD_UPDATED'));
      }
    } catch (error) {
      if (!state.disposed) feedback(errorMessage(error));
    } finally { if (!state.disposed) busy(false); }
  }
  function click(event) {
    const control = event.target.closest('[data-auth-view]');
    if (!control || !mount.contains(control) || state.busy) return;
    event.preventDefault(); show(control.dataset.authView);
  }
  function input(event) {
    if (state.busy || state.disposed) return;
    const target = event.target;
    if (target.id === 'auth-show-password') mount.querySelectorAll('input[name="password"],input[name="passwordConfirm"]').forEach(input => { input.type = target.checked ? 'text' : 'password'; });
    if (target.hasAttribute('aria-invalid')) { target.removeAttribute('aria-invalid'); if (target.id === 'auth-password' && state.view !== 'login') target.setAttribute('aria-describedby', 'auth-password-help'); else target.removeAttribute('aria-describedby'); feedback(); }
  }
  function keydown(event) {
    const tab = event.target.closest('.auth-tabs [role="tab"]');
    if (!tab || state.busy || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const view = event.key === 'Home' ? 'login' : event.key === 'End' ? 'register' : state.view === 'login' ? 'register' : 'login';
    show(view, false); find('#auth-' + view + '-tab')?.focus();
  }
  mount.addEventListener('submit', submit);
  mount.addEventListener('click', click);
  mount.addEventListener('input', input);
  mount.addEventListener('change', input);
  mount.addEventListener('keydown', keydown);

  const subscription = client.auth.onAuthStateChange((event, session) => {
    if (state.disposed) return;
    if (event === 'PASSWORD_RECOVERY') {
      state.recovery = true; state.recoveryReady = Boolean(session?.user); state.session = session;
      tick(() => { state.busy = false; show(state.recoveryReady ? 'reset' : 'expired'); });
    } else if (event === 'SIGNED_IN' && !state.recovery) tick(() => notify(session, event));
  })?.data?.subscription;
  render();
  const ready = (async () => {
    try {
      const {data, error} = await client.auth.getSession();
      if (state.disposed) return;
      if (error) throw error;
      const session = data?.session;
      if (!session) { if (recoveryRoute) show('expired', false); return; }
      const verified = await client.auth.getUser();
      if (state.disposed) return;
      if (verified.error || !verified.data?.user) {
        if (recoveryRoute) show('expired', false);
        if (verified.error && /fetch|network|conex|failed to/i.test(String(verified.error.message || ''))) feedback(errorMessage(verified.error));
        return;
      }
      state.session = session;
      if (state.recovery) { state.recoveryReady = !callbackError; show(state.recoveryReady ? 'reset' : 'expired', false); }
      else tick(() => notify(session, 'INITIAL_SESSION'));
    } catch (error) {
      if (recoveryRoute) show('expired', false);
      feedback(errorMessage(error));
    }
  })();

  return {
    handled: true, ready, show,
    destroy() {
      if (state.disposed) return;
      state.disposed = true; subscription?.unsubscribe(); scheduled.forEach(clearTimeout); scheduled.clear();
      mount.removeEventListener('submit', submit); mount.removeEventListener('click', click); mount.removeEventListener('input', input); mount.removeEventListener('change', input); mount.removeEventListener('keydown', keydown);
      document.title = originalTitle;
    }
  };
}

