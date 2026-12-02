import {createClient} from '@supabase/supabase-js';
import {safeMedia} from './media.js';
import {startAuth, accountAccess} from './auth.js';
import {catalogPath, publicRoute, publicOrigin, slugError, hasAuthCallback, legacyRedirectTarget} from './links.js';
import './styles.css';
import './storefront.css';
import './branding.css';
import './cloud.css';
import './auth.css';
import './access-admin.css';

const mount = document.getElementById('app');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const preferredOrigin = publicOrigin(import.meta.env.VITE_PUBLIC_SITE_URL, location.origin);
window.MostradorPublicOrigin = preferredOrigin;
window.MostradorLinks = {catalogPath,publicRoute,slugError};
let client;

function notice(title, message) {
  mount.inert = false;
  mount.setAttribute('aria-busy', 'false');
  mount.innerHTML = `<main class="cloud-onboarding"><a class="cloud-onboarding-mark" href="/" aria-label="Mostrador">m.</a><h1>${escape(title)}</h1><p role="alert">${escape(message)}</p><a class="cloud-button cloud-primary" href="/entrar">Ir a mi cuenta</a></main>`;
}

async function boot({keepLegacyOrigin = false} = {}) {
  const redirect = keepLegacyOrigin ? '' : legacyRedirectTarget(location,preferredOrigin);
  if (redirect) { location.replace(redirect); return; }
  if (!url || !key || !/^https:\/\/[a-z\d-]+\.supabase\.co\/?$/i.test(url)) {
    notice('Estamos preparando este Mostrador.', 'La conexión todavía no está configurada. Vuelve en un momento.');
    return;
  }
  if (!client) client = createClient(url, key, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce'}});
  window.MostradorSupabase = client;
  window.MostradorSafeMedia = value => safeMedia(value, new URL(url).origin);
  const path = location.pathname.replace(/\/$/, '') || '/';
  const publicMatch = publicRoute(path);
  const legacyCallback = location.hostname === 'mostrador-ferperez3d.pages.dev' && hasAuthCallback(location.search,location.hash);
  const auth = startAuth({client, url, key, onSession: () => {
    if (legacyCallback) { auth.destroy(); history.replaceState(history.state,'','/panel'); return boot({keepLegacyOrigin:true}); }
    location.replace('/panel');
  }});
  if (auth.handled) { await auth.ready; return; }
  if (path === '/') {
    mount.innerHTML = `<main class="cloud-onboarding"><span class="cloud-onboarding-mark" aria-hidden="true">m.</span><p class="cloud-eyebrow">MOSTRADOR</p><h1>Un lugar para lo que haces.</h1><p>Tus productos, tu marca y un enlace para compartir. Prepara tu catálogo desde el celular y conversa con tus clientes por WhatsApp.</p><a class="cloud-button cloud-primary" href="/entrar">Entrar a mi negocio</a><p class="cloud-landing-note">Acceso para negocios autorizados. Cada cuenta tiene su propio catálogo.</p></main>`;
    mount.setAttribute('aria-busy', 'false');
    return;
  }
  if (!publicMatch && !['/panel','/accesos'].includes(path)) { notice('No encontramos esta página.', 'Revisa el enlace que compartió el negocio.'); return; }
  if (!publicMatch) {
    const {data, error} = await client.auth.getUser();
    if (error || !data.user) { location.replace('/entrar'); return; }
    window.MostradorUser = data.user;
    client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { window.MostradorAuthLeaving = true; window.MostradorCloud?.reset(); mount.replaceChildren(); document.getElementById('modal-root').replaceChildren(); location.replace('/entrar'); }
    });
    const access = await accountAccess(client);
    window.MostradorAccess = access;
    if (!access.allowed || (path === '/accesos' && !access.isAdmin)) {
      mount.innerHTML = `<main class="cloud-onboarding"><h1>${access.allowed ? 'Esta sección es del administrador.' : 'Tu correo necesita autorización.'}</h1><p>${access.allowed ? 'Puedes administrar tus negocios desde tu panel.' : 'Pide al administrador de Mostrador que habilite el correo ' + escape(access.email) + '.'}</p>${access.allowed ? '<a class="cloud-button cloud-primary" href="/panel">Ir a mis negocios</a>' : ''}<button class="cloud-button" data-action="logout" type="button">Cerrar sesión y usar otra cuenta</button></main>`;
      mount.inert = false; mount.setAttribute('aria-busy','false'); return;
    }
    if (path === '/accesos') { const {startAccessAdmin} = await import('./access-admin.js'); await startAccessAdmin({client,access,mount}); return; }
  }
  window.MOSTRADOR_CLOUD = {mode: publicMatch ? 'public' : 'admin', slug: publicMatch?.slug};
  await import('./cloud.js');
  await import('./storefront.js');
  await import('./branding.js');
  await import('./app.js');
}

document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  if (button.dataset.action === 'copy-public-link') {
    const href = button.dataset.publicUrl || window.MostradorCloud?.publicHref(document.querySelector('#business-switcher')?.value);
    if (!href) return;
    try {
      await navigator.clipboard.writeText(new URL(href, preferredOrigin).href);
      button.textContent = 'Enlace copiado';
    } catch (_) {
      const toast = document.getElementById('toast');
      toast.textContent = 'Abre «Ver catálogo público» y copia la dirección del navegador.';
      toast.className = 'toast show';
    }
  }
  if (button.dataset.action === 'logout' && client) {
    button.disabled = true;
    const {error} = await client.auth.signOut();
    if (error) {
      button.disabled = false;
      const feedback = document.getElementById('toast') || document.getElementById('access-feedback');
      if (feedback) { feedback.textContent = 'No pudimos cerrar la sesión. Vuelve a intentarlo.'; feedback.className = feedback.id === 'toast' ? 'toast show error' : 'access-error'; }
      else notice('No pudimos cerrar la sesión.', 'Revisa tu conexión y vuelve a intentarlo.');
      return;
    }
    // SIGNED_OUT clears private UI and performs the single navigation above.
  }
});

boot().catch(error => notice('No pudimos abrir Mostrador.', error?.message || 'Revisa tu conexión y vuelve a intentarlo.'));
