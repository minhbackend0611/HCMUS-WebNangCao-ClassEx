// Application State
const state = {
  clientType: 'web', // 'web' | 'mobile'
  variant: 'baseline', // 'baseline' | 'bff' | 'graphql-naive' | 'graphql-dataloader'
  dataset: 'small', // 'small' | 'large'
  faultMode: 'normal', // 'normal' | 'delay' | 'error'
  lastTraceId: null,
};

// URLs
const USER_URL = 'http://localhost:3001';
const ORDER_URL = 'http://localhost:3002';
const PRODUCT_URL = 'http://localhost:3003';
const BFF_URL = 'http://localhost:4001';
const GRAPHQL_URL = 'http://localhost:4002';

// DOM Elements
const clientTypeToggle = document.getElementById('client-type-toggle');
const variantToggle = document.getElementById('variant-toggle');
const datasetToggle = document.getElementById('dataset-toggle');
const faultToggle = document.getElementById('fault-toggle');
const btnFetchNow = document.getElementById('btn-fetch-now');
const btnRunBenchmark = document.getElementById('btn-run-benchmark');

const viewportTitle = document.getElementById('viewport-title');
const viewportBadge = document.getElementById('viewport-badge');
const viewportContent = document.getElementById('viewport-content');

const metricClientReq = document.getElementById('metric-client-req');
const metricProductCalls = document.getElementById('metric-product-calls');
const metricDbQueries = document.getElementById('metric-db-queries');
const metricDuration = document.getElementById('metric-duration');
const metricPayload = document.getElementById('metric-payload');

const waterfallContainer = document.getElementById('waterfall-container');
const benchmarkTableContainer = document.getElementById('benchmark-table-container');
const traceLog = document.getElementById('trace-log');

// Setup UI Event Listeners
function setupControls() {
  clientTypeToggle.addEventListener('click', (e) => {
    if (e.target.dataset.value) {
      clientTypeToggle.querySelectorAll('.btn-toggle').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      state.clientType = e.target.dataset.value;
      updateViewportHeaders();
    }
  });

  variantToggle.addEventListener('click', (e) => {
    if (e.target.dataset.value) {
      variantToggle.querySelectorAll('.btn-toggle').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      state.variant = e.target.dataset.value;
      updateViewportHeaders();
    }
  });

  datasetToggle.addEventListener('click', (e) => {
    if (e.target.dataset.value) {
      datasetToggle.querySelectorAll('.btn-toggle').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      state.dataset = e.target.dataset.value;
    }
  });

  faultToggle.addEventListener('click', async (e) => {
    if (e.target.dataset.value) {
      faultToggle.querySelectorAll('.btn-toggle').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      state.faultMode = e.target.dataset.value;
      await syncFaultConfig(state.faultMode);
    }
  });

  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  btnFetchNow.addEventListener('click', () => runSingleExecution());
  btnRunBenchmark.addEventListener('click', () => runFullBenchmark());
}

async function syncFaultConfig(mode) {
  try {
    await fetch(`${PRODUCT_URL}/api/fault-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, delayMs: 2000 })
    });
  } catch (e) {
    console.warn('Could not sync fault config:', e);
  }
}

function updateViewportHeaders() {
  const isWeb = state.clientType === 'web';
  viewportTitle.textContent = isWeb ? 'Giao diện Web Dashboard (Full)' : 'Giao diện Mobile App (Lean 4 Fields)';
  viewportBadge.textContent = `Variant: ${state.variant.toUpperCase()}`;
}

function getUserId() {
  return state.dataset === 'small' ? 'usr_1' : 'usr_2';
}

// ----------------------------------------------------
// 1. BASELINE EXECUTION (Browser Composition)
// ----------------------------------------------------
async function executeBaseline(userId) {
  const traceId = `tr_base_${Date.now()}`;
  const waterfallSteps = [];
  const overallStart = performance.now();
  let totalBytes = 0;
  let clientRequests = 0;

  // Helper fetch with timing
  async function timedFetch(url, stepName, stepType) {
    const start = performance.now() - overallStart;
    clientRequests++;
    const res = await fetch(url, { headers: { 'x-trace-id': traceId } });
    const end = performance.now() - overallStart;
    const text = await res.text();
    totalBytes += new Blob([text]).size;
    let data = null;
    try { data = JSON.parse(text); } catch (e) {}

    waterfallSteps.push({
      name: stepName,
      type: stepType,
      start,
      end,
      duration: end - start,
      status: res.status
    });

    return { ok: res.ok, status: res.status, data };
  }

  let user = null;
  // Step 1: Web client fetches user, Mobile does not need user
  if (state.clientType === 'web') {
    const userRes = await timedFetch(`${USER_URL}/api/users/${userId}`, 'GET /api/users/:id', 'user');
    user = userRes.data;
  }

  // Step 2: Fetch Orders
  const ordersRes = await timedFetch(`${ORDER_URL}/api/orders?userId=${userId}`, `GET /api/orders?userId=${userId}`, 'order');
  const orders = ordersRes.data || [];

  // Step 3: Fetch Products sequentially (revealing pure baseline waterfall)
  const productMap = new Map();
  let productError = null;

  for (const order of orders) {
    for (const item of order.items) {
      if (!productMap.has(item.productId)) {
        try {
          const prodRes = await timedFetch(
            `${PRODUCT_URL}/api/products/${item.productId}`,
            `GET /api/products/${item.productId}`,
            'product'
          );
          if (prodRes.ok && prodRes.data) {
            productMap.set(item.productId, prodRes.data);
          } else {
            productError = `Product Service ${prodRes.status}`;
          }
        } catch (err) {
          productError = 'Product Service unreachable';
        }
      }
    }
  }

  const overallEnd = performance.now();
  const networkDuration = overallEnd - overallStart;

  // Assembly in browser
  let resultData = null;
  if (state.clientType === 'web') {
    resultData = {
      user,
      orders: orders.map(o => ({
        ...o,
        items: o.items.map(i => ({
          ...i,
          product: productMap.get(i.productId) || null,
          productError: productMap.has(i.productId) ? undefined : productError
        }))
      }))
    };
  } else {
    resultData = orders.map(o => {
      const first = o.items[0];
      const prod = first ? productMap.get(first.productId) : null;
      return {
        orderId: o.id,
        status: o.status,
        productName: prod ? prod.name : null,
        thumbnailUrl: prod ? prod.thumbnailUrl : null,
        error: prod ? undefined : productError
      };
    });
  }

  // Fetch metrics from server
  const metrics = await fetchTraceMetrics(traceId);

  return {
    data: resultData,
    networkDuration,
    totalBytes,
    clientRequests,
    waterfallSteps,
    metrics,
    traceId
  };
}

// ----------------------------------------------------
// 2. BFF EXECUTION
// ----------------------------------------------------
async function executeBff(userId) {
  const traceId = `tr_bff_${Date.now()}`;
  const overallStart = performance.now();

  const endpoint = state.clientType === 'web'
    ? `${BFF_URL}/api/bff/web/dashboard?userId=${userId}`
    : `${BFF_URL}/api/bff/mobile/orders?userId=${userId}`;

  const res = await fetch(endpoint, { headers: { 'x-trace-id': traceId } });
  const overallEnd = performance.now();
  const text = await res.text();
  const totalBytes = new Blob([text]).size;
  const networkDuration = overallEnd - overallStart;
  const data = JSON.parse(text);

  const waterfallSteps = [{
    name: state.clientType === 'web' ? 'GET /api/bff/web/dashboard' : 'GET /api/bff/mobile/orders',
    type: 'bff',
    start: 0,
    end: networkDuration,
    duration: networkDuration,
    status: res.status
  }];

  const metrics = await fetchTraceMetrics(traceId);

  return {
    data,
    networkDuration,
    totalBytes,
    clientRequests: 1,
    waterfallSteps,
    metrics,
    traceId
  };
}

// ----------------------------------------------------
// 3. GRAPHQL EXECUTION (Naive or DataLoader)
// ----------------------------------------------------
async function executeGraphQL(userId, useDataLoader) {
  const traceId = `tr_gql_${Date.now()}`;
  const overallStart = performance.now();

  const webQuery = `
    query WebDashboard($userId: ID!) {
      webDashboard(userId: $userId) {
        user { id name email avatarUrl }
        orders {
          id status totalAmount createdAt
          items {
            productId quantity price
            product { id name price thumbnailUrl category description }
          }
        }
      }
    }
  `;

  const mobileQuery = `
    query MobileOrders($userId: ID!) {
      mobileOrders(userId: $userId) {
        orderId
        status
        productName
        thumbnailUrl
      }
    }
  `;

  const query = state.clientType === 'web' ? webQuery : mobileQuery;

  const res = await fetch(`${GRAPHQL_URL}/graphql`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-trace-id': traceId,
      'x-use-dataloader': useDataLoader ? 'true' : 'false'
    },
    body: JSON.stringify({ query, variables: { userId } })
  });

  const overallEnd = performance.now();
  const text = await res.text();
  const totalBytes = new Blob([text]).size;
  const networkDuration = overallEnd - overallStart;
  const json = JSON.parse(text);
  const data = state.clientType === 'web' ? json.data?.webDashboard : json.data?.mobileOrders;

  const stepName = useDataLoader
    ? `POST /graphql (DataLoader Batch)`
    : `POST /graphql (Naive N+1)`;

  const waterfallSteps = [{
    name: stepName,
    type: 'graphql',
    start: 0,
    end: networkDuration,
    duration: networkDuration,
    status: res.status
  }];

  const metrics = await fetchTraceMetrics(traceId);

  return {
    data,
    networkDuration,
    totalBytes,
    clientRequests: 1,
    waterfallSteps,
    metrics,
    traceId
  };
}

async function fetchTraceMetrics(traceId) {
  try {
    const res = await fetch(`${BFF_URL}/api/metrics/trace/${traceId}`);
    if (res.ok) return await res.json();
  } catch (e) {}
  return null;
}

// ----------------------------------------------------
// SINGLE EXECUTION HANDLER
// ----------------------------------------------------
async function runSingleExecution() {
  btnFetchNow.disabled = true;
  btnFetchNow.textContent = '⏳ Đang tải...';
  viewportContent.innerHTML = '<div class="empty-state">Đang gửi truy vấn và ghép nối dữ liệu...</div>';

  try {
    const userId = getUserId();
    let result = null;

    if (state.variant === 'baseline') {
      result = await executeBaseline(userId);
    } else if (state.variant === 'bff') {
      result = await executeBff(userId);
    } else if (state.variant === 'graphql-naive') {
      result = await executeGraphQL(userId, false);
    } else if (state.variant === 'graphql-dataloader') {
      result = await executeGraphQL(userId, true);
    }

    state.lastTraceId = result.traceId;

    // Render Metrics Strip
    renderMetricsStrip(result);

    // Render Viewport
    renderViewport(result.data);

    // Render Waterfall
    renderWaterfall(result.waterfallSteps, result.networkDuration);

    // Render Trace details
    renderTrace(result.metrics);

  } catch (err) {
    viewportContent.innerHTML = `<div class="empty-state" style="color:var(--danger)">Lỗi: ${err.message}</div>`;
  } finally {
    btnFetchNow.disabled = false;
    btnFetchNow.textContent = '⚡ Chạy Đơn Lẻ (Execute)';
  }
}

// ----------------------------------------------------
// RENDERING HELPERS
// ----------------------------------------------------
function renderMetricsStrip(result) {
  metricClientReq.textContent = result.clientRequests;
  metricDuration.innerHTML = `${result.networkDuration.toFixed(1)} <span class="unit">ms</span>`;
  metricPayload.innerHTML = `${(result.totalBytes / 1024).toFixed(2)} <span class="unit">KB</span>`;

  if (result.metrics) {
    metricProductCalls.textContent = result.metrics.serviceCalls.productService;
    const totalDb = result.metrics.dbQueries.userDb + result.metrics.dbQueries.orderDb + result.metrics.dbQueries.productDb;
    metricDbQueries.textContent = totalDb;
  } else {
    metricProductCalls.textContent = '--';
    metricDbQueries.textContent = '--';
  }
}

function renderViewport(data) {
  if (!data) {
    viewportContent.innerHTML = '<div class="empty-state">Không có dữ liệu trả về</div>';
    return;
  }

  if (state.clientType === 'web') {
    renderWebView(data);
  } else {
    renderMobileView(data);
  }
}

function renderWebView(data) {
  const user = data.user;
  const orders = data.orders || [];

  let html = '';

  if (user) {
    html += `
      <div class="user-card">
        <img class="user-avatar" src="${user.avatarUrl}" alt="${user.name}">
        <div>
          <div class="user-name">${user.name}</div>
          <div class="user-email">${user.email} (ID: ${user.id})</div>
        </div>
      </div>
    `;
  }

  html += `<div class="orders-list">`;
  for (const order of orders) {
    html += `
      <div class="order-card">
        <div class="order-top">
          <span class="order-id">${order.id}</span>
          <span class="status-badge status-${order.status}">${order.status}</span>
        </div>
        <div style="font-size:0.8rem; color:var(--text-muted)">
          Tổng tiền: <strong>${(order.totalAmount || 0).toLocaleString()} đ</strong> • Ngày: ${new Date(order.createdAt).toLocaleDateString()}
        </div>
        <div class="items-list">
    `;

    for (const item of order.items || []) {
      const prod = item.product;
      const isError = item.productError || (!prod && state.faultMode === 'error');

      html += `
        <div class="item-row">
          ${prod && prod.thumbnailUrl ? `<img class="item-thumb" src="${prod.thumbnailUrl}">` : ''}
          <div class="item-info">
            ${isError 
              ? `<div class="error-badge">⚠️ Product Service Unavailable</div>`
              : `<div class="item-name">${prod ? prod.name : 'Đang xử lý...'}</div>`
            }
            <div class="item-price">Số lượng: ${item.quantity} ${prod ? `• Đơn giá: ${prod.price.toLocaleString()} đ` : ''}</div>
          </div>
        </div>
      `;
    }

    html += `</div></div>`;
  }
  html += `</div>`;

  viewportContent.innerHTML = html;
}

function renderMobileView(data) {
  const list = Array.isArray(data) ? data : [];
  let html = `<div class="mobile-device-frame"><div class="mobile-notch"></div>`;

  for (const item of list) {
    const isError = item.error || (!item.productName && state.faultMode === 'error');
    html += `
      <div class="mobile-order-card">
        ${item.thumbnailUrl ? `<img class="mobile-thumb" src="${item.thumbnailUrl}">` : ''}
        <div class="mobile-info">
          <div style="display:flex; justify-content:space-between">
            <span class="mobile-order-id">${item.orderId}</span>
            <span class="status-badge status-${item.status}">${item.status}</span>
          </div>
          ${isError 
            ? `<div class="error-badge">⚠️ Lỗi tải SP</div>`
            : `<div class="mobile-product-name">${item.productName || 'Không có tên SP'}</div>`
          }
        </div>
      </div>
    `;
  }

  html += `</div>`;
  viewportContent.innerHTML = html;
}

function renderWaterfall(steps, totalDuration) {
  if (!steps || steps.length === 0) {
    waterfallContainer.innerHTML = '<div class="empty-state">Chưa có waterfall</div>';
    return;
  }

  const maxTime = Math.max(totalDuration, 1);
  let html = '';

  for (const s of steps) {
    const leftPct = ((s.start / maxTime) * 100).toFixed(1);
    const widthPct = Math.max((s.duration / maxTime) * 100, 2).toFixed(1);

    html += `
      <div class="waterfall-item">
        <div class="wf-header">
          <span class="wf-title">${s.name} [HTTP ${s.status}]</span>
          <span class="wf-duration">${s.duration.toFixed(1)} ms</span>
        </div>
        <div class="wf-track">
          <div class="wf-bar wf-bar-${s.type}" style="left:${leftPct}%; width:${widthPct}%"></div>
        </div>
      </div>
    `;
  }

  waterfallContainer.innerHTML = html;
}

function renderTrace(metrics) {
  if (!metrics) {
    traceLog.innerHTML = '<pre>Không có thông tin trace.</pre>';
    return;
  }

  let text = `Trace ID: ${metrics.traceId}\n`;
  text += `Client Requests: ${metrics.clientRequests}\n`;
  text += `Service Calls:\n`;
  text += `  • User Service:    ${metrics.serviceCalls.userService}\n`;
  text += `  • Order Service:   ${metrics.serviceCalls.orderService}\n`;
  text += `  • Product Service: ${metrics.serviceCalls.productService}\n`;
  text += `Database Queries:\n`;
  text += `  • User DB:    ${metrics.dbQueries.userDb}\n`;
  text += `  • Order DB:   ${metrics.dbQueries.orderDb}\n`;
  text += `  • Product DB: ${metrics.dbQueries.productDb}\n\n`;
  text += `Events Timeline:\n`;
  for (const ev of (metrics.details || [])) {
    text += `${ev}\n`;
  }

  traceLog.innerHTML = `<pre>${text}</pre>`;
}

// ----------------------------------------------------
// AUTOMATED 5 CYCLES BENCHMARK RUNNER
// ----------------------------------------------------
async function runFullBenchmark() {
  btnRunBenchmark.disabled = true;
  btnRunBenchmark.textContent = '⏳ Đang chạy 5 chu kỳ đo...';

  // Switch to benchmark tab
  document.querySelector('.tab-btn[data-tab="benchmark"]').click();
  benchmarkTableContainer.innerHTML = '<div class="empty-state">Đang thực hiện 5 lần đo (1 Cold Run + 4 Warm Runs) cho toàn bộ 4 biến thể...</div>';

  const variants = [
    { id: 'baseline', name: 'Baseline (Client-side)' },
    { id: 'bff', name: 'BFF Gateway' },
    { id: 'graphql-naive', name: 'GraphQL (Naive N+1)' },
    { id: 'graphql-dataloader', name: 'GraphQL (DataLoader)' }
  ];

  const results = [];
  const userId = getUserId();

  for (const v of variants) {
    const runs = [];

    for (let cycle = 1; cycle <= 5; cycle++) {
      let r = null;
      if (v.id === 'baseline') r = await executeBaseline(userId);
      else if (v.id === 'bff') r = await executeBff(userId);
      else if (v.id === 'graphql-naive') r = await executeGraphQL(userId, false);
      else if (v.id === 'graphql-dataloader') r = await executeGraphQL(userId, true);

      runs.push(r);
      // Short delay between cycles
      await new Promise(res => setTimeout(res, 50));
    }

    // Extract stats
    const durations = runs.map(r => r.networkDuration).sort((a, b) => a - b);
    const medianDuration = durations[2];
    const minDuration = durations[0];
    const maxDuration = durations[4];

    const last = runs[4];
    const clientReq = last.clientRequests;
    const payloadKb = (last.totalBytes / 1024).toFixed(2);
    const prodCalls = last.metrics ? last.metrics.serviceCalls.productService : '--';
    const totalDb = last.metrics 
      ? (last.metrics.dbQueries.userDb + last.metrics.dbQueries.orderDb + last.metrics.dbQueries.productDb) 
      : '--';

    results.push({
      variant: v.name,
      coldDuration: runs[0].networkDuration.toFixed(1),
      medianDuration: medianDuration.toFixed(1),
      range: `${minDuration.toFixed(1)} - ${maxDuration.toFixed(1)}`,
      clientReq,
      prodCalls,
      totalDb,
      payloadKb
    });
  }

  // Render Table
  let html = `
    <table class="benchmark-table">
      <thead>
        <tr>
          <th>Biến Thể (Variant)</th>
          <th>Cold Run (ms)</th>
          <th>Median (ms)</th>
          <th>Khoảng Min-Max</th>
          <th>Client Req</th>
          <th>Product Calls (N+1)</th>
          <th>Total DB Queries</th>
          <th>Payload (KB)</th>
        </tr>
      </thead>
      <tbody>
  `;

  for (const r of results) {
    const isHighlight = r.variant.includes('DataLoader') ? 'style="background:rgba(16,185,129,0.08); font-weight:600"' : '';
    html += `
      <tr ${isHighlight}>
        <td>${r.variant}</td>
        <td>${r.coldDuration}</td>
        <td><strong style="color:var(--accent)">${r.medianDuration}</strong></td>
        <td>${r.range}</td>
        <td>${r.clientReq}</td>
        <td><strong style="${r.prodCalls > 10 ? 'color:var(--danger)' : 'color:var(--success)'}">${r.prodCalls}</strong></td>
        <td>${r.totalDb}</td>
        <td>${r.payloadKb}</td>
      </tr>
    `;
  }

  html += `</tbody></table>`;
  benchmarkTableContainer.innerHTML = html;

  btnRunBenchmark.disabled = false;
  btnRunBenchmark.textContent = '📊 Chạy Benchmark 5 Lần (Cold & Warm)';
}

// Start
document.addEventListener('DOMContentLoaded', () => {
  setupControls();
  updateViewportHeaders();
});
