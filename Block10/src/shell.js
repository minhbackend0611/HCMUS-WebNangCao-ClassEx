import clsx from 'clsx';
import { contractVersion, designVersion, entryFor, gateFixture, gateIssues, scenarios, shared, slots, validEvent } from './contract.js';
import { openProductDatabase } from './product-db.js';
import { openSession } from './session.js';

const { id, channel, link } = openSession();
const $ = selector => document.querySelector(selector);
$('#dashboard-link').href = link('./dashboard.html');
const states = {};
const attempts = new Map();
const historyLog = [];
const listeners = new Map();
const selectionListeners = new Set();
const productListeners = new Set();
const disabled = new Set();
const database = openProductDatabase(id);
const sessionKey = 'shoplite:shell:' + id;
let selection = { productId: database.list()[0]?.id ?? null };
let signedIn = sessionStorage.getItem(sessionKey + ':auth') === 'true';
let cart = { count: 0, total: 0 };
let stage = 'healthy';
let scenario = 'H0';
let revision = 0;
let manifest;
let baseline;
let demoManifests;
let remoteCss;
let sequence = 0;

function route() { return location.hash === '#account' ? 'account' : 'shop'; }
function snapshot() {
  return {
    type: 'snapshot', states, stage, scenario, cart, signedIn, route: route(),
    manifest: { id: manifest?.id, remotes: manifest?.remotes }, log: historyLog, products: database.list(),
  };
}
function broadcast() { channel.postMessage(snapshot()); }
function record(remote, attempt, phase, errorCode, detail) {
  historyLog.unshift({
    sequence: ++sequence, timestamp: new Date().toISOString(), remote, phase, errorCode,
    version: attempt?.entry.version ?? null, attemptId: attempt?.id ?? null,
    durationMs: attempt ? Math.round(performance.now() - attempt.start) : 0, detail,
  });
  if (historyLog.length > 100) historyLog.pop();
  broadcast();
}
function updateShell() {
  const isAccount = route() === 'account';
  $('#route-status').textContent = isAccount
    ? (signedIn ? 'Tài khoản demo đã đăng nhập' : 'Tài khoản demo dành cho khách') : 'Cửa hàng';
  const auth = $('#auth');
  auth.hidden = !isAccount;
  auth.textContent = signedIn ? 'Đăng xuất demo' : 'Đăng nhập demo';
  $('#cart-badge').textContent = 'Giỏ: ' + cart.count;
  broadcast();
}
$('#auth').addEventListener('click', () => {
  signedIn = !signedIn;
  sessionStorage.setItem(sessionKey + ':auth', String(signedIn));
  updateShell();
});
window.addEventListener('hashchange', updateShell);

function emit(type, payload, remote = 'shell', attempt) {
  if (attempt?.controller.signal.aborted) return false;
  if (!validEvent(type, payload, database.list())) {
    record(remote, attempt, 'event', 'INVALID_PAYLOAD', { type, payload });
    return false;
  }
  record(remote, attempt, 'event', type, payload);
  if (type === 'product:selected:v1') {
    selection = payload;
    for (const notify of selectionListeners) notify();
  }
  if (type === 'cart:updated:v1') {
    cart = payload;
    updateShell();
  }
  for (const callback of listeners.get(type) ?? []) callback(payload);
  return true;
}

function stop(slot, attempt) {
  if (!attempt || attempt.controller.signal.aborted) return;
  attempt.controller.abort();
  clearTimeout(attempt.timer);
  attempt.host.remove();
  const cleanupCount = attempt.cleanup.size;
  for (const cleanup of [...attempt.cleanup].reverse()) {
    try { cleanup(); } catch (error) { record(slot, attempt, 'cleanup', 'CLEANUP_ERROR', error.message); }
  }
  attempt.cleanup.clear();
  record(slot, attempt, 'cleanup', 'CLEANUP', { cleanupCount });
}
function show(slot, text, fallback = false) {
  const region = $('#' + slot);
  const message = document.createElement('p');
  message.className = clsx({ fallback });
  message.textContent = text;
  message.setAttribute('role', fallback ? 'alert' : 'status');
  region.replaceChildren(message);
  if (fallback) {
    const button = document.createElement('button');
    button.textContent = 'Thử lại';
    button.onclick = () => retry(slot);
    region.append(button);
  }
}
function state(slot, attempt, status, errorCode = null) {
  states[slot] = {
    status, errorCode, attemptId: attempt.id, version: attempt.entry.version,
    durationMs: Math.round(performance.now() - attempt.start), entry: attempt.entry.entry,
  };
  broadcast();
}
function fail(slot, attempt, phase, code, error) {
  if (attempts.get(slot) !== attempt || attempt.controller.signal.aborted) return;
  attempt.loadFailed = code === 'LOAD_FAILURE';
  stop(slot, attempt);
  state(slot, attempt, 'fallback', code);
  show(slot, 'Không tải được ' + { catalog: 'sản phẩm', detail: 'chi tiết sản phẩm', cart: 'giỏ hàng' }[slot] + '.', true);
  record(slot, attempt, phase, code, error?.stack ?? error?.message ?? error);
}
function context(slot, attempt, fault) {
  const signal = attempt.controller.signal;
  function onCleanup(callback) {
    if (signal.aborted) callback();
    else attempt.cleanup.add(callback);
  }
  function subscribe(set, callback) {
    if (signal.aborted) return () => {};
    set.add(callback);
    const remove = () => {
      set.delete(callback);
      attempt.cleanup.delete(remove);
    };
    onCleanup(remove);
    return remove;
  }
  return {
    signal, onCleanup,
    api: {
      products: () => database.list(), snapshot: () => selection,
      sessionId: id, subscribe: callback => subscribe(selectionListeners, callback),
      subscribeProducts: callback => subscribe(productListeners, callback),
    },
    events: {
      emit: (type, payload) => emit(type, payload, slot, attempt),
      on(type, callback) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        return subscribe(listeners.get(type), payload => {
          try { callback(payload); }
          catch (error) { queueMicrotask(() => fail(slot, attempt, 'runtime', 'RUNTIME_FAILURE', error)); }
        });
      },
    },
    demo: {
      failMount: fault.failMount,
      subscribe: callback => subscribe(attempt.renderListeners, callback),
      hasRenderFailure: () => attempt.renderFailure,
    },
    log: (phase, code, detail) => record(slot, attempt, phase, code, detail),
    reportError: error => queueMicrotask(() => fail(slot, attempt, 'runtime', 'RUNTIME_FAILURE', error)),
  };
}

const sleep = duration => new Promise(resolve => setTimeout(resolve, duration));
async function load(slot, entry = manifest.remotes[slot], fault = {}) {
  if (disabled.has(slot)) return;
  const previous = attempts.get(slot);
  stop(slot, previous);
  const host = document.createElement('div');
  host.dataset.remote = slot;
  const shadow = host.attachShadow({ mode: 'open' });
  const stylesheet = document.createElement('style');
  stylesheet.textContent = remoteCss;
  const mountPoint = document.createElement('div');
  shadow.append(stylesheet, mountPoint);
  const attempt = {
    id: (previous?.id ?? 0) + 1, host, entry, start: performance.now(),
    controller: new AbortController(), cleanup: new Set(), renderListeners: new Set(), renderFailure: false,
  };
  attempts.set(slot, attempt);
  show(slot, 'Đang tải…');
  state(slot, attempt, 'loading');
  record(slot, attempt, 'load', 'START', { entry: entry.entry });
  let phase = 'load';
  attempt.timer = setTimeout(() => fail(slot, attempt, phase, 'TIMEOUT'), 3000);
  try {
    if (entry.contractVersion !== contractVersion) {
      fail(slot, attempt, 'contract', 'CONTRACT_MISMATCH', { expected: contractVersion, actual: entry.contractVersion });
      return;
    }
    const url = new URL(entry.entry, document.baseURI);
    if (previous?.loadFailed && previous.entry.entry === entry.entry) {
      url.searchParams.set('attempt', String(attempt.id));
    }
    const module = await import(url.href);
    if (attempt.controller.signal.aborted) {
      record(slot, attempt, 'load', 'STALE_IMPORT');
      return;
    }
    phase = 'contract';
    if (module.contractVersion !== contractVersion ||
        module.version !== entry.version || typeof module.mount !== 'function') {
      fail(slot, attempt, phase, 'CONTRACT_MISMATCH', { expected: contractVersion, actual: module.contractVersion });
      return;
    }
    phase = 'mount';
    const handle = await module.mount(mountPoint, context(slot, attempt, fault));
    if (typeof handle?.unmount !== 'function') throw new Error('Missing unmount()');
    if (fault.delay) await sleep(fault.delay);
    if (attempt.controller.signal.aborted) {
      try { handle.unmount(); } catch (error) { record(slot, attempt, 'cleanup', 'CLEANUP_ERROR', error.message); }
      record(slot, attempt, 'cleanup', 'LATE_RESULT_CLEANED');
      return;
    }
    attempt.cleanup.add(handle.unmount);
    clearTimeout(attempt.timer);
    $('#' + slot).replaceChildren(host);
    state(slot, attempt, 'healthy');
    record(slot, attempt, 'mount', 'READY');
    return attempt;
  } catch (error) {
    if (attempt.controller.signal.aborted) return;
    fail(slot, attempt, phase, phase === 'load' ? 'LOAD_FAILURE' : 'MOUNT_FAILURE', error);
  }
}

function makeManifest(next) {
  return next === 'healthy' ? baseline : demoManifests[next];
}
async function activate(next, faults = {}) {
  stage = next;
  manifest = makeManifest(next);
  record('shell', null, 'manifest', 'ACTIVATED', manifest);
  await Promise.all(slots.map(slot => {
    if (disabled.has(slot)) return;
    const entry = faults[slot]?.entry ?? manifest.remotes[slot];
    if (faults[slot] || states[slot]?.entry !== entry.entry || states[slot]?.status !== 'healthy') {
      return load(slot, entry, faults[slot]);
    }
  }));
}
function retry(slot) {
  if (!manifest || !slots.includes(slot) || disabled.has(slot)) return;
  revision++;
  void load(slot);
}
function setRemoteEnabled(slot, enabled) {
  if (!slots.includes(slot) || typeof enabled !== 'boolean' || enabled === !disabled.has(slot)) return;
  if (enabled) {
    disabled.delete(slot);
    record(slot, attempts.get(slot), 'control', 'REMOTE_ENABLED');
    retry(slot);
    return;
  }
  disabled.add(slot);
  const attempt = attempts.get(slot);
  stop(slot, attempt);
  states[slot] = { ...states[slot], status: 'disabled', errorCode: null, durationMs: null };
  show(slot, 'Remote đang tắt từ dashboard.');
  record(slot, attempt, 'control', 'REMOTE_DISABLED');
}

function changeProduct({ action, value, requestId }) {
  try {
    database.change(action === 'product-delete' ? 'delete' : 'save', value);
  } catch (error) {
    channel.postMessage({ type: 'product-result', requestId, error: error.message });
    return;
  }
  const products = database.list();
  const productId = products.some(product => product.id === selection.productId) ? selection.productId : products[0]?.id ?? null;
  selection = { productId };
  for (const notify of selectionListeners) notify();
  for (const notify of productListeners) notify();
  record('shell', null, 'database', action === 'product-delete' ? 'PRODUCT_DELETED' : value.id ? 'PRODUCT_UPDATED' : 'PRODUCT_CREATED');
  channel.postMessage({ type: 'product-result', requestId });
}

const allHealthy = () => slots.every(slot => states[slot]?.status === 'healthy');
async function runScenario(next) {
  if (!Object.hasOwn(scenarios, next) || (disabled.size && next !== 'H0')) return;
  const current = ++revision;
  scenario = next;
  const healthy = makeManifest('healthy');
  const cartEntry = healthy.remotes.cart;
  const detailEntry = healthy.remotes.detail;
  switch (next) {
    case 'F1':
      await activate('healthy', { cart: { entry: { ...cartEntry, entry: 'remotes/cart/missing/entry.js' } } });
      break;
    case 'F2':
      await activate('healthy', { detail: { delay: 3450 } });
      break;
    case 'F3':
      await activate('healthy', { cart: { failMount: true } });
      break;
    case 'F4': {
      await activate('healthy');
      if (current !== revision) return;
      const attempt = attempts.get('catalog');
      attempt.renderFailure = true;
      for (const notify of attempt.renderListeners) notify();
      break;
    }
    case 'F5':
      await activate('healthy', { detail: { entry: { ...detailEntry, version: 'v1-incompatible', contractVersion: 99, entry: entryFor('detail', 'v1-incompatible') } } });
      if (current === revision) emit('cart:add:v1', { productId: 'p1', quantity: 0 });
      break;
    case 'F6': {
      const slow = activate('healthy', { detail: { delay: 850 } });
      await sleep(150);
      if (current !== revision) return;
      const product = database.list()[1] ?? database.list()[0];
      if (product) emit('product:selected:v1', { productId: product.id });
      await Promise.all([slow, load('detail')]);
      break;
    }
    case 'F7': {
      const issues = gateIssues(gateFixture);
      record('shell', null, 'gate', 'GATE_REJECTED', issues);
      record('shell', null, 'gate', 'GATE_PASSED', gateIssues({
        ...gateFixture, sharedVersion: shared.clsx, designVersion, scopedCss: true,
      }));
      break;
    }
    case 'F8':
      await activate('bad-release');
      break;
    default:
      disabled.clear();
      await activate('healthy');
  }
}

const nextStage = { healthy: 'expand', expand: 'migrate', migrate: 'contract' };
channel.addEventListener('message', ({ data }) => {
  if (data?.type === 'hello') { broadcast(); return; }
  if (!baseline || data?.type !== 'command') return;
  if (data.action === 'scenario') void runScenario(data.value);
  if (data.action === 'retry') retry(data.value);
  if (data.action === 'remote') setRemoteEnabled(data.value?.slot, data.value?.enabled);
  if (data.action === 'product-save' || data.action === 'product-delete') changeProduct(data);
  if (data.action === 'stage' && allHealthy() && data.value === nextStage[stage] &&
      (data.value !== 'contract' || data.confirmed === true)) {
    revision++;
    scenario = 'H0';
    void activate(data.value);
  }
  if (data.action === 'probe' && allHealthy() && ['expand', 'migrate', 'contract'].includes(stage)) {
    const product = database.list()[0];
    if (product && data.value === 'legacy') emit('cart:add:v1', { productId: product.id, quantity: 1 });
    if (product && data.value === 'sku') emit('cart:add:v1', { sku: product.sku, quantity: 1 });
  }
  if (data.action === 'rollback' && stage === 'bad-release') {
    record('shell', null, 'manifest', 'ROLLBACK', { from: manifest.id, to: baseline.id });
    sessionStorage.setItem(sessionKey + ':rollback', manifest.id);
    location.reload();
  }
});
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  clearInterval(heartbeat);
  for (const [slot, attempt] of attempts) stop(slot, attempt);
  channel.close();
});
const heartbeat = setInterval(broadcast, 2000);
updateShell();

async function bootstrap() {
  try {
    const [manifestResponse, cssResponse, demoResponse] = await Promise.all([
      fetch('./manifest.json', { cache: 'no-store' }), fetch('./remote.css'), fetch('./demo-manifests.json'),
    ]);
    if (!manifestResponse.ok || !cssResponse.ok || !demoResponse.ok) throw new Error('Manifest hoặc CSS không khả dụng');
    baseline = await manifestResponse.json();
    demoManifests = await demoResponse.json();
    remoteCss = await cssResponse.text();
    const rolledBack = sessionStorage.getItem(sessionKey + ':rollback');
    if (rolledBack) {
      sessionStorage.removeItem(sessionKey + ':rollback');
      record('shell', null, 'manifest', 'ROLLBACK_RELOADED', { from: rolledBack, to: baseline.id });
    }
    await activate('healthy');
  } catch (error) {
    record('shell', null, 'boot', 'BOOT_FAILURE', error.message);
    for (const slot of slots) show(slot, 'Không thể khởi động ShopLite.');
  }
}
void bootstrap();
