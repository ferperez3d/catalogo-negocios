import {createClient} from '@supabase/supabase-js';
import {safeMedia} from './media.js';
import {startAuth} from './auth.js';
import './styles.css';
import './storefront.css';
import './branding.css';
import './cloud.css';
import './auth.css';

const mount = document.getElementById('app');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
let client;

function notice(title, message) {
  mount.inert = false;
  mount.setAttribute('aria-busy', 'false');
  mount.innerHTML = `<main class="cloud-onboarding"><a class="cloud-onboarding-mark" href="/" aria-label="Mostrador">m.</a><h1>${escape(title)}</h1><p role="alert">${escape(message)}</p><a class="cloud-button cloud-primary" href="/entrar">Ir a mi cuenta</a></main>`;
}

async function boot() {
  if (!url || !key || !/^https:\/\/[a-z\d-]+\.supabase\.co\/?$/i.test(url)) {
    notice('Estamos preparando este Mostrador.', 'La conexión todavía no está configurada. Vuelve en un momento.');
    return;
  }
  client = createClient(url, key, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce'}});
  window.MostradorSupabase = client;
  window.MostradorSafeMedia = value => safeMedia(value, new URL(url).origin);
  const path = location.pathname.replace(/\/$/, '') || '/';
  const publicMatch = /^\/c\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path);
  const auth = startAuth({client, onSession: () => location.replace('/panel')});
  if (auth.handled) { await auth.ready; return; }
  if (path === '/') {
    mount.innerHTML = `<main class="cloud-onboarding"><span class="cloud-onboarding-mark" aria-hidden="true">m.</span><p class="cloud-eyebrow">MOSTRADOR</p><h1>Un lugar para lo que haces.</h1><p>Tus productos, tu marca y un enlace para compartir. Prepara tu catálogo desde el celular y conversa con tus clientes por WhatsApp.</p><a class="cloud-button cloud-primary" href="/entrar">Crear mi catálogo o entrar</a><p class="cloud-landing-note">Cada negocio tiene su propia cuenta y página pública.</p></main>`;
    mount.setAttribute('aria-busy', 'false');
    return;
  }
  if (!publicMatch && path !== '/panel') { notice('No encontramos esta página.', 'Revisa el enlace que compartió el negocio.'); return; }
  if (!publicMatch) {
    const {data, error} = await client.auth.getUser();
    if (error || !data.user) { location.replace('/entrar'); return; }
    window.MostradorUser = data.user;
    client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { window.MostradorAuthLeaving = true; window.MostradorCloud?.reset(); mount.replaceChildren(); document.getElementById('modal-root').replaceChildren(); location.replace('/entrar'); }
    });
  }
  window.MOSTRADOR_CLOUD = {mode: publicMatch ? 'public' : 'admin', slug: publicMatch?.[1]};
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
      await navigator.clipboard.writeText(new URL(href, location.origin).href);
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
      const toast = document.getElementById('toast'); toast.textContent = 'No pudimos cerrar la sesión. Vuelve a intentarlo.'; toast.className = 'toast show error';
      return;
    }
    // SIGNED_OUT clears private UI and performs the single navigation above.
  }
});

boot().catch(error => notice('No pudimos abrir Mostrador.', error?.message || 'Revisa tu conexión y vuelve a intentarlo.'));

