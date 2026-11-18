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
  // 1. Health & Status
  const pillW1 = document.getElementById('pill-w1');
  const pillW2 = document.getElementById('pill-w2');
  const pillBroker = document.getElementById('pill-broker');
  const statLlmCalls = document.getElementById('stat-llm-calls');

  // W1 Status
  pillW1.className = `flex items-center space-x-1.5 px-2 py-1 rounded-md text-xs font-semibold ${
    data.workers.W1.status === 'RUNNING' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
    data.workers.W1.status === 'CRASHED' ? 'bg-rose-50 text-rose-700 border border-rose-200 animate-pulse' :
    'bg-slate-100 text-slate-600 border border-slate-200'
  }`;
  pillW1.innerHTML = `<span class="w-2 h-2 rounded-full ${data.workers.W1.status === 'RUNNING' ? 'bg-emerald-500' : data.workers.W1.status === 'CRASHED' ? 'bg-rose-500' : 'bg-slate-400'}"></span><span>W1: ${data.workers.W1.status}${data.workers.W1.pid ? ` (${data.workers.W1.pid})` : ''}</span>`;

  // W2 Status
  pillW2.className = `flex items-center space-x-1.5 px-2 py-1 rounded-md text-xs font-semibold ${
    data.workers.W2.status === 'RUNNING' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' :
    data.workers.W2.status === 'CRASHED' ? 'bg-rose-50 text-rose-700 border border-rose-200 animate-pulse' :
    'bg-slate-100 text-slate-600 border border-slate-200'
  }`;
  pillW2.innerHTML = `<span class="w-2 h-2 rounded-full ${data.workers.W2.status === 'RUNNING' ? 'bg-emerald-500' : data.workers.W2.status === 'CRASHED' ? 'bg-rose-500' : 'bg-slate-400'}"></span><span>W2: ${data.workers.W2.status}${data.workers.W2.pid ? ` (${data.workers.W2.pid})` : ''}</span>`;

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

// Worker Controls
async function startWorker(id) {
  await fetch(`/api/workers/${id}/start`, { method: 'POST' });
}
async function stopWorker(id) {
  await fetch(`/api/workers/${id}/stop`, { method: 'POST' });
}
async function killWorker(id) {
  await fetch(`/api/workers/${id}/kill`, { method: 'POST' });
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
