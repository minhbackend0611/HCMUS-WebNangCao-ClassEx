import amqp, { Channel, Connection, ConsumeMessage } from 'amqplib';
import { QUEUE_MAIN, publishToRetry, publishToDlq } from './rabbitmq.js';
import { 
  getJob, 
  updateJobStatus, 
  saveSummary, 
  countAttemptsForJob, 
  recordAttemptStart, 
  updateAttemptFinish 
} from './database.js';
import { fetchVideoCaptions, PermanentCaptionError } from './caption-service.js';
import { generateSummary, TransientLLMError } from './llm-service.js';
import type { SummarizeVideoMessage } from './types.js';

// Parse worker ID from arguments or environment
const args = process.argv.slice(2);
const idArg = args.find(a => a.startsWith('--id='));
export const WORKER_ID = idArg ? idArg.split('=')[1] : (process.env.WORKER_ID || 'W1');

const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost:5672';

// Active crash marker for this worker
let activeMarker: string | null = process.env.CRASH_MARKER || null;

// Listen for IPC messages from parent process (server)
if (process.send) {
  process.on('message', (msg: any) => {
    if (msg.type === 'SET_MARKER') {
      activeMarker = msg.marker;
      console.log(`[Worker ${WORKER_ID}] Set active crash marker to: ${activeMarker}`);
    }
    if (msg.type === 'PING') {
      process.send?.({ type: 'PONG', workerId: WORKER_ID });
    }
  });
}

export async function startWorker() {
  console.log(`[Worker ${WORKER_ID}] Starting worker process (PID: ${process.pid})...`);

  const connection = await amqp.connect(RABBITMQ_URL);
  const channel = await connection.createChannel();

  // Fair dispatch: prefetch 1 message per worker at a time
  await channel.prefetch(1);

  // Assert main queue exists
  await channel.assertQueue(QUEUE_MAIN, { durable: true });

  console.log(`[Worker ${WORKER_ID}] Listening on queue '${QUEUE_MAIN}' (Manual ACK enabled)...`);

  channel.consume(QUEUE_MAIN, async (msg: ConsumeMessage | null) => {
    if (!msg) return;

    let attemptId: number | null = null;
    let data: SummarizeVideoMessage;

    try {
      data = JSON.parse(msg.content.toString()) as SummarizeVideoMessage;
    } catch (e) {
      console.error(`[Worker ${WORKER_ID}] Failed to parse message JSON:`, e);
      channel.ack(msg);
      return;
    }

    const redelivered = msg.fields.redelivered;
    const currentAttempts = countAttemptsForJob(data.job_id) + 1;

    console.log(`[Worker ${WORKER_ID}] Received job ${data.job_id} (msg: ${data.message_id}, attempt: ${currentAttempts}, redelivered: ${redelivered})`);

    // Record start of processing attempt in DB
    attemptId = recordAttemptStart(data.job_id, data.message_id, currentAttempts, WORKER_ID, redelivered);

    // Marker check: before_llm_call (Test Case F1 - only crash on initial attempt, not redelivery)
    const marker = data.marker || activeMarker;
    if (marker === 'before_llm_call' && !redelivered) {
      console.warn(`[Worker ${WORKER_ID}] [CRASH SIMULATION] Triggering marker 'before_llm_call' for job ${data.job_id}! Exiting process...`);
      updateAttemptFinish(attemptId, 'CRASHED', 'WORKER_CRASHED_BEFORE_LLM');
      process.exit(1);
    }

    // Rule 3 & F5: Check idempotency. If job is already DONE in DB:
    const job = getJob(data.job_id);
    if (job && job.status === 'DONE') {
      console.log(`[Worker ${WORKER_ID}] Job ${data.job_id} is already DONE in DB. Marking DUPLICATE and acknowledging...`);
      updateAttemptFinish(attemptId, 'DUPLICATE', null);
      channel.ack(msg);
      return;
    }

    try {
      // Step 1: Lấy caption bằng yt-dlp
      console.log(`[Worker ${WORKER_ID}] Fetching captions for ${data.video_id}...`);
      const { title, transcript } = await fetchVideoCaptions(data.url || data.video_id, data.video_id);

      // Step 2: Gọi LLM
      console.log(`[Worker ${WORKER_ID}] Calling AI Model (${data.ai_provider || 'mock-llm'})...`);

      // Injected Faults per message (for F2 & F4)
      if (data.mock_fault_429 && currentAttempts <= data.mock_fault_429) {
        throw new TransientLLMError(`LLM Provider 429: Too Many Requests (Rate limit exceeded)`, 'RATE_LIMIT_429', 429);
      }
      if (data.mock_fault_503) {
        throw new TransientLLMError(`LLM Provider 503: Service Unavailable (Server overloaded)`, 'LLM_SERVER_503', 503);
      }

      const summaryText = await generateSummary(
        title, 
        transcript, 
        data.ai_provider || 'mock-llm', 
        data.api_key, 
        data.job_id,
        data.ai_model
      );

      // Marker check: after_llm_before_commit (Test Case F8 - Khoảng hở 3, only crash on initial attempt)
      if (marker === 'after_llm_before_commit' && !redelivered) {
        console.warn(`[Worker ${WORKER_ID}] [CRASH SIMULATION] Triggering marker 'after_llm_before_commit' for job ${data.job_id}! Exiting process...`);
        updateAttemptFinish(attemptId, 'CRASHED', 'WORKER_CRASHED_AFTER_LLM_BEFORE_COMMIT');
        process.exit(1);
      }

      // Step 3: Commit DB transaction (Lưu summary + đổi job sang DONE + update attempt)
      console.log(`[Worker ${WORKER_ID}] Committing summary to DB for job ${data.job_id}...`);
      saveSummary(data.job_id, data.video_id, data.version, summaryText);
      updateJobStatus(data.job_id, 'DONE');
      updateAttemptFinish(attemptId, 'SUCCEEDED', null);

      // Marker check: after_commit_before_ack (Test Case F5 - only crash on initial attempt)
      if (marker === 'after_commit_before_ack' && !redelivered) {
        console.warn(`[Worker ${WORKER_ID}] [CRASH SIMULATION] Triggering marker 'after_commit_before_ack' for job ${data.job_id}! Exiting process...`);
        process.exit(1);
      }

      // Step 4: Gửi ACK cho RabbitMQ
      console.log(`[Worker ${WORKER_ID}] Sending ACK to RabbitMQ for message ${data.message_id}...`);
      channel.ack(msg);

    } catch (err: any) {
      console.error(`[Worker ${WORKER_ID}] Error processing job ${data.job_id}:`, err.message);

      // Rule 6 & F3: Permanent Error (Video without captions)
      if (err instanceof PermanentCaptionError || err.code === 'NO_CAPTION_PERMANENT') {
        console.warn(`[Worker ${WORKER_ID}] Permanent error encountered. Moving to DLQ without retry.`);
        updateAttemptFinish(attemptId, 'PERMANENT_ERROR', 'NO_CAPTION_PERMANENT');
        updateJobStatus(data.job_id, 'DEAD_LETTERED');
        await publishToDlq(data, 'NO_CAPTION_PERMANENT', currentAttempts);
        channel.ack(msg);
        return;
      }

      // Rule 4, 5 & F2, F4: Transient Error (LLM 429, 503, timeout)
      const errorType = (err instanceof TransientLLMError) ? err.code : 'TRANSIENT_ERROR';
      updateAttemptFinish(attemptId, 'TRANSIENT_ERROR', errorType);

      if (currentAttempts >= 4) {
        // Exceeded max 4 attempts -> Move to DLQ (Rule 6)
        console.warn(`[Worker ${WORKER_ID}] Job ${data.job_id} exceeded max 4 attempts. Moving to DLQ.`);
        updateJobStatus(data.job_id, 'DEAD_LETTERED');
        await publishToDlq(data, errorType, currentAttempts);
        channel.ack(msg);
      } else {
        // Exponential backoff: 1s, 3s, 9s (Rule 4)
        const delayMs = currentAttempts === 1 ? 1000 : currentAttempts === 2 ? 3000 : 9000;
        console.log(`[Worker ${WORKER_ID}] Scheduling retry in ${delayMs / 1000}s via summaries.retry queue...`);
        await publishToRetry(data, delayMs);
        channel.ack(msg);
      }
    }
  }, { noAck: false });
}

// Auto start if executed directly
if (process.argv[1]?.endsWith('worker.ts') || process.argv[1]?.endsWith('worker.js')) {
  startWorker().catch((err) => {
    console.error(`[Worker ${WORKER_ID}] Fatal startup error:`, err);
    process.exit(1);
  });
}
