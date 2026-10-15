import { spawn, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { createServer } from 'node:net';
export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export type Mode = 'baseline' | 'hmac' | 'jwt' | 'refresh' | 'asymmetric';
export const modes: Mode[] = ['baseline', 'hmac', 'jwt', 'refresh', 'asymmetric'];
export type Keys = {
  hmac: string;
  privateKeys: Record<string, string>;
  publicKeys: Record<string, string>;
  jwtPrivate: string;
  jwtPublic: string;
};
export async function setup(): Promise<Keys> {
  const file = resolve(root, '.local/lab.json');
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if ((e as any).code !== 'ENOENT') throw e;
  }
  const pair = () =>
    generateKeyPairSync('ed25519', {
      privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
      publicKeyEncoding: { format: 'pem', type: 'spki' },
    });
  const k1 = pair(),
    k2 = pair(),
    jwt = pair();
  const keys = {
    hmac: randomBytes(32).toString('base64url'),
    privateKeys: { 's2s-k1': k1.privateKey, 's2s-k2': k2.privateKey },
    publicKeys: { 's2s-k1': k1.publicKey, 's2s-k2': k2.publicKey },
    jwtPrivate: jwt.privateKey,
    jwtPublic: jwt.publicKey,
  };
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(keys, null, 2), { mode: 0o600 });
  return keys;
}
async function freePort(preferred = 0) {
  return new Promise<number>((ok, no) => {
    const s = createServer();
    s.once('error', no);
    s.listen(preferred, '127.0.0.1', () => {
      const port = (s.address() as any).port;
      s.close((e) => (e ? no(e) : ok(port)));
    });
  });
}
export type Pair = Awaited<ReturnType<typeof startPair>>;
export async function startPair(
  mode: Mode,
  options: {
    orderPort?: number;
    inventoryPort?: number;
    accessTtl?: number;
    refreshTtl?: number;
    inventoryDelay?: number;
    onEvent?: (e: any) => void;
    runDir?: string;
    keys?: Keys;
  } = {},
) {
  const keys = options.keys ?? (await setup()),
    runDir = options.runDir ?? resolve(root, '.local/runs', Date.now() + '-' + randomUUID());
  await mkdir(runDir, { recursive: true });
  const orderPort = await freePort(options.orderPort),
    inventoryPort = await freePort(options.inventoryPort);
  if (orderPort === inventoryPort) throw new Error('Port allocation collision');
  const events: any[] = [],
    children: ChildProcess[] = [];
  let sequence = 0;
  const common: NodeJS.ProcessEnv = { ...process.env, LAB_MODE: mode, NODE_NO_WARNINGS: '1' };
  for (const k of [
    'SERVICE_PRIVATE_KEYS',
    'SERVICE_PUBLIC_KEYS',
    'SERVICE_HMAC_SECRET',
    'JWT_PRIVATE_KEY',
    'JWT_PUBLIC_KEY',
  ])
    delete common[k];
  const alg = mode === 'asymmetric' ? 'ed25519' : 'hmac-sha256';
  const keyEnv = (role: string) =>
    mode === 'baseline'
      ? {}
      : alg === 'hmac-sha256'
        ? { SERVICE_ALGORITHM: alg, SERVICE_HMAC_SECRET: keys.hmac }
        : {
            SERVICE_ALGORITHM: alg,
            ...(role === 'order'
              ? { SERVICE_PRIVATE_KEYS: JSON.stringify(keys.privateKeys) }
              : { SERVICE_PUBLIC_KEYS: JSON.stringify({ 's2s-k1': keys.publicKeys['s2s-k1'] }) }),
          };
  const launch = async (role: 'order' | 'inventory') => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', resolve(root, 'src/' + role + '.ts')],
      {
        cwd: root,
        windowsHide: true,
        env: {
          ...common,
          ...keyEnv(role),
          PORT: String(role === 'order' ? orderPort : inventoryPort),
          DATABASE_FILE: resolve(runDir, role + '.sqlite'),
          INVENTORY_DELAY_MS: String(options.inventoryDelay ?? 0),
          ...(role === 'order'
            ? {
                INVENTORY_URL: 'http://127.0.0.1:' + inventoryPort,
                ACCESS_TTL_SECONDS: String(
                  options.accessTtl ?? Number(process.env.ACCESS_TTL_SECONDS ?? 120),
                ),
                REFRESH_TTL_SECONDS: String(
                  options.refreshTtl ?? Number(process.env.REFRESH_TTL_SECONDS ?? 604800),
                ),
                JWT_PRIVATE_KEY: keys.jwtPrivate,
                JWT_PUBLIC_KEY: keys.jwtPublic,
              }
            : {}),
        },
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      },
    );
    children.push(child);
    let stderr = '';
    child.stderr?.on('data', (d) => (stderr = (stderr + String(d)).slice(-4000)));
    child.stdout?.on('data', () => {});
    await new Promise<void>((ok, no) => {
      const timer = setTimeout(() => no(new Error(role + ' startup timed out: ' + stderr)), 15000);
      child.once('error', (e) => {
        clearTimeout(timer);
        no(e);
      });
      child.once('exit', (c) => {
        clearTimeout(timer);
        no(new Error(role + ' exited ' + c + ': ' + stderr));
      });
      child.on('message', (m: any) => {
        if (m.type !== 'event') return;
        const row = { ...m.row, sequence: ++sequence };
        events.push(row);
        if (events.length > 1000) events.shift();
        options.onEvent?.(row);
        if (row.event === 'ready') {
          clearTimeout(timer);
          ok();
        }
      });
    });
    return child;
  };
  let inventory: ChildProcess, order: ChildProcess;
  const stopChild = async (c: ChildProcess) => {
    if (c.exitCode !== null || c.signalCode !== null) return;
    await new Promise<void>((r) => {
      const timer = setTimeout(() => {
        c.kill('SIGKILL');
      }, 3000);
      c.once('exit', () => {
        clearTimeout(timer);
        r();
      });
      c.kill('SIGTERM');
    });
  };
  try {
    inventory = await launch('inventory');
    order = await launch('order');
  } catch (e) {
    await Promise.all(children.map(stopChild));
    throw e;
  }
  const control = (
    role: 'order' | 'inventory',
    action: string,
    extra: Record<string, unknown> = {},
  ) =>
    new Promise<any>((ok, no) => {
      const child = role === 'order' ? order : inventory,
        requestId = randomUUID();
      if (!child.connected || child.exitCode !== null || child.signalCode !== null) {
        no(new Error(role + ' is not running'));
        return;
      }
      const timer = setTimeout(() => {
        child.off('message', handler);
        no(new Error('IPC timeout'));
      }, 3000);
      const handler = (m: any) => {
        if (m.type === 'ack' && m.id === requestId) {
          clearTimeout(timer);
          child.off('message', handler);
          m.error ? no(new Error(m.error)) : ok(m.result);
        }
      };
      child.on('message', handler);
      child.send({ id: requestId, action, ...extra }, (error: Error | null) => {
        if (error) {
          clearTimeout(timer);
          child.off('message', handler);
          no(error);
        }
      });
    });
  return {
    mode,
    keys,
    runDir,
    events,
    url: 'http://127.0.0.1:' + orderPort,
    inventoryUrl: 'http://127.0.0.1:' + inventoryPort,
    control,
    snapshot: async () => ({
      ...(await control('inventory', 'snapshot')),
      ...(await control('order', 'snapshot')),
    }),
    stop: async () => {
      await Promise.all(children.map(stopChild));
    },
    stopInventory: () => stopChild(inventory),
  };
}
