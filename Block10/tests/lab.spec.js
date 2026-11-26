import { test, expect } from '@playwright/test';
import { execFile } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { checkLabArtifact } from '../scripts/lab-artifacts.mjs';
import { variants } from '../src/lab/spec.js';

const run = promisify(execFile);
const lab = (baseURL, path = '') => new URL('lab/' + path, baseURL).href;
const catalogPath = 'products?category=tea&page=2';
const loaded = (page, version) => expect(page.getByTestId('version')).toHaveText(version);
const route = (page, name) => page.getByRole('link', { name, exact: true }).click();
const badge = (page, n) => expect(page.getByTestId('cart-badge')).toHaveText(`Giỏ: ${n}`);
const login = async (page, user) => {
  await page.getByRole('button', { name: `Đăng nhập ${user}` }).click();
  await expect(page.locator('#user')).toHaveText(user);
};

async function get(request, baseURL, path) {
  const response = await request.get(lab(baseURL, path));
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function command(request, baseURL, name, data = {}, status = 200) {
  const response = await request.post(lab(baseURL, name), { data });
  expect(response.status()).toBe(status);
  return response.json();
}

const logs = (request, baseURL) => get(request, baseURL, '__log');
const manifest = (request, baseURL) => get(request, baseURL, 'config/remotes.json');
const entries = (log, path) => log.requests.filter(request => request.path === path);
async function deploymentRecords(request, baseURL) {
  const response = await request.get(lab(baseURL, 'deploy-log.jsonl'));
  expect(response.ok()).toBeTruthy();
  return (await response.text()).trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}
const entry = (remote, version) => `remotes/${remote}/${version}/entry.js`;
const fallback = (page, code) => expect(page.locator('#slot [role="alert"]')).toHaveAttribute('data-code', code);
const output = testInfo => join(process.env.SHOPLITE_SLIDE_EVIDENCE_DIR || 'evidence/slide', testInfo.title.split(' ')[0]);

async function save(testInfo, name, data) {
  await mkdir(output(testInfo), { recursive: true });
  await writeFile(join(output(testInfo), name + '.json'), JSON.stringify(data, null, 2) + '\n');
}

const consoleByPage = new WeakMap();
function watchConsole(page) {
  const messages = [];
  page.on('console', message => {
    if (['error', 'warning'].includes(message.type())) messages.push(message.text());
  });
  page.on('pageerror', error => messages.push(error.message));
  consoleByPage.set(page, messages);
  return messages;
}

test.describe('Rubric slide 25–29', () => {
  test.skip(Boolean(process.env.SHOPLITE_PUBLIC_URL), 'The rubric server runs on loopback only');

  test.beforeEach(async ({ request, baseURL, page }) => {
    watchConsole(page);
    await command(request, baseURL, '__reset');
  });

  test.afterEach(async ({ request, baseURL, page }, testInfo) => {
    await save(testInfo, 'result', { title: testInfo.title, status: testInfo.status,
      console: consoleByPage.get(page), ...await logs(request, baseURL) });
    await page.screenshot({ path: join(output(testInfo), 'final.png') });
  });

  test('H0 session, query, cart and browser back', async ({ page, request, baseURL }) => {
    await page.goto(lab(baseURL, catalogPath));
    await login(page, 'u1');
    await loaded(page, 'catalog 1.4.0');
    await page.getByRole('button', { name: 'Thêm T-01' }).click();
    await badge(page, 1);
    await route(page, 'Giỏ hàng');
    await loaded(page, 'cart 1.3.0');
    await expect(page.locator('#slot')).toContainText('T-01 · Trà ô long × 1');
    await page.goBack();
    await expect(page).toHaveURL(lab(baseURL, catalogPath));
    await expect(page.getByLabel('Danh mục')).toHaveValue('tea');
    await expect(page.getByLabel('Trang')).toHaveValue('2');
    await badge(page, 1);
    const log = await logs(request, baseURL);
    expect(entries(log, entry('catalog', '1.4.0'))).toHaveLength(1);
    expect(entries(log, entry('cart', '1.3.0'))).toHaveLength(1);
    expect(consoleByPage.get(page)).toEqual([]);
  });

  test('F1 Catalog HTTP 404 and a fresh request on Retry', async ({ page, request, baseURL }, testInfo) => {
    const candidate = { remote: 'catalog', version: '1.4.0' };
    await command(request, baseURL, '__faults', { ...candidate, status: 404 });
    await page.goto(lab(baseURL, catalogPath));
    await fallback(page, 'LOAD_FAILED');
    await badge(page, 0);
    const before = await logs(request, baseURL);
    expect(entries(before, entry('catalog', '1.4.0')).map(record => record.status)).toEqual([404]);
    await expect.poll(async () => (await logs(request, baseURL)).client.filter(item => item.code === 'LOAD_FAILED').length).toBe(1);
    expect((await logs(request, baseURL)).client.find(item => item.code === 'LOAD_FAILED').elapsedMs).toBeLessThan(3500);
    await mkdir(output(testInfo), { recursive: true });
    await page.screenshot({ path: join(output(testInfo), 'load-failed.png') });
    await route(page, 'Giỏ hàng');
    await loaded(page, 'cart 1.3.0');
    await page.goBack();
    await fallback(page, 'LOAD_FAILED');
    await command(request, baseURL, '__faults', candidate);
    await page.getByRole('button', { name: 'Thử lại' }).click();
    await loaded(page, 'catalog 1.4.0');
    const after = await logs(request, baseURL);
    expect(entries(after, 'config/remotes.json')).toHaveLength(2);
    expect(entries(after, entry('catalog', '1.4.0')).at(-1)).toMatchObject({ status: 200, query: expect.stringContaining('attempt=') });
  });

  test('F2 Catalog entry arrives after navigation', async ({ page, request, baseURL }, testInfo) => {
    await command(request, baseURL, '__faults', { remote: 'catalog', version: '1.4.0', delayMs: 10000 });
    const opened = Date.now();
    await page.goto(lab(baseURL, catalogPath), { waitUntil: 'domcontentloaded' });
    await fallback(page, 'TIMEOUT');
    const timedOut = Date.now();
    await new Promise(resolve => setTimeout(resolve, Math.max(0, 4000 - (Date.now() - opened))));
    await route(page, 'Giỏ hàng');
    const navigated = Date.now();
    await loaded(page, 'cart 1.3.0');
    await expect.poll(async () => (await logs(request, baseURL)).client.map(item => item.code), { timeout: 9000 }).toContain('LATE_IGNORED');
    await expect(page.locator('[data-remote="catalog"]')).toHaveCount(0);
    await loaded(page, 'cart 1.3.0');
    const log = await logs(request, baseURL);
    const requestLog = entries(log, entry('catalog', '1.4.0'))[0];
    expect(requestLog.status).toBe(200);
    expect(requestLog.finished - requestLog.started).toBeGreaterThanOrEqual(9900);
    expect(log.client.find(item => item.code === 'TIMEOUT').elapsedMs).toBeLessThan(3500);
    expect(log.client.find(item => item.code === 'LATE_IGNORED').route).toContain('/products');
    await save(testInfo, 'timeline', { opened, timedOut, navigated, request: requestLog });
  });

  test('F3 partial Catalog mount leaves only fallback and Retry', async ({ page, request, baseURL }, testInfo) => {
    await command(request, baseURL, '__manifest', { remote: 'catalog', version: '1.5.0' });
    await page.goto(lab(baseURL, catalogPath));
    await fallback(page, 'MOUNT_ERROR');
    await expect(page.locator('#slot > *')).toHaveCount(2);
    await expect(page.locator('#slot')).not.toContainText('Catalog chưa vẽ xong');
    await save(testInfo, 'fallback-dom', { html: await page.locator('#slot').innerHTML() });
    await route(page, 'Giỏ hàng');
    await loaded(page, 'cart 1.3.0');
    await expect.poll(async () => (await logs(request, baseURL)).client.map(item => item.code)).toContain('MOUNT_ERROR');
  });

  test('F4 G2 rejects major 2 and shell rejects it before import', async ({ page, request, baseURL }, testInfo) => {
    const before = await manifest(request, baseURL);
    const candidate = { remote: 'cart', version: '2.0.0' };
    const result = await command(request, baseURL, '__deploy', { action: 'deploy', ...candidate }, 409);
    expect(result.failures).toEqual(['G2']);
    const after = await manifest(request, baseURL);
    expect(after).toEqual(before);
    await command(request, baseURL, '__manifest', candidate);
    await page.goto(lab(baseURL, 'cart'));
    await fallback(page, 'INCOMPATIBLE');
    await route(page, 'Sản phẩm');
    await loaded(page, 'catalog 1.4.0');
    expect(entries(await logs(request, baseURL), entry('cart', '2.0.0'))).toEqual([]);
    const deployLog = await deploymentRecords(request, baseURL);
    expect(deployLog).toEqual([result]);
    await save(testInfo, 'gate', { before, after, forced: await manifest(request, baseURL), deployLog });
  });

  test('F5 duplicate Design System fails G4, corrected build shares it', async ({ page, request, baseURL }, testInfo) => {
    const bad = { remote: 'cart', version: '1.4.0' };
    const before = await manifest(request, baseURL);
    const rejected = await command(request, baseURL, '__deploy', { action: 'deploy', ...bad }, 409);
    expect(rejected.failures).toEqual(['G4']);
    expect(await manifest(request, baseURL)).toEqual(before);
    const badMeta = await get(request, baseURL, 'remotes/cart/1.4.0/remote-meta.json');
    expect(badMeta.bundledPackages).toContain('@shop/ds');
    await command(request, baseURL, '__manifest', bad);
    await page.goto(lab(baseURL, 'products'));
    await loaded(page, 'catalog 1.4.0');
    await page.getByTestId('cart-badge').click();
    await fallback(page, 'LOAD_FAILED');
    expect(consoleByPage.get(page).some(message => message.includes('NotSupportedError'))).toBeTruthy();
    await route(page, 'Sản phẩm');
    await loaded(page, 'catalog 1.4.0');
    const ds = 'vendor/ds-3.2.0.js';
    const prior = entries(await logs(request, baseURL), ds).length;
    const accepted = await command(request, baseURL, '__deploy', { action: 'deploy', remote: 'cart', version: '1.4.1' });
    await page.reload();
    await loaded(page, 'catalog 1.4.0');
    await route(page, 'Giỏ hàng');
    await loaded(page, 'cart 1.4.1');
    const dsRequests = entries(await logs(request, baseURL), ds).slice(prior);
    expect(dsRequests).toHaveLength(1);
    const deployLog = await deploymentRecords(request, baseURL);
    expect(deployLog).toEqual([rejected, accepted]);
    await save(testInfo, 'gate', { deployLog, badMeta, dsRequests });
  });

  test('F6 compare global CSS and scoped CSS across unmount', async ({ page, request, baseURL }, testInfo) => {
    async function measure() {
      return page.getByTestId('cart-badge').evaluate(button => {
        const style = getComputedStyle(button);
        return { color: style.backgroundColor, size: style.fontSize,
          token: getComputedStyle(document.documentElement).getPropertyValue('--ds-color-primary').trim(),
          remoteStyles: document.querySelectorAll('style[data-remote-style="catalog"]').length };
      });
    }
    const bad = { remote: 'catalog', version: '1.6.0' };
    const rejected = await command(request, baseURL, '__deploy', { action: 'deploy', ...bad }, 409);
    expect(rejected.failures).toEqual(['G6']);
    const samples = {};
    for (const version of ['1.6.0', '1.6.1']) {
      if (version === bad.version) await command(request, baseURL, '__manifest', bad);
      else await command(request, baseURL, '__deploy', { action: 'deploy', remote: 'catalog', version });
      await page.goto(lab(baseURL, 'cart'));
      await loaded(page, 'cart 1.3.0');
      const before = await measure();
      await route(page, 'Sản phẩm');
      await loaded(page, `catalog ${version}`);
      const during = await measure();
      await route(page, 'Giỏ hàng');
      await loaded(page, 'cart 1.3.0');
      const after = await measure();
      expect(during.remoteStyles).toBe(1);
      expect(after).toEqual(before);
      samples[version] = { before, during, after };
    }
    expect(samples['1.6.0'].during.color).not.toEqual(samples['1.6.0'].before.color);
    expect(samples['1.6.0'].during.token).toBe('#c00');
    expect(samples['1.6.1'].during).toEqual({ ...samples['1.6.1'].before, remoteStyles: 1 });
    await save(testInfo, 'computed-style', { rejected, samples });
  });

  test('F7 compare leaked and cleaned listeners, history and users', async ({ page, request, baseURL }, testInfo) => {
    const counts = {};
    for (const [index, version] of ['1.5.0', '1.5.1'].entries()) {
      await command(request, baseURL, '__deploy', { action: 'deploy', remote: 'cart', version });
      await page.goto(lab(baseURL, catalogPath));
      if (!index) await login(page, 'u1');
      await loaded(page, 'catalog 1.4.0');
      for (let i = 0; i < 5; i++) {
        await route(page, 'Giỏ hàng');
        await loaded(page, `cart ${version}`);
        await route(page, 'Sản phẩm');
        await loaded(page, 'catalog 1.4.0');
      }
      await route(page, 'Giỏ hàng');
      await loaded(page, `cart ${version}`);
      await page.getByRole('button', { name: 'Thêm T-01' }).click();
      await badge(page, index + 1);
      counts[version] = await page.evaluate(() => window.__cartDebug.handlerCalls);
    }
    expect(counts['1.5.0']).toBeGreaterThan(1);
    expect(counts['1.5.1']).toBe(1);
    await page.goBack();
    await expect(page).toHaveURL(lab(baseURL, 'products'));
    await loaded(page, 'catalog 1.4.0');
    const back = page.url();
    await page.goForward();
    await expect(page).toHaveURL(lab(baseURL, 'cart'));
    await expect(page.locator('#slot')).toContainText('T-01 · Trà ô long × 2');
    const forward = page.url();
    await page.getByRole('button', { name: 'Đăng xuất' }).click();
    await expect(page.locator('#user')).toHaveText('Khách');
    await expect(page.locator('#slot')).toContainText('Giỏ hàng đang trống.');
    const signedOutDom = await page.locator('#slot').innerHTML();
    await login(page, 'u2');
    await route(page, 'Sản phẩm');
    await page.getByRole('button', { name: 'Thêm T-02' }).click();
    await badge(page, 1);
    await route(page, 'Giỏ hàng');
    await expect(page.locator('#slot')).toContainText('T-02 · Trà xanh × 1');
    await expect(page.locator('#slot')).not.toContainText('Trà ô long');
    await save(testInfo, 'lifecycle', { counts, back, forward, signedOutDom, u2: await page.locator('#slot').innerText() });
  });

  test('F8 independent Catalog deploy and rollback across three tabs', async ({ page, context, request, baseURL }, testInfo) => {
    const commands = [];
    async function release(action, version) {
      const args = ['scripts/lab-release.mjs', action, 'catalog', version];
      const { stdout } = await run(process.execPath, args, {
        env: { ...process.env, SHOPLITE_PORT: new URL(baseURL).port },
      });
      commands.push({ command: ['node', ...args].join(' '), result: JSON.parse(stdout) });
    }
    async function tab(next, expectedCatalog, navigate = true) {
      if (navigate) await next.goto(lab(baseURL, catalogPath));
      await loaded(next, `catalog ${expectedCatalog}`);
      const source = await next.locator('script[type="module"]').getAttribute('src');
      const [, sha256] = /\/shell\/([a-f0-9]{64})\//.exec(source);
      await route(next, 'Giỏ hàng');
      await loaded(next, 'cart 1.3.0');
      await next.goBack();
      await loaded(next, `catalog ${expectedCatalog}`);
      return { sha256, catalog: expectedCatalog, cart: '1.3.0' };
    }
    const before = await manifest(request, baseURL);
    const A = await tab(page, '1.4.0');
    await release('deploy', '1.7.0');
    const deployed = await manifest(request, baseURL);
    const B = await tab(await context.newPage(), '1.7.0');
    await loaded(page, 'catalog 1.4.0');
    await page.reload();
    const reloadedA = await tab(page, '1.7.0', false);
    await release('rollback', '1.4.0');
    const rolledBack = await manifest(request, baseURL);
    const C = await tab(await context.newPage(), '1.4.0');
    await loaded(page, 'catalog 1.7.0');
    await page.reload();
    const reloadedAfterRollback = await tab(page, '1.4.0', false);
    expect(new Set([A.sha256, B.sha256, C.sha256, reloadedA.sha256]).size).toBe(1);
    expect(rolledBack).toEqual(before);
    expect(deployed.remotes.cart).toEqual(before.remotes.cart);
    expect(deployed.remotes.catalog.version).toBe('1.7.0');
    expect(reloadedAfterRollback.sha256).toBe(A.sha256);
    const deployLog = await deploymentRecords(request, baseURL);
    expect(deployLog.map(record => [record.action, record.ok])).toEqual([['deploy', true], ['rollback', true]]);
    await save(testInfo, 'release', { before, deployed, rolledBack, A, B, C, reloadedA, reloadedAfterRollback, commands, deployLog });
  });

  test('Dashboard switches lab versions with gate and fault preview', async ({ page, context, request, baseURL }) => {
    await page.goto(new URL('dashboard.html', baseURL).href);
    const panel = page.getByRole('region', { name: 'Phiên bản lab theo slide' });
    const catalog = panel.getByRole('row', { name: /Catalog/ });
    const cart = panel.getByRole('row', { name: /Cart/ });
    const feedback = panel.getByRole('status');
    const select = row => row.getByRole('combobox');
    const apply = row => row.getByRole('button', { name: 'Áp dụng qua gate' }).click();

    await expect(select(catalog).locator('option')).toHaveText(variants.catalog);
    await expect(select(cart).locator('option')).toHaveText(variants.cart);
    await expect(catalog.locator('[data-lab-active]')).toHaveText('1.4.0');
    await expect(cart.locator('[data-lab-active]')).toHaveText('1.3.0');

    await select(catalog).selectOption('1.7.0');
    await apply(catalog);
    await expect(feedback).toContainText('Đã áp dụng qua gate Catalog 1.7.0');
    await expect(catalog.locator('[data-lab-active]')).toHaveText('1.7.0');

    const opened = context.waitForEvent('page');
    await catalog.getByRole('link', { name: /Mở Catalog/ }).click();
    const labPage = await opened;
    await loaded(labPage, 'catalog 1.7.0');

    await select(cart).selectOption('2.0.0');
    await apply(cart);
    await expect(feedback).toHaveText('Gate từ chối · G2');
    await expect(cart.locator('[data-lab-active]')).toHaveText('1.3.0');
    expect((await manifest(request, baseURL)).remotes.cart.version).toBe('1.3.0');

    await cart.getByRole('button', { name: 'Nạp thử' }).click();
    await expect(feedback).toContainText('Manifest thử nghiệm đã trỏ tới Cart 2.0.0');
    await expect(cart.locator('[data-lab-active]')).toHaveText('2.0.0');
    await labPage.goto(lab(baseURL, 'cart'));
    await fallback(labPage, 'INCOMPATIBLE');
    expect(entries(await logs(request, baseURL), entry('cart', '2.0.0'))).toEqual([]);

    await select(cart).selectOption('1.3.0');
    await apply(cart);
    await expect(cart.locator('[data-lab-active]')).toHaveText('1.3.0');
    await labPage.reload();
    await loaded(labPage, 'cart 1.3.0');

    await command(request, baseURL, '__deploy', { action: 'rollback', remote: 'catalog', version: '1.4.0' });
    await panel.getByRole('button', { name: 'Làm mới phiên bản' }).click();
    await expect(catalog.locator('[data-lab-active]')).toHaveText('1.4.0');
    await expect(feedback).toHaveText('Đã đọc lại manifest lab.');
  });

  test('Loader rejects an invalid module and awaits asynchronous unmount', async ({ page, baseURL }, testInfo) => {
    const catalogEntry = '**/remotes/catalog/1.4.0/entry.js';
    const moduleType = 'text/javascript';
    await page.route(catalogEntry, request => request.fulfill({ contentType: moduleType, body: 'export const contractMajor = 1' }));
    await page.goto(lab(baseURL, 'products'));
    await fallback(page, 'INVALID_MODULE');
    await page.unroute(catalogEntry);
    await page.addInitScript(() => { window.__loaderOrder = []; });
    const fixture = (remote, version) => `
      export const version = '${version}', contractMajor = 1;
      export function mount(el) {
        window.__loaderOrder.push('mount:${remote}');
        el.textContent = '${remote} ready';
        return { async unmount() {
          window.__loaderOrder.push('start unmount:${remote}');
          await new Promise(resolve => setTimeout(resolve, 100));
          window.__loaderOrder.push('finish unmount:${remote}');
        } };
      }`;
    await page.route(catalogEntry, request => request.fulfill({ contentType: moduleType, body: fixture('catalog', '1.4.0') }));
    await page.route('**/remotes/cart/1.3.0/entry.js', request => request.fulfill({ contentType: moduleType, body: fixture('cart', '1.3.0') }));
    await page.reload();
    await expect(page.locator('#slot')).toContainText('catalog ready');
    await route(page, 'Giỏ hàng');
    await expect(page.locator('#slot')).toContainText('cart ready');
    const order = await page.evaluate(() => window.__loaderOrder);
    expect(order).toEqual(['mount:catalog', 'start unmount:catalog', 'finish unmount:catalog', 'mount:cart']);
    await save(testInfo, 'order', { order });
  });

  test('Gate checks hashes, dependency range and route ownership', async ({}, testInfo) => {
    const source = join(process.env.SHOPLITE_DIST_DIR || 'dist', 'Block10', 'lab');
    const staged = testInfo.outputPath('candidate');
    const path = 'remotes/catalog/1.4.0';
    await mkdir(join(staged, path), { recursive: true });
    await cp(join(source, path), join(staged, path), { recursive: true });
    const shellPath = join(staged, 'shell-meta.json');
    const remotePath = join(staged, path, 'remote-meta.json');
    const shell = JSON.parse(await readFile(join(source, 'shell-meta.json'), 'utf8'));
    const remote = JSON.parse(await readFile(remotePath, 'utf8'));
    const check = () => checkLabArtifact(staged, 'catalog', '1.4.0');
    const checks = {};
    await writeFile(shellPath, JSON.stringify(shell));
    checks.healthy = await check();
    await writeFile(shellPath, JSON.stringify({ ...shell, shared: { ...shell.shared, '@shop/ds': '3.1.0' } }));
    checks.dependency = await check();
    await writeFile(shellPath, JSON.stringify(shell));
    await writeFile(remotePath, JSON.stringify({ ...remote, route: '/wishlist' }));
    checks.route = await check();
    await writeFile(remotePath, JSON.stringify(remote));
    await writeFile(join(staged, path, 'entry.js'), '// Changed artifact');
    checks.hash = await check();
    expect(checks).toEqual({ healthy: [], dependency: ['G3'], route: ['G5'], hash: ['G1'] });
    await save(testInfo, 'checks', checks);
  });
});
