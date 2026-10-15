const $ = (id) => document.getElementById(id);
const resetStock = $('reset-stock');
let lastLogSequence = 0;
let logRefreshInProgress = false;
let logSessionId;
const logEntries = [];
let activeRequest;

function renderBoundaryTrace() {
  const order = logEntries.find(
    (entry) => entry.requestId === activeRequest?.id && entry.event === 'inventory-call',
  );
  const inventory = logEntries.find(
    (entry) =>
      entry.requestId === activeRequest?.id &&
      entry.service === 'inventory' &&
      entry.operation === 'Reserve',
  );
  const steps = [
    {
      title: '01 · Browser gửi request',
      route: 'Browser → Order API',
      protocol: 'POST /orders · REST / JSON',
      body: activeRequest?.input,
    },
    {
      title: '02 · Order API gửi request tới Inventory',
      route: 'Order API → Inventory',
      protocol:
        order?.transport === 'grpc'
          ? `Reserve · gRPC ${order.clientVersion}`
          : 'POST /inventory/reservations · REST / JSON',
      body: order?.requestBody,
      bytes: order?.request?.bytes,
    },
    {
      title: '03 · Inventory nhận request từ Order API',
      route: 'Inventory nhận từ Order API',
      protocol:
        inventory?.transport === 'grpc'
          ? `Reserve · gRPC ${inventory.serverVersion}`
          : 'REST / JSON',
      body: inventory?.requestBody,
      bytes: inventory?.request?.bytes,
    },
    {
      title: '04 · Inventory gửi response tới Order API',
      route: 'Inventory → Order API',
      protocol: inventory?.transport === 'grpc' ? 'gRPC / Protobuf' : 'REST / JSON',
      status: inventory?.status,
      body: inventory?.responseBody,
      bytes: inventory?.response?.bytes,
    },
    {
      title: '05 · Order API đọc response từ Inventory',
      route: 'Dữ liệu client Order API giải mã và đọc được',
      protocol:
        order?.transport === 'grpc' ? `Client gRPC ${order.clientVersion}` : 'Client REST / JSON',
      status: order?.status,
      body: order?.responseBody,
    },
    {
      title: '06 · Order API gửi response về Browser',
      route: 'Order API → Browser',
      protocol: 'REST / JSON',
      status: activeRequest?.status ? `HTTP ${activeRequest.status}` : undefined,
      body: activeRequest?.response,
    },
  ];
  const container = $('boundary-trace');
  container.replaceChildren();
  $('trace-id').textContent = activeRequest
    ? `Request ID: ${activeRequest.id}`
    : 'Gửi đơn hàng để xem request và response tại từng bước.';
  $('trace-status').textContent = !activeRequest
    ? 'Chưa gửi'
    : activeRequest.complete
      ? 'Đã kết thúc'
      : 'Đang xử lý';
  for (const [index, step] of steps.entries()) {
    const card = document.createElement('article');
    card.className = 'boundary-card';
    card.dataset.step = String(index + 1);
    card.dataset.state = step.body === undefined ? 'waiting' : 'ready';
    const title = document.createElement('h3');
    title.textContent = step.title;
    const route = document.createElement('p');
    route.className = 'boundary-route';
    route.textContent = step.route;
    const badges = document.createElement('div');
    badges.className = 'log-badges';
    badges.append(badge(step.protocol));
    if (step.status !== undefined) badges.append(badge(String(step.status)));
    if (step.bytes !== undefined) badges.append(badge(`${step.bytes} bytes`));
    const body = document.createElement('pre');
    body.textContent =
      step.body !== undefined
        ? JSON.stringify(step.body, null, 2)
        : !activeRequest
          ? 'Chưa có request.'
          : activeRequest.status === 400 && index > 0 && index < 5
            ? 'Input bị từ chối tại Order API. Không gọi Inventory.'
            : 'Chưa có dữ liệu từ service.';
    if (index === 3 && inventory && !inventory.responseBody) {
      body.textContent = `Không có reply payload. Trạng thái Inventory: ${inventory.status}.`;
      card.dataset.state = 'error';
    }
    if (index === 4 && order && !order.responseBody) {
      body.textContent = `Order API không nhận được reply payload. Trạng thái: ${order.status}.`;
      card.dataset.state = 'error';
    }
    card.append(title, route, badges, body);
    if (index === 4 && order?.transport === 'grpc' && order.responseBody) {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent =
        order.clientVersion === 'v1'
          ? 'Client v1 dùng proto cũ: chỉ đọc reserved và reservationId, bỏ qua field available nếu server gửi thêm.'
          : order.availablePresent === false
            ? 'Client v2: field available vắng trong reply, xử lý là unknown (không coi là 0).'
            : `Client v2 đọc được available = ${order.available}, kể cả khi giá trị bằng 0.`;
      card.append(note);
    }
    if (
      index > 0 &&
      index < 4 &&
      (order?.transport === 'grpc' || inventory?.transport === 'grpc')
    ) {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent =
        'Nội dung Protobuf được giải mã để đọc; số byte đo trên message đã serialize.';
      card.append(note);
    }
    container.append(card);
  }
}

function field(label, value) {
  const item = document.createElement('div');
  const name = document.createElement('span');
  const content = document.createElement('strong');
  name.textContent = label;
  content.textContent = String(value ?? '—');
  item.append(name, content);
  return item;
}

function badge(text, variant = '') {
  const element = document.createElement('span');
  element.className = `log-badge ${variant}`.trim();
  element.textContent = text;
  return element;
}

function renderLogs() {
  renderBoundaryTrace();
  const container = $('logs');
  container.replaceChildren();
  if (!logEntries.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-log';
    empty.textContent = lastLogSequence
      ? 'Đã xóa các log đang hiển thị. Request mới sẽ xuất hiện tại đây.'
      : 'Chưa có request nào.';
    container.append(empty);
    return;
  }

  for (const entry of logEntries) {
    if (entry.service === 'inventory') continue;
    const card = document.createElement('article');
    card.className = `log-card ${entry.event === 'inventory-call' ? 'internal' : 'external'}`;
    const header = document.createElement('div');
    header.className = 'log-card-heading';
    const heading = document.createElement('div');
    const title = document.createElement('h3');
    const time = document.createElement('time');
    title.textContent =
      entry.event === 'inventory-call'
        ? 'Inventory · Reserve'
        : entry.source === 'browser'
          ? 'Browser · Order API response'
          : 'Order API response';
    time.textContent = new Date(entry.timestamp).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
    });
    heading.append(title, time);
    const badges = document.createElement('div');
    badges.className = 'log-badges';
    if (entry.event === 'inventory-call') {
      badges.append(badge('INTERNAL'), badge(String(entry.transport ?? '—').toUpperCase()));
      badges.append(badge(String(entry.status ?? '—'), entry.status === 'OK' ? 'good' : 'warning'));
    } else {
      const ok = Number(entry.status) < 400;
      badges.append(
        badge('EXTERNAL'),
        badge(`HTTP ${entry.status ?? '—'}`, ok ? 'good' : 'warning'),
      );
    }
    header.append(heading, badges);
    const details = document.createElement('dl');
    details.className = 'log-fields';
    details.append(field('Request ID', entry.requestId));
    details.append(field('Thời gian', `${Number(entry.durationMs ?? 0).toFixed(1)} ms`));
    if (entry.event === 'inventory-call') {
      details.append(field('Client version', entry.clientVersion));
      details.append(field('Request payload', `${entry.request?.bytes ?? '—'} bytes`));
      details.append(field('Reply payload', `${entry.response?.bytes ?? '—'} bytes`));
      if (entry.transport === 'grpc')
        details.append(
          field(
            'Field available',
            entry.availablePresent === false ? 'vắng → unknown' : (entry.available ?? '—'),
          ),
        );
    } else {
      details.append(field('Kết quả', entry.result ?? entry.code ?? '—'));
    }
    card.append(header, details);
    container.append(card);
  }
  container.scrollTop = container.scrollHeight;
}

function addBrowserResponseLog({ status, requestId, durationMs, result }) {
  logEntries.push({
    source: 'browser',
    event: 'http-response',
    timestamp: new Date().toISOString(),
    status,
    requestId,
    durationMs,
    result,
  });
  if (logEntries.length > 24) logEntries.splice(0, logEntries.length - 24);
  renderLogs();
}

async function refreshLogs() {
  if (logRefreshInProgress) return;
  logRefreshInProgress = true;
  try {
    const response = await fetch(`/lab/logs?after=${lastLogSequence}&limit=100`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw new Error('Không đọc được log');
    const { logs, sessionId } = await response.json();
    if (sessionId && logSessionId && sessionId !== logSessionId) {
      lastLogSequence = 0;
      logEntries.length = 0;
      renderLogs();
    }
    logSessionId = sessionId;
    if (!Array.isArray(logs) || !logs.length) return;
    lastLogSequence = logs.at(-1).sequence;
    const relevant = logs.filter(
      (entry) =>
        entry.event === 'inventory-call' ||
        entry.event === 'http-response' ||
        (entry.service === 'inventory' && entry.operation === 'Reserve'),
    );
    if (relevant.length) {
      for (const entry of relevant) {
        if (entry.event !== 'http-response') continue;
        const browserIndex = logEntries.findIndex(
          (existing) => existing.source === 'browser' && existing.requestId === entry.requestId,
        );
        if (browserIndex !== -1) logEntries.splice(browserIndex, 1);
      }
      logEntries.push(...relevant);
      if (logEntries.length > 24) logEntries.splice(0, logEntries.length - 24);
      renderLogs();
    }
  } catch {
    // Browser responses remain visible when an older running artifact lacks this endpoint.
  } finally {
    logRefreshInProgress = false;
  }
}

function scheduleLogRefresh() {
  void refreshLogs();
}

try {
  const config = await fetch('/config').then((r) => r.json());
  $('mode').textContent = config.mode.toUpperCase();
  $('transport').textContent = config.mode === 'rest' ? 'REST / JSON' : 'gRPC / Protobuf';
  $('deadline').textContent =
    `Deadline nội bộ: ${config.deadlineMs} ms · Delay Inventory: ${config.inventoryDelayMs} ms · Không retry`;
  resetStock.hidden = config.stockResetSupported !== true;
  renderLogs();
} catch {
  $('mode').textContent = 'Không kết nối được Order API';
  renderLogs();
}
void refreshLogs();
setInterval(refreshLogs, 1200);

try {
  const response = await fetch('/lab/modes', { cache: 'no-store' });
  if (response.ok) {
    const modes = await response.json();
    $('order-mode').value = modes.order;
    $('inventory-mode').value = modes.inventory;
    $('inventory-version').textContent =
      modes.inventory === 'rest'
        ? 'REST / JSON · A1 = 10 khi khởi động'
        : `gRPC ${modes.inventory} · A1 = 10 khi khởi động`;
    $('mode-controls').hidden = false;
    resetStock.hidden = false;
  }
} catch {}

for (const id of ['order-mode', 'inventory-mode']) {
  $(id).addEventListener('change', () => {
    const other = $(id === 'order-mode' ? 'inventory-mode' : 'order-mode');
    if ($(id).value === 'rest') other.value = 'rest';
    else if (other.value === 'rest') other.value = $(id).value;
  });
}
$('mode-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const controls = ['apply-mode', 'order-mode', 'inventory-mode', 'submit', 'reset-stock'];
  controls.forEach((id) => {
    $(id).disabled = true;
  });
  $('mode-message').textContent = 'Đang chuyển chế độ và khởi động services…';
  try {
    const response = await fetch('/lab/modes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ order: $('order-mode').value, inventory: $('inventory-mode').value }),
      signal: AbortSignal.timeout(30000),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error?.message ?? 'Không chuyển được chế độ');
    window.location.reload();
  } catch (error) {
    $('mode-message').textContent = error instanceof Error ? error.message : String(error);
    controls.forEach((id) => {
      $(id).disabled = false;
    });
  }
});

$('clear-logs').addEventListener('click', () => {
  logEntries.length = 0;
  renderLogs();
});
for (const button of document.querySelectorAll('[data-quantity]'))
  button.addEventListener('click', () => {
    $('quantity').value = button.dataset.quantity;
  });

resetStock.addEventListener('click', async () => {
  resetStock.disabled = true;
  $('submit').disabled = true;
  $('apply-mode').disabled = true;
  const started = performance.now();
  try {
    const response = await fetch('/lab/reset-stock', {
      method: 'POST',
      signal: AbortSignal.timeout(20000),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error?.message ?? 'Không thể reset tồn kho');

    $('status').textContent = 'Đã reset tồn kho';
    $('body').textContent = JSON.stringify(body, null, 2);
    $('request-id').textContent = 'A1 đã trở về 10 sản phẩm.';
    document.querySelector('.result').dataset.state = 'success';
  } catch (error) {
    $('status').textContent = 'Không thể reset tồn kho';
    $('body').textContent = error instanceof Error ? error.message : String(error);
    $('request-id').textContent = '';
    document.querySelector('.result').dataset.state = 'error';
  } finally {
    $('duration').textContent = `${(performance.now() - started).toFixed(1)} ms`;
    resetStock.disabled = false;
    $('submit').disabled = false;
    $('apply-mode').disabled = false;
    scheduleLogRefresh();
  }
});

$('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('submit').disabled = true;
  const started = performance.now();
  const input = { sku: $('sku').value, quantity: Number($('quantity').value) };
  activeRequest = { id: crypto.randomUUID(), input, complete: false };
  renderBoundaryTrace();
  try {
    const response = await fetch('/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': activeRequest.id },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(5000),
    });
    const body = await response.json();
    activeRequest.response = body;
    activeRequest.status = response.status;
    $('status').textContent =
      `HTTP ${response.status} · ${response.ok ? 'Đã tạo order' : 'Không tạo order'}`;
    $('body').textContent = JSON.stringify(body, null, 2);
    $('request-id').textContent = `Request ID: ${response.headers.get('x-request-id') ?? '—'}`;
    document.querySelector('.result').dataset.state = response.ok ? 'success' : 'error';
    addBrowserResponseLog({
      status: response.status,
      requestId: response.headers.get('x-request-id') ?? '—',
      durationMs: performance.now() - started,
      result: body.status ?? body.error?.code ?? '—',
    });
  } catch (error) {
    $('status').textContent = 'Không nhận được response';
    $('body').textContent = error.message;
    $('request-id').textContent = '';
    document.querySelector('.result').dataset.state = 'error';
    addBrowserResponseLog({
      status: '—',
      requestId: '—',
      durationMs: performance.now() - started,
      result: error instanceof Error ? error.message : String(error),
    });
  } finally {
    activeRequest.complete = true;
    renderBoundaryTrace();
    $('duration').textContent = `${(performance.now() - started).toFixed(1)} ms`;
    $('submit').disabled = false;
    scheduleLogRefresh();
  }
});
