import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startPair } from './processes.js';
const root = `evidence/ui-${new Date().toISOString().replaceAll(':', '-')}`;
mkdirSync(root, { recursive: true });
const executable =
  process.env.PLAYWRIGHT_EXECUTABLE_PATH ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
if (!existsSync(executable)) throw new Error('Set PLAYWRIGHT_EXECUTABLE_PATH to Chrome/Chromium.');
const browser = await chromium.launch({ headless: true, executablePath: executable });
const page = await browser.newPage({
  viewport: { width: 1280, height: 1000 },
  deviceScaleFactor: 1,
});
const errors: string[] = [];
page.on('pageerror', (err) => errors.push(err.message));
const results: any[] = [];
try {
  for (const mode of ['rest', 'grpc-v1', 'grpc-v2'] as const) {
    const p = await startPair({
      mode,
      logDir: `${root}/${mode}`,
      orderPort: 28080,
      inventoryPort: 29090,
    });
    try {
      await page.goto(p.url);
      await page.locator('#mode').filter({ hasText: mode.toUpperCase() }).waitFor();
      await page.locator('#submit').click();
      await page.locator('#status').filter({ hasText: 'HTTP 201' }).waitFor();
      const success = JSON.parse(await page.locator('#body').innerText());
      assert.equal(success.quantity, 2);
      assert.equal(success.status, 'created');
      assert.ok(success.orderId);
      await page.screenshot({ path: `${root}/${mode}-success-desktop.png`, fullPage: true });

      if (mode === 'grpc-v2') {
        const diagnostics = await page.evaluate(() => fetch('/lab/logs').then((r) => r.json()));
        assert.ok(diagnostics.logs.some((entry: any) => entry.event === 'inventory-call'));
        await page.locator('.log-card').filter({ hasText: 'Inventory · Reserve' }).waitFor();
        await page.locator('#reset-stock').click();
        await page.locator('#status').filter({ hasText: 'Đã reset tồn kho' }).waitFor();
        assert.deepEqual(JSON.parse(await page.locator('#body').innerText()), {
          sku: 'A1',
          quantity: 10,
        });
        // Reproduce a v2 process started before /lab/logs was added to its artifact.
        await page.route('**/lab/logs?*', (route) =>
          route.fulfill({ status: 404, body: 'Not Found' }),
        );
        await page.reload();
        await page.locator('#mode').filter({ hasText: 'GRPC-V2' }).waitFor();
        await page.locator('#sku').fill('UNKNOWN');
        await page.locator('#submit').click();
        await page.locator('#status').filter({ hasText: 'HTTP 409' }).waitFor();
        await page
          .locator('.log-card')
          .filter({ hasText: 'Browser · Order API response' })
          .waitFor();
        assert.ok((await page.locator('#logs').innerText()).includes('INSUFFICIENT_STOCK'));
        await page.unroute('**/lab/logs?*');
        await page.locator('#sku').fill('A1');
      } else {
        assert.equal(await page.locator('#reset-stock').isHidden(), true);
        await page
          .locator('.log-card')
          .filter({ hasText: 'Browser · Order API response' })
          .waitFor();
      }

      await page.locator('[data-quantity="20"]').click();
      await page.locator('#submit').click();
      await page.locator('#status').filter({ hasText: 'HTTP 409' }).waitFor();
      assert.equal(
        JSON.parse(await page.locator('#body').innerText()).error.code,
        'INSUFFICIENT_STOCK',
      );
      await page.screenshot({ path: `${root}/${mode}-insufficient-desktop.png`, fullPage: true });
      await page.setViewportSize({ width: 390, height: 844 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        true,
      );
      await page.screenshot({ path: `${root}/${mode}-mobile.png`, fullPage: true });
      await page.setViewportSize({ width: 1280, height: 1000 });
      results.push({
        mode,
        success: 201,
        insufficient: 409,
        mobileWidth: 390,
        noHorizontalOverflow: true,
      });
    } finally {
      await p.stop();
    }
  }
  const p = await startPair({
    mode: 'grpc-v2',
    delayMs: 1500,
    logDir: `${root}/fault`,
    orderPort: 28080,
    inventoryPort: 29090,
  });
  try {
    await page.goto(p.url);
    await page.locator('#mode').filter({ hasText: 'GRPC-V2' }).waitFor();
    await page.locator('#submit').click();
    await page.locator('#status').filter({ hasText: 'HTTP 504' }).waitFor();
    assert.equal(
      JSON.parse(await page.locator('#body').innerText()).error.code,
      'INVENTORY_TIMEOUT',
    );
    await page.screenshot({ path: `${root}/timeout-desktop.png`, fullPage: true });
    await p.stopInventory();
    await page.locator('#submit').click();
    await page.locator('#status').filter({ hasText: 'HTTP 503' }).waitFor();
    assert.equal(
      JSON.parse(await page.locator('#body').innerText()).error.code,
      'INVENTORY_UNAVAILABLE',
    );
    await page.screenshot({ path: `${root}/unavailable-desktop.png`, fullPage: true });
    results.push({ faults: [504, 503] });
  } finally {
    await p.stop();
  }
  if (existsSync('evidence/latest.json')) {
    const latest = JSON.parse(readFileSync('evidence/latest.json', 'utf8'));
    await page.goto(`file://${resolve(latest.directory, 'report.html')}`);
    await page.locator('h1').filter({ hasText: 'REST → gRPC' }).waitFor();
    await page.screenshot({ path: `${root}/report-desktop.png`, fullPage: true });
  }
  assert.deepEqual(errors, []);
  writeFileSync(
    `${root}/checks.json`,
    JSON.stringify({ passed: true, browser: await browser.version(), results, errors }, null, 2),
  );
  writeFileSync(
    'evidence/ui-latest.json',
    JSON.stringify({ directory: root, passed: true }, null, 2),
  );
  console.log(`UI PASS: ${root}`);
} catch (err) {
  writeFileSync(
    `${root}/checks.json`,
    JSON.stringify({ passed: false, results, errors, failure: String(err) }, null, 2),
  );
  throw err;
} finally {
  await browser.close();
}
