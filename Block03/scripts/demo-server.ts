import express from 'express';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { assertFree, startPair, type Mode } from './processes.js';
import * as v1 from '../generated/v1/inventory.js';
import * as v2 from '../generated/v2/inventory.js';

type Selection = { order: 'rest' | 'v1' | 'v2'; inventory: 'rest' | 'v1' | 'v2' };
export async function startDemoServer(options: {
  port: number;
  orderPort: number;
  inventoryPort: number;
  selection: Selection;
  delayMs?: number;
}) {
  await assertFree(options.port);
  let selection = options.selection;
  let pair: Awaited<ReturnType<typeof startPair>> | undefined;
  let switching = false;
  let sessionId = randomUUID();
  let sequence = 0;
  const logs: Record<string, any>[] = [];
  async function launch(next: Selection) {
    const mode: Mode = next.order === 'rest' ? 'rest' : `grpc-${next.order}`;
    pair = await startPair({
      mode,
      serverVersion: next.inventory === 'rest' ? undefined : next.inventory,
      orderPort: options.orderPort,
      inventoryPort: options.inventoryPort,
      delayMs: options.delayMs,
      logDir: `evidence/demo-${Date.now()}-${randomUUID()}`,
      visible: true,
      onLog(entry) {
        if (String(entry.requestId ?? '').startsWith('reset-probe-')) return;
        const schema =
          (entry.service === 'inventory' ? next.inventory : next.order) === 'v2' ? v2 : v1;
        const decode = (message: any, reply: boolean) => {
          if (!message || typeof message.hex !== 'string') return undefined;
          const bytes = Buffer.from(message.hex, 'hex');
          return entry.transport === 'rest'
            ? JSON.parse(bytes.toString('utf8'))
            : reply
              ? schema.ReserveReply.decode(bytes)
              : schema.ReserveRequest.decode(bytes);
        };
        let requestBody, responseBody;
        try {
          requestBody = decode(entry.request, false);
          responseBody = decode(entry.response, true);
        } catch {}
        logs.push({ ...entry, requestBody, responseBody, sequence: ++sequence });
        if (logs.length > 100) logs.shift();
      },
    });
    selection = next;
  }
  await launch(selection);
  const app = express();
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/lab/modes', (_req, res) => res.json({ ...selection, switching, sessionId }));
  app.post('/lab/reset-stock', async (req, res) => {
    if (req.get('origin') && req.get('origin') !== `http://${req.get('host')}`) {
      res.sendStatus(403);
      return;
    }
    if (switching || !pair) {
      res.status(409).json({ error: { message: 'Đang chuyển chế độ. Vui lòng chờ.' } });
      return;
    }
    switching = true;
    try {
      if (selection.inventory === 'v2') {
        const response = await fetch(
          `http://127.0.0.1:${options.inventoryPort + 1}/lab/reset-stock`,
          { method: 'POST', signal: AbortSignal.timeout(3000) },
        );
        if (!response.ok) throw new Error('Inventory không reset được tồn kho.');
      } else {
        // Frozen Inventory artifacts have no reset endpoint; restart Inventory only.
        await pair.restartInventory();
        const deadline = Date.now() + 5000;
        while (true) {
          const probe = await fetch(`${pair.url}/orders`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-request-id': `reset-probe-${randomUUID()}`,
            },
            body: JSON.stringify({ sku: 'RESET-CONNECTION-CHECK', quantity: 1 }),
            signal: AbortSignal.timeout(1500),
          });
          if (probe.status === 409) break;
          if (Date.now() > deadline) throw new Error('Order API chưa kết nối lại Inventory.');
          await sleep(100);
        }
      }
      res.json({ sku: 'A1', quantity: 10 });
    } catch (error) {
      res.status(503).json({ error: { message: String(error) } });
    } finally {
      switching = false;
    }
  });
  app.get('/lab/logs', (req, res) => {
    const after = Number(req.query.after) || 0;
    res.json({ sessionId, logs: logs.filter((entry) => entry.sequence > after) });
  });
  app.post('/lab/modes', express.json({ limit: '1kb' }), async (req, res) => {
    const next = req.body as Selection;
    if (
      !next ||
      !['rest', 'v1', 'v2'].includes(next.order) ||
      !['rest', 'v1', 'v2'].includes(next.inventory) ||
      (next.order === 'rest') !== (next.inventory === 'rest')
    ) {
      res
        .status(400)
        .json({ error: { message: 'REST cần cả hai service REST; gRPC cho phép v1/v2.' } });
      return;
    }
    if (switching) {
      res.status(409).json({ error: { message: 'Đang chuyển chế độ. Vui lòng chờ.' } });
      return;
    }
    if (req.get('origin') && req.get('origin') !== `http://${req.get('host')}`) {
      res.sendStatus(403);
      return;
    }
    switching = true;
    const previous = selection;
    try {
      await pair?.stop();
      pair = undefined;
      logs.length = 0;
      sessionId = randomUUID();
      await launch({ order: next.order, inventory: next.inventory });
      res.json({ ...selection, sessionId });
    } catch (error) {
      try {
        await launch(previous);
      } catch {}
      res.status(503).json({ error: { message: String(error) } });
    } finally {
      switching = false;
    }
  });
  app.use(express.static(resolve('client')));
  app.get('/openapi.json', (_req, res) => res.sendFile(resolve('openapi.json')));
  app.use(express.raw({ type: () => true, limit: '16kb' }));
  app.use(async (req, res) => {
    if (switching || !pair) {
      res.status(503).json({ error: { message: 'Service đang khởi động.' } });
      return;
    }
    try {
      const headers: Record<string, string> = {};
      for (const name of ['content-type', 'x-request-id']) {
        const value = req.get(name);
        if (value) headers[name] = value;
      }
      const response = await fetch(`${pair.url}${req.originalUrl}`, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body,
        signal: AbortSignal.timeout(5000),
      });
      for (const name of ['content-type', 'x-request-id']) {
        const value = response.headers.get(name);
        if (value) res.set(name, value);
      }
      res.status(response.status).send(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.status(503).json({ error: { message: 'Không kết nối được Order API.' } });
    }
  });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolveReady, reject) => {
    const listening = app.listen(options.port, '127.0.0.1', () => resolveReady(listening));
    listening.once('error', reject);
  }).catch(async (error) => {
    await pair?.stop();
    throw error;
  });
  return {
    url: `http://127.0.0.1:${options.port}`,
    async stop() {
      await new Promise<void>((done) => server.close(() => done()));
      await pair?.stop();
    },
  };
}
