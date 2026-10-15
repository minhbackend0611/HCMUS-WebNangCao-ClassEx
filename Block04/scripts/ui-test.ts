import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { startLab } from './lab.js';
import { root } from './runtime.js';
process.env.ORDER_PORT = '18081';
process.env.INVENTORY_PORT = '19090';
const executable =
  process.env.PLAYWRIGHT_EXECUTABLE_PATH ??
  [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/chromium',
  ].find(existsSync);
const lab = await startLab(18080),
  dir = resolve(root, 'evidence/ui-' + new Date().toISOString().replaceAll(':', '-'));
await mkdir(dir, { recursive: true });
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const checks: string[] = [],
  errors: string[] = [];
const observedActions: any[] = [];
const capturedIds = new Set<string>();
try {
  browser = await chromium.launch({
    headless: true,
    ...(executable ? { executablePath: executable } : {}),
  });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } }),
    page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(lab.url);
  await page.locator('#connection').filter({ hasText: 'SERVICES ĐANG CHẠY' }).waitFor();
  const state = async () =>
    page.evaluate(async () => {
      const r = await fetch('/lab/state');
      return r.json();
    });
  const clickAndWait = async (selector: string) => {
    const old = (await state()).calls.at(-1)?.id;
    await page.locator(selector).click();
    await page.waitForFunction((oldId) => {
      const select = document.querySelector<HTMLSelectElement>('#call-history');
      return !!select?.value && select.value !== oldId;
    }, old);
    await page.waitForFunction(
      () => !document.querySelector<HTMLFieldSetElement>('#user-actions')?.disabled,
    );
    const observed = await state();
    for (const observedCall of observed.calls)
      if (!capturedIds.has(observedCall.id)) {
        capturedIds.add(observedCall.id);
        observedActions.push({
          mode: observed.mode,
          call: observedCall,
          events: observed.events.filter((e: any) => e.requestId === observedCall.id),
        });
      }
    return observed.calls.at(-1);
  };
  assert.equal(await page.locator('#checks-panel').isVisible(), false);
  checks.push('separate interactive/current DB and isolated tabs');
  let call = await clickAndWait('[data-quantity="20"]');
  assert.equal(call.status, 401);
  assert.equal(call.request.quantity, 20);
  assert.equal((await state()).snapshot.stock, 10);
  checks.push('one-click excess input sends actual request; missing JWT401');
  call = await clickAndWait('[data-action="login-wrong"]');
  assert.equal(call.status, 401);
  const wrong = call.response;
  call = await clickAndWait('[data-action="login-unknown"]');
  assert.equal(call.status, 401);
  assert.deepEqual(call.response, wrong);
  checks.push('wrong password and absent user share public401');
  call = await clickAndWait('[data-action="login-correct"]');
  assert.equal(call.status, 200);
  await page.locator('#session-state').filter({ hasText: 'Đã đăng nhập' }).waitFor();
  assert.ok(
    (await context.cookies()).find(
      (c) => c.name === 'refresh_token' && c.httpOnly && c.sameSite === 'Strict',
    ),
  );
  checks.push('login, bcrypt evidence and HttpOnly refresh cookie');
  call = await clickAndWait('[data-quantity="2"]');
  assert.equal(call.status, 201);
  assert.equal(call.request.quantity, 2);
  assert.equal(call.after.stock, call.before.stock - 2);
  assert.equal(call.after.orders, call.before.orders + 1);
  let live = await state();
  let eventRows = live.events.filter((e: any) => e.requestId === call.id);
  assert.ok(
    eventRows.some(
      (e: any) => e.event === 'http-in' && e.service === 'inventory' && e.body.quantity === 2,
    ),
  );
  assert.ok(eventRows.some((e: any) => e.event === 'signature-checked' && e.result === 'valid'));
  assert.ok(eventRows.some((e: any) => e.event === 'nonce-checked' && e.result === 'stored'));
  assert.ok(
    eventRows.some(
      (e: any) => e.event === 'jwt-accepted' && e.validation.issuer === 'block04-order',
    ),
  );
  checks.push('real201, actual DB delta and correlated receive/JWT/signature/nonce events');
  call = await clickAndWait('[data-quantity="20"]');
  assert.equal(call.status, 409);
  assert.equal(call.after.stock, call.before.stock);
  call = await clickAndWait('[data-quantity="0"]');
  assert.equal(call.status, 400);
  assert.equal(call.after.reservations, call.before.reservations);
  checks.push('excess20 and invalid0 auto-send without changing stock');
  for (const action of ['jwt-missing', 'jwt-bad', 'jwt-none']) {
    call = await clickAndWait('[data-action="' + action + '"]');
    assert.equal(call.status, 401);
    if (action === 'jwt-none') assert.equal(call.jwtObserved.algorithm, 'none');
    assert.equal(call.after.orders, call.before.orders);
  }
  checks.push('real JWT missing/bad/none rejection buttons');
  await page.locator('#ttl').selectOption('5');
  await clickAndWait('#apply-ttl');
  await clickAndWait('[data-action="login-correct"]');
  await page.locator('#countdown').filter({ hasText: '0s' }).waitFor({ timeout: 10000 });
  call = await clickAndWait('[data-action="jwt-expired"]');
  assert.equal(call.status, 401);
  assert.ok(
    (await state()).events.some(
      (e: any) => e.requestId === call.id && e.reason === 'ERR_JWT_EXPIRED',
    ),
  );
  checks.push('real configured TTL5 expiration and server log');
  await page.locator('#ttl').selectOption('120');
  await clickAndWait('#apply-ttl');
  await clickAndWait('[data-action="login-correct"]');
  call = await clickAndWait('#refresh');
  assert.equal(call.status, 200);
  assert.ok(call.after.refreshTokens.some((t: any) => t.status === 'revoked' && t.replacedBy));
  call = await clickAndWait('[data-action="refresh-reuse"]');
  assert.equal(call.status, 401);
  assert.ok(call.after.refreshTokens.slice(0, 2).every((t: any) => t.status === 'revoked'));
  checks.push('refresh rotation and reuse revoke actual family rows');
  await clickAndWait('[data-action="login-correct"]');
  call = await clickAndWait('#logout');
  assert.equal(call.status, 204);
  call = await clickAndWait('[data-action="old-access"]');
  assert.equal(call.status, 201);
  checks.push('logout family revoked but old offline JWT still accepted');
  const advanced = page.locator('.advanced');
  await advanced.locator('summary').click();
  call = await clickAndWait('[data-live="unsigned"]');
  assert.equal(call.status, 401);
  call = await clickAndWait('[data-live="tamper"]');
  assert.equal(call.status, 401);
  assert.equal(call.signing.bodySigned.quantity, 2);
  assert.equal(call.request.quantity, 3);
  assert.equal(call.after.stock, call.before.stock);
  await page.locator('#signing-proof').waitFor();
  checks.push('live direct Inventory rejection and visible body2→3 tamper proof');
  call = await clickAndWait('[data-live="replay"]');
  assert.equal(call.status, 401);
  live = await state();
  const replay = live.calls.slice(-2);
  assert.deepEqual(
    replay.map((c: any) => c.status),
    [200, 401],
  );
  assert.equal(replay[1].after.reservations, replay[0].before.reservations + 1);
  assert.equal(replay[1].after.orders, replay[0].before.orders);
  checks.push('direct replay affects current inventory exactly once, no order');
  await page.screenshot({ path: resolve(dir, 'desktop.png'), fullPage: true });
  await page.locator('.evidence-panel').screenshot({ path: resolve(dir, 'evidence-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: resolve(dir, 'mobile.png'), fullPage: true });
  checks.push('desktop/mobile evidence rendering no viewport overflow');
  const beforeIsolation = (await state()).snapshot;
  await page.locator('#tab-checks').click();
  await page.locator('#scenario').selectOption('inventory-replay');
  await page.locator('#run-scenario').click();
  await page.locator('#scenario-summary').filter({ hasText: 'PASS' }).waitFor({ timeout: 20000 });
  await page.getByText('Snapshot và kết quả assertions', { exact: true }).click();
  assert.equal(await page.locator('#scenario-rows tr').count(), 2);
  assert.equal(await page.locator('#scenario-detail .snapshot-call').count(), 2);
  assert.equal((await state()).snapshot.stock, beforeIsolation.stock);
  await page.locator('#tab-demo').click();
  checks.push('isolated tab retains human snapshots and does not mutate main DB');
  await page.locator('#mode').selectOption('asymmetric');
  await page.locator('#apply-mode').click();
  await page
    .locator('#service-credential')
    .filter({ hasText: 'Ed25519' })
    .waitFor({ timeout: 15000 });
  await page.waitForFunction(
    () => !document.querySelector<HTMLFieldSetElement>('#user-actions')?.disabled,
  );
  await clickAndWait('[data-action="login-correct"]');
  await clickAndWait('[data-live="key-add"]');
  await clickAndWait('[data-quantity="2"]');
  await clickAndWait('[data-live="key-sign"]');
  await clickAndWait('[data-quantity="2"]');
  await clickAndWait('[data-live="key-remove"]');
  call = await clickAndWait('[data-live="old-key"]');
  assert.equal(call.status, 401);
  call = await clickAndWait('[data-quantity="2"]');
  assert.equal(call.status, 201);
  live = await state();
  assert.deepEqual(live.snapshot.trustedKids, ['s2s-k2']);
  assert.equal(live.snapshot.signingKid, 's2s-k2');
  assert.equal(live.snapshot.credentialStorage.hasPrivateKeyEnv, false);
  checks.push('live key rotation keeps Order working and rejects removed K1; verifier public-only');
  const previousRun = live.databaseLabel,
    previousGeneration = live.generation;
  assert.ok(live.snapshot.orders > 0);
  await page.locator('#reset-database').click();
  await page.locator('#reset-result').waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('#stock')?.textContent === '10' &&
      document.querySelector('#orders')?.textContent === '0',
  );
  live = await state();
  assert.equal(live.mode, 'asymmetric');
  assert.ok(live.generation > previousGeneration);
  assert.notEqual(live.databaseLabel, previousRun);
  assert.equal(live.snapshot.stock, 10);
  assert.equal(live.snapshot.orders, 0);
  assert.equal(live.snapshot.reservations, 0);
  assert.equal(live.snapshot.nonces, 0);
  assert.equal(live.snapshot.refreshTokens.length, 0);
  assert.equal(live.snapshot.users.length, 1);
  assert.equal(live.calls.length, 0);
  assert.equal(await page.locator('#session-state').innerText(), 'Chưa đăng nhập');
  assert.equal(await page.locator('#wire-json').textContent(), 'Chưa có dữ liệu.');
  assert.ok(!(await context.cookies()).some((c) => c.name === 'refresh_token'));
  await page.getByText('Đối chiếu database trước / sau reset', { exact: true }).click();
  assert.match(await page.locator('#reset-details').innerText(), /Database cũ/);
  call = await clickAndWait('[data-quantity="2"]');
  assert.equal(call.status, 401);
  await clickAndWait('[data-action="login-correct"]');
  call = await clickAndWait('[data-quantity="2"]');
  assert.equal(call.status, 201);
  assert.equal(call.after.stock, 8);
  checks.push(
    'reset current DB retains mode, clears data/session/history, reseeds fixture and supports new manual demo',
  );
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  const serialized = JSON.stringify(await state());
  assert.ok(!/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{16,}/.test(serialized));
  assert.ok(!serialized.includes('Block04-demo-123!'));
  assert.ok(!serialized.includes('BEGIN PRIVATE KEY'));
  checks.push('no full tokens/password/private key in observable state or web storage');
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.locator('.database-panel').screenshot({ path: resolve(dir, 'database.png') });
  assert.deepEqual(errors, []);
  checks.push('no browser page errors');
  await writeFile(resolve(dir, 'observed-actions.json'), JSON.stringify(observedActions, null, 2));
  await writeFile(
    resolve(dir, 'checks.json'),
    JSON.stringify({ passed: true, checks, errors }, null, 2),
  );
  console.log('UI PASS: ' + checks.length + ' checks → ' + dir);
} catch (e) {
  await writeFile(
    resolve(dir, 'checks.json'),
    JSON.stringify({ passed: false, checks, errors, failure: (e as Error).message }, null, 2),
  );
  throw e;
} finally {
  await browser?.close();
  await lab.stop();
}
