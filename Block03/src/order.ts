import express from 'express';
import * as grpc from '@grpc/grpc-js';
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import {
  encodeReply,
  encodeRequest,
  errorBody,
  errors,
  log,
  payload,
  recentLogs,
  requestId,
  requestSchema,
  type ErrorCode,
  type Reply,
  type ReserveInput,
  type RpcSchema,
} from './common.js';
export function startOrder(version: 'rest' | 'v1' | 'v2', proto?: RpcSchema) {
  const port = Number(process.env.ORDER_PORT ?? 8080);
  const inventoryPort = Number(process.env.INVENTORY_PORT ?? 9090);
  const inventoryAdminPort = Number(process.env.INVENTORY_ADMIN_PORT ?? inventoryPort + 1);
  const deadlineMs = 500;
  const client = proto
    ? new proto.InventoryClient(`127.0.0.1:${inventoryPort}`, grpc.credentials.createInsecure())
    : null;
  const artifact = process.argv[1];
  const artifactSha256 = createHash('sha256').update(readFileSync(artifact)).digest('hex');
  const orders: { orderId: string; sku: string; quantity: number; status: string }[] = [];
  const app = express();
  app.use(express.json({ limit: '16kb' }));
  app.get('/health', (_req, res) =>
    res.json({
      service: 'order',
      version,
      transport: version === 'rest' ? 'rest' : 'grpc',
      deadlineMs,
      artifactSha256,
    }),
  );
  app.get('/config', (_req, res) =>
    res.json({
      mode: version === 'rest' ? 'rest' : `grpc-${version}`,
      deadlineMs,
      inventoryDelayMs: Number(process.env.INVENTORY_DELAY_MS ?? 0),
      stockResetSupported: version === 'v2',
    }),
  );
  app.get('/openapi.json', (_req, res) => res.sendFile(resolve('openapi.json')));
  // Lab diagnostics are read-only and local; excluded from the public contract.
  app.get('/lab/orders', (_req, res) => res.json({ count: orders.length, orders }));
  app.get('/lab/logs', (req, res) => {
    const after = Number(req.query.after ?? 0);
    const limit = Number(req.query.limit ?? 50);
    res.json({
      logs: recentLogs(Number.isFinite(after) ? after : 0, Number.isFinite(limit) ? limit : 50),
    });
  });
  app.post('/lab/reset-stock', async (_req, res) => {
    try {
      const response = await fetch(`http://127.0.0.1:${inventoryAdminPort}/lab/reset-stock`, {
        method: 'POST',
        signal: AbortSignal.timeout(deadlineMs),
      });
      if (!response.ok) throw new Error(`Inventory reset failed with HTTP ${response.status}`);

      const body = await response.json();
      log('order', {
        event: 'stock-reset',
        clientVersion: version,
        inventoryAdminPort,
        result: body,
      });
      res.json(body);
    } catch (error) {
      log('order', {
        event: 'stock-reset-failed',
        clientVersion: version,
        inventoryAdminPort,
        error: error instanceof Error ? error.message : String(error),
      });
      res
        .status(503)
        .json({ error: { code: 'INVENTORY_UNAVAILABLE', message: 'Inventory unavailable' } });
    }
  });
  app.post('/orders', async (req, res) => {
    const started = performance.now();
    const id = requestId(req.get('x-request-id'));
    res.set('x-request-id', id);
    const input = requestSchema.safeParse(req.body);
    const base = {
      requestId: id,
      operation: 'CreateOrder',
      clientVersion: version,
      clientArtifactSha256: artifactSha256,
    };
    const fail = (code: ErrorCode) => {
      res.status(errors[code].status).json(errorBody(code));
      log('order', {
        ...base,
        event: 'http-response',
        status: errors[code].status,
        code,
        durationMs: performance.now() - started,
      });
    };
    if (!input.success) {
      fail('INVALID_ARGUMENT');
      return;
    }
    try {
      const reply = await reserve(input.data, id);
      if (!reply.reserved) {
        fail('INSUFFICIENT_STOCK');
        return;
      }
      const order = { orderId: randomUUID(), ...input.data, status: 'created' };
      orders.push(order);
      res.status(201).json(order);
      log('order', {
        ...base,
        event: 'http-response',
        status: 201,
        result: 'created',
        durationMs: performance.now() - started,
      });
    } catch (err) {
      fail((err as { publicCode?: ErrorCode }).publicCode ?? 'INTERNAL_ERROR');
    }
  });
  app.use(express.static(resolve('client')));
  app.use(
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) =>
      res.status(400).json(errorBody('INVALID_ARGUMENT')),
  );
  const server = app.listen(port, '127.0.0.1', () =>
    log('order', {
      event: 'ready',
      clientVersion: version,
      transport: version === 'rest' ? 'rest' : 'grpc',
      clientArtifactSha256: artifactSha256,
      port,
    }),
  );
  const stop = () => {
    client?.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  async function reserve(input: ReserveInput, id: string): Promise<Reply> {
    const started = performance.now();
    const base = {
      requestId: id,
      event: 'inventory-call',
      operation: 'Reserve',
      transport: version === 'rest' ? 'rest' : 'grpc',
      clientVersion: version,
      clientArtifactSha256: artifactSha256,
      deadlineMs,
    };
    if (version === 'rest') {
      const request = Buffer.from(JSON.stringify(input));
      try {
        const response = await fetch(`http://127.0.0.1:${inventoryPort}/inventory/reservations`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-request-id': id,
            'x-client-version': 'rest',
          },
          body: request,
          signal: AbortSignal.timeout(deadlineMs),
        });
        const body = Buffer.from(await response.arrayBuffer());
        log('order', {
          ...base,
          status: response.status,
          request: payload(request),
          response: payload(body),
          durationMs: performance.now() - started,
        });
        if (!response.ok)
          throw Object.assign(new Error('Inventory rejected request'), {
            publicCode: response.status === 400 ? 'INVALID_ARGUMENT' : 'INTERNAL_ERROR',
          });
        return JSON.parse(body.toString());
      } catch (err) {
        const code =
          (err as any).publicCode ??
          ((err as Error).name === 'TimeoutError' ? 'INVENTORY_TIMEOUT' : 'INVENTORY_UNAVAILABLE');
        log('order', {
          ...base,
          status: code,
          request: payload(request),
          durationMs: performance.now() - started,
        });
        throw Object.assign(err as object, { publicCode: code });
      }
    }
    if (!proto) throw new Error('Missing schema');
    const metadata = new grpc.Metadata();
    metadata.set('x-request-id', id);
    metadata.set('x-client-version', version);
    metadata.set('x-client-artifact-sha256', artifactSha256);
    return new Promise((resolveReply, reject) =>
      client.reserve(
        input,
        metadata,
        { deadline: Date.now() + deadlineMs },
        (err: grpc.ServiceError | null, reply: Reply) => {
          if (err) {
            const code =
              err.code === grpc.status.DEADLINE_EXCEEDED
                ? 'INVENTORY_TIMEOUT'
                : err.code === grpc.status.UNAVAILABLE
                  ? 'INVENTORY_UNAVAILABLE'
                  : err.code === grpc.status.INVALID_ARGUMENT
                    ? 'INVALID_ARGUMENT'
                    : 'INTERNAL_ERROR';
            log('order', {
              ...base,
              status: grpc.status[err.code],
              request: payload(encodeRequest(proto, input)),
              durationMs: performance.now() - started,
            });
            reject(Object.assign(err, { publicCode: code }));
            return;
          }
          log('order', {
            ...base,
            status: 'OK',
            reserved: reply.reserved,
            request: payload(encodeRequest(proto, input)),
            response: payload(encodeReply(proto, reply)),
            availablePresent: reply.available !== undefined,
            available: reply.available ?? 'unknown',
            durationMs: performance.now() - started,
          });
          resolveReply(reply);
        },
      ),
    );
  }
}
