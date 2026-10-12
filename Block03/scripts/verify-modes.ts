import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { startDemoServer } from './demo-server.js';

const demo = await startDemoServer({
  port: 38080,
  orderPort: 38081,
  inventoryPort: 39090,
  selection: { order: 'rest', inventory: 'rest' },
});
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PLAYWRIGHT_EXECUTABLE_PATH ??
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
const page = await browser.newPage();
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
try {
  await page.goto(demo.url);
  for (const [order, inventory] of [
    ['rest', 'rest'],
    ['v1', 'v2'],
    ['v2', 'v1'],
    ['v1', 'v1'],
    ['v2', 'v2'],
  ]) {
    await page.locator('#mode-controls').waitFor();
    await page.locator('#order-mode').selectOption(order);
    await page.locator('#inventory-mode').selectOption(inventory);
    await Promise.all([page.waitForEvent('domcontentloaded'), page.locator('#apply-mode').click()]);
    await page.locator('#mode-controls').waitFor();
    const modes = await fetch(`${demo.url}/lab/modes`).then((r) => r.json());
    assert.equal(modes.order, order);
    assert.equal(modes.inventory, inventory);
    assert.equal((await fetch(`${demo.url}/lab/orders`).then((r) => r.json())).count, 0);
    await page.locator('#submit').click();
    await page.locator('#status').filter({ hasText: 'HTTP 201' }).waitFor();
    await page.locator('.log-card.internal').waitFor();
    await page.locator('[data-step="4"] pre').filter({ hasText: 'reservationId' }).waitFor();
    assert.equal(await page.locator('.boundary-card').count(), 6);
    for (const step of [1, 2, 3]) {
      assert.deepEqual(JSON.parse(await page.locator(`[data-step="${step}"] pre`).innerText()), {
        sku: 'A1',
        quantity: 2,
      });
    }
    const inventoryReply = JSON.parse(await page.locator('[data-step="4"] pre').innerText());
    assert.equal(inventoryReply.reserved, true);
    assert.ok(inventoryReply.reservationId);
    assert.equal(inventoryReply.available, inventory === 'v2' ? 8 : undefined);
    await page.locator('[data-step="5"] pre').filter({ hasText: 'reservationId' }).waitFor();
    const clientReply = JSON.parse(await page.locator('[data-step="5"] pre').innerText());
    assert.equal(clientReply.reserved, true);
    assert.equal(clientReply.reservationId, inventoryReply.reservationId);
    assert.equal(clientReply.available, order === 'v2' && inventory === 'v2' ? 8 : undefined);
    const externalReply = JSON.parse(await page.locator('[data-step="6"] pre').innerText());
    assert.equal(externalReply.status, 'created');
    assert.equal(externalReply.quantity, 2);
    const logs = await fetch(`${demo.url}/lab/logs`).then((r) => r.json());
    const call = logs.logs.find((entry: any) => entry.event === 'inventory-call');
    assert.equal(call.clientVersion, order);
    assert.equal(call.transport, order === 'rest' ? 'rest' : 'grpc');
    if (order === 'v1') {
      const manifest = JSON.parse(readFileSync('artifacts/v1/manifest.json', 'utf8'));
      assert.equal(call.clientArtifactSha256, manifest.files['order.cjs']);
    }
    if (order === 'v2') {
      assert.equal(call.availablePresent, inventory === 'v2');
      assert.equal(call.available, inventory === 'v2' ? 8 : 'unknown');
    }
    assert.equal(await page.locator('#reset-stock').isVisible(), true);
    await page.locator('#reset-stock').click();
    await page.locator('#status').filter({ hasText: 'Đã reset tồn kho' }).waitFor();
    assert.equal((await fetch(`${demo.url}/lab/orders`).then((r) => r.json())).count, 1);
    await page.locator('[data-quantity="10"]').click();
    await page.locator('#submit').click();
    await page.locator('#status').filter({ hasText: 'HTTP 201' }).waitFor();
    await page.locator('[data-quantity="20"]').click();
    await page.locator('#submit').click();
    await page.locator('#status').filter({ hasText: 'HTTP 409' }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.setViewportSize({ width: 1280, height: 1000 });
    console.log(`PASS: Order ${order} / Inventory ${inventory}, success + insufficient + logs`);
  }
  const invalid = await fetch(`${demo.url}/lab/modes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ order: 'rest', inventory: 'v2' }),
  });
  assert.equal(invalid.status, 400);
  assert.deepEqual(errors, []);
  console.log(
    'UI mode switching PASS (5 combinations, frozen v1 hash, field presence, responsive layout)',
  );
} finally {
  await browser.close();
  await demo.stop();
}
