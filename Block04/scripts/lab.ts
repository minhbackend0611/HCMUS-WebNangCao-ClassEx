import express from 'express';
import { resolve } from 'node:path';
import { startPair, modes, root, type Mode, type Pair } from './runtime.js';
import { runScenario, scenarioNames } from './scenarios.js';
import { sameOrigin, fault } from '../src/common.js';
import { redact } from './report.js';
import { liveDemo } from './live-demo.js';
export async function startLab(port = 8080, initialMode: Mode = 'refresh') {
  let sequence = 0,
    generation = 0,
    busy = false;
  const events: any[] = [];
  let pair: Pair;
  const launch = async (mode: Mode) => {
    pair = await startPair(mode, {
      orderPort: Number(process.env.ORDER_PORT ?? 8081),
      inventoryPort: Number(process.env.INVENTORY_PORT ?? 9090),
      onEvent: (e) => {
        events.push({ ...e, sequence: ++sequence });
        if (events.length > 500) events.shift();
      },
    });
    generation++;
  };
  await launch(initialMode);
  const app = express();
  app.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(sameOrigin);
  const demo = liveDemo(app, () => pair, {
    busy: () => busy,
    set: (value) => {
      busy = value;
    },
  });
  app.get('/lab/state', async (_req, res) => {
    if (busy) {
      res.status(409).json({ busy: true });
      return;
    }
    try {
      res.json({
        calls: demo.calls,
        databaseLabel: pair.runDir.split(/[\\/]/).pop(),
        mode: pair.mode,
        modes,
        generation,
        hasJwt: !['baseline', 'hmac'].includes(pair.mode),
        hasRefresh: ['refresh', 'asymmetric'].includes(pair.mode),
        snapshot: await pair.snapshot(),
        events,
        scenarios: scenarioNames,
      });
    } catch {
      fault(res, 503, 'SERVICES_UNAVAILABLE');
    }
  });
  app.post('/lab/mode', express.json({ limit: '1kb' }), async (req, res) => {
    if (busy) {
      fault(res, 409, 'BUSY');
      return;
    }
    if (!modes.includes(req.body?.mode)) {
      fault(res, 400, 'INVALID_MODE');
      return;
    }
    busy = true;
    try {
      await pair.stop();
      events.length = 0;
      demo.reset();
      await launch(req.body.mode);
      res.clearCookie('refresh_token', { path: '/' });
      res.json({ mode: pair.mode, generation });
    } catch (e) {
      fault(res, 503, 'START_FAILED');
    } finally {
      busy = false;
    }
  });
  app.post('/lab/reset', async (_req, res) => {
    if (busy) {
      fault(res, 409, 'BUSY');
      return;
    }
    busy = true;
    try {
      const currentMode = pair.mode;
      const previousDatabase = pair.runDir.split(/[\\/]/).pop();
      const before = await pair.snapshot();
      await pair.stop();
      events.length = 0;
      demo.reset();
      await launch(currentMode);
      const after = await pair.snapshot();
      res.clearCookie('refresh_token', { path: '/' });
      res.clearCookie('lab_demo_session', { path: '/' });
      res.json({
        mode: pair.mode,
        generation,
        previousDatabase,
        databaseLabel: pair.runDir.split(/[\\/]/).pop(),
        before,
        after,
        resetAt: new Date().toISOString(),
      });
    } catch {
      fault(res, 503, 'RESET_FAILED');
    } finally {
      busy = false;
    }
  });
  app.post('/lab/scenario', express.json({ limit: '1kb' }), async (req, res) => {
    if (busy) {
      fault(res, 409, 'BUSY');
      return;
    }
    if (!scenarioNames.includes(req.body?.name)) {
      fault(res, 400, 'INVALID_SCENARIO');
      return;
    }
    busy = true;
    try {
      res.json(redact(await runScenario(req.body.name)));
    } catch {
      fault(res, 500, 'SCENARIO_FAILED');
    } finally {
      busy = false;
    }
  });
  app.use(express.static(resolve(root, 'client')));
  app.use(express.raw({ type: () => true, limit: '16kb' }));
  app.use(async (req, res) => {
    if (busy) {
      fault(res, 503, 'LAB_BUSY');
      return;
    }
    if (!['/orders', '/login', '/refresh', '/logout', '/health'].includes(req.path)) {
      fault(res, 404, 'NOT_FOUND');
      return;
    }
    try {
      if (req.path === '/health') {
        const response = await fetch(pair.url + '/health');
        res.status(response.status).json(await response.json());
        return;
      }
      await demo.proxy(req, res);
    } catch {
      fault(res, 503, 'ORDER_UNAVAILABLE');
    }
  });
  const server = await new Promise<ReturnType<typeof app.listen>>((ok, no) => {
    const s = app.listen(port, '127.0.0.1', () => ok(s));
    s.once('error', no);
  }).catch(async (e) => {
    await pair.stop();
    throw e;
  });
  return {
    url: 'http://127.0.0.1:' + port,
    stop: async () => {
      await new Promise<void>((r) => server.close(() => r()));
      await pair.stop();
    },
  };
}
