import express from 'express';
import * as grpc from '@grpc/grpc-js';
import { performance } from 'node:perf_hooks';
import {
  Stock,
  delayMs,
  encodeReply,
  encodeRequest,
  errorBody,
  log,
  payload,
  requestId,
  requestSchema,
  waitBeforeCommit,
  type RpcSchema,
} from './common.js';
export async function startInventory(version: 'rest' | 'v1' | 'v2', proto?: RpcSchema) {
  const stock = new Stock();
  const port = Number(process.env.INVENTORY_PORT ?? 9090);
  const adminPort = Number(process.env.INVENTORY_ADMIN_PORT ?? port + 1);
  const admin = express();

  // This endpoint exists only for the local exercise UI. It is never part of the browser API.
  admin.post('/lab/reset-stock', (_req, res) => {
    const quantity = stock.reset();
    log('inventory', {
      event: 'stock-reset',
      serverVersion: version,
      sku: 'A1',
      quantity,
    });
    res.json({ sku: 'A1', quantity });
  });
  const adminServer = admin.listen(adminPort, '127.0.0.1', () =>
    log('inventory', { event: 'admin-ready', serverVersion: version, port: adminPort }),
  );

  if (version === 'rest') {
    const app = express();
    app.use(
      express.json({
        limit: '16kb',
        verify: (req, _res, buf) => {
          (req as any).rawBody = Buffer.from(buf);
        },
      }),
    );
    app.get('/health', (_req, res) => res.json({ service: 'inventory', version }));
    app.post('/inventory/reservations', async (req, res) => {
      const started = performance.now();
      const id = requestId(req.get('x-request-id'));
      const controller = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) controller.abort();
      });
      const base = {
        requestId: id,
        transport: 'rest',
        operation: 'Reserve',
        serverVersion: version,
        clientVersion: req.get('x-client-version') ?? 'unknown',
        request: payload((req as any).rawBody ?? Buffer.alloc(0)),
      };
      const input = requestSchema.safeParse(req.body);
      if (!input.success) {
        res.status(400).json(errorBody('INVALID_ARGUMENT'));
        log('inventory', { ...base, status: 400, durationMs: performance.now() - started });
        return;
      }
      try {
        await waitBeforeCommit(delayMs, controller.signal);
        const result = stock.reserve(input.data, controller.signal);
        const body = Buffer.from(
          JSON.stringify({ reserved: result.reserved, reservationId: result.reservationId }),
        );
        res.type('json').send(body);
        log('inventory', {
          ...base,
          status: 200,
          result: result.reserved ? 'reserved' : 'insufficient',
          available: result.available,
          response: payload(body),
          durationMs: performance.now() - started,
        });
      } catch (err) {
        log('inventory', {
          ...base,
          status: controller.signal.aborted ? 499 : 500,
          result: controller.signal.aborted ? 'cancelled' : 'error',
          durationMs: performance.now() - started,
        });
        if (!controller.signal.aborted) res.status(500).json(errorBody('INTERNAL_ERROR'));
      }
    });
    app.use(
      (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) =>
        res.status(400).json(errorBody('INVALID_ARGUMENT')),
    );
    const server = app.listen(port, '127.0.0.1', () =>
      log('inventory', { event: 'ready', transport: 'rest', serverVersion: version, port }),
    );
    const stop = () => {
      adminServer.close();
      server.close(() => process.exit(0));
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    return;
  }
  if (!proto) throw new Error('Missing generated schema');
  const server = new grpc.Server();
  server.addService(proto.InventoryService, {
    reserve: async (call: grpc.ServerUnaryCall<any, any>, callback: grpc.sendUnaryData<any>) => {
      const started = performance.now();
      const controller = new AbortController();
      call.on('cancelled', () => controller.abort());
      const base = {
        requestId: requestId(call.metadata.get('x-request-id')[0]),
        transport: 'grpc',
        operation: 'Reserve',
        serverVersion: version,
        clientVersion: call.metadata.get('x-client-version')[0] ?? 'unknown',
        clientArtifactSha256: call.metadata.get('x-client-artifact-sha256')[0] ?? null,
        request: payload(encodeRequest(proto, call.request)),
      };
      const input = requestSchema.safeParse(call.request);
      if (!input.success) {
        callback({ code: grpc.status.INVALID_ARGUMENT, message: 'Invalid sku or quantity' });
        log('inventory', {
          ...base,
          status: 'INVALID_ARGUMENT',
          durationMs: performance.now() - started,
        });
        return;
      }
      try {
        await waitBeforeCommit(delayMs, controller.signal);
        const result = stock.reserve(input.data, controller.signal);
        const reply =
          version === 'v1'
            ? { reserved: result.reserved, reservationId: result.reservationId }
            : result;
        callback(null, reply);
        log('inventory', {
          ...base,
          status: 'OK',
          result: result.reserved ? 'reserved' : 'insufficient',
          available: result.available,
          response: payload(encodeReply(proto, reply)),
          durationMs: performance.now() - started,
        });
      } catch (err) {
        const cancelled = controller.signal.aborted;
        callback({
          code: cancelled ? grpc.status.CANCELLED : grpc.status.INTERNAL,
          message: cancelled ? 'Cancelled' : 'Internal error',
        });
        log('inventory', {
          ...base,
          status: cancelled ? 'CANCELLED' : 'INTERNAL',
          result: cancelled ? 'cancelled' : 'error',
          durationMs: performance.now() - started,
        });
      }
    },
  });
  await new Promise<void>((resolve, reject) =>
    server.bindAsync(`127.0.0.1:${port}`, grpc.ServerCredentials.createInsecure(), (err) =>
      err ? reject(err) : resolve(),
    ),
  );
  log('inventory', { event: 'ready', transport: 'grpc', serverVersion: version, port });
  const stop = () => {
    adminServer.close();
    server.forceShutdown();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
