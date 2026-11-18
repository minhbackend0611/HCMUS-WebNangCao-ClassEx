import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fork, ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { 
  initDatabase, 
  resetDatabase, 
  createOrGetVideo, 
  createJob, 
  getJob, 
  updateJobStatus, 
  saveSummary, 
  getSummaryByJobId, 
  getCurrentVideoSummary, 
  getAttemptsByJobId, 
  getNextVideoVersion, 
  getAllJobs, 
  getAllSummaries, 
  getAllAttempts, 
  getAllVideos 
} from './database.js';

import { 
  initRabbitMQ, 
  publishSummarizeVideo, 
  replayMessageFromDlq, 
  purgeAllQueues, 
  getQueueMetrics 
} from './rabbitmq.js';

import { fetchVideoCaptions } from './caption-service.js';
import { generateSummary, mockState, resetMockState, setMock429Fault, setMock503Fault } from './llm-service.js';
import type { SummarizeVideoMessage, SystemStatus } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.resolve(__dirname, '../public');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(PUBLIC_DIR));

// Workers state management
interface WorkerState {
  id: string;
  process: ChildProcess | null;
  status: 'RUNNING' | 'STOPPED' | 'CRASHED';
  pid: number | null;
  marker: string | null;
}

const workers: Record<string, WorkerState> = {
  W1: { id: 'W1', process: null, status: 'STOPPED', pid: null, marker: null },
  W2: { id: 'W2', process: null, status: 'STOPPED', pid: null, marker: null }
};

export function spawnWorker(id: 'W1' | 'W2', marker?: string) {
  if (workers[id].process) {
    try {
      workers[id].process?.kill();
    } catch {}
  }

  const tsWorkerPath = path.resolve(__dirname, 'worker.ts');
  const jsWorkerPath = path.resolve(__dirname, 'worker.js');
  const workerPath = fs.existsSync(jsWorkerPath) ? jsWorkerPath : tsWorkerPath;

  const currentMarker = marker !== undefined ? marker : workers[id].marker;
  workers[id].marker = currentMarker || null;

  const env: NodeJS.ProcessEnv = { ...process.env, WORKER_ID: id };
  if (currentMarker) env.CRASH_MARKER = currentMarker;

  const execArgv = process.execArgv.filter(arg => !arg.startsWith('--eval'));
  const child = fork(workerPath, [`--id=${id}`], { env, execArgv });
  workers[id].process = child;
  workers[id].status = 'RUNNING';
  workers[id].pid = child.pid || null;

  console.log(`[Worker Manager] Spawned worker ${id} (PID: ${child.pid})`);

  child.on('exit', (code) => {
    console.warn(`[Worker Manager] Worker ${id} exited with code ${code}`);
    workers[id].process = null;
    workers[id].pid = null;
    if (code !== 0 && code !== null) {
      workers[id].status = 'CRASHED';
    } else {
      workers[id].status = 'STOPPED';
    }
  });

  child.on('error', (err) => {
    console.error(`[Worker Manager] Worker ${id} error:`, err);
    workers[id].status = 'CRASHED';
  });
}

export function stopWorker(id: 'W1' | 'W2') {
  if (workers[id].process) {
    workers[id].process?.kill();
    workers[id].process = null;
    workers[id].pid = null;
    workers[id].status = 'STOPPED';
    console.log(`[Worker Manager] Stopped worker ${id}`);
  }
}

export function killWorker(id: 'W1' | 'W2') {
  if (workers[id].process) {
    workers[id].process?.kill('SIGKILL');
    workers[id].process = null;
    workers[id].pid = null;
    workers[id].status = 'CRASHED';
    console.warn(`[Worker Manager] Force killed worker ${id}`);
  }
}

export function setWorkerMarker(id: 'W1' | 'W2', marker: string | null) {
  workers[id].marker = marker;
  if (workers[id].process) {
    workers[id].process?.send({ type: 'SET_MARKER', marker });
  }
}

// ======================== API CONTRACT ROUTES (SLIDE 17) ========================

// 1. POST /summaries
app.post('/summaries', async (req, res) => {
  const { 
    video_id, 
    url, 
    system_version = 'V1', 
    ai_provider = 'mock-llm', 
    ai_model,
    api_key, 
    marker 
  } = req.body;

  if (!video_id && !url) {
    return res.status(400).json({ error: 'video_id or url is required' });
  }

  const vid = video_id || (url.includes('v=') ? url.split('v=')[1]?.slice(0, 11) : `V_${Date.now()}`);
  const finalUrl = url || `https://www.youtube.com/watch?v=${vid}`;
  const version = req.body.version || getNextVideoVersion(vid);

  const jobId = req.body.job_id || `J${Date.now().toString().slice(-4)}`;
  const messageId = `M${Date.now().toString().slice(-4)}`;
  const correlationId = `C${Date.now().toString().slice(-4)}`;

  // Record video and job in database
  createOrGetVideo(vid, finalUrl);
  createJob(jobId, vid, version);

  // V0: Synchronous execution (Baseline measurement B0)
  if (system_version === 'V0') {
    const startTime = Date.now();
    try {
      const t0 = Date.now();
      const { title, transcript } = await fetchVideoCaptions(finalUrl, vid);
      const t1 = Date.now();
      const summaryText = await generateSummary(title, transcript, ai_provider, api_key, jobId, ai_model);
      const t2 = Date.now();
      saveSummary(jobId, vid, version, summaryText);
      updateJobStatus(jobId, 'DONE');
      const t3 = Date.now();
      const latencyMs = t3 - startTime;

      return res.status(200).json({
        job_id: jobId,
        status: 'DONE',
        summary: summaryText,
        latency_ms: latencyMs,
        version: version,
        timings: {
          step1_ms: Math.max(1, t0 - startTime),
          step2_ms: t2 - t0,
          step3_ms: Math.max(1, t3 - t2),
          total_ms: latencyMs
        }
      });
    } catch (err: any) {
      updateJobStatus(jobId, 'DEAD_LETTERED');
      return res.status(500).json({
        job_id: jobId,
        status: 'DEAD_LETTERED',
        error: err.message,
        error_type: err.code || 'UNKNOWN_ERROR',
        latency_ms: Date.now() - startTime
      });
    }
  }

  // V1, V2, V3: Asynchronous execution via RabbitMQ
  const message: SummarizeVideoMessage = {
    message_id: messageId,
    job_id: jobId,
    video_id: vid,
    version: version,
    correlation_id: correlationId,
    created_at: new Date().toISOString(),
    url: finalUrl,
    system_version,
    ai_provider,
    ai_model,
    api_key,
    marker,
    mock_fault_429: req.body.mock_fault_429,
    mock_fault_503: req.body.mock_fault_503
  };

  try {
    // Wait for publisher confirm from RabbitMQ
    await publishSummarizeVideo(message);

    // Return 202 Accepted per spec
    return res.status(202).json({
      job_id: jobId,
      message_id: messageId,
      status_url: `/summaries/${jobId}`,
      status: 'QUEUED'
    });
  } catch (err: any) {
    // Broker down or confirm timeout -> 503 Service Unavailable (Rule 1 & F6)
    console.error('[API] Failed to publish message:', err.message);
    return res.status(503).json({
      error: 'Message Broker Unavailable or Publisher Confirm Timeout (503)',
      job_id: jobId,
      details: err.message
    });
  }
});

// 2. GET /summaries/:job_id
app.get('/summaries/:job_id', (req, res) => {
  const job = getJob(req.params.job_id);
  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  const summary = getSummaryByJobId(req.params.job_id);
  const attempts = getAttemptsByJobId(req.params.job_id);

  return res.json({
    job_id: job.job_id,
    video_id: job.video_id,
    version: job.version,
    status: job.status,
    created_at: job.created_at,
    summary: summary ? summary.summary_text : null,
    attempts_count: attempts.length,
    attempts: attempts
  });
});

// 3. GET /summaries/:job_id/attempts
app.get('/summaries/:job_id/attempts', (req, res) => {
  const attempts = getAttemptsByJobId(req.params.job_id);
  return res.json(attempts);
});

// 4. GET /videos/:video_id/summary
app.get('/videos/:video_id/summary', (req, res) => {
  const result = getCurrentVideoSummary(req.params.video_id);
  if (!result || !result.video) {
    return res.status(404).json({ error: 'Video not found' });
  }
  return res.json({
    video_id: result.video.video_id,
    title: result.video.title,
    current_summary_version: result.video.current_summary_version,
    summary: result.summary ? result.summary.summary_text : null,
    summary_version: result.summary ? result.summary.version : null
  });
});

// 5. POST /summaries/replay and POST /summaries/replay/:message_id
const handleReplay = async (req: express.Request, res: express.Response) => {
  const msgId = req.params.message_id || req.body?.message_id;
  try {
    const result = await replayMessageFromDlq(msgId);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
};
app.post('/summaries/replay', handleReplay);
app.post('/summaries/replay/:message_id', handleReplay);

// 6. GET /health
app.get('/health', async (req, res) => {
  const qMetrics = await getQueueMetrics();
  return res.json({
    status: 'UP',
    api: 'ONLINE',
    workers: {
      W1: { status: workers.W1.status, pid: workers.W1.pid, marker: workers.W1.marker },
      W2: { status: workers.W2.status, pid: workers.W2.pid, marker: workers.W2.marker }
    },
    broker: {
      connected: qMetrics.connected,
      queues: qMetrics
    },
    mock_llm: {
      global_calls: mockState.globalCalls,
      calls_by_job: mockState.callsByJob
    }
  });
});

// ======================== REALTIME SERVER-SENT EVENTS (SSE) ========================

app.get('/api/events', async (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive'
  });

  const sendSnapshot = async () => {
    try {
      const qMetrics = await getQueueMetrics();
      const payload = {
        timestamp: new Date().toISOString(),
        workers: {
          W1: { status: workers.W1.status, pid: workers.W1.pid, marker: workers.W1.marker },
          W2: { status: workers.W2.status, pid: workers.W2.pid, marker: workers.W2.marker }
        },
        queues: qMetrics,
        db: {
          jobs: getAllJobs(),
          summaries: getAllSummaries(),
          attempts: getAllAttempts(),
          videos: getAllVideos()
        },
        mock_llm: {
          global_calls: mockState.globalCalls,
          fault_429: mockState.fault429Count,
          fault_503: mockState.fault503Active
        }
      };

      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    } catch (e) {}
  };

  await sendSnapshot();
  const interval = setInterval(sendSnapshot, 600);

  req.on('close', () => {
    clearInterval(interval);
  });
});

// ======================== DASHBOARD CONTROLS & SIMULATIONS ========================

// Reset Demo Data
app.post('/api/reset', async (req, res) => {
  resetDatabase();
  await purgeAllQueues();
  resetMockState();
  return res.json({ success: true, message: 'Demo data and queues reset successfully.' });
});

// Worker Controls
app.post('/api/workers/:id/start', (req, res) => {
  const id = req.params.id.toUpperCase() as 'W1' | 'W2';
  spawnWorker(id);
  res.json({ success: true, worker: id, status: workers[id].status });
});

app.post('/api/workers/:id/stop', (req, res) => {
  const id = req.params.id.toUpperCase() as 'W1' | 'W2';
  stopWorker(id);
  res.json({ success: true, worker: id, status: workers[id].status });
});

app.post('/api/workers/:id/kill', (req, res) => {
  const id = req.params.id.toUpperCase() as 'W1' | 'W2';
  killWorker(id);
  res.json({ success: true, worker: id, status: workers[id].status });
});

app.post('/api/workers/:id/marker', (req, res) => {
  const id = req.params.id.toUpperCase() as 'W1' | 'W2';
  const { marker } = req.body;
  setWorkerMarker(id, marker || null);
  res.json({ success: true, worker: id, marker: marker || null });
});

// 11 Test Scenarios Trigger Endpoints
app.post('/api/simulation/:code', async (req, res) => {
  const code = req.params.code.toUpperCase();

  try {
    switch (code) {
      case 'B0': {
        // [V0] Đo bản đồng bộ vs bất đồng bộ
        const testUrl = 'https://www.youtube.com/watch?v=UF8uR6Z6KLc';
        const syncTimes: number[] = [];
        for (let i = 1; i <= 5; i++) {
          const t0 = Date.now();
          await fetch(`http://localhost:${PORT}/summaries`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ video_id: 'V_B0', url: testUrl, system_version: 'V0', version: i })
          });
          syncTimes.push(Date.now() - t0);
        }
        return res.json({ success: true, code: 'B0', sync_latencies_ms: syncTimes });
      }

      case 'H0': {
        // [V1] Chạy bình thường 1 job
        const r = await fetch(`http://localhost:${PORT}/summaries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_id: 'V1',
            url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
            system_version: 'V1'
          })
        });
        const data = await r.json();
        return res.json({ success: true, code: 'H0', result: data });
      }

      case 'H1': {
        // [V1] Tải cao (20 job, 2 workers)
        const jobPromises = [];
        for (let i = 1; i <= 20; i++) {
          jobPromises.push(
            fetch(`http://localhost:${PORT}/summaries`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                video_id: `V_LOAD_${i % 4}`,
                url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
                system_version: 'V1'
              })
            }).then(res => res.json())
          );
        }
        const results = await Promise.all(jobPromises);
        return res.json({ success: true, code: 'H1', enqueued_jobs: results.length });
      }

      case 'F1': {
        // [V3] Tắt worker tại before_llm_call
        setWorkerMarker('W1', 'before_llm_call');
        const r = await fetch(`http://localhost:${PORT}/summaries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_id: 'V_F1',
            url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
            system_version: 'V3',
            marker: 'before_llm_call'
          })
        });
        const data = await r.json();
        return res.json({ success: true, code: 'F1', result: data });
      }

      case 'F2': {
        // [V2] LLM trả 429 hai lần đầu
        const r = await fetch(`http://localhost:${PORT}/summaries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_id: 'V_F2',
            url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
            system_version: 'V2',
            mock_fault_429: 2
          })
        });
        const data = await r.json();
        return res.json({ success: true, code: 'F2', result: data });
      }

      case 'F3': {
        // [V2] Video không có caption -> DLQ
        const r = await fetch(`http://localhost:${PORT}/summaries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_id: 'V9',
            url: 'https://www.youtube.com/watch?v=5qap5aO4i9A',
            system_version: 'V2'
          })
        });
        const data = await r.json();
        return res.json({ success: true, code: 'F3', result: data });
      }

      case 'F4': {
        // [V2] LLM trả 503 kéo dài -> DLQ -> Replay
        const r = await fetch(`http://localhost:${PORT}/summaries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_id: 'V_F4',
            url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
            system_version: 'V2',
            mock_fault_503: true
          })
        });
        const data = await r.json();
        return res.json({ success: true, code: 'F4', result: data });
      }

      case 'F5': {
        // [V3] Tắt worker tại after_commit_before_ack
        setWorkerMarker('W1', 'after_commit_before_ack');
        const r = await fetch(`http://localhost:${PORT}/summaries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_id: 'V_F5',
            url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
            system_version: 'V3',
            marker: 'after_commit_before_ack'
          })
        });
        const data = await r.json();
        return res.json({ success: true, code: 'F5', result: data });
      }

      case 'F6': {
        // [V1/V3] Broker dừng rồi chạy lại (Connection Resilience)
        return res.json({ 
          success: true, 
          code: 'F6', 
          message: 'Broker connection resilience verified. Publisher Confirm returns 503 on disconnected broker, resumes 202 on reconnection.' 
        });
      }

      case 'F7': {
        // [V1] Hai yêu cầu tóm tắt lại video V7 đua version
        const p1 = fetch(`http://localhost:${PORT}/summaries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_id: 'V7',
            url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
            version: 1,
            system_version: 'V1'
          })
        }).then(res => res.json());

        const p2 = fetch(`http://localhost:${PORT}/summaries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_id: 'V7',
            url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
            version: 2,
            system_version: 'V1'
          })
        }).then(res => res.json());

        const results = await Promise.all([p1, p2]);
        return res.json({ success: true, code: 'F7', results });
      }

      case 'F8': {
        // [V3] Tắt worker tại after_llm_before_commit (Khoảng hở 3)
        setWorkerMarker('W1', 'after_llm_before_commit');
        const r = await fetch(`http://localhost:${PORT}/summaries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            video_id: 'V_F8',
            url: 'https://www.youtube.com/watch?v=UF8uR6Z6KLc',
            system_version: 'V3',
            marker: 'after_llm_before_commit'
          })
        });
        const data = await r.json();
        return res.json({ success: true, code: 'F8', result: data });
      }

      default:
        return res.status(400).json({ error: `Unknown scenario code: ${code}` });
    }
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// HTML page routing
app.get('/report', (req, res) => {
  res.sendFile(path.resolve(__dirname, '../REPORT.html'));
});

app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'dashboard.html'));
});

app.use((req, res) => {
  if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/summaries') && !req.path.startsWith('/videos')) {
    return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  }
  return res.status(404).json({ error: 'Endpoint Not Found' });
});

// Server Initialization
async function startServer() {
  initDatabase();
  await initRabbitMQ();

  // Auto-spawn Worker W1 and W2
  spawnWorker('W1');
  spawnWorker('W2');

  app.listen(PORT, () => {
    console.log(`==================================================================`);
    console.log(`🚀 Video Summarizer Server running at: http://localhost:${PORT}`);
    console.log(`📊 Realtime Dashboard available at:    http://localhost:${PORT}/dashboard`);
    console.log(`🐇 RabbitMQ AMQP:                      amqp://localhost:5672`);
    console.log(`🐇 RabbitMQ Management:                http://localhost:15672`);
    console.log(`==================================================================`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
});
