import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { inventory, variants, versionRoot } from '../src/lab/spec.js';
import { changeDeployment, defaultManifest, deploymentLog, entryFor, manifestPath, writeManifest } from './lab-artifacts.mjs';

export const labPrefix = '/Block10/lab/';

function send(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function jsonBody(request) {
  let text = '';
  for await (const chunk of request) {
    text += chunk;
    if (text.length > 8192) throw new Error('Request too large');
  }
  const data = JSON.parse(text || '{}');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid payload');
  return data;
}

export function createLabServer(root) {
  const sessions = new Map();
  const carts = new Map();
  const faults = new Map();
  let records = { requests: [], client: [] };
  let mutation = Promise.resolve();
  function serialized(task) {
    const result = mutation.then(task);
    mutation = result.catch(() => {});
    return result;
  }

  function session(request, response) {
    const cookie = (request.headers.cookie ?? '').match(/(?:^|;\s*)shoplite_lab=([0-9a-f-]{36})(?=;|$)/)?.[1];
    if (sessions.has(cookie)) return sessions.get(cookie);
    const id = randomUUID();
    const state = { user: null };
    sessions.set(id, state);
    response.setHeader('Set-Cookie', `shoplite_lab=${id}; Path=${labPrefix}; HttpOnly; SameSite=Lax`);
    return state;
  }

  function cartSnapshot(user) {
    const quantities = carts.get(user) ?? {};
    const lines = inventory.filter(item => quantities[item.id]).map(item => ({ ...item, quantity: quantities[item.id] }));
    return { count: lines.reduce((sum, item) => sum + item.quantity, 0), lines };
  }

  return async function handle(request, response, url, sendAsset) {
    const path = url.pathname.slice(labPrefix.length);
    const method = request.method;
    const started = Date.now();
    const log = records;
    if (!path.startsWith('__log') && path !== '__reset') {
      response.once('finish', () => log.requests.push({
        path, query: url.search, method, status: response.statusCode, started, finished: Date.now(),
      }));
    }

    try {
      if (method === 'POST' && request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) {
        return send(response, 403, { error: 'Same-origin requests only' });
      }
      if (path === '__versions' && method === 'GET') {
        const manifest = JSON.parse(await readFile(manifestPath(root), 'utf8'));
        const active = Object.fromEntries(Object.entries(manifest.remotes)
          .map(([remote, entry]) => [remote, entry.version]));
        return send(response, 200, { variants, active });
      }
      if (path === '__reset' && method === 'POST') {
        await serialized(async () => {
          await writeManifest(root, await defaultManifest(root));
          await writeFile(deploymentLog(root), '');
          sessions.clear(); carts.clear(); faults.clear();
          records = { requests: [], client: [] };
        });
        return send(response, 200, { ok: true });
      }
      if (path === '__faults' && method === 'POST') {
        const { remote, version, status = 200, delayMs = 0 } = await jsonBody(request);
        await entryFor(root, remote, version);
        if (![200, 404].includes(status) || !Number.isInteger(delayMs) || delayMs < 0 || delayMs > 15000) {
          return send(response, 400, { error: 'Invalid fault' });
        }
        const key = `${versionRoot(remote, version)}/entry.js`;
        if (status === 200 && !delayMs) faults.delete(key);
        else faults.set(key, { status, delayMs });
        return send(response, 200, { ok: true });
      }
      if (path === '__log' && method === 'GET') return send(response, 200, records);
      if (path === '__log/client' && method === 'POST') {
        const data = await jsonBody(request);
        log.client.push({ ...data, received: Date.now() });
        return send(response, 200, { ok: true });
      }
      if (path === '__manifest' && method === 'POST') {
        const { remote, version } = await jsonBody(request);
        await serialized(async () => {
          const manifest = JSON.parse(await readFile(manifestPath(root), 'utf8'));
          manifest.remotes[remote] = await entryFor(root, remote, version);
          await writeManifest(root, manifest);
        });
        return send(response, 200, { ok: true });
      }
      if (path === '__deploy' && method === 'POST') {
        const { action, remote, version } = await jsonBody(request);
        if (!['deploy', 'rollback'].includes(action) || !Object.hasOwn(variants, remote) || typeof version !== 'string') {
          return send(response, 400, { error: 'Invalid deployment request' });
        }
        const result = await serialized(() => changeDeployment(root, { action, remote, version }));
        return send(response, result.ok ? 200 : 409, result);
      }
      if (path === 'api/session' && ['GET', 'POST'].includes(method)) {
        const state = session(request, response);
        if (method === 'POST') {
          const { user } = await jsonBody(request);
          if (![null, 'u1', 'u2'].includes(user)) return send(response, 400, { error: 'Unknown demo user' });
          state.user = user;
        }
        return send(response, 200, { user: state.user });
      }
      if (path === 'api/cart/v1' && ['GET', 'POST'].includes(method)) {
        const { user } = session(request, response);
        if (method === 'POST') {
          if (!user) return send(response, 401, { error: 'Đăng nhập trước khi thêm sản phẩm' });
          const { productId } = await jsonBody(request);
          if (!inventory.some(item => item.id === productId)) return send(response, 400, { error: 'Unknown product' });
          const quantities = carts.get(user) ?? {};
          quantities[productId] = (quantities[productId] ?? 0) + 1;
          carts.set(user, quantities);
        }
        return send(response, 200, cartSnapshot(user));
      }
      if (method !== 'GET') return send(response, 404, { error: 'Not found' });
      const fault = faults.get(path);
      if (fault?.delayMs) await sleep(fault.delayMs);
      if (fault?.status === 404) return send(response, 404, { error: 'Injected 404' });
      return await sendAsset(labPrefix + (['', 'products', 'cart'].includes(path) ? 'index.html' : path));
    } catch (error) {
      return send(response, 400, { error: error.message });
    }
  };
}
