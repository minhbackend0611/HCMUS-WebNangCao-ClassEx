// Web App Logic (Screen 1)
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('summarize-form');
  const urlInput = document.getElementById('video-url-input');
  const versionSelect = document.getElementById('system-version-select');
  const versionDesc = document.getElementById('version-desc');
  const providerSelect = document.getElementById('ai-provider-select');
  const apiKeyInput = document.getElementById('api-key-input');
  const toggleKeyBtn = document.getElementById('toggle-key-visibility');
  const submitBtn = document.getElementById('submit-btn');
  const btnText = document.getElementById('btn-text');

  // Result Card Elements
  const resultCard = document.getElementById('result-card');
  const httpBadge = document.getElementById('http-badge');
  const resJobId = document.getElementById('res-job-id');
  const resMsgId = document.getElementById('res-msg-id');
  const jobStatusBadge = document.getElementById('job-status-badge');
  const summaryTitle = document.getElementById('summary-title');
  const summaryText = document.getElementById('summary-text');
  const errorBox = document.getElementById('error-box');
  const errorMessage = document.getElementById('error-message');
  const statWorker = document.getElementById('stat-worker');
  const statAttempts = document.getElementById('stat-attempts');
  const statRedelivered = document.getElementById('stat-redelivered');
  const statLatency = document.getElementById('stat-latency');

  // Step Indicators
  const stepQueued = document.getElementById('step-queued');
  const stepProcessing = document.getElementById('step-processing');
  const stepCommit = document.getElementById('step-commit');
  const stepDone = document.getElementById('step-done');
  const line1 = document.getElementById('line-1');
  const line2 = document.getElementById('line-2');
  const line3 = document.getElementById('line-3');

  // Load saved API key
  const savedKey = localStorage.getItem('llm_api_key');
  if (savedKey) apiKeyInput.value = savedKey;

  // Toggle API Key visibility
  toggleKeyBtn.addEventListener('click', () => {
    apiKeyInput.type = apiKeyInput.type === 'password' ? 'text' : 'password';
  });

  // Version descriptions
  const descriptions = {
    V0: 'Xử lý đồng bộ ngay trong HTTP request, đo độ trễ Baseline B0.',
    V1: 'Trả 202 sau khi RabbitMQ xác nhận, tắt auto-ack, commit DB xong mới ack.',
    V2: 'Phân loại lỗi, Exponential Backoff (1s, 3s, 9s), DLQ và Replay.',
    V3: 'Kích hoạt điểm ngắt sập worker thật (F1, F5, F8) và xử lý Idempotency.'
  };

  versionSelect.addEventListener('change', () => {
    versionDesc.textContent = descriptions[versionSelect.value] || '';
  });

  // Preset Buttons Click Handler
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      urlInput.value = btn.dataset.url || '';
      urlInput.focus();
    });
  });

  // Racing test button (F7)
  const racingBtn = document.getElementById('btn-preset-racing');
  if (racingBtn) {
    racingBtn.addEventListener('click', async () => {
      const confirmRun = confirm('Kích hoạt kịch bản F7: Gửi liên tiếp 2 version cho cùng 1 video để kiểm chứng thứ tự version?');
      if (!confirmRun) return;

      try {
        const res = await fetch('/api/simulation/F7', { method: 'POST' });
        const data = await res.json();
        alert(`Đã gửi 2 version (v1 và v2) vào RabbitMQ thành công!\nBạn hãy mở Dashboard để xem W1 và W2 xử lý đua version.`);
      } catch (e) {
        alert('Lỗi kích hoạt F7: ' + e.message);
      }
    });
  }

  // Set Progress Steps
  function setProgress(step) {
    // Reset all
    [stepProcessing, stepCommit, stepDone].forEach(s => {
      s.className = 'flex items-center space-x-2 text-slate-400';
      s.querySelector('span:first-child').className = 'w-6 h-6 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center font-bold';
    });
    [line1, line2, line3].forEach(l => l.className = 'h-0.5 flex-1 bg-slate-200 mx-2');

    if (step >= 1) {
      stepQueued.className = 'flex items-center space-x-2 text-indigo-600 font-semibold';
      stepQueued.querySelector('span:first-child').className = 'w-6 h-6 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold';
    }
    if (step >= 2) {
      line1.className = 'h-0.5 flex-1 bg-indigo-500 mx-2';
      stepProcessing.className = 'flex items-center space-x-2 text-indigo-600 font-semibold';
      stepProcessing.querySelector('span:first-child').className = 'w-6 h-6 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold';
    }
    if (step >= 3) {
      line2.className = 'h-0.5 flex-1 bg-indigo-500 mx-2';
      stepCommit.className = 'flex items-center space-x-2 text-indigo-600 font-semibold';
      stepCommit.querySelector('span:first-child').className = 'w-6 h-6 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold';
    }
    if (step >= 4) {
      line3.className = 'h-0.5 flex-1 bg-emerald-500 mx-2';
      stepDone.className = 'flex items-center space-x-2 text-emerald-600 font-semibold';
      stepDone.querySelector('span:first-child').className = 'w-6 h-6 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center font-bold';
    }
  }

  // Form Submit Handler
  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const url = urlInput.value.trim();
    if (!url) return;

    const version = versionSelect.value;
    const provider = providerSelect.value;
    const apiKey = apiKeyInput.value.trim();

    if (apiKey) localStorage.setItem('llm_api_key', apiKey);

    // Update UI for loading
    submitBtn.disabled = true;
    btnText.textContent = 'Đang gửi yêu cầu...';
    resultCard.classList.remove('hidden');
    errorBox.classList.add('hidden');
    summaryTitle.textContent = 'Đang kết nối tới Message Broker...';
    summaryText.textContent = 'Đang chờ xử lý...';
    setProgress(1);

    const startTime = Date.now();

    try {
      const res = await fetch('/summaries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          system_version: version,
          ai_provider: provider,
          api_key: apiKey
        })
      });

      const data = await res.json();

      if (version === 'V0') {
        // V0: Synchronous response (200 OK)
        httpBadge.textContent = '200 OK';
        httpBadge.className = 'px-2.5 py-1 rounded text-xs font-bold font-mono bg-emerald-50 text-emerald-700 border border-emerald-200';
        resJobId.textContent = data.job_id || 'J0';
        resMsgId.textContent = 'N/A (Sync)';
        jobStatusBadge.textContent = data.status;
        jobStatusBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';

        if (data.status === 'DONE') {
          setProgress(4);
          summaryTitle.textContent = 'Bản tóm tắt hoàn tất (Đồng bộ)';
          summaryText.textContent = data.summary;
          statLatency.textContent = `${data.latency_ms} ms`;
          statAttempts.textContent = '1';
          statWorker.textContent = 'API Main Process';
          statRedelivered.textContent = 'false';
        } else {
          errorBox.classList.remove('hidden');
          errorMessage.textContent = data.error || 'Xử lý đồng bộ thất bại';
        }

        submitBtn.disabled = false;
        btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
        return;
      }

      // V1 - V3: Asynchronous response (202 Accepted or 503)
      if (res.status === 202) {
        httpBadge.textContent = '202 ACCEPTED';
        httpBadge.className = 'px-2.5 py-1 rounded text-xs font-bold font-mono bg-blue-50 text-blue-700 border border-blue-200';
        resJobId.textContent = data.job_id;
        resMsgId.textContent = data.message_id;
        jobStatusBadge.textContent = 'QUEUED';
        jobStatusBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200';
        summaryTitle.textContent = `Job ${data.job_id} đã vào hàng đợi RabbitMQ`;
        summaryText.textContent = 'Message đã được RabbitMQ xác nhận (Publisher Confirm). Đang chờ Worker nhận...';

        // Poll for completion
        pollJobStatus(data.job_id, startTime);
      } else {
        // 503 or error
        httpBadge.textContent = `${res.status} ERROR`;
        httpBadge.className = 'px-2.5 py-1 rounded text-xs font-bold font-mono bg-rose-50 text-rose-700 border border-rose-200';
        errorBox.classList.remove('hidden');
        errorMessage.textContent = data.error || 'Broker không thể xác nhận message.';
        submitBtn.disabled = false;
        btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
      }
    } catch (err) {
      errorBox.classList.remove('hidden');
      errorMessage.textContent = err.message;
      submitBtn.disabled = false;
      btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
    }
  });

  // Polling Function for Asynchronous Jobs
  async function pollJobStatus(jobId, startTime) {
    let attemptsCount = 0;

    const interval = setInterval(async () => {
      attemptsCount++;

      try {
        const res = await fetch(`/summaries/${jobId}`);
        if (!res.ok) return;

        const jobData = await res.json();

        // Update technical footer
        if (jobData.attempts && jobData.attempts.length > 0) {
          const latestAttempt = jobData.attempts[jobData.attempts.length - 1];
          statWorker.textContent = latestAttempt.worker_id;
          statAttempts.textContent = `${jobData.attempts.length}`;
          statRedelivered.textContent = latestAttempt.redelivered ? 'true (giao lại)' : 'false';

          if (latestAttempt.status === 'RUNNING') {
            setProgress(2);
            summaryText.textContent = `Worker ${latestAttempt.worker_id} đang xử lý lượt thứ ${jobData.attempts.length}...`;
          }
        }

        if (jobData.status === 'DONE') {
          clearInterval(interval);
          setProgress(4);
          jobStatusBadge.textContent = 'DONE';
          jobStatusBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';
          summaryTitle.textContent = `Bản tóm tắt hoàn tất (Job ${jobId} - Version ${jobData.version})`;
          summaryText.textContent = jobData.summary || 'Không có nội dung tóm tắt.';
          statLatency.textContent = `${Date.now() - startTime} ms`;
          submitBtn.disabled = false;
          btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
        } else if (jobData.status === 'DEAD_LETTERED') {
          clearInterval(interval);
          jobStatusBadge.textContent = 'DEAD_LETTERED';
          jobStatusBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200';
          summaryTitle.textContent = `Job ${jobId} chuyển vào Dead-Letter Queue`;
          errorBox.classList.remove('hidden');

          const lastErr = jobData.attempts?.[jobData.attempts.length - 1]?.error_type;
          errorMessage.textContent = `Message đã bị đưa vào summaries.dlq. Nguyên nhân: ${lastErr || 'Lỗi xử lý vĩnh viễn hoặc vượt quá số lần retry'}.`;
          summaryText.textContent = 'Xử lý thất bại. Bạn có thể mở Dashboard và bấm Replay để thử lại.';
          submitBtn.disabled = false;
          btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
        }

        if (attemptsCount > 60) {
          // Timeout after 60s
          clearInterval(interval);
          submitBtn.disabled = false;
          btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
        }
      } catch (e) {
        // Continue polling
      }
    }, 800);
  }
});
