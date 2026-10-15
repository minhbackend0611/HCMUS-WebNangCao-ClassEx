import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
export type Mode = 'rest' | 'grpc-v1' | 'grpc-v2';
export async function assertFree(port: number) {
  await new Promise<void>((resolveReady, reject) => {
    const server = createServer();
    server.once('error', () =>
      reject(new Error(`Port ${port} is occupied; no other process will be stopped.`)),
    );
    server.listen(port, '127.0.0.1', () =>
      server.close((err) => (err ? reject(err) : resolveReady())),
    );
  });
}
async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([new Promise<void>((r) => child.once('exit', () => r())), sleep(1200)]);
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGKILL');
    await new Promise<void>((r) => child.once('exit', () => r()));
  }
}
export async function startPair(opts: {
  mode: Mode;
  serverVersion?: 'v1' | 'v2';
  delayMs?: number;
  logDir: string;
  orderPort?: number;
  inventoryPort?: number;
  visible?: boolean;
  orderArtifactDir?: string;
  onLog?: (entry: Record<string, any>) => void;
}) {
  const orderPort = opts.orderPort ?? 8080;
  const inventoryPort = opts.inventoryPort ?? 9090;
  const inventoryAdminPort = inventoryPort + 1;
  await assertFree(orderPort);
  await assertFree(inventoryPort);
  await assertFree(inventoryAdminPort);
  mkdirSync(opts.logDir, { recursive: true });
  const rest = opts.mode === 'rest';
  const clientVersion = rest ? 'v1' : opts.mode === 'grpc-v1' ? 'v1' : 'v2';
  const serverVersion = rest ? 'v1' : (opts.serverVersion ?? clientVersion);
  const children: ChildProcess[] = [];
  const output: string[] = [];
  function launch(role: 'inventory' | 'order', version: string) {
    const artifact =
      role === 'order' && opts.orderArtifactDir
        ? resolve(opts.orderArtifactDir, 'order.cjs')
        : resolve(`artifacts/${version}/${role}${rest ? '-rest' : ''}.cjs`);
    const child = spawn(process.execPath, [artifact], {
      cwd:
        role === 'order' && opts.orderArtifactDir ? resolve(opts.orderArtifactDir) : process.cwd(),
      env: {
        ...process.env,
        ORDER_PORT: String(orderPort),
        INVENTORY_PORT: String(inventoryPort),
        INVENTORY_ADMIN_PORT: String(inventoryAdminPort),
        INVENTORY_DELAY_MS: String(opts.delayMs ?? 0),
        LOG_FILE: resolve(opts.logDir, `${role}.ndjson`),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.push(child);
    let pending = '';
    child.stdout!.on('data', (d) => {
      output.push(String(d));
      pending += String(d);
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        try {
          opts.onLog?.(JSON.parse(line));
        } catch {}
      }
      if (opts.visible) process.stdout.write(d);
    });
    child.stderr!.on('data', (d) => {
      output.push(String(d));
      if (opts.visible) process.stderr.write(d);
    });
    return child;
  }
  try {
    let inventory = launch('inventory', serverVersion);
    const started = Date.now();
    while (
      !output.some(
        (line) => line.includes('"service":"inventory"') && line.includes('"event":"ready"'),
      )
    ) {
      if (inventory.exitCode !== null || Date.now() - started > 10000)
        throw new Error(`Inventory failed to start: ${output.join('')}`);
      await sleep(25);
    }
    const order = launch('order', clientVersion);
    while (true) {
      if (order.exitCode !== null || Date.now() - started > 15000)
        throw new Error(`Order failed to start: ${output.join('')}`);
      try {
        const r = await fetch(`http://127.0.0.1:${orderPort}/health`, {
          signal: AbortSignal.timeout(250),
        });
        if (r.ok) break;
      } catch {}
      await sleep(25);
    }
    return {
      url: `http://127.0.0.1:${orderPort}`,
      inventoryUrl: `http://127.0.0.1:${inventoryPort}`,
      stopInventory: () => stop(inventory),
      restartInventory: async () => {
        await stop(inventory);
        output.length = 0;
        inventory = launch('inventory', serverVersion);
        const started = Date.now();
        while (
          !output.some(
            (line) => line.includes('"service":"inventory"') && line.includes('"event":"ready"'),
          )
        ) {
          if (inventory.exitCode !== null || Date.now() - started > 10000)
            throw new Error('Inventory failed to restart');
          await sleep(25);
        }
      },
      stop: async () => {
        await stop(order);
        await stop(inventory);
      },
      children,
    };
  } catch (err) {
    await Promise.all(children.map(stop));
    throw err;
  }
}
