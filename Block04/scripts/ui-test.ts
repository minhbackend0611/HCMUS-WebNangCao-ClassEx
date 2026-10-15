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
  const topic = async (name: string) => {
    await page.locator('[data-section="' + name + '"]').click();
    await page.locator('[data-section="' + name + '"][aria-pressed="true"]').waitFor();
  };
  const mode = async (name: string) => {
    const previous = await page
      .locator('[data-section][aria-pressed="true"]')
      .getAttribute('data-section');
    const destination = (
      {
        baseline: 'baseline',
        hmac: 'signature',
        jwt: 'jwt',
        refresh: 'refresh',
        asymmetric: 'rotation',
      } as Record<string, string>
    )[name];
    await topic(destination);
    if ((await state()).mode !== name) await page.locator('#section-mode').click();
    await page.waitForFunction(
      (name) =>
        document.querySelector<HTMLElement>('#demo-panel')?.dataset.mode === name &&
        !document.querySelector<HTMLFieldSetElement>('#user-actions')?.disabled,
      name,
    );
    assert.equal((await state()).mode, name);
    if (previous) await topic(previous);
  };
  const capture = async (name: string) => {
    await page.screenshot({ path: resolve(dir, name + '.png'), fullPage: true });
  };
  assert.equal(await page.locator('#checks-panel').isVisible(), false);
  assert.equal(await page.locator('[data-section="refresh"]').getAttribute('aria-pressed'), 'true');
  const initial = await state();
  for (const section of ['baseline', 'signature', 'jwt', 'refresh', 'rotation'])
    await topic(section);
  const afterNavigation = await state();
  assert.equal(afterNavigation.generation, initial.generation);
  assert.equal(afterNavigation.mode, initial.mode);
  assert.equal(afterNavigation.snapshot.stock, 10);
  checks.push('five topics change only the view; initial topic follows service mode');
  await topic('baseline');
  assert.equal(await page.locator('#section-mode').isVisible(), true);
  assert.equal(await page.locator('#submit-order').isDisabled(), true);
  await mode('baseline');
  let call = await clickAndWait('[data-quantity="2"]');
  assert.equal(call.status, 201);
  assert.equal(call.after.stock, 8);
  assert.equal(call.after.orders, 1);
  call = await clickAndWait('[data-quantity="20"]');
  assert.equal(call.status, 409);
  assert.equal(call.after.stock, 8);
  call = await clickAndWait('#baseline-direct');
  assert.equal(call.status, 200);
  assert.equal(call.after.stock, 6);
  assert.equal(call.after.orders, 1);
  assert.equal(call.after.reservations, 2);
  assert.match(await page.locator('#flow-evidence').innerText(), /bỏ qua Order/);
  const baselineId = call.id;
  await topic('signature');
  assert.equal(await page.locator('#call-history option').count(), 1);
  await topic('baseline');
  assert.equal(await page.locator('#call-history').inputValue(), baselineId);
  checks.push(
    'baseline success, insufficient stock and direct bypass show actual deltas; topic history stays separate',
  );
  await capture('baseline-desktop');
  await topic('signature');
  await page.locator('#section-mode').click();
  await page.waitForFunction(
    () =>
      document.querySelector('#service-credential')?.textContent === 'HMAC-SHA256' &&
      !document.querySelector<HTMLFieldSetElement>('#user-actions')?.disabled,
  );
  assert.equal((await state()).mode, 'hmac');
  call = await clickAndWait('#signature-actions [data-live="signed"]');
  assert.equal(call.status, 200);
  assert.equal(call.after.stock, 8);
  assert.equal(await page.locator('#canonical').isVisible(), true);
  call = await clickAndWait('#signature-actions [data-live="unsigned"]');
  assert.equal(call.status, 401);
  assert.equal(call.after.stock, 8);
  assert.match(await page.locator('#verification-steps').innerText(), /Chưa thực hiện/);
  call = await clickAndWait('[data-live="tamper"]');
  assert.equal(call.status, 401);
  assert.equal(call.signing.bodySigned.quantity, 2);
  assert.equal(call.request.quantity, 3);
  assert.equal(call.after.stock, 8);
  assert.equal(await page.locator('#signing-proof.mismatch').isVisible(), true);
  await capture('signature-tamper-desktop');
  call = await clickAndWait('[data-live="stale"]');
  assert.equal(call.status, 401);
  const staleSteps = await page.locator('#verification-steps').innerText();
  assert.match(staleSteps, /Timestamp trong ±60 giây/);
  assert.match(staleSteps, /Chưa thực hiện/);
  call = await clickAndWait('[data-live="wrong-key"]');
  assert.equal(call.status, 401);
  call = await clickAndWait('[data-live="replay"]');
  assert.equal(call.status, 401);
  let live = await state();
  const replay = live.calls.slice(-2);
  assert.deepEqual(
    replay.map((c: any) => c.status),
    [200, 401],
  );
  assert.equal(replay[0].actionGroup, replay[1].actionGroup);
  assert.equal(replay[1].after.reservations, replay[0].before.reservations + 1);
  assert.equal(await page.locator('#group-calls button').count(), 2);
  await page.locator('#group-calls button').first().click();
  assert.equal(await page.locator('#call-history').inputValue(), replay[0].id);
  await page.locator('#signature-actions .advanced summary').click();
  for (const action of ['wrong-method', 'wrong-path', 'unknown-kid']) {
    call = await clickAndWait('[data-live="' + action + '"]');
    assert.equal(call.status, 401);
    const canonical = call.signing.canonicalSigned.split('\n');
    assert.equal(canonical[3], action === 'wrong-method' ? 'PUT' : 'POST');
    assert.equal(canonical[4], action === 'wrong-path' ? '/other' : '/inventory/reservations');
    if (action === 'unknown-kid') assert.equal(canonical[2], 'hmac-1');
    assert.equal(await page.locator('#canonical').textContent(), call.signing.canonicalSigned);
  }
  checks.push(
    'six main signature cases, grouped replay and canonical accurately reflect tamper/method/path/kid',
  );
  await topic('jwt');
  await mode('refresh');
  call = await clickAndWait('[data-quantity="20"]');
  assert.equal(call.status, 401);
  assert.equal(call.request.quantity, 20);
  call = await clickAndWait('[data-action="login-wrong"]');
  const wrong = call.response;
  assert.equal(call.status, 401);
  call = await clickAndWait('[data-action="login-unknown"]');
  assert.equal(call.status, 401);
  assert.deepEqual(call.response, wrong);
  call = await clickAndWait('[data-action="login-correct"]');
  assert.equal(call.status, 200);
  assert.equal(await page.locator('#jwt-info').isVisible(), true);
  assert.match(await page.locator('#jwt-info').innerText(), /block04-order/);
  assert.match(await page.locator('#jwt-info').innerText(), /Cấp lúc/);
  assert.equal(await page.locator('#jwt-claims dt').count(), 6);
  for (const claim of ['sub', 'iss', 'aud', 'iat', 'exp', 'jti'])
    assert.match(await page.locator('#jwt-claims').innerText(), new RegExp(claim));
  assert.match(await page.locator('#jwt-claims dd').last().innerText(), /^[a-f0-9-]{36}$/);
  for (const header of ['alg', 'kid', 'typ'])
    assert.match(await page.locator('#jwt-header').innerText(), new RegExp(header));
  assert.ok(
    (await context.cookies()).find(
      (c) => c.name === 'refresh_token' && c.httpOnly && c.sameSite === 'Strict',
    ),
  );
  call = await clickAndWait('[data-action="jwt-valid"]');
  assert.equal(call.status, 201);
  assert.equal(call.after.stock, 8);
  assert.match(await page.locator('#verification-steps').innerText(), /jose/);
  for (const action of ['jwt-missing', 'jwt-bad', 'jwt-none']) {
    call = await clickAndWait('[data-action="' + action + '"]');
    assert.equal(call.status, 401);
    assert.equal(call.after.stock, 8);
    assert.ok(
      !(await state()).events.some(
        (e: any) => e.requestId === call.id && e.service === 'inventory',
      ),
    );
  }
  checks.push(
    'JWT claims always visible, decode distinct from verification, rejected tokens never reach Inventory',
  );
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
  checks.push('manual real-time TTL5 expiry sends old JWT without refresh');
  await capture('jwt-expired-desktop');
  await page.locator('#ttl').selectOption('120');
  await clickAndWait('#apply-ttl');
  await clickAndWait('[data-action="login-correct"]');
  const jwtHistory = await page.locator('#call-history').inputValue();
  const gen = (await state()).generation;
  await topic('refresh');
  assert.equal((await state()).generation, gen);
  await topic('jwt');
  assert.equal(await page.locator('#call-history').inputValue(), jwtHistory);
  await topic('refresh');
  await clickAndWait('[data-action="login-correct"]');
  call = await clickAndWait('#refresh');
  assert.equal(call.status, 200);
  assert.match(await page.locator('#context-evidence').innerText(), /Đã thay thế/);
  call = await clickAndWait('[data-action="refresh-reuse"]');
  assert.equal(call.status, 401);
  assert.ok(call.after.refreshTokens.slice(0, 2).every((t: any) => t.status === 'revoked'));
  assert.match(await page.locator('#context-evidence').innerText(), /family bị thu hồi/);
  call = await clickAndWait('#refresh');
  assert.equal(call.status, 401);
  checks.push('refresh A→B, reuse revokes family and B is actually rejected');
  await clickAndWait('[data-action="login-correct"]');
  call = await clickAndWait('#logout');
  assert.equal(call.status, 204);
  call = await clickAndWait('[data-live="refresh-after-logout"]');
  assert.equal(call.status, 401);
  assert.ok(
    (await state()).events.some(
      (e: any) => e.requestId === call.id && e.reason === 'refresh_reuse',
    ),
  );
  call = await clickAndWait('[data-action="old-access"]');
  assert.equal(call.status, 201);
  checks.push('saved pre-logout refresh is rejected while still-valid offline access works');
  await capture('refresh-logout-desktop');
  // Auto refresh: real failing order, refresh and retry share one action group.
  await topic('jwt');
  await page.locator('#ttl').selectOption('5');
  await clickAndWait('#apply-ttl');
  await topic('refresh');
  await clickAndWait('[data-action="login-correct"]');
  await page.locator('#refresh-actions details summary').click();
  await page.locator('#auto-refresh').check();
  await page.locator('#countdown').filter({ hasText: '0s' }).waitFor({ timeout: 10000 });
  call = await clickAndWait('[data-quantity="2"]');
  assert.equal(call.status, 201);
  live = await state();
  const automatic = live.calls.filter((c: any) => c.actionGroup === call.actionGroup);
  assert.deepEqual(
    automatic.map((c: any) => c.status),
    [401, 200, 201],
  );
  assert.equal(await page.locator('#group-calls button').count(), 3);
  checks.push('auto refresh is opt-in and exposes all three actual requests');
  const beforeIsolation = (await state()).snapshot;
  await page.locator('#tab-checks').click();
  await page.locator('#scenario').selectOption('inventory-replay');
  await page.locator('#run-scenario').click();
  await page.locator('#scenario-summary').filter({ hasText: 'PASS' }).waitFor({ timeout: 20000 });
  await page.getByText('Snapshot và kết quả assertions', { exact: true }).click();
  assert.equal(await page.locator('#scenario-rows tr').count(), 2);
  assert.equal(await page.locator('#scenario-detail .snapshot-call').count(), 2);
  assert.match(await page.locator('#scenario-detail').innerText(), /Assertions thực sự đã chạy/);
  assert.equal(await page.locator('#scenario-rows tr').first().locator('td').count(), 7);
  assert.equal((await state()).snapshot.stock, beforeIsolation.stock);
  checks.push('grouped isolated cases and human snapshots leave main SQLite unchanged');
  await page.locator('#tab-demo').click();
  await topic('rotation');
  await mode('asymmetric');
  assert.match(await page.locator('.rotation-explainer').innerText(), /Order API là bên gọi/);
  assert.match(await page.locator('#key-pairs').innerText(), /Private K2/);
  assert.match(await page.locator('#key-pairs').innerText(), /Public K2/);
  assert.equal(await page.locator('[data-live="key-sign"]').isDisabled(), true);
  assert.equal(await page.locator('[data-live="key-remove"]').isDisabled(), true);
  call = await clickAndWait('[data-live="key2"]');
  assert.equal(call.status, 401);
  assert.equal(call.signing.kid, 's2s-k2');
  assert.equal(call.after.signingKid, 's2s-k1');
  assert.equal(call.after.stock, 10);
  assert.ok(
    (await state()).events.some((e: any) => e.requestId === call.id && e.result === 'unknown_kid'),
  );
  await capture('rotation-k2-before-trust');
  await clickAndWait('[data-action="login-correct"]');
  await clickAndWait('[data-quantity="2"]');
  await clickAndWait('[data-live="key-add"]');
  assert.match(await page.locator('#live-status').innerText(), /IPC/);
  call = await clickAndWait('[data-live="key2"]');
  assert.equal(call.status, 200);
  assert.equal(call.response.reserved, true);
  assert.equal(call.after.stock, call.before.stock - 1);
  assert.equal(call.after.orders, call.before.orders);
  assert.equal(call.after.signingKid, 's2s-k1');
  await clickAndWait('[data-quantity="2"]');
  await clickAndWait('[data-live="key-sign"]');
  call = await clickAndWait('[data-live="key2"]');
  assert.equal(call.status, 200);
  assert.equal(call.after.signingKid, 's2s-k2');
  await page.locator('#quantity').fill('1');
  call = await clickAndWait('#submit-order');
  assert.equal(call.status, 201);
  await clickAndWait('[data-live="key-remove"]');
  call = await clickAndWait('[data-live="old-key"]');
  assert.equal(call.status, 401);
  call = await clickAndWait('[data-live="key2"]');
  assert.equal(call.status, 200);
  assert.equal(call.response.reserved, true);
  call = await clickAndWait('[data-quantity="2"]');
  assert.equal(call.status, 201);
  live = await state();
  assert.deepEqual(live.snapshot.trustedKids, ['s2s-k2']);
  assert.equal(live.snapshot.signingKid, 's2s-k2');
  assert.equal(live.snapshot.credentialStorage.hasPrivateKeyEnv, false);
  checks.push(
    'K1/K2 private/public roles visible; K2 probe rejects before trust, passes after trust and retirement, without switching signer',
  );
  checks.push('key rotation prerequisites, IPC ACK, successful traffic and fresh K1 rejection');
  await capture('rotation-desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  for (const section of ['baseline', 'signature', 'jwt', 'refresh', 'rotation']) {
    await topic(section);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await capture('mobile');
  checks.push('all five topics render at mobile width without viewport overflow');
  await page.locator('#reset-database').click();
  await page.locator('#reset-result').waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector('#stock')?.textContent === '10' &&
      document.querySelector('#orders')?.textContent === '0' &&
      !document.querySelector<HTMLFieldSetElement>('#user-actions')?.disabled,
  );
  live = await state();
  assert.equal(live.mode, 'asymmetric');
  assert.equal(
    await page.locator('[data-section="rotation"]').getAttribute('aria-pressed'),
    'true',
  );
  assert.equal(live.snapshot.orders, 0);
  assert.equal(live.snapshot.reservations, 0);
  assert.equal(live.snapshot.nonces, 0);
  assert.equal(live.snapshot.refreshTokens.length, 0);
  assert.equal(live.snapshot.signingKid, 's2s-k1');
  assert.equal(live.calls.length, 0);
  assert.equal(await page.locator('#wire-json').count(), 0);
  assert.ok(!(await context.cookies()).some((c) => c.name === 'refresh_token'));
  call = await clickAndWait('[data-quantity="2"]');
  assert.equal(call.status, 401);
  await clickAndWait('[data-action="login-correct"]');
  call = await clickAndWait('[data-quantity="2"]');
  assert.equal(call.status, 201);
  assert.equal(call.after.stock, 8);
  checks.push(
    'reset preserves selected topic and mode, clears all run state and supports a fresh demo',
  );
  for (const selector of [
    '#mode',
    '#apply-mode',
    '#database-panel',
    '#toggle-database',
    '#technical-details',
    '#wire-json',
    '#events',
    '#scenario-json',
    '#scenario-raw-events',
  ])
    assert.equal(await page.locator(selector).count(), 0);
  assert.equal(await page.locator('#reset-database').isVisible(), true);
  checks.push(
    'only contextual mode switching; database/debug JSON/original request-response controls removed',
  );
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  const serialized = JSON.stringify(await state());
  assert.ok(!/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{16,}/.test(serialized));
  assert.ok(!serialized.includes('Block04-demo-123!'));
  assert.ok(!serialized.includes('BEGIN PRIVATE KEY'));
  checks.push('no raw credentials in evidence or persistent browser storage');
  await page.setViewportSize({ width: 1500, height: 1000 });
  await capture('demo-desktop');
  assert.deepEqual(errors, []);
  await topic('rotation');
  assert.equal(await page.locator('#jwt-claims').isVisible(), true);
  checks.push('all six JWT claims and complete header shown as fields, including in key rotation');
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
