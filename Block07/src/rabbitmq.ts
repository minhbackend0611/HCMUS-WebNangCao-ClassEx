import amqp, { Channel, ConfirmChannel, Connection, ConsumeMessage } from 'amqplib';
import type { SummarizeVideoMessage } from './types.js';
import { updateJobStatus } from './database.js';

export const QUEUE_MAIN = 'summaries';
export const QUEUE_RETRY = 'summaries.retry';
export const QUEUE_DLQ = 'summaries.dlq';

const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://localhost:5672';
const MGMT_API_URL = process.env.RABBITMQ_MGMT_URL || 'http://localhost:15672/api/queues/%2F';

let connection: Connection | null = null;
let confirmChannel: ConfirmChannel | null = null;
let standardChannel: Channel | null = null;

export async function getRabbitConnection(): Promise<Connection> {
  if (connection) return connection;
  connection = await amqp.connect(RABBITMQ_URL);
  connection.on('error', (err) => {
    console.error('[RabbitMQ] Connection error:', err.message);
    connection = null;
    confirmChannel = null;
    standardChannel = null;
  });
  connection.on('close', () => {
    console.warn('[RabbitMQ] Connection closed.');
    connection = null;
    confirmChannel = null;
    standardChannel = null;
  });
  return connection;
}

export async function initRabbitMQ(): Promise<{ confirmChannel: ConfirmChannel; standardChannel: Channel }> {
  const conn = await getRabbitConnection();
  
  // 1. Confirm Channel for Publisher Confirm
  confirmChannel = await conn.createConfirmChannel();

  // 2. Standard Channel for queue assertions and administrative ops
  standardChannel = await conn.createChannel();

  // Assert Queue chính: summaries (durable: true)
  await standardChannel.assertQueue(QUEUE_MAIN, {
    durable: true
  });

  // Assert Queue retry: summaries.retry (TTL + DLX routing back to summaries)
  await standardChannel.assertQueue(QUEUE_RETRY, {
    durable: true,
    deadLetterExchange: '',
    deadLetterRoutingKey: QUEUE_MAIN
  });

  // Assert Queue DLQ: summaries.dlq (durable: true)
  await standardChannel.assertQueue(QUEUE_DLQ, {
    durable: true
  });

  return { confirmChannel, standardChannel };
}

export async function publishSummarizeVideo(
  msg: SummarizeVideoMessage,
  timeoutMs: number = 4000
): Promise<{ ok: boolean; messageId: string }> {
  try {
    if (!confirmChannel) {
      await initRabbitMQ();
    }
  } catch (err) {
    throw new Error('Broker connection failed (503)');
  }

  const payload = Buffer.from(JSON.stringify(msg));

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Broker publisher confirm timeout (503)'));
    }, timeoutMs);

    confirmChannel!.publish(
      '',
      QUEUE_MAIN,
      payload,
      {
        persistent: true,
        messageId: msg.message_id,
        correlationId: msg.correlation_id,
        contentType: 'application/json'
      },
      (err) => {
        clearTimeout(timer);
        if (err) {
          reject(new Error(`Broker rejected message: ${err.message}`));
        } else {
          resolve({ ok: true, messageId: msg.message_id });
        }
      }
    );
  });
}

export async function publishToRetry(msg: SummarizeVideoMessage, delayMs: number): Promise<void> {
  const conn = await getRabbitConnection();
  const ch = await conn.createChannel();
  const payload = Buffer.from(JSON.stringify(msg));

  // Expire message after delayMs; RabbitMQ DLX routes it back to summaries!
  ch.publish('', QUEUE_RETRY, payload, {
    persistent: true,
    messageId: msg.message_id,
    correlationId: msg.correlation_id,
    expiration: delayMs.toString()
  });

  setTimeout(() => {
    ch.close().catch(() => {});
  }, 100);
}

export async function publishToDlq(msg: SummarizeVideoMessage, errorType: string, attemptCount: number): Promise<void> {
  const conn = await getRabbitConnection();
  const ch = await conn.createChannel();
  const payload = Buffer.from(JSON.stringify(msg));

  ch.publish('', QUEUE_DLQ, payload, {
    persistent: true,
    messageId: msg.message_id,
    correlationId: msg.correlation_id,
    headers: {
      'x-error-type': errorType,
      'x-attempt-count': attemptCount,
      'x-failed-at': new Date().toISOString()
    }
  });

  setTimeout(() => {
    ch.close().catch(() => {});
  }, 100);
}

export async function replayMessageFromDlq(targetMessageId?: string): Promise<{ success: boolean; replayedMessageId?: string; count?: number }> {
  const conn = await getRabbitConnection();
  const ch = await conn.createChannel();

  // If specific message_id is requested or replay all
  let found = false;
  let replayedId = '';

  while (true) {
    const msg: ConsumeMessage | false = await ch.get(QUEUE_DLQ, { noAck: false });
    if (!msg) break;

    const data = JSON.parse(msg.content.toString()) as SummarizeVideoMessage;
    
    if (!targetMessageId || data.message_id === targetMessageId) {
      // Re-enqueue into summaries, preserving message_id (Rule 7)
      ch.publish('', QUEUE_MAIN, msg.content, {
        persistent: true,
        messageId: data.message_id,
        correlationId: data.correlation_id
      });
      // Acknowledge removal from DLQ
      ch.ack(msg);
      // Update job in DB back to QUEUED
      updateJobStatus(data.job_id, 'QUEUED');

      found = true;
      replayedId = data.message_id;
      if (targetMessageId) break;
    } else {
      // Reject and requeue so other messages in DLQ aren't lost
      ch.nack(msg, false, true);
      break;
    }
  }

  await ch.close();
  return { success: found, replayedMessageId: replayedId };
}

export async function purgeAllQueues(): Promise<void> {
  try {
    const conn = await getRabbitConnection();
    const ch = await conn.createChannel();
    await ch.purgeQueue(QUEUE_MAIN);
    await ch.purgeQueue(QUEUE_RETRY);
    await ch.purgeQueue(QUEUE_DLQ);
    await ch.close();
  } catch (err: any) {
    console.error('Error purging queues:', err.message);
  }
}

export async function getQueueMetrics(): Promise<{
  summaries: { ready: number; unacked: number };
  retry: { ready: number };
  dlq: { ready: number };
  connected: boolean;
}> {
  // First attempt via Management API
  try {
    const auth = Buffer.from('guest:guest').toString('base64');
    const res = await fetch('http://localhost:15672/api/queues', {
      headers: { Authorization: `Basic ${auth}` },
      signal: AbortSignal.timeout(1000)
    });

    if (res.ok) {
      const queues = await res.json() as any[];
      const mainQ = queues.find(q => q.name === QUEUE_MAIN);
      const retryQ = queues.find(q => q.name === QUEUE_RETRY);
      const dlqQ = queues.find(q => q.name === QUEUE_DLQ);

      return {
        summaries: {
          ready: mainQ?.messages_ready ?? 0,
          unacked: mainQ?.messages_unacknowledged ?? 0
        },
        retry: {
          ready: retryQ?.messages_ready ?? 0
        },
        dlq: {
          ready: dlqQ?.messages_ready ?? 0
        },
        connected: true
      };
    }
  } catch {
    // Management API failed or timed out, fallback to AMQP checkQueue
  }

  try {
    const conn = await getRabbitConnection();
    const ch = await conn.createChannel();
    const mainInfo = await ch.checkQueue(QUEUE_MAIN);
    const retryInfo = await ch.checkQueue(QUEUE_RETRY);
    const dlqInfo = await ch.checkQueue(QUEUE_DLQ);
    await ch.close();

    return {
      summaries: { ready: mainInfo.messageCount, unacked: 0 },
      retry: { ready: retryInfo.messageCount },
      dlq: { ready: dlqInfo.messageCount },
      connected: true
    };
  } catch {
    return {
      summaries: { ready: 0, unacked: 0 },
      retry: { ready: 0 },
      dlq: { ready: 0 },
      connected: false
    };
  }
}
