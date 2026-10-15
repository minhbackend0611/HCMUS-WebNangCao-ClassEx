const $ = (id) => document.getElementById(id);
let access = '',
  expires = 0,
  savedAccess = '',
  savedExpires = 0,
  tokenNumber = 0,
  currentGeneration = 0,
  currentMode = 'refresh',
  busy = false,
  polling = false,
  lastState = null,
  selectedCall = '',
  followLatest = true,
  scenarioView = null;
const labels = {
  'baseline-direct': 'Baseline · gọi thẳng Inventory không ký',
  'business-success': 'Nghiệp vụ · đủ hàng',
  'business-insufficient': 'Nghiệp vụ · thiếu hàng',
  'inventory-missing': 'Inventory · thiếu chữ ký',
  'inventory-bad-signature': 'Inventory · sai chữ ký',
  'inventory-tamper': 'Inventory · sửa body sau khi ký',
  'inventory-replay': 'Inventory · replay request',
  'inventory-concurrent-replay': 'Inventory · replay đồng thời',
  'inventory-stale': 'Inventory · timestamp cũ',
  'inventory-future': 'Inventory · timestamp tương lai',
  'inventory-unknown-kid': 'Inventory · kid lạ',
  'inventory-wrong-key': 'Inventory · khóa sai',
  'inventory-wrong-method': 'Inventory · ký sai method',
  'inventory-wrong-path': 'Inventory · ký sai path',
  'inventory-ed25519': 'Inventory · chữ ký Ed25519 hợp lệ',
  'inventory-ed25519-wrong-key': 'Inventory · Ed25519 sai khóa',
  'inventory-persistence': 'Inventory · nonce tồn tại sau restart',
  'inventory-timeout': 'Nghiệp vụ · timeout không trừ kho',
  'login-invalid': 'Login · sai password / user không tồn tại',
  'jwt-missing': 'JWT · thiếu token',
  'jwt-bad-signature': 'JWT · sai chữ ký',
  'jwt-none': 'JWT · alg=none',
  'jwt-expired': 'JWT · hết hạn, gọi token cũ trực tiếp',
  'jwt-issuer': 'JWT · sai issuer',
  'jwt-audience': 'JWT · sai audience',
  'refresh-rotation': 'Refresh · rotation A → B',
  'refresh-reuse': 'Refresh · reuse A thu hồi cả family',
  'refresh-logout': 'Refresh · từ chối sau logout',
  'refresh-expired': 'Refresh · hết hạn',
  'refresh-concurrent': 'Refresh · hai request đồng thời',
  'refresh-persistence': 'Refresh · thu hồi tồn tại sau restart',
  'logout-access-valid': 'Logout · JWT offline còn dùng đến exp',
  'key-rotation': 'Ed25519 · xoay K1 → K2 với traffic thật',
  'inventory-unavailable': 'Nghiệp vụ · Inventory dừng',
  'origin-rejected': 'CSRF · Origin khác bị từ chối',
};
for (const [value, text] of Object.entries(labels)) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = text;
  $('scenario').append(option);
}

function notice(text, error = false) {
  $('notice').textContent = text;
  $('notice').className = error ? 'error' : 'success';
}
function clearSession() {
  access = '';
  expires = 0;
  $('session-state').textContent = 'Chưa đăng nhập';
  $('token-label').textContent = 'Chưa có access token';
  $('expiry').textContent = 'Token cũ nếu còn hạn vẫn được API kiểm offline.';
  renderToken();
}
function decodeToken(token) {
  try {
    const parts = token.split('.');
    return {
      header: JSON.parse(atob(parts[0].replace(/-/g, '+').replace(/_/g, '/'))),
      claims: JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))),
    };
  } catch {
    return null;
  }
}
function setToken(data) {
  access = data.accessToken;
  expires = data.expiresAt;
  savedAccess = access;
  savedExpires = expires;
  tokenNumber++;
  $('session-state').textContent = 'Đã đăng nhập';
  $('token-label').textContent =
    'Access ' + String.fromCharCode(65 + ((tokenNumber - 1) % 26)) + ' · đã che';
  $('expiry').textContent =
    'Hết hạn ' + new Date(expires * 1000).toLocaleTimeString('vi-VN') + ' · exp ' + expires;
  renderToken();
}
function renderToken() {
  const parsed = decodeToken(access);
  renderData(
    parsed
      ? {
          algorithm: parsed.header.alg,
          kid: parsed.header.kid,
          sub: parsed.claims.sub,
          iss: parsed.claims.iss,
          aud: parsed.claims.aud,
          exp: parsed.claims.exp,
        }
      : null,
    $('jwt-info'),
  );
}
const fieldNames = {
  bodyAtSigning: 'Body lúc tạo chữ ký',
  bodyActuallySent: 'Body thực sự gửi',
  signedHash: 'Hash của body lúc ký',
  inventoryHash: 'Hash Inventory tự tính',
  hashesMatch: 'Hai hash khớp nhau',
  bodyObserved: 'Nội dung server quan sát',
  before: 'Trước xử lý',
  after: 'Sau xử lý',
  stock: 'Tồn kho A1',
  reservations: 'Lượt giữ hàng',
  nonces: 'Nonce đã lưu',
  method: 'Method',
  path: 'Đường dẫn',
  durationMs: 'Thời gian (ms)',
  keyType: 'Loại khóa',
  hasPrivateKeyEnv: 'Inventory có private key trong env',
  source: 'Nguồn cấu hình',
  signer: 'Khóa Order đang ký',
  nonceCount: 'Số nonce trong DB',
  accessTtl: 'TTL access token (giây)',
  keyMaterial: 'Inventory giữ loại khóa',
  privateKeyAtInventory: 'Inventory có private key',
  sku: 'SKU',
  quantity: 'Số lượng',
  status: 'Trạng thái',
  orderId: 'Mã đơn',
  reservationId: 'Mã giữ hàng',
  reserved: 'Giữ hàng thành công',
  available: 'Tồn kho còn lại',
  accessToken: 'Access JWT',
  tokenType: 'Kiểu token',
  expiresAt: 'Hết hạn',
  expiresIn: 'Thời hạn (giây)',
  exp: 'Hết hạn JWT',
  sub: 'Người dùng (sub)',
  iss: 'Bên phát (iss)',
  aud: 'Đối tượng nhận (aud)',
  algorithm: 'Thuật toán',
  kid: 'Tên khóa (kid)',
  error: 'Lỗi',
  code: 'Mã lỗi',
  message: 'Thông báo',
  signature: 'Chữ ký',
  issuer: 'Issuer thực tế',
  expectedIssuer: 'Issuer yêu cầu',
  audience: 'Audience thực tế',
  expectedAudience: 'Audience yêu cầu',
  verifiedAt: 'Đã xác minh lúc',
  subject: 'Danh tính đã xác minh',
  offline: 'Kiểm JWT offline',
  family: 'Refresh family',
  oldTokenLabel: 'Token cũ',
  newTokenLabel: 'Token mới',
  oldRevoked: 'Đã thu hồi token cũ',
  familyRevoked: 'Đã thu hồi family',
  tokenLabel: 'Nhãn refresh',
  storage: 'Lưu trong DB',
  verifierTime: 'Đồng hồ Inventory',
  signedTimestamp: 'Timestamp trong chữ ký',
  clockSkewSeconds: 'Độ lệch (giây)',
  windowSeconds: 'Cửa sổ cho phép ± giây',
  result: 'Kết quả',
  comparison: 'Hàm kiểm chữ ký',
  nonce: 'Nonce',
  retentionSeconds: 'Giữ nonce (giây)',
  bodyHash: 'SHA-256 body',
  trustedKids: 'Public key đang tin',
  allowedAlgorithms: 'Thuật toán cho phép',
  usedDummyHash: 'Dùng dummy hash',
  matched: 'Mật khẩu khớp',
  cost: 'Bcrypt cost',
  reason: 'Lý do trong log',
  checkedAt: 'Kiểm tra lúc',
  failedClaim: 'Claim bị từ chối',
  accessPolicy: 'Policy access JWT',
  familyExpiresAt: 'Family hết hạn',
};
function human(value, key) {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  if (Array.isArray(value))
    return value.length && typeof value[0] === 'object'
      ? value.length + ' bản ghi'
      : value.join(', ') || 'Không có';
  if (
    [
      'exp',
      'expiresAt',
      'verifiedAt',
      'checkedAt',
      'verifierTime',
      'familyExpiresAt',
      'createdAt',
      'revokedAt',
    ].includes(key) &&
    typeof value === 'number'
  )
    return new Date(value * 1000).toLocaleString('vi-VN') + ' · ' + value;
  const terms = {
    valid: 'Hợp lệ',
    invalid: 'Không hợp lệ',
    not_checked: 'Chưa thực hiện',
    stored: 'Đã ghi vào DB',
    already_seen: 'Nonce đã được dùng',
    reserved: 'Giữ hàng thành công',
    insufficient: 'Không đủ hàng',
    replay: 'Request đã phát lại',
    revoked: 'Đã thu hồi',
    active: 'Đang hiệu lực',
    expired: 'Hết hạn',
    bad_signature: 'Chữ ký không khớp',
    timestamp_outside_window: 'Ngoài cửa sổ thời gian',
    unknown_kid: 'kid không được tin cậy',
    refresh_reuse: 'Dùng lại refresh đã rotation',
  };
  return terms[value] ? terms[value] + ' · ' + value : String(value);
}
function renderData(value, container) {
  container.replaceChildren();
  if (value === undefined || value === null || value === '') {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'Không có dữ liệu ở bước này.';
    container.append(p);
    return;
  }
  if (typeof value !== 'object') {
    const p = document.createElement('p');
    p.className = 'plain-value';
    p.textContent = String(value);
    container.append(p);
    return;
  }
  const dl = document.createElement('dl');
  dl.className = 'property-list';
  function add(obj, prefix = '') {
    for (const [key, v] of Object.entries(obj)) {
      if (v === undefined) continue;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        add(v, prefix + (fieldNames[key] || key) + ' / ');
        continue;
      }
      const dt = document.createElement('dt'),
        dd = document.createElement('dd');
      dt.textContent = prefix + (fieldNames[key] || key);
      dd.textContent = human(v, key);
      dl.append(dt, dd);
    }
  }
  add(value);
  container.append(dl);
}
function simpleTable(title, items, columns) {
  const section = document.createElement('section');
  section.className = 'db-table';
  const h = document.createElement('h3');
  h.textContent = title;
  section.append(h);
  if (!items?.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'Chưa có bản ghi.';
    section.append(p);
    return section;
  }
  const wrap = document.createElement('div');
  wrap.className = 'table-scroll';
  const table = document.createElement('table'),
    tr = document.createElement('tr');
  for (const [, label] of columns) {
    const th = document.createElement('th');
    th.textContent = label;
    tr.append(th);
  }
  const head = document.createElement('thead');
  head.append(tr);
  table.append(head);
  const body = document.createElement('tbody');
  for (const item of items) {
    const row = document.createElement('tr');
    for (const [key] of columns) {
      const td = document.createElement('td');
      td.textContent = human(item[key], key);
      row.append(td);
    }
    body.append(row);
  }
  table.append(body);
  wrap.append(table);
  section.append(wrap);
  return section;
}
const eventTitles = {
  'http-in': 'Nhận HTTP request',
  'http-out': 'Trả HTTP response',
  'password-checked': 'So sánh mật khẩu bằng bcrypt',
  'refresh-issued': 'Lưu hash refresh token và tạo family',
  login: 'Đăng nhập và phát access JWT',
  'jwt-accepted': 'JWT đã được xác minh',
  'auth-rejected': 'Từ chối xác thực',
  'inventory-send': 'Order gửi request tới Inventory',
  'signature-checked': 'Inventory kiểm chữ ký / timestamp / kid',
  'nonce-checked': 'Inventory kiểm và ghi nonce',
  reservation: 'Kết quả giữ hàng tại Inventory',
  'inventory-call': 'Order nhận kết quả từ Inventory',
  'order-response': 'Order tạo kết quả nghiệp vụ',
  refresh: 'Rotation refresh token trong transaction',
  logout: 'Logout / thu hồi family',
  'trust-updated': 'Cập nhật public key tin cậy',
  'signer-updated': 'Đổi khóa ký tại Order',
  'access-ttl-updated': 'Thay TTL cho token phát tiếp theo',
};
function renderEvents(events, container) {
  container.replaceChildren();
  if (!events.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'Chưa quan sát được event server cho request này.';
    container.append(p);
    return;
  }
  for (const e of events) {
    const card = document.createElement('article');
    card.className = 'event-card';
    const head = document.createElement('div');
    head.className = 'event-heading';
    const h = document.createElement('strong');
    h.textContent =
      (e.service === 'order' ? 'Order' : 'Inventory') + ' · ' + (eventTitles[e.event] || e.event);
    const time = document.createElement('small');
    time.textContent = new Date(e.timestamp).toLocaleTimeString('vi-VN');
    head.append(h, time);
    card.append(head);
    const data = { ...e };
    for (const k of ['sequence', 'timestamp', 'service', 'event', 'requestId', 'canonical'])
      delete data[k];
    if (e.event === 'http-in' || e.event === 'http-out') {
      delete data.headers;
      delete data.body;
      data.bodyObserved = e.body;
    }
    const content = document.createElement('div');
    renderData(data, content);
    card.append(content);
    container.append(card);
  }
}
function renderDatabase(state) {
  const area = $('db-evidence');
  area.replaceChildren();
  const snapshot = state.snapshot;
  $('database-label').textContent = 'run ' + state.databaseLabel;
  const overview = document.createElement('div');
  overview.className = 'db-config';
  renderData(
    {
      signer: snapshot.signingKid || 'Chưa ký',
      trustedKids: snapshot.trustedKids,
      nonceCount: snapshot.nonces,
      accessTtl: snapshot.accessTtl,
      keyMaterial: snapshot.credentialStorage?.keyType,
      privateKeyAtInventory: snapshot.credentialStorage?.hasPrivateKeyEnv,
    },
    overview,
  );
  area.append(overview);
  area.append(
    simpleTable('Order API · bảng orders', snapshot.recentOrders, [
      ['id', 'Order ID'],
      ['sku', 'SKU'],
      ['quantity', 'Số lượng'],
      ['userId', 'Người đặt'],
      ['createdAt', 'Tạo lúc'],
    ]),
    simpleTable('Inventory · bảng reservations', snapshot.recentReservations, [
      ['id', 'Reservation ID'],
      ['sku', 'SKU'],
      ['quantity', 'Số lượng'],
      ['createdAt', 'Tạo lúc'],
    ]),
    simpleTable('Order API · refresh_tokens (chỉ nhãn hash)', snapshot.refreshTokens, [
      ['label', 'Hash label'],
      ['hashStorage', 'Dữ liệu lưu trong DB'],
      ['family', 'Family'],
      ['status', 'Trạng thái'],
      ['replacedBy', 'Thay bằng'],
      ['revokedAt', 'Thu hồi lúc'],
      ['expiresAt', 'Hết hạn'],
    ]),
    simpleTable('Inventory · nonce đã ghi', snapshot.recentNonces, [
      ['nonceLabel', 'Nonce'],
      ['expiresAt', 'Giữ đến'],
    ]),
    simpleTable('Order API · user store', snapshot.users, [
      ['id', 'User ID'],
      ['username', 'Username'],
      ['passwordStorage', 'Mật khẩu lưu dạng'],
    ]),
  );
}
function renderLive(state) {
  const calls = state.calls || [];
  const history = $('call-history');
  const oldValue = selectedCall;
  if (followLatest || !calls.some((c) => c.id === selectedCall))
    selectedCall = calls.at(-1)?.id || '';
  history.replaceChildren();
  if (!calls.length) {
    const option = document.createElement('option');
    option.textContent = 'Chưa có request';
    history.append(option);
  }
  for (const c of [...calls].reverse()) {
    const option = document.createElement('option');
    option.value = c.id;
    option.textContent =
      (c.status ? (c.method === 'IPC' ? 'IPC · đã nhận ACK' : 'HTTP ' + c.status) : 'Đang gửi') +
      ' · ' +
      c.purpose;
    history.append(option);
  }
  history.value = selectedCall;
  const call = calls.find((c) => c.id === selectedCall);
  if (!call) {
    $('live-status').textContent = 'Chưa có request để quan sát.';
    $('trace').replaceChildren();
    return;
  }
  $('live-status').textContent =
    (call.status
      ? call.method === 'IPC'
        ? 'IPC · đã nhận ACK'
        : 'HTTP ' + call.status
      : 'Đang xử lý') +
    ' · ' +
    call.method +
    ' ' +
    call.path +
    ' · ' +
    (call.durationMs ?? '…') +
    ' ms';
  $('live-status').className = 'live-status ' + (call.status >= 400 ? 'bad' : 'good');
  $('trace-title').textContent = call.purpose;
  $('trace-request').textContent =
    'Request ID: ' + call.id + ' · ' + (call.source || 'Cấu hình service qua IPC');
  renderData(call.request, $('sent-request'));
  renderData(call.response, $('received-response'));
  renderData(call.jwtObserved, $('request-jwt-observed'));
  renderData(call.issuedJwtObserved, $('issued-jwt-observed'));
  renderData(call.headers, $('sent-headers'));
  renderData(call.responseHeaders, $('response-headers'));
  const subset = state.events.filter((e) => e.requestId === call.id);
  const stages = $('flow-evidence');
  stages.replaceChildren();
  for (const [name, observed] of [
    ['Order API', subset.some((e) => e.service === 'order')],
    ['Inventory', subset.some((e) => e.service === 'inventory')],
  ]) {
    const badge = document.createElement('span');
    badge.className = observed ? 'observed' : 'not-observed';
    badge.textContent =
      name + ': ' + (observed ? 'có log xử lý' : 'không có lời gọi được ghi nhận');
    stages.append(badge);
  }
  const proof = $('signing-proof');
  proof.replaceChildren();
  proof.hidden = !call.signing;
  if (call.signing) {
    const h = document.createElement('h3');
    h.textContent = 'Đối chiếu dữ liệu đã ký với dữ liệu Inventory nhận';
    proof.append(h);
    const data = document.createElement('div');
    const received = subset.find(
      (e) => e.event === 'signature-checked' || e.event === 'reservation',
    );
    const signedHash = call.signing.canonicalSigned?.split('\n').at(-1);
    renderData(
      {
        algorithm: call.signing.algorithm,
        kid: call.signing.kid,
        bodyAtSigning: call.signing.bodySigned,
        bodyActuallySent: call.request,
        signedHash,
        inventoryHash: received?.bodyHash,
        hashesMatch: received?.bodyHash ? received.bodyHash === signedHash : undefined,
      },
      data,
    );
    proof.append(data);
  }

  const snap = $('live-snapshot');
  snap.replaceChildren(
    humanSnapshotTable([
      ['Trước khi gửi request đang chọn', call.before],
      ['Sau khi nhận response của request này', call.after],
    ]),
  );
  const note = document.createElement('p');
  note.className = 'snapshot-delta';
  note.textContent =
    snapshotDelta(call.before, call.after) +
    (call.concurrent
      ? ' Request đồng thời: snapshot có thể bao gồm tác động của lời gọi khác.'
      : '');
  snap.append(note);
  renderEvents(subset, $('trace'));
  const signed = subset.find((e) => e.canonical) || call.signing;
  $('canonical').textContent =
    signed?.canonical || signed?.canonicalSigned || 'Request này không có chuỗi ký nội bộ.';
  $('events').textContent = JSON.stringify(subset, null, 2);
  $('wire-json').textContent = JSON.stringify(call, null, 2);
}
async function api(url, body, extra = {}) {
  const headers = {
    'content-type': 'application/json',
    'x-request-id': crypto.randomUUID(),
    'x-demo-purpose': encodeURIComponent(extra.purpose || url),
    ...extra.headers,
  };
  const token = Object.prototype.hasOwnProperty.call(extra, 'token') ? extra.token : access;
  if (url === '/orders' && token) headers.authorization = 'Bearer ' + token;
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body ?? {}) });
  let data;
  try {
    data = await r.json();
  } catch {
    data = {};
  }
  return { status: r.status, data };
}
function clearLiveEvidence() {
  for (const id of [
    'sent-request',
    'received-response',
    'sent-headers',
    'response-headers',
    'request-jwt-observed',
    'issued-jwt-observed',
    'flow-evidence',
    'live-snapshot',
    'trace',
  ])
    $(id).replaceChildren();
  $('signing-proof').replaceChildren();
  $('signing-proof').hidden = true;
  $('canonical').textContent = 'Chưa có lời gọi nội bộ.';
  $('events').textContent = 'Chưa có log.';
  $('wire-json').textContent = 'Chưa có dữ liệu.';
  $('trace-title').textContent = 'Lần chạy thực tế';
  $('trace-request').textContent = 'Database đã làm mới. Gửi một request để bắt đầu lượt demo mới.';
  $('order-result').textContent = 'Chưa gửi request.';
  $('sku').value = 'A1';
  $('quantity').value = '2';
  $('ttl').value = '120';
  $('auto-refresh').checked = false;
}
async function poll(force = false) {
  if (polling || (busy && !force)) return;
  polling = true;
  try {
    const r = await fetch('/lab/state');
    if (!r.ok) return;
    const state = await r.json();
    if (currentGeneration && currentGeneration !== state.generation) {
      clearSession();
      savedAccess = '';
      savedExpires = 0;
      tokenNumber = 0;
      clearLiveEvidence();
      selectedCall = '';
      followLatest = true;
    }
    if (currentGeneration !== state.generation) $('mode').value = state.mode;
    currentGeneration = state.generation;
    currentMode = state.mode;
    lastState = state;
    for (const key of ['stock', 'reservations', 'orders']) $(key).textContent = state.snapshot[key];
    $('connection').textContent = 'SERVICES ĐANG CHẠY';
    $('client-credential').textContent = state.hasJwt ? 'Bearer access JWT' : 'Chưa xác thực';
    $('service-credential').textContent =
      state.mode === 'baseline'
        ? 'Không chữ ký'
        : state.mode === 'asymmetric'
          ? 'Ed25519 · kid'
          : 'HMAC-SHA256';
    for (const button of document.querySelectorAll('[data-requires]'))
      button.disabled =
        button.dataset.requires === 'jwt'
          ? !state.hasJwt
          : button.dataset.requires === 'refresh'
            ? !state.hasRefresh
            : state.mode !== 'asymmetric';
    $('username').disabled = !state.hasJwt;
    $('password').disabled = !state.hasJwt;
    renderDatabase(state);
    renderLive(state);
  } catch {
    notice('Không đọc được services.', true);
  } finally {
    polling = false;
  }
}
async function perform(fn) {
  if (busy) return;
  busy = true;
  notice('Đang gửi thao tác tới services hiện hành…');
  $('user-actions').disabled = true;
  $('reset-database').disabled = true;
  try {
    await fn();
  } catch (e) {
    notice(e.message || 'Không kết nối được services.', true);
  } finally {
    followLatest = true;
    busy = false;
    $('user-actions').disabled = false;
    $('reset-database').disabled = false;
    await poll(true);
  }
}
async function login(username, password, purpose) {
  $('username').value = username;
  $('password').value = password;
  const r = await api('/login', { username, password }, { purpose });
  if (r.status === 200) {
    setToken(r.data);
    notice('Login thành công. Xem bcrypt, JWT và refresh family trong log/DB.');
  } else notice('Login bị từ chối · HTTP ' + r.status, true);
}
async function submitOrder(
  input,
  token = access,
  purpose = 'Đặt hàng bằng input hiện tại',
  allowRefresh = true,
) {
  $('sku').value = input.sku;
  $('quantity').value = input.quantity;
  let r = await api('/orders', input, { token, purpose });
  if (allowRefresh && r.status === 401 && $('auto-refresh').checked && token === access) {
    const refreshed = await refresh();
    if (refreshed)
      r = await api('/orders', input, { purpose: 'Gửi lại order sau khi refresh access JWT' });
  }
  $('order-result').textContent =
    'HTTP ' + r.status + ' · ' + (r.data.error?.code || r.data.status || 'Đã xử lý');
  notice(
    'Order trả HTTP ' + r.status + '. Xem request/response, log và SQLite bên cạnh.',
    r.status >= 400,
  );
}
async function refresh() {
  const r = await api(
    '/refresh',
    {},
    { purpose: 'Đổi refresh hiện tại để lấy access JWT mới (rotation)' },
  );
  if (r.status === 200) {
    setToken(r.data);
    notice('Refresh thành công. Đối chiếu oldRevoked, replacedBy và family trong DB.');
    return true;
  }
  clearSession();
  notice('Refresh bị từ chối · HTTP ' + r.status, true);
  return false;
}
async function liveAction(action) {
  const r = await api('/lab/live', { action, sku: 'A1', quantity: 2 }, { purpose: action });
  if (r.status !== 200)
    throw new Error(
      r.data.error?.code === 'LOGIN_THEN_REFRESH_FIRST'
        ? 'Cần đăng nhập rồi bấm Refresh một lần trước khi dùng lại A.'
        : r.data.error?.code || 'Không thực hiện được thao tác',
    );
  notice(
    'Đã thực hiện trên services/database hiện hành. Xem status thực tế trong lịch sử request.',
  );
}
$('login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  perform(() =>
    login($('username').value, $('password').value, 'Đăng nhập bằng thông tin đã nhập'),
  );
});
$('order-form').addEventListener('submit', (e) => {
  e.preventDefault();
  perform(() => submitOrder({ sku: $('sku').value, quantity: Number($('quantity').value) }));
});
$('refresh').addEventListener('click', () => perform(refresh));
$('logout').addEventListener('click', () =>
  perform(async () => {
    savedAccess = access || savedAccess;
    savedExpires = expires || savedExpires;
    const r = await api('/logout', {}, { purpose: 'Đăng xuất: thu hồi refresh family hiện tại' });
    clearSession();
    notice(
      'Logout HTTP ' + r.status + '. Có thể thử JWT cũ sau logout để chứng minh policy offline.',
    );
  }),
);
for (const button of document.querySelectorAll('[data-quantity]'))
  button.addEventListener('click', () =>
    perform(() =>
      submitOrder(
        { sku: 'A1', quantity: Number(button.dataset.quantity) },
        access,
        'Đặt A1 số lượng ' + button.dataset.quantity + ' bằng nút kịch bản',
      ),
    ),
  );
for (const button of document.querySelectorAll('[data-live]'))
  button.addEventListener('click', () => perform(() => liveAction(button.dataset.live)));
for (const button of document.querySelectorAll('[data-action]'))
  button.addEventListener('click', () =>
    perform(async () => {
      const action = button.dataset.action;
      if (action === 'login-correct')
        return login('student', 'Block04-demo-123!', 'Login bằng tài khoản demo đúng');
      if (action === 'login-wrong')
        return login('student', 'wrong-password', 'Login user có thật nhưng sai mật khẩu');
      if (action === 'login-unknown')
        return login('unknown-user', 'wrong-password', 'Login user không tồn tại');
      if (action === 'sku-unknown')
        return submitOrder({ sku: 'UNKNOWN-SKU', quantity: 2 }, access, 'Đặt SKU không tồn tại');
      if (action === 'refresh-reuse') return liveAction('refresh-reuse');
      if (action === 'old-access') {
        if (!savedAccess) throw new Error('Đăng nhập trước để giữ một access JWT.');
        return submitOrder(
          { sku: 'A1', quantity: 1 },
          savedAccess,
          'Dùng access JWT cũ còn hạn sau logout',
        );
      }
      if (action === 'jwt-missing')
        return submitOrder({ sku: 'A1', quantity: 2 }, null, 'Đặt hàng không gửi Bearer JWT');
      if (!access) throw new Error('Đăng nhập để lấy một JWT thật trước.');
      if (action === 'jwt-expired') {
        if (Date.now() < expires * 1000)
          throw new Error('JWT còn hạn. Đợi về 0s hoặc chọn TTL 5 giây rồi đăng nhập lại.');
        return submitOrder(
          { sku: 'A1', quantity: 2 },
          access,
          'Gọi trực tiếp bằng access JWT đã hết hạn',
          false,
        );
      }
      let token = access,
        parts = token.split('.');
      if (action === 'jwt-none')
        token = btoa(JSON.stringify({ alg: 'none' })).replace(/=/g, '') + '.' + parts[1] + '.';
      else
        token =
          parts[0] + '.' + parts[1] + '.' + (parts[2][0] === 'A' ? 'B' : 'A') + parts[2].slice(1);
      return submitOrder(
        { sku: 'A1', quantity: 2 },
        token,
        action === 'jwt-none' ? 'JWT alg=none, không có chữ ký' : 'JWT bị sửa chữ ký',
      );
    }),
  );
$('apply-ttl').addEventListener('click', () =>
  perform(async () => {
    const r = await api('/lab/live', { action: 'ttl', seconds: Number($('ttl').value) });
    if (r.status !== 200) throw new Error('Không đổi được TTL.');
    notice('TTL đã đổi cho token phát tiếp theo. Bấm Đúng tài khoản để nhận token mới.');
  }),
);
$('apply-mode').addEventListener('click', () =>
  perform(async () => {
    const r = await api('/lab/mode', { mode: $('mode').value });
    if (r.status !== 200) throw new Error('Không đổi được mốc.');
    $('reset-result').hidden = true;
    clearSession();
    savedAccess = '';
    notice('Đã đổi mốc, khởi tạo database và phiên demo mới.');
  }),
);
$('reset-database').addEventListener('click', () =>
  perform(async () => {
    const r = await api('/lab/reset', {}, { purpose: 'Khởi tạo lại database để demo manual' });
    if (r.status !== 200) throw new Error('Không reset được database. Hãy kiểm tra services.');
    clearSession();
    savedAccess = '';
    savedExpires = 0;
    tokenNumber = 0;
    clearLiveEvidence();
    selectedCall = '';
    followLatest = true;
    const receipt = r.data;
    $('reset-result').hidden = false;
    $('reset-summary').textContent =
      'Đã reset lúc ' +
      new Date(receipt.resetAt).toLocaleTimeString('vi-VN') +
      ' · mốc ' +
      receipt.mode +
      ' được giữ nguyên.';
    const info = $('reset-details');
    info.replaceChildren(
      humanSnapshotTable([
        ['Database cũ · trước khi reset', receipt.before],
        ['Database mới · sau khi reset', receipt.after],
      ]),
    );
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent =
      'Run cũ: ' +
      receipt.previousDatabase +
      ' → run mới: ' +
      receipt.databaseLabel +
      '. Đã xóa cookie/phiên UI, giữ tài khoản student và các khóa lab.';
    info.append(note);
    notice(
      'Đã reset database demo: tồn kho 10, đơn hàng/giữ hàng/nonce và refresh token về 0. Bạn có thể demo lại.',
    );
  }),
);
$('call-history').addEventListener('change', () => {
  selectedCall = $('call-history').value;
  followLatest = false;
  if (lastState) renderLive(lastState);
});
$('live-trace').addEventListener('click', () => {
  followLatest = true;
  poll(true);
});
function changeTab(name) {
  for (const [key, panel] of [
    ['demo', 'demo-panel'],
    ['checks', 'checks-panel'],
  ]) {
    $(panel).hidden = key !== name;
    $('tab-' + key).setAttribute('aria-selected', String(key === name));
  }
  if (name === 'demo') poll(true);
}
$('tab-demo').addEventListener('click', () => changeTab('demo'));
$('tab-checks').addEventListener('click', () => changeTab('checks'));
function humanSnapshotTable(rows) {
  const wrap = document.createElement('div');
  wrap.className = 'table-scroll';
  const table = document.createElement('table'),
    head = document.createElement('thead'),
    tr = document.createElement('tr');
  for (const label of ['Mốc quan sát', 'Tồn kho A1', 'Lượt giữ hàng', 'Đơn hàng']) {
    const th = document.createElement('th');
    th.textContent = label;
    tr.append(th);
  }
  head.append(tr);
  table.append(head);
  const body = document.createElement('tbody');
  for (const [label, value] of rows) {
    const row = document.createElement('tr');
    const name = document.createElement('td');
    name.textContent = label;
    row.append(name);
    for (const key of ['stock', 'reservations', 'orders']) {
      const td = document.createElement('td');
      td.textContent = Number.isFinite(value?.[key]) ? value[key] : 'Không đọc được';
      row.append(td);
    }
    body.append(row);
  }
  table.append(body);
  wrap.append(table);
  return wrap;
}
function snapshotDelta(before, after) {
  const labels = { stock: 'tồn kho', reservations: 'lượt giữ hàng', orders: 'đơn hàng' };
  const values = Object.keys(labels)
    .filter((key) => Number.isFinite(before?.[key]) && Number.isFinite(after?.[key]))
    .map((key) => {
      const difference = after[key] - before[key];
      return (
        labels[key] +
        ': ' +
        (difference === 0 ? 'không đổi' : (difference > 0 ? '+' : '') + difference)
      );
    });
  return values.length
    ? 'Thay đổi quan sát được — ' + values.join('; ') + '.'
    : 'Không đủ snapshot để so sánh; không suy ra dữ liệu bằng 0.';
}
function renderScenarioSnapshots(data) {
  const area = $('scenario-detail');
  area.replaceChildren();
  const verdict = document.createElement('p');
  verdict.className = 'assertion-verdict ' + (data.passed ? 'pass' : 'fail');
  verdict.textContent = data.passed
    ? 'PASS · Tất cả điều kiện kiểm tra của kịch bản đã đạt.'
    : 'FAIL · Có điều kiện kiểm tra không đạt: ' + (data.failure || 'Xem dữ liệu chi tiết.');
  area.append(verdict);
  const scope = document.createElement('p');
  scope.className = 'muted';
  scope.textContent =
    data.snapshotContext?.scope ||
    'Dữ liệu của cặp services cách ly; không phải tồn kho ở đầu trang.';
  area.append(scope);
  const title = document.createElement('h3');
  title.textContent = 'Đầu và cuối toàn kịch bản';
  area.append(title);
  area.append(
    humanSnapshotTable([
      [data.snapshotContext?.before || 'Trước lời gọi #1', data.before],
      [data.snapshotContext?.after || 'Sau toàn bộ lời gọi', data.after],
    ]),
  );
  const total = document.createElement('p');
  total.className = 'snapshot-delta';
  total.textContent = snapshotDelta(data.before, data.after);
  area.append(total);
  if (data.requests.some((q) => q.concurrent)) {
    const note = document.createElement('p');
    note.className = 'snapshot-warning';
    note.textContent =
      'Có lời gọi chạy đồng thời. Snapshot từng lời gọi có thể bao gồm tác động của lời gọi khác đang chạy; dùng mốc đầu/cuối toàn nhóm để kiểm tra chỉ xử lý một lần.';
    area.append(note);
  }
  if (data.exp) {
    const time = document.createElement('p');
    time.className = 'muted';
    time.textContent =
      'Access JWT hết hạn lúc ' +
      new Date(data.exp * 1000).toLocaleString('vi-VN') +
      ' (exp = ' +
      data.exp +
      ', Unix seconds).';
    area.append(time);
  }
  const heading = document.createElement('h3');
  heading.textContent = 'Trước / sau từng lời gọi';
  area.append(heading);
  for (const q of data.requests) {
    const detail = document.createElement('details');
    detail.className = 'snapshot-call';
    detail.open = data.requests.length <= 4;
    const summary = document.createElement('summary');
    summary.textContent =
      '#' +
      q.step +
      ' · ' +
      q.method +
      ' ' +
      q.path +
      ' → HTTP ' +
      (q.status ?? 'chưa có response') +
      (q.concurrent ? ' · chạy đồng thời' : '');
    detail.append(summary);
    const purpose = document.createElement('p');
    purpose.className = 'muted';
    purpose.textContent = q.purpose;
    detail.append(purpose);
    const beforeLabel =
      'Trước khi gửi #' +
      q.step +
      (q.sentAt ? ' · ' + new Date(q.sentAt).toLocaleTimeString('vi-VN') : '');
    const afterLabel =
      'Sau khi nhận response #' +
      q.step +
      (q.receivedAt ? ' · ' + new Date(q.receivedAt).toLocaleTimeString('vi-VN') : '');
    detail.append(
      humanSnapshotTable([
        [beforeLabel, q.before],
        [afterLabel, q.after],
      ]),
    );
    const delta = document.createElement('p');
    delta.className = 'snapshot-delta';
    delta.textContent = snapshotDelta(q.before, q.after);
    detail.append(delta);
    area.append(detail);
  }
}

$('run-scenario').addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  $('reset-database').disabled = true;
  $('run-scenario').disabled = true;
  $('scenario-summary').textContent = 'Đang chạy request thật và kiểm tra assertions…';
  $('scenario-summary').className = '';
  try {
    const r = await api('/lab/scenario', { name: $('scenario').value });
    if (r.status !== 200) throw new Error();
    const data = r.data;
    scenarioView = data;
    $('scenario-summary').textContent =
      (data.passed ? 'PASS' : 'FAIL') +
      ' · ' +
      labels[data.name] +
      (data.failure ? ' · ' + data.failure : '');
    $('scenario-summary').className = data.passed ? 'pass' : 'fail';
    renderScenarioSnapshots(data);
    $('scenario-json').textContent = JSON.stringify(
      {
        before: data.before,
        snapshotContext: data.snapshotContext,
        requests: data.requests,
        checkpoints: data.checkpoints,
        after: data.after,
        exp: data.exp,
        passed: data.passed,
        failure: data.failure,
      },
      null,
      2,
    );
    const rows = $('scenario-rows');
    rows.replaceChildren();
    for (const q of data.requests) {
      const tr = document.createElement('tr');
      for (const v of [
        '#' + q.step,
        q.target,
        q.method + ' ' + q.path,
        q.purpose,
        q.credential,
        q.status ?? '—',
      ]) {
        const td = document.createElement('td');
        td.textContent = v;
        tr.append(td);
      }
      rows.append(tr);
    }
    $('scenario-log-title').textContent = 'Log services · ' + data.name;
    const chosen = data.events
      .filter(
        (e) =>
          e.event === 'reservation' || e.event === 'order-response' || e.event === 'auth-rejected',
      )
      .at(-1);
    renderEvents(data.events, $('scenario-events'));
    $('scenario-raw-events').textContent = JSON.stringify(data.events, null, 2);
  } catch {
    $('scenario-summary').textContent = 'Không chạy được kịch bản. Kiểm tra services.';
    $('scenario-summary').className = 'fail';
  } finally {
    busy = false;
    $('run-scenario').disabled = false;
    $('reset-database').disabled = false;
  }
});

setInterval(() => {
  $('countdown').textContent = expires
    ? Math.max(0, expires - Math.floor(Date.now() / 1000)) + 's'
    : '—';
}, 250);
setInterval(() => poll(), 1200);
renderToken();
poll();
