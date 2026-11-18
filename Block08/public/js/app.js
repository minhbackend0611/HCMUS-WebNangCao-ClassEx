// Web App Logic (Screen 1)
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('summarize-form');
  const urlInput = document.getElementById('video-url-input');
  const versionSelect = document.getElementById('system-version-select');
  const versionDesc = document.getElementById('version-desc');
  const providerSelect = document.getElementById('ai-provider-select');
  const providerDesc = document.getElementById('provider-desc');
  const modelInput = document.getElementById('ai-model-input');
  const modelDatalist = document.getElementById('ai-model-datalist');
  const modelDesc = document.getElementById('model-desc');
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
  
  // Enhanced Error Box Elements
  const errorBox = document.getElementById('error-box');
  const errorTitle = document.getElementById('error-title');
  const errorCodeBadge = document.getElementById('error-code-badge');
  const errorDetailText = document.getElementById('error-detail-text');
  const errorActionDesc = document.getElementById('error-action-desc');

  // Technical Stat Footer Elements
  const statWorker = document.getElementById('stat-worker');
  const statAttempts = document.getElementById('stat-attempts');
  const statRedelivered = document.getElementById('stat-redelivered');
  const statLatency = document.getElementById('stat-latency');

  // Progress Tracker Elements
  const progressTitleText = document.getElementById('progress-title-text');
  const totalTimeBadge = document.getElementById('total-time-badge');
  const stepQueued = document.getElementById('step-queued');
  const stepProcessing = document.getElementById('step-processing');
  const stepCommit = document.getElementById('step-commit');
  const stepDone = document.getElementById('step-done');

  const stepText1 = document.getElementById('step-text-1');
  const stepText2 = document.getElementById('step-text-2');
  const stepText3 = document.getElementById('step-text-3');
  const stepText4 = document.getElementById('step-text-4');

  const stepTime1 = document.getElementById('step-time-1');
  const stepTime2 = document.getElementById('step-time-2');
  const stepTime3 = document.getElementById('step-time-3');
  const stepTime4 = document.getElementById('step-time-4');

  // Timer tracking state
  let timerInterval = null;
  let activeStep = 0;
  let startTime = 0;
  let step1StartTime = 0;
  let step2StartTime = 0;
  let step3StartTime = 0;

  // Load saved API key
  const savedKey = localStorage.getItem('llm_api_key');
  if (savedKey) apiKeyInput.value = savedKey;

  // Toggle API Key visibility
  toggleKeyBtn.addEventListener('click', () => {
    apiKeyInput.type = apiKeyInput.type === 'password' ? 'text' : 'password';
  });

  // AI Models Database by Provider with smart defaults & suggestions
  const defaultModelsByProvider = {
    'mock-llm': {
      defaultModel: 'mock-standard',
      placeholder: 'Ví dụ: mock-standard, mock-fast, mock-detailed',
      desc: 'Mô phỏng tóm tắt chuẩn, bạn có thể tự nhập bất kỳ mã model nào.',
      suggestions: ['mock-standard', 'mock-fast', 'mock-detailed']
    },
    'gemini': {
      defaultModel: 'gemini-1.5-flash',
      placeholder: 'Ví dụ: gemini-1.5-flash, gemini-2.0-flash, gemini-1.5-pro',
      desc: 'Nhập bất kỳ mã model Google Gemini nào bạn muốn sử dụng.',
      suggestions: ['gemini-1.5-flash', 'gemini-2.0-flash', 'gemini-1.5-pro']
    },
    'claude': {
      defaultModel: 'claude-3-5-haiku-20241022',
      placeholder: 'Ví dụ: claude-3-5-haiku-20241022, claude-3-5-sonnet-20241022',
      desc: 'Nhập bất kỳ mã model Anthropic Claude nào.',
      suggestions: ['claude-3-5-haiku-20241022', 'claude-3-5-sonnet-20241022', 'claude-3-haiku-20240307']
    },
    'chatgpt': {
      defaultModel: 'gpt-4o-mini',
      placeholder: 'Ví dụ: gpt-4o-mini, gpt-4o, gpt-3.5-turbo',
      desc: 'Nhập bất kỳ mã model OpenAI ChatGPT nào.',
      suggestions: ['gpt-4o-mini', 'gpt-4o', 'gpt-3.5-turbo']
    },
    'openrouter': {
      defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
      placeholder: 'Ví dụ: meta-llama/llama-3.3-70b-instruct:free, google/gemini-2.0-flash-exp:free',
      desc: 'Nhập bất kỳ model string nào từ danh mục OpenRouter.',
      suggestions: [
        'meta-llama/llama-3.3-70b-instruct:free',
        'google/gemini-2.0-flash-exp:free',
        'mistralai/mistral-7b-instruct:free',
        'deepseek/deepseek-chat'
      ]
    }
  };

  // Update Model Input & Datalist suggestions based on chosen provider
  function updateModelInputForProvider(provider) {
    const config = defaultModelsByProvider[provider] || defaultModelsByProvider['mock-llm'];
    modelInput.placeholder = config.placeholder;
    modelInput.value = config.defaultModel;
    modelDesc.textContent = config.desc;

    if (modelDatalist) {
      modelDatalist.innerHTML = '';
      config.suggestions.forEach(s => {
        const opt = document.createElement('option');
        opt.value = s;
        modelDatalist.appendChild(opt);
      });
    }
  }

  providerSelect.addEventListener('change', () => {
    updateModelInputForProvider(providerSelect.value);
  });

  // Initialize model input on page load
  updateModelInputForProvider(providerSelect.value);

  // Version descriptions & UI adaptation
  const versionDescriptions = {
    V0: 'Xử lý đồng bộ ngay trong HTTP request (chặn API), dùng để đo độ trễ Baseline B0.',
    V1: 'Trả 202 ngay sau khi RabbitMQ xác nhận (Publisher Confirm), tắt auto-ack, commit DB xong mới ack.',
    V2: 'Tách phân loại lỗi: Transient Error tự động retry backoff (1s, 3s, 9s), Permanent Error chuyển DLQ và có Replay.',
    V3: 'Kích hoạt điểm ngắt sập worker thật (F1, F5, F8), xử lý Idempotency chống trùng lặp và bảo đảm thứ tự version.'
  };

  function updateVersionUI(version) {
    versionDesc.textContent = versionDescriptions[version] || '';

    if (version === 'V0') {
      progressTitleText.textContent = 'Tiến trình xử lý đồng bộ (V0 - Chặn HTTP Request):';
      stepText1.textContent = 'Nhận Request & Video';
      stepText2.textContent = 'yt-dlp & Gọi LLM';
      stepText3.textContent = 'Lưu Database SQLite';
      stepText4.textContent = 'Trả HTTP 200 OK';
    } else {
      progressTitleText.textContent = `Tiến trình xử lý bất đồng bộ (${version} - RabbitMQ Message Broker):`;
      stepText1.textContent = 'Ghi Job & Publish';
      stepText2.textContent = 'yt-dlp & Gọi LLM';
      stepText3.textContent = 'Commit DB & ACK';
      stepText4.textContent = 'Hoàn Tất';
    }
  }

  versionSelect.addEventListener('change', () => {
    updateVersionUI(versionSelect.value);
  });
  updateVersionUI(versionSelect.value);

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

  // Visual Step Highlighting
  function setProgressStep(step) {
    activeStep = step;
    const steps = [
      { el: stepQueued, time: stepTime1 },
      { el: stepProcessing, time: stepTime2 },
      { el: stepCommit, time: stepTime3 },
      { el: stepDone, time: stepTime4 }
    ];

    steps.forEach((s, idx) => {
      const stepNum = idx + 1;
      const badge = s.el.querySelector('span:first-child');
      const title = s.el.querySelector('span:nth-child(2)');

      if (stepNum < step) {
        // Completed step
        s.el.className = 'bg-emerald-50/60 p-2.5 rounded-lg border border-emerald-300 shadow-xs flex flex-col justify-between transition';
        badge.className = 'w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center font-bold text-[11px]';
        badge.innerHTML = '✓';
        title.className = 'font-semibold text-emerald-900 text-[11px] truncate';
      } else if (stepNum === step) {
        // Active step
        s.el.className = 'bg-indigo-50/80 p-2.5 rounded-lg border-2 border-indigo-500 shadow-sm flex flex-col justify-between transition animate-pulse';
        badge.className = 'w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center font-bold text-[11px]';
        badge.textContent = `${stepNum}`;
        title.className = 'font-semibold text-indigo-900 text-[11px] truncate';
      } else {
        // Pending step
        s.el.className = 'bg-white p-2.5 rounded-lg border border-slate-200 shadow-xs flex flex-col justify-between transition opacity-60';
        badge.className = 'w-5 h-5 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center font-bold text-[11px]';
        badge.textContent = `${stepNum}`;
        title.className = 'font-semibold text-slate-500 text-[11px] truncate';
      }
    });
  }

  // Clear or start step timers
  function startStepTimers() {
    if (timerInterval) clearInterval(timerInterval);
    startTime = Date.now();
    step1StartTime = startTime;
    activeStep = 1;

    stepTime1.textContent = '0 ms...';
    stepTime2.textContent = '-';
    stepTime3.textContent = '-';
    stepTime4.textContent = '-';
    totalTimeBadge.textContent = '0 ms';

    timerInterval = setInterval(() => {
      const now = Date.now();
      const totalElapsed = now - startTime;
      totalTimeBadge.textContent = totalElapsed >= 1000 
        ? `${(totalElapsed / 1000).toFixed(2)} s` 
        : `${totalElapsed} ms`;

      if (activeStep === 1) {
        stepTime1.textContent = `${now - step1StartTime} ms...`;
      } else if (activeStep === 2) {
        const step2Elapsed = now - step2StartTime;
        stepTime2.textContent = step2Elapsed >= 1000 
          ? `${(step2Elapsed / 1000).toFixed(1)} s...` 
          : `${step2Elapsed} ms...`;
      } else if (activeStep === 3) {
        stepTime3.textContent = `${now - step3StartTime} ms...`;
      }
    }, 50);
  }

  function stopStepTimers() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  // Enhanced Error Messages Dictionary
  function displayDetailedError(code, rawMsg, action) {
    errorBox.classList.remove('hidden');
    errorCodeBadge.textContent = code || 'ERROR';

    let title = 'Phát Hiện Sự Cố Khi Xử Lý Video';
    let detail = rawMsg || 'Đã xảy ra lỗi không xác định trong quá trình xử lý.';
    let act = action || 'Hệ thống đã ghi nhận sự cố.';

    if (code === 'NO_CAPTION_PERMANENT' || rawMsg?.includes('NO_CAPTION_PERMANENT') || rawMsg?.includes('caption')) {
      title = 'Video Không Có Phụ Đề / Âm Thanh (Lỗi Vĩnh Viễn)';
      detail = `Công cụ yt-dlp đã quét và xác nhận video này không chứa bất kỳ phụ đề (subtitles/captions) nào (tiếng Anh hoặc tiếng Việt), hoặc là video nhạc nền không lời. \n\n` +
               `👉 Theo quy tắc thiết kế Mục E (Rule 6): Hệ thống phân loại đây là LỖI VĨNH VIỄN (Permanent Error) nên KHÔNG retry để tránh lãng phí tài nguyên, mà chuyển thẳng thông điệp sang hàng đợi Dead-Letter Queue (summaries.dlq).`;
      act = 'Đã chuyển vào summaries.dlq (Không retry)';
    } else if (code === 'RATE_LIMIT_429' || rawMsg?.includes('429')) {
      title = 'Vượt Quá Giới Hạn Tần Suất Gọi AI (HTTP 429 Rate Limit)';
      detail = `Provider AI đã từ chối yêu cầu do tài khoản hoặc IP gọi vượt quota / tần suất cho phép trong 1 phút.\n\n` +
               `👉 Theo quy tắc Mục E (Rule 4): Hệ thống phân loại là LỖI TẠM THỜI (Transient Error) và tự động kích hoạt cơ chế Exponential Backoff (1s, 3s, 9s) thông qua hàng đợi summaries.retry để thử lại.`;
      act = 'Đã chuyển vào summaries.retry để tự động thử lại';
    } else if (code === 'LLM_SERVER_503' || rawMsg?.includes('503')) {
      title = 'Máy Chủ AI Tạm Thời Quá Tải (HTTP 503 Service Unavailable)';
      detail = `Máy chủ của nhà cung cấp AI phản hồi mã 503 (Server Overloaded / Maintenance). Hệ thống xếp đây là Transient Error và sẽ tự động thử lại.`;
      act = 'Đã xếp vào hàng đợi retry';
    } else if (code === 'WORKER_CRASHED_BEFORE_LLM') {
      title = 'Worker Sập Đột Ngột Trước Khi Gọi LLM (Kịch Bản F1)';
      detail = `Tiến trình Worker con (W1) đã bị force kill (process.exit(1)). Nhờ cơ chế Manual ACK (chỉ ack sau khi commit DB), RabbitMQ phát hiện kết nối bị ngắt và tự động giao lại message (redelivered = true) cho Worker W2 tiếp tục xử lý an toàn.`;
      act = 'RabbitMQ tự động giao lại cho Worker thay thế';
    } else if (code === 'WORKER_CRASHED_AFTER_LLM_BEFORE_COMMIT') {
      title = 'Worker Sập Sau Khi Gọi LLM Nhưng Trước Khi Commit DB (Kịch Bản F8)';
      detail = `Worker sập sau khi đã nhận kết quả từ AI nhưng chưa kịp lưu vào SQLite. Message chưa được ack nên sẽ được bảo toàn trên broker.`;
      act = 'RabbitMQ chuyển giao cho worker khác';
    } else if (code === 'MAX_ATTEMPTS_EXCEEDED' || rawMsg?.includes('exceeded')) {
      title = 'Vượt Quá Số Lần Retry Tối Đa (Quá 4 Lần Thử Thất Bại)';
      detail = `Job đã được retry 3 lần qua hàng đợi summaries.retry nhưng vẫn tiếp tục gặp lỗi. Theo Rule 6, hệ thống ngừng retry và đưa message vào Dead-Letter Queue để lưu vết.`;
      act = 'Đã đưa vào Dead-Letter Queue (summaries.dlq). Bạn có thể bấm Replay trên Dashboard';
    }

    errorTitle.textContent = title;
    errorDetailText.innerHTML = detail.replace(/\n/g, '<br>');
    errorActionDesc.textContent = `Hành động: ${act}`;
  }

  // Form Submit Handler
  form.addEventListener('submit', async (e) => {
    e.preventDefault();

    const url = urlInput.value.trim();
    if (!url) return;

    const version = versionSelect.value;
    const provider = providerSelect.value;
    const finalModel = modelInput.value.trim() || defaultModelsByProvider[provider]?.defaultModel || 'mock-standard';

    const apiKey = apiKeyInput.value.trim();
    if (apiKey) localStorage.setItem('llm_api_key', apiKey);

    // Update UI for loading state
    submitBtn.disabled = true;
    btnText.textContent = 'Đang gửi yêu cầu...';
    resultCard.classList.remove('hidden');
    errorBox.classList.add('hidden');
    summaryTitle.textContent = 'Đang gửi yêu cầu tới hệ thống...';
    summaryText.textContent = 'Đang khởi tạo job và kết nối...';

    // Start Step 1 & Live Timers
    startStepTimers();
    setProgressStep(1);

    try {
      const res = await fetch('/summaries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          system_version: version,
          ai_provider: provider,
          ai_model: finalModel,
          api_key: apiKey
        })
      });

      const data = await res.json();
      const step1Finished = Date.now();
      const step1Duration = step1Finished - step1StartTime;
      stepTime1.textContent = `${step1Duration} ms`;

      // Case 1: V0 Synchronous Mode (200 OK)
      if (version === 'V0') {
        stopStepTimers();

        httpBadge.textContent = '200 OK';
        httpBadge.className = 'px-2.5 py-1 rounded text-xs font-bold font-mono bg-emerald-50 text-emerald-700 border border-emerald-200';
        resJobId.textContent = data.job_id || 'J0';
        resMsgId.textContent = 'N/A (Chạy đồng bộ)';
        jobStatusBadge.textContent = data.status;
        jobStatusBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';

        if (data.status === 'DONE') {
          // Fill measured step breakdown
          const t = data.timings || {};
          stepTime1.textContent = `${t.step1_ms || 2} ms`;
          stepTime2.textContent = `${t.step2_ms || Math.round(data.latency_ms * 0.95)} ms`;
          stepTime3.textContent = `${t.step3_ms || 3} ms`;
          stepTime4.textContent = `${data.latency_ms} ms`;
          totalTimeBadge.textContent = `${data.latency_ms} ms`;

          setProgressStep(4);
          summaryTitle.textContent = `Bản tóm tắt hoàn tất (Đồng bộ - Model: ${finalModel || provider})`;
          summaryText.textContent = data.summary;
          statLatency.textContent = `${data.latency_ms} ms`;
          statAttempts.textContent = '1';
          statWorker.textContent = 'API Main Process';
          statRedelivered.textContent = 'false';
        } else {
          displayDetailedError(data.error_type || 'V0_EXECUTION_ERROR', data.error, 'Chặn API và trả lỗi ngay lập tức');
          summaryText.textContent = 'Xử lý đồng bộ thất bại. Vui lòng kiểm tra lại URL hoặc cấu hình model.';
        }

        submitBtn.disabled = false;
        btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
        return;
      }

      // Case 2: V1 - V3 Asynchronous Mode (202 Accepted)
      if (res.status === 202) {
        httpBadge.textContent = '202 ACCEPTED';
        httpBadge.className = 'px-2.5 py-1 rounded text-xs font-bold font-mono bg-blue-50 text-blue-700 border border-blue-200';
        resJobId.textContent = data.job_id;
        resMsgId.textContent = data.message_id;
        jobStatusBadge.textContent = 'QUEUED';
        jobStatusBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200';
        summaryTitle.textContent = `Job ${data.job_id} đã vào hàng đợi RabbitMQ (Publisher Confirm: ${step1Duration}ms)`;
        summaryText.textContent = `Thông điệp đã gửi thành công tới RabbitMQ với mô hình [${finalModel || provider}]. Đang chờ Worker nhận...`;

        // Switch to Step 2 timer
        activeStep = 2;
        step2StartTime = Date.now();
        setProgressStep(2);

        // Poll for completion
        pollJobStatus(data.job_id, startTime, step1Duration);
      } else {
        stopStepTimers();
        httpBadge.textContent = `${res.status} ERROR`;
        httpBadge.className = 'px-2.5 py-1 rounded text-xs font-bold font-mono bg-rose-50 text-rose-700 border border-rose-200';
        displayDetailedError('BROKER_PUBLISH_ERROR', data.error || 'RabbitMQ không thể xác nhận thông điệp (Publisher NACK).', 'Từ chối request');
        submitBtn.disabled = false;
        btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
      }
    } catch (err) {
      stopStepTimers();
      displayDetailedError('NETWORK_ERROR', err.message, 'Kiểm tra lại kết nối mạng hoặc server Node.js');
      submitBtn.disabled = false;
      btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
    }
  });

  // Polling Function for Asynchronous Jobs
  async function pollJobStatus(jobId, overallStartTime, step1Duration) {
    let pollCount = 0;

    const interval = setInterval(async () => {
      pollCount++;

      try {
        const res = await fetch(`/summaries/${jobId}`);
        if (!res.ok) return;

        const jobData = await res.json();

        // Update technical footer
        if (jobData.attempts && jobData.attempts.length > 0) {
          const latestAttempt = jobData.attempts[jobData.attempts.length - 1];
          statWorker.textContent = latestAttempt.worker_id;
          statAttempts.textContent = `${jobData.attempts.length}`;
          statRedelivered.textContent = latestAttempt.redelivered ? 'true (Giao lại do worker sập)' : 'false';

          if (latestAttempt.status === 'RUNNING') {
            summaryText.textContent = `Worker [${latestAttempt.worker_id}] đang lấy phụ đề và gọi AI (Lần xử lý thứ ${jobData.attempts.length})...`;
          }
        }

        if (jobData.status === 'DONE') {
          clearInterval(interval);
          stopStepTimers();

          const totalElapsed = Date.now() - overallStartTime;
          const step2Duration = Math.max(10, totalElapsed - step1Duration - 15);
          const step3Duration = 15; // SQLite commit & RabbitMQ ack

          stepTime2.textContent = step2Duration >= 1000 
            ? `${(step2Duration / 1000).toFixed(2)} s` 
            : `${step2Duration} ms`;
          stepTime3.textContent = `${step3Duration} ms`;
          stepTime4.textContent = totalElapsed >= 1000 
            ? `${(totalElapsed / 1000).toFixed(2)} s` 
            : `${totalElapsed} ms`;
          totalTimeBadge.textContent = stepTime4.textContent;

          setProgressStep(4);
          jobStatusBadge.textContent = 'DONE';
          jobStatusBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';
          summaryTitle.textContent = `Bản tóm tắt hoàn tất (Job ${jobId} - Version ${jobData.version})`;
          summaryText.textContent = jobData.summary || 'Không có nội dung tóm tắt.';
          statLatency.textContent = `${totalElapsed} ms`;

          submitBtn.disabled = false;
          btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
        } else if (jobData.status === 'DEAD_LETTERED') {
          clearInterval(interval);
          stopStepTimers();

          const totalElapsed = Date.now() - overallStartTime;
          stepTime2.textContent = `${totalElapsed - step1Duration} ms (Lỗi)`;
          stepTime3.textContent = 'Bỏ qua (Lỗi)';
          stepTime4.textContent = 'DEAD_LETTERED';
          totalTimeBadge.textContent = `${totalElapsed} ms`;

          jobStatusBadge.textContent = 'DEAD_LETTERED';
          jobStatusBadge.className = 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200';
          summaryTitle.textContent = `Job ${jobId} chuyển vào Dead-Letter Queue`;

          const lastAttempt = jobData.attempts?.[jobData.attempts.length - 1];
          const lastErr = lastAttempt?.error_type;
          displayDetailedError(
            lastErr || 'DEAD_LETTERED',
            `Thông điệp không thể hoàn thành sau ${jobData.attempts?.length || 1} lần thử. Mã lỗi: ${lastErr || 'UNKNOWN'}.`,
            'Đã đưa vào hàng đợi summaries.dlq để cách ly'
          );

          summaryText.textContent = 'Xử lý thất bại. Bạn có thể mở Dashboard và bấm Replay để thử lại.';
          submitBtn.disabled = false;
          btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
        }

        if (pollCount > 90) {
          // Timeout after 72 seconds
          clearInterval(interval);
          stopStepTimers();
          displayDetailedError('POLL_TIMEOUT', 'Hết thời gian chờ phản hồi (Timeout 72s). Vui lòng kiểm tra lại trạng thái Worker tại Dashboard.', 'Ngừng chờ kết quả');
          submitBtn.disabled = false;
          btnText.textContent = 'Bắt Đầu Tóm Tắt Video';
        }
      } catch (e) {
        // Continue polling
      }
    }, 800);
  }
});
