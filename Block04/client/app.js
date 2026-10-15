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
let activeSection = null,
  actionGroup = null;
const sectionHistory = new Map();
const aliases = { Access: new Map(), Refresh: new Map(), Nonce: new Map(), Family: new Map() };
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
  'jwt-login-only': 'JWT · login và access token, chưa có refresh',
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
  const group =
    value.startsWith('jwt-') || value.startsWith('login-')
      ? 'JWT và login'
      : value.startsWith('refresh-') || value.startsWith('logout-')
        ? 'Refresh / Logout'
        : value.startsWith('key-')
          ? 'Xoay khóa'
          : value.startsWith('inventory-')
            ? 'Chữ ký / vận hành'
            : 'Baseline / nghiệp vụ';
  let optgroup = [...$('scenario').children].find((e) => e.label === group);
  if (!optgroup) {
    optgroup = document.createElement('optgroup');
    optgroup.label = group;
    $('scenario').append(optgroup);
  }
  optgroup.append(option);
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
    const decode = (part) => {
      const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    };
    return { header: decode(parts[0]), claims: decode(parts[1]) };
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
  const area = $('jwt-info');
  area.replaceChildren();
  if (!parsed) {
    renderData(null, area);
    return;
  }
  for (const [title, id, data] of [
    ['Header · thông tin ký token', 'jwt-header', parsed.header],
    ['Payload · toàn bộ claims', 'jwt-claims', parsed.claims],
  ]) {
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = title;
    const fields = document.createElement('div');
    fields.id = id;
    renderData(data, fields);
    section.append(heading, fields);
    area.append(section);
  }
}
const fieldNames = {
  alg: 'Thuật toán (alg)',
  typ: 'Loại token (typ)',
  jti: 'Mã định danh token (jti)',
  nbf: 'Có hiệu lực từ (nbf)',
  iat: 'Cấp lúc (iat)',
  kidSigned: 'kid trong chuỗi được ký',
  methodSigned: 'Method lúc ký',
  pathSigned: 'Path lúc ký',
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
  source: 'Nguồn dữ liệu',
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
  exp: 'Hết hạn JWT (exp)',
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
  tokenLabel: 'Nhãn token',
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
      'iat',
      'nbf',
      'signedTimestamp',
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
  if (typeof value === 'object' && !Object.keys(value).length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'Body rỗng ({})';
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
function renderLive(state) {
  seedAliases(state);
  const calls = (state.calls || []).filter((c) => callSection(c) === activeSection);
  const history = $('call-history');
  if (followLatest || !calls.some((c) => c.id === selectedCall))
    selectedCall = calls.at(-1)?.id || '';
  history.replaceChildren();
  if (!calls.length) {
    const o = document.createElement('option');
    o.textContent = 'Chưa có request trong mục này';
    history.append(o);
  }
  for (const c of [...calls].reverse()) {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent =
      (c.method === 'IPC'
        ? 'IPC'
        : c.status
          ? 'HTTP ' + c.status
          : c.transportError
            ? 'Lỗi kết nối'
            : 'Đang gửi') +
      ' · ' +
      c.purpose;
    history.append(o);
  }
  history.value = selectedCall;
  const call = calls.find((c) => c.id === selectedCall);
  if (!call) {
    emptyEvidence();
    return;
  }
  sectionHistory.set(activeSection, { selectedCall, followLatest });
  const subset = state.events.filter((e) => e.requestId === call.id);
  const group = calls.filter((c) => c.actionGroup && c.actionGroup === call.actionGroup);
  $('group-calls').replaceChildren();
  if (group.length > 1) {
    const label = document.createElement('p');
    label.className = 'muted';
    label.textContent = 'Cùng một thao tác · chọn từng lời gọi:';
    $('group-calls').append(label);
    group.forEach((c, i) => {
      const button = document.createElement('button');
      button.className = 'secondary';
      button.textContent =
        '#' + (i + 1) + ' · ' + c.path + ' · ' + (c.status ?? 'Không có response');
      button.setAttribute('aria-pressed', String(c.id === call.id));
      button.onclick = () => {
        selectedCall = c.id;
        followLatest = false;
        renderLive(state);
      };
      $('group-calls').append(button);
    });
  }
  $('trace-title').textContent = call.purpose;
  $('live-status').textContent =
    call.method === 'IPC'
      ? 'Điều khiển service qua IPC · ' + (call.status === 200 ? 'đã nhận ACK' : 'chưa xác nhận')
      : call.status
        ? 'HTTP ' + call.status + ' · ' + call.method + ' ' + call.path
        : call.transportError || 'Đang xử lý';
  $('live-status').className =
    'live-status ' +
    (call.transportError || call.status >= 400 ? 'bad' : call.status ? 'good' : '');
  renderData(call.request, $('sent-request'));
  renderData(call.response, $('received-response'));
  $('request-jwt-observed').replaceChildren();
  $('issued-jwt-observed').replaceChildren();
  if (['jwt', 'refresh'].includes(activeSection) && call.jwtObserved)
    renderData(
      {
        tokenLabel: alias('Access', call.jwtObserved.tokenLabel),
        algorithm: call.jwtObserved.algorithm,
        source: 'Header decode tại proxy · chưa xác minh',
      },
      $('request-jwt-observed'),
    );
  if (['jwt', 'refresh'].includes(activeSection) && call.issuedJwtObserved)
    renderData(
      {
        tokenLabel: alias('Access', call.issuedJwtObserved.tokenLabel),
        source: 'Access JWT mới được cấp; chưa dùng để gọi Order',
      },
      $('issued-jwt-observed'),
    );
  const stages = $('flow-evidence');
  stages.replaceChildren();
  const origin = document.createElement('span');
  origin.textContent =
    call.method === 'IPC'
      ? 'Lab → điều khiển cấu hình'
      : call.target === 'Inventory'
        ? 'Công cụ lab → Inventory (bỏ qua Order)'
        : 'Browser → Order (qua proxy lab)';
  stages.append(origin);
  for (const [name, service] of [
    ['Order API', 'order'],
    ['Inventory', 'inventory'],
  ]) {
    const observed = subset.some((e) => e.service === service);
    const badge = document.createElement('span');
    badge.className = observed ? 'observed' : 'not-observed';
    badge.textContent = name + ': ' + (observed ? 'có log xử lý' : 'không ghi nhận lời gọi');
    stages.append(badge);
  }
  renderSigning(call, subset);
  renderVerification(call, subset);
  const highlights = subset.filter(
    (e) => !['http-in', 'http-out', 'signature-checked', 'nonce-checked'].includes(e.event),
  );
  renderHighlights(highlights, $('trace'));
  const rejection = subset.find(
    (e) => e.event === 'auth-rejected' || (e.event === 'reservation' && e.status === 401),
  );
  $('internal-reason').textContent = rejection
    ? 'Log nội bộ: ' + human(rejection.reason) + '. Response bên gọi chỉ trả lỗi xác thực chung.'
    : call.transportError
      ? 'Không nhận được HTTP response từ service; không suy ra xác thực thành công hay thất bại.'
      : '';
  const snap = $('live-snapshot');
  snap.replaceChildren();
  if (
    ['baseline', 'signature', 'jwt', 'rotation'].includes(activeSection) &&
    call.path !== '/login' &&
    call.method !== 'IPC'
  ) {
    snap.append(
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
        ? ' Có request đồng thời; snapshot từng lời gọi có thể gồm tác động của lời gọi khác.'
        : '');
    snap.append(note);
  }
  if (group.length > 1) {
    const heading = document.createElement('h3');
    heading.textContent = 'Snapshot đầu / cuối nhóm thao tác (' + group.length + ' lời gọi)';
    snap.append(heading);
    const first = group[0],
      last = group.at(-1);
    snap.append(
      humanSnapshotTable([
        ['Trước lời gọi đầu của nhóm', first.before],
        ['Sau lời gọi cuối của nhóm', last.after],
      ]),
    );
    const p = document.createElement('p');
    p.className = 'snapshot-delta';
    p.textContent = snapshotDelta(first.before, last.after);
    snap.append(p);
  }
  renderContext(call, subset, calls);
}
async function api(url, body, extra = {}) {
  const headers = {
    'content-type': 'application/json',
    'x-request-id': crypto.randomUUID(),
    'x-demo-purpose': encodeURIComponent(extra.purpose || url),
    'x-demo-section': activeSection || 'jwt',
    'x-demo-group': actionGroup || crypto.randomUUID(),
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
  emptyEvidence();
  $('trace-title').textContent = 'Lần chạy thực tế';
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
      sectionHistory.clear();
      for (const map of Object.values(aliases)) map.clear();
      clearLiveEvidence();
      selectedCall = '';
      followLatest = true;
    }
    $('demo-panel').dataset.mode = state.mode;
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
    if (!activeSection)
      selectSection(
        {
          baseline: 'baseline',
          hmac: 'signature',
          jwt: 'jwt',
          refresh: 'refresh',
          asymmetric: 'rotation',
        }[state.mode],
      );
    updateSection(state);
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
  actionGroup = crypto.randomUUID();
  setNavigationBusy(true);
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
    actionGroup = null;
    setNavigationBusy(false);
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
  if (
    allowRefresh &&
    activeSection === 'refresh' &&
    r.status === 401 &&
    $('auto-refresh').checked &&
    token === access
  ) {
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
  const r = await api(
    '/lab/live',
    { action, sku: 'A1', quantity: ['key2', 'old-key'].includes(action) ? 1 : 2 },
    { purpose: action },
  );
  if (r.status !== 200)
    throw new Error(
      r.data.error?.code === 'LOGIN_THEN_REFRESH_FIRST'
        ? 'Cần đăng nhập rồi bấm Refresh một lần trước khi dùng lại A.'
        : r.data.error?.code === 'LOGOUT_FIRST'
          ? 'Cần đăng nhập rồi logout trước khi thử token đã thu hồi.'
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
      if (action === 'jwt-valid')
        return submitOrder({ sku: 'A1', quantity: 2 }, access, 'Gọi Order bằng JWT hợp lệ', false);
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
async function switchMode(mode) {
  const r = await api('/lab/mode', { mode });
  if (r.status !== 200) throw new Error('Không đổi được chế độ.');
  $('reset-result').hidden = true;
  clearSession();
  savedAccess = '';
  notice('Đã đổi chế độ, khởi tạo database và phiên demo mới.');
}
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
  if (data.assertions?.length)
    area.append(
      simpleTable(
        'Assertions thực sự đã chạy',
        data.assertions.map((a, i) => ({
          step: i + 1,
          label: a.label,
          result: a.passed ? 'PASS' : 'FAIL',
          actual:
            a.actual === undefined ? 'Không hiển thị dữ liệu chi tiết' : JSON.stringify(a.actual),
          expected:
            a.expected === undefined
              ? a.kind === 'ok'
                ? 'true'
                : 'Đối chiếu cấu trúc đầy đủ'
              : JSON.stringify(a.expected),
        })),
        [
          ['step', '#'],
          ['label', 'Điều kiện'],
          ['actual', 'Thực tế'],
          ['expected', 'Kỳ vọng'],
          ['result', 'Kết quả'],
        ],
      ),
    );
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
  setNavigationBusy(true);
  $('user-actions').disabled = true;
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
        q.expectedStatuses?.join(' hoặc ') || 'Xem assertion của scenario',
      ]) {
        const td = document.createElement('td');
        td.textContent = v;
        tr.append(td);
      }
      rows.append(tr);
    }
    $('scenario-log-title').textContent = 'Log services · ' + data.name;
    renderEvents(
      data.events.filter((e) => !['http-in', 'http-out'].includes(e.event)),
      $('scenario-events'),
    );
  } catch {
    $('scenario-summary').textContent = 'Không chạy được kịch bản. Kiểm tra services.';
    $('scenario-summary').className = 'fail';
  } finally {
    busy = false;
    $('run-scenario').disabled = false;
    $('reset-database').disabled = false;
    $('user-actions').disabled = false;
    setNavigationBusy(false);
    await poll(true);
  }
});

const sectionConfig = {
  baseline: {
    title: 'Baseline · chưa có xác thực',
    purpose: 'Đặt hàng qua Order và thử gọi thẳng Inventory để thấy rủi ro khi chưa bảo vệ.',
    modes: ['baseline'],
    target: 'baseline',
  },
  signature: {
    title: 'Chữ ký · xác thực Order Service',
    purpose: 'Chứng minh request bị sửa, phát lại hoặc ký sai không thể tạo thêm reservation.',
    modes: ['hmac', 'jwt', 'refresh', 'asymmetric'],
    target: 'hmac',
  },
  jwt: {
    title: 'JWT · xác thực người dùng',
    purpose: 'Đăng nhập, quan sát token và kiểm tra Order có chấp nhận credential hay không.',
    modes: ['jwt', 'refresh', 'asymmetric'],
    target: 'jwt',
  },
  refresh: {
    title: 'Refresh / Logout · rotation và thu hồi',
    purpose: 'Theo dõi token A → B, reuse thu hồi cả family và giới hạn logout của JWT offline.',
    modes: ['refresh', 'asymmetric'],
    target: 'refresh',
  },
  rotation: {
    title: 'Xoay khóa · K1 → K2',
    purpose: 'Thêm khóa tin cậy trước khi đổi khóa ký, rồi kiểm tra request K1 sau khi gỡ.',
    modes: ['asymmetric'],
    target: 'asymmetric',
  },
};
function alias(kind, value) {
  if (!value) return '—';
  const map = aliases[kind];
  if (!map.has(value))
    map.set(
      value,
      kind +
        ' ' +
        (kind === 'Nonce' || kind === 'Family'
          ? map.size + 1
          : String.fromCharCode(65 + (map.size % 26))),
    );
  return map.get(value);
}
function seedAliases(state) {
  for (const c of state.calls || []) {
    if (c.jwtObserved?.tokenLabel) alias('Access', c.jwtObserved.tokenLabel);
    if (c.issuedJwtObserved?.tokenLabel) alias('Access', c.issuedJwtObserved.tokenLabel);
    for (const row of [...(c.before?.refreshTokens || [])].reverse()) {
      alias('Refresh', row.label);
      alias('Family', row.family);
    }
    for (const row of [...(c.after?.refreshTokens || [])].reverse()) {
      alias('Refresh', row.label);
      alias('Family', row.family);
    }
  }
  for (const e of state.events || []) if (e.nonce) alias('Nonce', e.nonce);
}
function callSection(c) {
  return (
    c.demoSection ||
    (c.target === 'Control' || c.path === 'old-key'
      ? 'rotation'
      : c.target === 'Inventory'
        ? 'signature'
        : ['/refresh', '/logout'].includes(c.path)
          ? 'refresh'
          : 'jwt')
  );
}
function selectSection(section) {
  if (busy || !sectionConfig[section]) return;
  if (activeSection) sectionHistory.set(activeSection, { selectedCall, followLatest });
  activeSection = section;
  const saved = sectionHistory.get(section);
  selectedCall = saved?.selectedCall || '';
  followLatest = saved?.followLatest ?? true;
  for (const button of document.querySelectorAll('[data-section]'))
    button.setAttribute('aria-pressed', String(button.dataset.section === section));
  for (const element of document.querySelectorAll('[data-in]'))
    element.hidden = !element.dataset.in.split(' ').includes(section);
  $('section-kicker').textContent = 'DEMO / ' + section.toUpperCase();
  $('section-title').textContent = sectionConfig[section].title;
  $('section-purpose').textContent = sectionConfig[section].purpose;
  if (lastState) {
    updateSection(lastState);
    renderLive(lastState);
  }
}
function updateSection(state) {
  const config = sectionConfig[activeSection];
  if (!config) return;
  const compatible = config.modes.includes(state.mode);
  $('mode-requirement').textContent = compatible
    ? 'Đang chạy chế độ ' +
      state.mode +
      (state.mode !== config.target
        ? '. Có thể giữ chế độ này hoặc chuyển sang ' +
          config.target +
          ' để demo riêng (tạo database mới).'
        : '.')
    : 'Mục này cần chế độ ' +
      config.target +
      '. Chuyển chế độ sẽ tạo database mới và xóa phiên demo.';
  $('section-mode').hidden = state.mode === config.target;
  $('section-mode').textContent = 'Chuyển sang ' + config.target + ' · database mới';
  for (const panel of document.querySelectorAll('#user-actions > [data-in]'))
    panel.classList.toggle('mode-incompatible', !compatible);
  // Gate action buttons explicitly; viewing another section never changes services.
  for (const element of document.querySelectorAll(
    '#user-actions button, #user-actions input, #user-actions select',
  )) {
    if (!compatible) element.disabled = true;
    else if (!element.dataset.requires) element.disabled = false;
  }
  $('key-ownership').textContent =
    state.mode === 'asymmetric'
      ? 'Ed25519: Order giữ private key; Inventory chỉ giữ public key. Không gửi private key trong request.'
      : 'HMAC: Order và Inventory cùng giữ shared secret. Secret dùng để ký / kiểm, không gửi kèm request.';
  renderKeyState(state);
  if (activeSection === 'rotation' && compatible) {
    const trusted = state.snapshot.trustedKids || [],
      signer = state.snapshot.signingKid;
    const rules = {
      'key-add': [trusted.includes('s2s-k2'), 'K2 đã có trong trust set'],
      'key-sign': [
        !trusted.includes('s2s-k2') || signer === 's2s-k2',
        !trusted.includes('s2s-k2') ? 'Cần thêm public K2 trước' : 'Order đã ký K2',
      ],
      'key-remove': [
        signer !== 's2s-k2' || !trusted.includes('s2s-k1'),
        signer !== 's2s-k2' ? 'Cần chuyển Order sang K2 trước' : 'K1 đã được gỡ',
      ],
    };
    for (const [action, [disabled, reason]] of Object.entries(rules)) {
      const button = document.querySelector('[data-live="' + action + '"]');
      button.disabled = disabled;
      button.title = disabled ? reason : '';
    }
    $('key-guidance').textContent =
      signer !== 's2s-k2'
        ? trusted.includes('s2s-k2')
          ? 'Public K2 đã được tin. Thử ký private K2 sẽ được kiểm bằng public K2; sau đó chuyển Order sang private K2.'
          : 'Thử ký bằng private K2 trước để thấy401; sau đó thêm public K2 tại Inventory.'
        : trusted.includes('s2s-k1')
          ? 'Order đang ký bằng private K2; Inventory vẫn tin public K1 và K2. Gửi order kiểm tra rồi ngừng tin public K1.'
          : 'Đã hoàn tất: private K1 vẫn ký được, nhưng Inventory không còn tin public K1 nên từ chối. Thử private K2 để xác nhận vẫn được nhận.';
  }
}
function renderKeyState(state) {
  const asymmetric = state.mode === 'asymmetric',
    trusted = state.snapshot.trustedKids || [],
    signer = state.snapshot.signingKid;
  $('key-state').replaceChildren();
  for (const [title, text] of [
    [
      'Order ký bằng private key',
      asymmetric ? signer.replace('s2s-', '').toUpperCase() : 'Chưa chạy Ed25519',
    ],
    [
      'Inventory tin public key của Order',
      asymmetric
        ? trusted.map((k) => k.replace('s2s-', '').toUpperCase()).join(' + ') || 'Không có'
        : 'Chưa chạy Ed25519',
    ],
  ]) {
    const card = document.createElement('article');
    const label = document.createElement('span');
    label.textContent = title;
    const value = document.createElement('strong');
    value.textContent = text;
    card.append(label, value);
    $('key-state').append(card);
  }
  const pairs = ['s2s-k1', 's2s-k2'].map((k) => ({
    pair: k.replace('s2s-', '').toUpperCase() + ' · kid = ' + k,
    privateKey: 'Private ' + k.replace('s2s-', '').toUpperCase() + ' · Order giữ',
    signer: asymmetric
      ? signer === k
        ? 'Đang dùng để ký'
        : 'Chưa dùng / không còn được chọn'
      : 'Chưa áp dụng',
    publicKey:
      'Public ' + k.replace('s2s-', '').toUpperCase() + ' · bản sao tại Inventory khi được thêm',
    trusted: asymmetric
      ? trusted.includes(k)
        ? 'Đang được tin để kiểm chữ ký'
        : 'Không được tin'
      : 'Chưa áp dụng',
  }));
  $('key-pairs').replaceChildren(
    simpleTable('Từng cặp khóa và trạng thái hiện hành', pairs, [
      ['pair', 'Cặp khóa'],
      ['privateKey', 'Private key thuộc Order'],
      ['signer', 'Order đang chọn'],
      ['publicKey', 'Public key tương ứng'],
      ['trusted', 'Inventory có tin không?'],
    ]),
  );
  $('key-expectation').textContent = asymmetric
    ? 'Dự kiến theo danh sách tin cậy: K1 ' +
      (trusted.includes('s2s-k1') ? 'được nhận' : 'bị từ chối') +
      '; K2 ' +
      (trusted.includes('s2s-k2') ? 'được nhận' : 'bị từ chối') +
      '. Bấm nút để xem HTTP và kết quả kiểm thật.'
    : 'Chuyển sang Ed25519 để thử hai cặp khóa.';
}
function setNavigationBusy(value) {
  for (const button of document.querySelectorAll(
    '[data-section], #section-mode, #tab-demo, #tab-checks, #run-scenario',
  ))
    button.disabled = value;
}
function emptyEvidence() {
  $('trace-title').textContent = 'Chưa có thao tác trong mục này';
  $('live-status').textContent = 'Chọn một tình huống bên trái để bắt đầu.';
  $('live-status').className = 'live-status';
  for (const id of [
    'group-calls',
    'sent-request',
    'received-response',
    'request-jwt-observed',
    'issued-jwt-observed',
    'flow-evidence',
    'verification-steps',
    'trace',
    'live-snapshot',
    'context-evidence',
    'canonical-labels',
  ])
    $(id).replaceChildren();
  $('signing-proof').hidden = true;
  $('canonical-section').hidden = true;
  $('internal-reason').textContent = '';
}
function renderSigning(call, events) {
  const send = events.find((e) => e.event === 'inventory-send');
  const signing =
    call.signing ||
    (send?.canonical
      ? {
          canonicalSigned: send.canonical,
          bodySigned: send.body,
          methodSigned: send.method,
          pathSigned: send.path,
          nonce: send.nonce,
          timestamp: send.signedTimestamp,
          algorithm: send.algorithm,
          kid: send.kid,
        }
      : null);
  const show = ['signature', 'rotation'].includes(activeSection) && !!signing;
  $('signing-proof').hidden = !show;
  $('canonical-section').hidden = !show;
  if (!show) {
    $('signing-proof').replaceChildren();
    if (activeSection === 'signature') {
      $('canonical-section').hidden = false;
      $('canonical').textContent = 'Không có chuỗi được bên gọi ký cho request này.';
      $('canonical-labels').textContent = '';
      $('received-canonical').hidden = true;
    }
    return;
  }
  const received = events.find((e) => e.event === 'signature-checked');
  const wire = events.find((e) => e.event === 'http-in' && e.service === 'inventory');
  const proof = {
    algorithm: signing.algorithm,
    kid: signing.kid,
    method: wire?.method || call.method,
    path: wire?.path || call.path,
    signedTimestamp: Number(signing.timestamp),
    nonce: alias('Nonce', signing.nonce),
  };
  const kidSigned = signing.canonicalSigned?.split('\n')[2];
  if (kidSigned !== signing.kid) proof.kidSigned = kidSigned;
  if (signing.methodSigned !== proof.method) proof.methodSigned = signing.methodSigned;
  if (signing.pathSigned !== proof.path) proof.pathSigned = signing.pathSigned;
  if (received) {
    proof.verifierTime = received.verifierTime;
    proof.clockSkewSeconds = received.clockSkewSeconds;
    proof.windowSeconds = received.windowSeconds;
  }
  const area = $('signing-proof');
  area.replaceChildren();
  const heading = document.createElement('h3');
  heading.textContent = 'Dữ liệu được ký và request nhận tại Inventory';
  area.append(heading);
  renderData(proof, area.appendChild(document.createElement('div')));
  const bodyGrid = document.createElement('div');
  bodyGrid.className = 'body-comparison';
  for (const [title, body] of [
    ['Body lúc ký', signing.bodySigned],
    ['Body Inventory nhận', wire?.body],
  ]) {
    const card = document.createElement('section');
    const h = document.createElement('h3');
    h.textContent = title;
    card.append(h);
    renderData(body, card.appendChild(document.createElement('div')));
    bodyGrid.append(card);
  }
  area.append(bodyGrid);
  const signedHash = signing.canonicalSigned?.split('\n').at(-1);
  const hashDetails = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent =
    'Đối chiếu SHA-256(body): ' +
    (received?.bodyHash
      ? signedHash === received.bodyHash
        ? 'khớp'
        : 'khác nhau'
      : 'chưa có hash từ verifier');
  hashDetails.append(summary);
  renderData(
    { signedHash, inventoryHash: received?.bodyHash },
    hashDetails.appendChild(document.createElement('div')),
  );
  area.append(hashDetails);
  const mismatch = wire
    ? JSON.stringify(signing.bodySigned) !== JSON.stringify(wire.body) ||
      signing.methodSigned !== proof.method ||
      signing.pathSigned !== proof.path
    : false;
  $('signing-proof').classList.toggle('mismatch', mismatch);
  $('canonical').textContent = signing.canonicalSigned;
  const names = [
    'Phiên bản',
    'Thuật toán',
    'kid',
    'HTTP method',
    'Path',
    'Timestamp',
    'Nonce',
    'SHA-256(raw body)',
  ];
  $('canonical-labels').textContent = names.map((name, i) => i + 1 + '. ' + name).join(' · ');
  const receiver = events.find((e) => e.service === 'inventory' && e.canonical);
  $('received-canonical').hidden = !receiver;
  $('canonical-received').textContent = receiver?.canonical || '';
}
function stepCard(container, title, result, detail) {
  const row = document.createElement('article');
  row.className = 'verification-step ' + result;
  const heading = document.createElement('strong');
  heading.textContent = title;
  const status = document.createElement('span');
  status.textContent = {
    valid: 'Đạt',
    invalid: 'Bị từ chối',
    not_checked: 'Chưa thực hiện',
    unknown: 'Chưa có bằng chứng',
    na: 'Không áp dụng',
  }[result];
  const text = document.createElement('p');
  text.textContent = detail || '';
  row.append(heading, status, text);
  container.append(row);
}
function renderVerification(call, events) {
  const area = $('verification-steps');
  area.replaceChildren();
  if (call.method === 'IPC') {
    stepCard(
      area,
      'Điều khiển cấu hình qua IPC',
      events.some((e) =>
        ['trust-updated', 'signer-updated', 'access-ttl-updated'].includes(e.event),
      ) && call.status === 200
        ? 'valid'
        : 'unknown',
      'ACK và event từ service; không phải request nghiệp vụ HTTP.',
    );
    return;
  }
  if (
    activeSection === 'signature' ||
    (activeSection === 'rotation' && events.some((e) => e.service === 'inventory'))
  ) {
    const checked = events.find((e) => e.event === 'signature-checked'),
      nonce = events.find((e) => e.event === 'nonce-checked');
    const names = {
      envelope: 'Có đủ thông tin chữ ký',
      algorithm: 'Thuật toán được cho phép',
      kid: 'kid được tin cậy',
      timestamp: 'Timestamp trong ±60 giây',
      'nonce-format': 'Định dạng nonce',
      signature: 'Chữ ký trên đúng request',
      'nonce-replay': 'Nonce chưa được dùng',
    };
    const verifiedSteps = checked?.steps || [];
    for (const [key, title] of Object.entries(names)) {
      const observed = verifiedSteps.find((s) => s.step === key);
      const result =
        key === 'nonce-replay'
          ? nonce
            ? nonce.result === 'stored'
              ? 'valid'
              : 'invalid'
            : checked?.result === 'valid'
              ? 'unknown'
              : checked
                ? 'not_checked'
                : 'unknown'
          : observed?.result || (checked ? 'not_checked' : 'unknown');
      const detail =
        key === 'timestamp' && checked?.signedTimestamp
          ? 'Độ lệch ' + checked.clockSkewSeconds + ' giây; cửa sổ ±60 giây.'
          : key === 'nonce-replay' && nonce
            ? alias('Nonce', nonce.nonce) +
              ' · ' +
              human(nonce.result) +
              (nonce.retentionSeconds ? ' · giữ ' + nonce.retentionSeconds + ' giây' : '')
            : key === 'signature' && observed
              ? checked.comparison
              : '';
      stepCard(area, title, result, detail);
    }
  }
  if (['jwt', 'refresh', 'rotation'].includes(activeSection) && call.path === '/orders') {
    const accepted = events.find((e) => e.event === 'jwt-accepted'),
      rejected = events.find((e) => e.event === 'auth-rejected');
    if (accepted) {
      stepCard(
        area,
        'Order xác minh access JWT',
        'valid',
        'Thư viện jose đã kiểm tra thành công trước khi dùng danh tính.',
      );
      renderData(accepted.validation, area.appendChild(document.createElement('div')));
    } else if (rejected)
      stepCard(
        area,
        'Order xác minh access JWT',
        'invalid',
        rejected.reason +
          (rejected.failedClaim ? ' · claim ' + rejected.failedClaim : '') +
          '. Không khẳng định các điều kiện khác đã đạt.',
      );
    else
      stepCard(
        area,
        'Order xác minh access JWT',
        'unknown',
        'Chưa có kết quả xác minh từ service.',
      );
  }
  if (activeSection === 'baseline')
    stepCard(
      area,
      'Xác thực tại Baseline',
      'na',
      'Chế độ chưa bảo vệ; quan sát đường gọi và tác động dữ liệu.',
    );
}
function renderHighlights(events, container) {
  container.replaceChildren();
  const fields = {
    'password-checked': ['algorithm', 'matched'],
    'refresh-issued': ['storage'],
    login: ['subject', 'exp'],
    'inventory-send': ['method', 'path'],
    'inventory-call': ['status'],
    'order-response': ['status', 'reason'],
    refresh: ['oldRevoked', 'exp'],
    logout: ['familyRevoked', 'accessPolicy'],
    'auth-rejected': ['reason', 'failedClaim'],
  };
  for (const e of events) {
    if (!fields[e.event]) continue;
    if (activeSection === 'signature' && e.service === 'order') continue;
    const card = document.createElement('article');
    card.className = 'event-card';
    const h = document.createElement('strong');
    h.textContent = eventTitles[e.event] || e.event;
    card.append(h);
    renderData(
      Object.fromEntries(fields[e.event].filter((k) => e[k] !== undefined).map((k) => [k, e[k]])),
      card.appendChild(document.createElement('div')),
    );
    container.append(card);
  }
}
function renderContext(call, events, calls) {
  const area = $('context-evidence');
  area.replaceChildren();
  if (activeSection === 'refresh') {
    const familyEvent = events.find((e) => e.family);
    const family = familyEvent?.family || call.after?.refreshTokens?.[0]?.family;
    const rows = (call.after?.refreshTokens || []).filter((r) => r.family === family);
    if (!rows.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = 'Chưa có dữ liệu family liên quan trong snapshot của request này.';
      area.append(p);
      return;
    }
    const revokedFamily =
      events.some((e) => e.familyRevoked) ||
      rows.some((r) => r.status === 'revoked' && !r.replacedBy);
    const data = [...rows].reverse().map((r) => ({
      token: alias('Refresh', r.label),
      family: alias('Family', r.family),
      beforeStatus: (call.before?.refreshTokens || []).some((old) => old.label === r.label)
        ? human((call.before?.refreshTokens || []).find((old) => old.label === r.label).status)
        : 'Chưa ghi nhận',
      status:
        r.status === 'revoked'
          ? r.replacedBy
            ? 'Đã thay thế' + (revokedFamily ? ' · family bị thu hồi' : '')
            : 'Bị thu hồi'
          : r.status === 'expired'
            ? 'Hết hạn'
            : 'Đang dùng',
      replacedBy: r.replacedBy ? alias('Refresh', r.replacedBy) : '—',
      expiresAt: r.expiresAt,
      revokedAt: r.revokedAt,
    }));
    const flow = document.createElement('p');
    flow.className = 'rotation-flow';
    flow.textContent = data.map((r) => r.token).join(' → ') + ' · ' + alias('Family', family);
    area.append(flow);
    area.append(
      simpleTable('Refresh family · snapshot sau request đang chọn', data, [
        ['token', 'Token'],
        ['family', 'Family'],
        ['beforeStatus', 'Trước request'],
        ['status', 'Sau request'],
        ['replacedBy', 'Thay bằng'],
        ['expiresAt', 'Hết hạn'],
        ['revokedAt', 'Thu hồi lúc'],
      ]),
    );
    if (events.some((e) => e.event === 'logout'))
      stepCard(
        area,
        'Policy sau logout',
        'na',
        'Refresh family đã thu hồi; access JWT kiểm offline vẫn có thể được nhận tới exp. Bấm gửi access cũ để kiểm chứng.',
      );
    if (call.path === '/orders')
      area.append(
        humanSnapshotTable([
          ['Trước lời gọi Order', call.before],
          ['Sau lời gọi Order', call.after],
        ]),
      );
  }
  if (activeSection === 'rotation') {
    const checked = events.find((e) => e.event === 'signature-checked');
    if (checked) {
      const key = checked.kid?.replace('s2s-', '').toUpperCase() || 'không rõ';
      stepCard(
        area,
        'Private ' + key + ' → chữ ký → public ' + key,
        checked.result === 'valid'
          ? 'valid'
          : checked.signature === 'invalid'
            ? 'invalid'
            : 'not_checked',
        checked.result === 'unknown_kid'
          ? 'Inventory chưa tin public ' +
              key +
              ' của Order, nên từ chối theo kid trước khi kiểm chữ ký. Chuỗi chuẩn hóa đúng không đủ để được nhận.'
          : checked.result === 'valid'
            ? 'Inventory đã dùng public ' +
              key +
              ' tương ứng để xác minh chữ ký tạo bằng private ' +
              key +
              '. HTTP/giữ hàng vẫn theo response thực tế phía trên.'
            : 'Xem bước verifier đã dừng phía trên. Private key không được gửi trong request.',
      );
    }
    area.append(
      simpleTable(
        'Các bước và request gần đây trong phiên xoay khóa',
        calls.map((c) => ({
          action: c.purpose,
          result:
            c.method === 'IPC'
              ? c.status === 200
                ? 'IPC · ACK'
                : 'Chưa xác nhận'
              : c.status
                ? 'HTTP ' + c.status
                : 'Không có response',
          signer: c.after?.signingKid,
          trusted: (c.after?.trustedKids || []).join(', '),
        })),
        [
          ['action', 'Thao tác'],
          ['result', 'Kết quả'],
          ['signer', 'Private key Order chọn'],
          ['trusted', 'Public key Inventory tin'],
        ],
      ),
    );
  }
}
for (const button of document.querySelectorAll('[data-section]'))
  button.addEventListener('click', () => selectSection(button.dataset.section));
$('section-mode').addEventListener('click', () =>
  perform(() => switchMode(sectionConfig[activeSection].target)),
);
$('open-jwt-checks').addEventListener('click', () => {
  $('scenario').value = 'jwt-issuer';
  changeTab('checks');
});

setInterval(() => {
  $('countdown').textContent = expires
    ? Math.max(0, expires - Math.floor(Date.now() / 1000)) + 's'
    : '—';
}, 250);
setInterval(() => poll(), 1200);
renderToken();
poll();
