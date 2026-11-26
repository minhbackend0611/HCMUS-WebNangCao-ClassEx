import '@shop/ds';
import { createLoader } from './loader.js';

const base = new URL('.', document.baseURI);
const $ = selector => document.querySelector(selector);
const events = new EventTarget();
const supportedMajors = [1];
let manifest;
let user = null;
let badgeRead = 0;

async function api(path, options = {}) {
  const response = await fetch(new URL(path, base), { cache: 'no-store', ...options });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.json();
}

const post = (path, data, signal) => api(path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal,
});

function log(code, attempt, error) {
  if (code === 'READY') return;
  if (error?.name === 'NotSupportedError') console.error(String(error));
  void post('__log/client', {
    code, remote: attempt.remote, version: attempt.version, attemptId: attempt.id,
    route: attempt.route, phase: attempt.phase,
    elapsedMs: Math.round(performance.now() - attempt.start), message: error?.message, errorName: error?.name,
  }).catch(() => {});
}

async function refreshBadge() {
  const latest = ++badgeRead;
  const { count } = await api('api/cart/v1');
  if (latest === badgeRead) $('[data-testid="cart-badge"]').textContent = `Giỏ: ${count}`;
}

function notifyCart() {
  events.dispatchEvent(new Event('cart:changed'));
  void refreshBadge().catch(showError);
}

function showError(error) { $('#feedback').textContent = error.message; }

function navigate(route, query = '') {
  const url = new URL(route + query, base);
  if (url.href === location.href) return;
  history.pushState(null, '', url);
  renderRoute();
}

const load = createLoader({
  region: $('#slot'), log,
  async readManifest(refresh, signal) {
    if (!manifest || refresh) {
      manifest = { ...await api('config/remotes.json', { signal }), supportedMajors };
    }
    return manifest;
  },
  context(signal, onCleanup, reportError) {
    return {
      signal, onCleanup, reportError,
      router: { navigate },
      session: { user },
      query: Object.fromEntries(new URLSearchParams(location.search)),
      api: {
        readCart: () => api('api/cart/v1', { signal }),
        async addToCart(productId) {
          await post('api/cart/v1', { productId }, signal);
          notifyCart();
        },
      },
      onCartChanged(callback) {
        events.addEventListener('cart:changed', callback);
        return () => events.removeEventListener('cart:changed', callback);
      },
    };
  },
});

function renderRoute() {
  const cart = location.pathname.endsWith('/cart');
  $('#page-title').textContent = cart ? 'Giỏ hàng' : 'Sản phẩm';
  $('#feedback').textContent = '';
  void load(cart ? 'cart' : 'catalog');
}

for (const link of document.querySelectorAll('[data-route]')) {
  link.addEventListener('click', event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(link.dataset.route);
  });
}
addEventListener('popstate', renderRoute);

function sessionChanged(session) {
  user = session.user;
  $('#user').textContent = user ?? 'Khách';
  // Clear the old user's UI and abort its reads before reloading the route.
  $('[data-testid="cart-badge"]').textContent = 'Giỏ: 0';
  renderRoute();
  void refreshBadge().catch(showError);
}

for (const button of document.querySelectorAll('[data-login]')) {
  button.addEventListener('click', async () => {
    try { sessionChanged(await post('api/session', { user: button.dataset.login || null })); }
    catch (error) { showError(error); }
  });
}

try { sessionChanged(await api('api/session')); }
catch (error) { showError(error); }
