// Dashboard Realtime Logic (Screen 2)

// Global state cache for modal inspection
let currentSummaries = [];

// Connect to Server-Sent Events (SSE)
function initSSE() {
  const evtSource = new EventSource('/api/events');

  evtSource.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      updateDashboard(data);
    } catch (e) {
      console.error('Failed to parse SSE payload:', e);
    }
  };

  evtSource.onerror = () => {
    console.warn('SSE connection lost, reconnecting...');
  };
}

function updateDashboard(data) {
  // 1. Health & Status Top Header
  const pillW1 = document.getElementById('pill-w1');
  const pillW2 = document.getElementById('pill-w2');
  const pillBroker = document.getElementById('pill-broker');
  const statLlmCalls = document.getElementById('stat-llm-calls');

  // W1 Top Status Pill
  pillW1.className = `flex items-center space-x-1.5 px-2 py-1 rounded-md text-xs font-semibold ${
    data.workers.W1.status === 'RUNNING' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
    data.workers.W1.status === 'CRASHED' ? 'bg-rose-50 text-rose-700 border border-rose-200 animate-pulse' :
    'bg-slate-100 text-slate-600 border border-slate-200'
  }`;
  pillW1.innerHTML = `<span class="w-2 h-2 rounded-full ${data.workers.W1.status === 'RUNNING' ? 'bg-emerald-500' : data.workers.W1.status === 'CRASHED' ? 'bg-rose-500' : 'bg-slate-400'}"></span><span>W1: ${data.workers.W1.status}${data.workers.W1.pid ? ` (${data.workers.W1.pid})` : ''}</span>`;

  // W2 Top Status Pill
  pillW2.className = `flex items-center space-x-1.5 px-2 py-1 rounded-md text-xs font-semibold ${
    data.workers.W2.status === 'RUNNING' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
    data.workers.W2.status === 'CRASHED' ? 'bg-rose-50 text-rose-700 border border-rose-200 animate-pulse' :
    'bg-slate-100 text-slate-600 border border-slate-200'
  }`;
  pillW2.innerHTML = `<span class="w-2 h-2 rounded-full ${data.workers.W2.status === 'RUNNING' ? 'bg-emerald-500' : data.workers.W2.status === 'CRASHED' ? 'bg-rose-500' : 'bg-slate-400'}"></span><span>W2: ${data.workers.W2.status}${data.workers.W2.pid ? ` (${data.workers.W2.pid})` : ''}</span>`;

  // 1.1 Worker Dedicated Cards (W1 & W2 Management Section)
  updateWorkerCard('W1', data.workers.W1);
  updateWorkerCard('W2', data.workers.W2);

  // Broker Status
  pillBroker.className = `flex items-center space-x-1.5 px-2 py-1 rounded-md text-xs font-semibold ${
    data.queues.connected ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200 animate-pulse'
  }`;
  pillBroker.innerHTML = `<span class="w-2 h-2 rounded-full ${data.queues.connected ? 'bg-emerald-500' : 'bg-rose-500'}"></span><span>RabbitMQ: ${data.queues.connected ? 'CONNECTED (5672)' : 'DISCONNECTED'}</span>`;

  // Mock LLM counter
  statLlmCalls.textContent = data.mock_llm.global_calls;

  // 2. Queue Snapshots
  document.getElementById('q-main-ready').textContent = data.queues.summaries.ready;
  document.getElementById('q-main-unacked').textContent = data.queues.summaries.unacked;
  document.getElementById('q-retry-ready').textContent = data.queues.retry.ready;
  document.getElementById('q-dlq-ready').textContent = data.queues.dlq.ready;

  // 3. Database Tables
  renderJobsTable(data.db.jobs);
  renderSummariesTable(data.db.summaries);
  renderAttemptsTable(data.db.attempts);
  renderVideosTable(data.db.videos);

  // Counters in tab titles
  document.getElementById('count-jobs').textContent = data.db.jobs.length;
  document.getElementById('count-summaries').textContent = data.db.summaries.length;
  document.getElementById('count-attempts').textContent = data.db.attempts.length;
  document.getElementById('count-videos').textContent = data.db.videos.length;
}

// Render Jobs Table
function renderJobsTable(jobs) {
  const tbody = document.getElementById('tbody-jobs');
  if (!jobs || jobs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="py-4 text-center text-slate-400">Chưa có dữ liệu</td></tr>';
    return;
  }

  tbody.innerHTML = jobs.map(j => {
    let statusClass = 'bg-amber-50 text-amber-700 border-amber-200';
    if (j.status === 'DONE') statusClass = 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (j.status === 'DEAD_LETTERED') statusClass = 'bg-rose-50 text-rose-700 border-rose-200';

    return `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-2.5 font-bold text-slate-800">${j.job_id}</td>
        <td class="py-2.5 text-indigo-600">${j.video_id}</td>
        <td class="py-2.5 text-slate-600 font-sans font-semibold">${j.version}</td>
        <td class="py-2.5">
          <span class="px-2 py-0.5 rounded text-[11px] font-bold border ${statusClass}">
            ${j.status}
          </span>
        </td>
        <td class="py-2.5 text-slate-400 text-[11px] font-sans">${new Date(j.created_at).toLocaleTimeString('vi-VN')}</td>
      </tr>
    `;
  }).join('');
}

// Render Summaries Table
function renderSummariesTable(summaries) {
  currentSummaries = summaries;
  const tbody = document.getElementById('tbody-summaries');
  if (!summaries || summaries.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="py-4 text-center text-slate-400">Chưa có dữ liệu</td></tr>';
    return;
  }

  tbody.innerHTML = summaries.map(s => {
    const preview = (s.summary_text || '').replace(/#|\*|_/g, '').slice(0, 75) + '...';
    return `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-2.5 text-slate-400 font-mono text-[11px]">${s.id}</td>
        <td class="py-2.5 font-mono font-bold text-emerald-700">${s.job_id}</td>
        <td class="py-2.5 font-mono text-indigo-600">${s.video_id}</td>
        <td class="py-2.5 font-semibold text-slate-700">${s.version}</td>
        <td class="py-2.5 text-slate-600 text-xs">${preview}</td>
        <td class="py-2.5">
          <button onclick="viewSummaryModal('${s.job_id}')" class="px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold text-xs border border-indigo-200 transition">
            Xem Chi Tiết
          </button>
        </td>
      </tr>
    `;
  }).join('');
}

// Render Attempts Table
function renderAttemptsTable(attempts) {
  const tbody = document.getElementById('tbody-attempts');
  if (!attempts || attempts.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="py-4 text-center text-slate-400">Chưa có dữ liệu</td></tr>';
    return;
  }

  tbody.innerHTML = attempts.map(a => {
    let statusBadge = 'bg-slate-100 text-slate-700';
    if (a.status === 'SUCCEEDED') statusBadge = 'bg-emerald-50 text-emerald-700 border border-emerald-200';
    if (a.status === 'TRANSIENT_ERROR') statusBadge = 'bg-amber-50 text-amber-700 border border-amber-200';
    if (a.status === 'PERMANENT_ERROR') statusBadge = 'bg-rose-50 text-rose-700 border border-rose-200';
    if (a.status === 'DUPLICATE') statusBadge = 'bg-purple-50 text-purple-700 border border-purple-200';
    if (a.status === 'CRASHED') statusBadge = 'bg-red-100 text-red-800 font-bold border border-red-300 animate-pulse';

    return `
      <tr class="hover:bg-slate-50 transition">
        <td class="py-2 text-slate-400">${a.id}</td>
        <td class="py-2 font-bold text-slate-800">${a.job_id}</td>
        <td class="py-2 text-slate-500">${a.message_id}</td>
        <td class="py-2 text-center font-bold text-slate-700">${a.attempt_number}</td>
        <td class="py-2 text-indigo-600 font-bold">${a.worker_id}</td>
        <td class="py-2 text-center">
          <span class="px-1.5 py-0.5 rounded text-[10px] ${a.redelivered ? 'bg-orange-100 text-orange-800 font-bold' : 'text-slate-400'}">
            ${a.redelivered ? 'TRUE' : 'false'}
          </span>
        </td>
        <td class="py-2">
          <span class="px-2 py-0.5 rounded text-[10px] font-bold ${statusBadge}">
            ${a.status}
          </span>
        </td>
        <td class="py-2 text-[11px] text-rose-600">${a.error_type || '-'}</td>
        <td class="py-2 text-slate-400 text-[11px] font-sans">${new Date(a.started_at).toLocaleTimeString('vi-VN')}</td>
      </tr>
    `;
  }).join('');
}

// Render Videos Table
function renderVideosTable(videos) {
  const tbody = document.getElementById('tbody-videos');
  if (!videos || videos.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="py-4 text-center text-slate-400">Chưa có dữ liệu</td></tr>';
    return;
  }

  tbody.innerHTML = videos.map(v => `
    <tr class="hover:bg-slate-50 transition">
      <td class="py-2.5 font-mono font-bold text-indigo-700">${v.video_id}</td>
      <td class="py-2.5 text-slate-800 font-medium">${v.title || '-'}</td>
      <td class="py-2.5">
        <span class="px-2 py-0.5 rounded text-[11px] font-semibold ${v.has_caption ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}">
          ${v.has_caption ? 'Có (1)' : 'Không (0)'}
        </span>
      </td>
      <td class="py-2.5 font-mono font-bold text-slate-800 text-center">Version ${v.current_summary_version}</td>
    </tr>
  `).join('');
}

// Tab Switching
document.querySelectorAll('.db-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.db-tab').forEach(t => {
      t.className = 'db-tab px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-white';
    });
    tab.className = 'db-tab active px-3 py-1.5 rounded-lg text-xs font-bold bg-white text-indigo-700 shadow-sm border border-slate-200';

    const tabName = tab.dataset.tab;
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.add('hidden'));
    document.getElementById(`tab-${tabName}`).classList.remove('hidden');
  });
});

// View Summary Modal
function viewSummaryModal(jobId) {
  const summary = currentSummaries.find(s => s.job_id === jobId);
  if (!summary) return;

  document.getElementById('modal-title').textContent = `Bản Tóm Tắt Job: ${summary.job_id} (Video ${summary.video_id} - Version ${summary.version})`;
  document.getElementById('modal-body').textContent = summary.summary_text;
  document.getElementById('summary-modal').classList.remove('hidden');
}

function closeModal() {
  document.getElementById('summary-modal').classList.add('hidden');
}

// Reset Demo Data
document.getElementById('btn-reset-demo').addEventListener('click', async () => {
  const confirmed = confirm('Bạn có chắc chắn muốn Reset toàn bộ dữ liệu demo (Xóa DB & dọn sạch các queue RabbitMQ)?');
  if (!confirmed) return;

  try {
    const res = await fetch('/api/reset', { method: 'POST' });
    const data = await res.json();
    alert(data.message || 'Reset thành công!');
  } catch (e) {
    alert('Lỗi reset: ' + e.message);
  }
});

// Replay All DLQ
document.getElementById('btn-replay-dlq').addEventListener('click', async () => {
  try {
    const res = await fetch('/summaries/replay', { method: 'POST' });
    const data = await res.json();
    if (data.success) {
      alert(`Đã Replay message ${data.replayedMessageId} từ DLQ quay lại queue chính!`);
    } else {
      alert('Không có message nào trong DLQ để Replay.');
    }
  } catch (e) {
    alert('Lỗi replay: ' + e.message);
  }
});

// Helper to update dedicated worker cards
function updateWorkerCard(id, workerState) {
  const lowId = id.toLowerCase();
  const box = document.getElementById(`box-worker-${lowId}`);
  const dot = document.getElementById(`dot-status-${lowId}`);
  const pidText = document.getElementById(`pid-text-${lowId}`);
  const badge = document.getElementById(`badge-status-${lowId}`);

  if (!box || !dot || !pidText || !badge) return;

  const isRunning = workerState.status === 'RUNNING';
  const isCrashed = workerState.status === 'CRASHED';
  const isStopped = workerState.status === 'STOPPED';

  // Box background & border styling
  if (isRunning) {
    box.className = 'p-4 rounded-xl border-2 border-emerald-300 bg-emerald-50/40 flex flex-col justify-between space-y-3 shadow-xs transition';
    dot.className = 'w-3.5 h-3.5 rounded-full bg-emerald-500 shadow-sm animate-pulse';
    badge.className = 'px-2.5 py-1 rounded-full text-xs font-bold font-mono bg-emerald-100 text-emerald-800 border border-emerald-300';
    badge.textContent = 'RUNNING';
    pidText.textContent = `PID: ${workerState.pid || 'Active'}`;
  } else if (isCrashed) {
    box.className = 'p-4 rounded-xl border-2 border-rose-300 bg-rose-50/40 flex flex-col justify-between space-y-3 shadow-xs transition';
    dot.className = 'w-3.5 h-3.5 rounded-full bg-rose-500 shadow-sm animate-ping';
    badge.className = 'px-2.5 py-1 rounded-full text-xs font-bold font-mono bg-rose-100 text-rose-800 border border-rose-300';
    badge.textContent = 'CRASHED';
    pidText.textContent = 'Tiến trình đã sập (Exit Code != 0)';
  } else {
    box.className = 'p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-between space-y-3 transition opacity-75';
    dot.className = 'w-3.5 h-3.5 rounded-full bg-slate-400';
    badge.className = 'px-2.5 py-1 rounded-full text-xs font-bold font-mono bg-slate-200 text-slate-700 border border-slate-300';
    badge.textContent = 'STOPPED';
    pidText.textContent = 'Tiến trình đã dừng (Chưa chạy)';
  }

  // Update Crash Marker Toggle Buttons & Label
  const marker = workerState.marker || null;
  const labelMarker = document.getElementById(`label-active-marker-${lowId}`);
  if (labelMarker) {
    if (marker) {
      labelMarker.className = 'text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300 animate-pulse';
      labelMarker.textContent = `BẬT: ${marker}`;
    } else {
      labelMarker.className = 'text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200';
      labelMarker.textContent = 'Không bật';
    }
  }

  // Highlight active toggle button
  const markers = ['before_llm_call', 'after_llm_before_commit', 'after_commit_before_ack'];
  markers.forEach(m => {
    const btn = document.getElementById(`toggle-${lowId}-${m}`);
    if (btn) {
      if (marker === m) {
        btn.className = 'marker-toggle-btn py-1 px-1.5 rounded border border-rose-400 bg-rose-600 text-white font-bold text-center truncate shadow-xs';
      } else {
        btn.className = 'marker-toggle-btn py-1 px-1.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-medium text-center truncate transition';
      }
    }
  });
}

// Toggle Crash Marker for Worker
async function toggleWorkerMarker(id, marker) {
  try {
    const lowId = id.toLowerCase();
    const label = document.getElementById(`label-active-marker-${lowId}`);
    const currentlyActive = label?.textContent.includes(marker);

    const targetMarker = currentlyActive ? null : marker;
    const res = await fetch(`/api/workers/${id}/marker`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ marker: targetMarker })
    });
    const data = await res.json();
    console.log(`Worker ${id} marker toggled to:`, data.marker);
  } catch (e) {
    alert(`Lỗi đặt marker cho worker ${id}: ` + e.message);
  }
}

// Worker Controls
async function startWorker(id) {
  try {
    const res = await fetch(`/api/workers/${id}/start`, { method: 'POST' });
    const data = await res.json();
    console.log(`Worker ${id} started:`, data);
  } catch (e) {
    alert(`Lỗi khởi động worker ${id}: ` + e.message);
  }
}

async function stopWorker(id) {
  try {
    const res = await fetch(`/api/workers/${id}/stop`, { method: 'POST' });
    const data = await res.json();
    console.log(`Worker ${id} stopped:`, data);
  } catch (e) {
    alert(`Lỗi dừng worker ${id}: ` + e.message);
  }
}

async function killWorker(id) {
  try {
    const res = await fetch(`/api/workers/${id}/kill`, { method: 'POST' });
    const data = await res.json();
    console.log(`Worker ${id} killed:`, data);
  } catch (e) {
    alert(`Lỗi force kill worker ${id}: ` + e.message);
  }
}

// Trigger Simulations
async function runSimulation(code) {
  try {
    const res = await fetch(`/api/simulation/${code}`, { method: 'POST' });
    const data = await res.json();

    if (code === 'B0') {
      alert(`[Kịch Bản B0] Kết quả đo 5 request V0 đồng bộ:\n${data.sync_latencies_ms.map((t, i) => `Request ${i+1}: ${t}ms`).join('\n')}\nTrung bình: ${(data.sync_latencies_ms.reduce((a,b)=>a+b,0)/5).toFixed(1)}ms.\nTrong khi bản Queue V1 trả 202 trong < 100ms!`);
    } else {
      console.log(`Simulation ${code} started:`, data);
    }
  } catch (e) {
    alert(`Lỗi chạy kịch bản ${code}: ` + e.message);
  }
}

// Special Trigger for F6: Stop broker simulation
function triggerF6() {
  alert('[Kịch bản F6: Sập RabbitMQ]\n1. Bạn có thể mở terminal và chạy: sudo service rabbitmq-server stop\n2. Bấm tóm tắt video trên Web App -> API sẽ trả mã lỗi 503 Service Unavailable.\n3. Chạy lại: sudo service rabbitmq-server start -> Các message trong queue durable được giữ nguyên và worker sẽ xử lý tiếp!');
}

// Init on load
document.addEventListener('DOMContentLoaded', initSSE);
