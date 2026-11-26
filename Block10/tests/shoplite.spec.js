import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const names = ['catalog', 'cart', 'detail'];
const row = (dashboard, slot) => dashboard.locator('[data-slot="' + slot + '"]');
const health = (dashboard, slot, status = 'healthy') => expect(row(dashboard, slot)).toHaveAttribute('data-status', status);
const version = (dashboard, slot, number) => expect(row(dashboard, slot).locator('td').nth(1)).toHaveText(number);
const lap = (dashboard, slot) => row(dashboard, slot).locator('td').nth(3).innerText();
const log = (dashboard, code) => dashboard.locator('#activity [data-code="' + code + '"]');
const action = (dashboard, type, value) => dashboard.locator('[data-action="' + type + '"][data-value="' + value + '"]');
const trigger = (dashboard, id) => action(dashboard, 'scenario', id).click();
const add = shop => shop.getByRole('button', { name: 'Thêm Đèn bàn Orbit' }).click();
const badge = (shop, count) => expect(shop.locator('#cart-badge')).toHaveText('Giỏ: ' + count);

test('Remote switches isolate each slot and H0 restores a disabled slot', ({ context, page, baseURL }) =>
  checkScenario({ context, page, baseURL }, 'remote-switches', async ({ shop, dashboard }) => {
    await add(shop);
    await badge(shop, 1);
    for (const slot of names) {
      const others = names.filter(name => name !== slot);
      const before = await Promise.all(others.map(name => lap(dashboard, name)));
      const toggle = action(dashboard, 'remote', slot);
      await toggle.click();
      await health(dashboard, slot, 'disabled');
      await expect(shop.locator('#' + slot)).toContainText('Remote đang tắt');
      await expect(action(dashboard, 'retry', slot)).toBeDisabled();
      await expect(action(dashboard, 'scenario', 'F1')).toBeDisabled();
      expect(await Promise.all(others.map(name => lap(dashboard, name)))).toEqual(before);
      await toggle.click();
      await health(dashboard, slot);
      expect(await Promise.all(others.map(name => lap(dashboard, name)))).toEqual(before);
      await badge(shop, 1);
    }
    await action(dashboard, 'remote', 'detail').click();
    await health(dashboard, 'detail', 'disabled');
    await trigger(dashboard, 'H0');
    await health(dashboard, 'detail');
  }));

test('Product database creates, edits and deletes live, then survives reload', ({ context, page, baseURL }) =>
  checkScenario({ context, page, baseURL }, 'product-database', async ({ shop, dashboard }) => {
    const form = dashboard.locator('#product-form');
    const feedback = dashboard.locator('#product-feedback');
    await form.getByLabel('Tên sản phẩm').fill('Bút chì demo');
    await form.getByLabel('SKU').fill('DESK-01');
    await form.getByLabel('Giá (₫)').fill('12000');
    await form.getByLabel('Mô tả').fill('Mô tả ban đầu');
    await form.getByRole('button', { name: 'Thêm sản phẩm' }).click();
    await expect(feedback).toHaveText('SKU đã tồn tại.');
    await form.getByLabel('SKU').fill('PEN-01');
    await form.getByRole('button', { name: 'Thêm sản phẩm' }).click();
    await expect(feedback).toHaveText('Đã lưu sản phẩm.');

    await shop.getByRole('button', { name: 'Bút chì demo', exact: true }).click();
    await expect(shop.locator('#detail')).toContainText('Mô tả ban đầu');
    await shop.getByRole('button', { name: 'Thêm Bút chì demo' }).click();
    await badge(shop, 1);
    await expect(shop.getByTestId('cart-total')).toContainText('12.000');

    await dashboard.getByRole('button', { name: 'Sửa Bút chì demo' }).click();
    await form.getByLabel('Tên sản phẩm').fill('Bút chì mới');
    await form.getByLabel('SKU').fill('PEN-02');
    await form.getByLabel('Giá (₫)').fill('15000');
    await form.getByLabel('Mô tả').fill('Mô tả đã sửa');
    await form.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await expect(shop.locator('#detail')).toContainText('Mô tả đã sửa');
    await expect(shop.getByTestId('cart-total')).toContainText('15.000');
    await badge(shop, 1);

    await shop.reload();
    await expect(shop.getByRole('button', { name: 'Thêm Bút chì mới' })).toBeVisible();
    await expect(shop.getByTestId('cart-total')).toContainText('15.000');
    await shop.getByRole('button', { name: 'Bút chì mới', exact: true }).click();
    dashboard.once('dialog', dialog => dialog.accept());
    await dashboard.getByRole('button', { name: 'Xóa Bút chì mới' }).click();
    await expect(feedback).toHaveText('Đã xóa sản phẩm.');
    await expect(shop.getByRole('button', { name: 'Thêm Bút chì mới' })).toHaveCount(0);
    await expect(shop.locator('#detail')).toContainText('Đèn bàn Orbit');
    await badge(shop, 0);
  }));

async function checkScenario({ context, page, baseURL }, id, verify) {
  const shop = page;
  const network = [];
  const errors = [];
  shop.on('response', response => network.push({ url: response.url(), status: response.status() }));
  shop.on('pageerror', error => errors.push(error.message));
  await shop.goto(baseURL);
  const dashboard = await context.newPage();
  const url = await shop.locator('#dashboard-link').getAttribute('href');
  await dashboard.goto(url);
  await expect(dashboard.locator('#connection')).toHaveText('Đã kết nối');
  for (const name of names) await health(dashboard, name);
  const directory = join(process.env.SHOPLITE_EVIDENCE_DIR || 'evidence', id);
  await mkdir(directory, { recursive: true });
  const capture = async label => {
    await shop.screenshot({ path: join(directory, label + '-shop.png') });
    await dashboard.screenshot({ path: join(directory, label + '-dashboard.png') });
  };
  let result = 'FAIL';
  try {
    await verify({ shop, dashboard, network, capture });
    expect(errors).toEqual([]);
    result = 'PASS';
  } finally {
    await capture('final');
    const snapshot = await dashboard.locator('#shell-state').innerText();
    const events = await dashboard.locator('#activity li').allTextContents();
    await writeFile(join(directory, 'result.json'), JSON.stringify({ id, result, snapshot, events, network, errors }, null, 2));
  }
}

test('H0 healthy', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'H0', async ({ shop, dashboard }) => {
  await trigger(dashboard, 'H0');
  const detail = shop.locator('#detail');
  const notebook = shop.getByRole('button', { name: 'Sổ tay Grid', exact: true });
  const notebookCard = shop.locator('#catalog article').filter({ has: notebook });
  const demoLogin = shop.getByRole('button', { name: 'Đăng nhập demo' });
  await expect(demoLogin).toBeHidden();
  await notebookCard.click({ position: { x: 5, y: 5 } });
  await expect(notebook).toHaveAttribute('aria-pressed', 'true');
  await expect(detail.getByRole('heading', { name: 'Sổ tay Grid' })).toBeVisible();
  await shop.getByRole('button', { name: 'Đèn bàn Orbit', exact: true }).press('Enter');
  await expect(detail.getByRole('heading', { name: 'Đèn bàn Orbit' })).toBeVisible();
  await notebook.press('Space');
  await expect(detail.getByRole('heading', { name: 'Sổ tay Grid' })).toBeVisible();
  await add(shop);
  await expect(detail.getByRole('heading', { name: 'Sổ tay Grid' })).toBeVisible();
  await shop.getByRole('button', { name: 'Tăng Đèn bàn Orbit' }).click();
  await badge(shop, 2);
  await expect(shop.getByTestId('cart-total')).toContainText('900.000');
  await shop.getByRole('button', { name: 'Giảm Đèn bàn Orbit' }).click();
  await badge(shop, 1);
  await expect(shop.getByTestId('cart-total')).toContainText('450.000');
  await shop.getByRole('link', { name: 'Tài khoản' }).click();
  await expect(demoLogin).toBeVisible();
  await demoLogin.click();
  await expect(dashboard.locator('#shell-state')).toContainText('account');
  await expect(dashboard.locator('#shell-state')).toContainText('Đã đăng nhập');
  await expect(log(dashboard, 'cart:add:v1').first()).toContainText('productId');
}));

test('F1 HTTP 404 and retry', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'F1', async ({ shop, dashboard, network, capture }) => {
  await add(shop);
  await badge(shop, 1);
  await trigger(dashboard, 'F1');
  await health(dashboard, 'cart', 'fallback');
  expect(network).toEqual(expect.arrayContaining([expect.objectContaining({ url: expect.stringContaining('/missing/entry.js'), status: 404 })]));
  await health(dashboard, 'catalog');
  await health(dashboard, 'detail');
  await capture('fallback');
  await action(dashboard, 'retry', 'cart').click();
  await health(dashboard, 'cart');
  await badge(shop, 1);
  await expect(shop.getByTestId('cart-total')).toContainText('450.000');
}));

test('F2 deadline and late cleanup', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'F2', async ({ shop, dashboard, capture }) => {
  await trigger(dashboard, 'F2');
  await health(dashboard, 'detail', 'fallback');
  await expect(log(dashboard, 'TIMEOUT')).toBeVisible();
  await capture('timeout');
  await expect(log(dashboard, 'LATE_RESULT_CLEANED')).toBeVisible();
  await expect(shop.locator('#detail [role="alert"]')).toBeVisible();
}));

test('F3 mount cleanup and listener recovery', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'F3', async ({ shop, dashboard, capture }) => {
  await trigger(dashboard, 'F3');
  await health(dashboard, 'cart', 'fallback');
  await expect(log(dashboard, 'MOUNT_FAILURE')).toBeVisible();
  await expect(log(dashboard, 'CLEANUP').filter({ hasText: '"cleanupCount":1' })).toBeVisible();
  await capture('fallback');
  await shop.locator('#cart').getByRole('button', { name: 'Thử lại' }).click();
  await health(dashboard, 'cart');
  await add(shop);
  await badge(shop, 1);
}));

test('F4 Catalog React boundary isolates render error', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'F4', async ({ shop, dashboard }) => {
  await add(shop);
  await trigger(dashboard, 'F4');
  await health(dashboard, 'catalog', 'fallback');
  await expect(log(dashboard, 'RUNTIME_FAILURE')).toBeVisible();
  await health(dashboard, 'detail');
  await shop.getByRole('button', { name: 'Tăng Đèn bàn Orbit' }).click();
  await badge(shop, 2);
}));

test('F5 incompatible module and invalid payload', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'F5', async ({ shop, dashboard }) => {
  await add(shop);
  await badge(shop, 1);
  await trigger(dashboard, 'F5');
  await health(dashboard, 'detail', 'fallback');
  await expect(log(dashboard, 'CONTRACT_MISMATCH')).toBeVisible();
  await expect(log(dashboard, 'INVALID_PAYLOAD')).toBeVisible();
  await expect(log(dashboard, 'READY').filter({ hasText: 'v1-incompatible' })).toHaveCount(0);
  await badge(shop, 1);
}));

test('F6 late attempt cannot overwrite Detail', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'F6', async ({ shop, dashboard }) => {
  const old = Number(await lap(dashboard, 'detail'));
  await trigger(dashboard, 'F6');
  await expect(log(dashboard, 'LATE_RESULT_CLEANED')).toContainText('#' + (old + 1));
  await health(dashboard, 'detail');
  expect(await lap(dashboard, 'detail')).toBe(String(old + 2));
  await expect(shop.locator('#detail').getByRole('heading', { name: 'Sổ tay Grid' })).toBeVisible();
}));

test('F7 gate and CSS isolation', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'F7', async ({ shop, dashboard }) => {
  const original = await shop.locator('#route-status').evaluate(node => getComputedStyle(node).color);
  const cartParagraph = shop.locator('#cart p').filter({ hasText: 'Giỏ hàng đang trống.' });
  const cartColor = await cartParagraph.evaluate(node => getComputedStyle(node).color);
  const old = await lap(dashboard, 'detail');
  await trigger(dashboard, 'F7');
  await expect(log(dashboard, 'GATE_REJECTED')).toContainText('CSS_SCOPE');
  await expect(log(dashboard, 'GATE_REJECTED')).toContainText('DEPENDENCY');
  await expect(log(dashboard, 'GATE_PASSED')).toContainText('[]');
  expect(await lap(dashboard, 'detail')).toBe(old);
  const colors = await shop.locator('[data-remote="detail"]').evaluate(host => {
    host.shadowRoot.querySelector('style').textContent += 'p { color: rgb(11, 12, 13) !important; }';
    return [
      getComputedStyle(host.shadowRoot.querySelector('p')).color,
      getComputedStyle(document.querySelector('#route-status')).color,
    ];
  });
  expect(colors).toEqual(['rgb(11, 12, 13)', original]);
  expect(await cartParagraph.evaluate(node => getComputedStyle(node).color)).toBe(cartColor);
}));

test('F8 bad Cart release and rollback', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'F8', async ({ shop, dashboard, network, capture }) => {
  await add(shop);
  await badge(shop, 1);
  await trigger(dashboard, 'F8');
  await health(dashboard, 'cart', 'fallback');
  await version(dashboard, 'cart', 'v2-bad');
  await health(dashboard, 'catalog');
  await health(dashboard, 'detail');
  await capture('bad-release');
  await Promise.all([shop.waitForEvent('load'), dashboard.locator('#rollback').click()]);
  await expect(log(dashboard, 'ROLLBACK_RELOADED')).toBeVisible();
  await health(dashboard, 'cart');
  await version(dashboard, 'cart', 'v1');
  await badge(shop, 1);
  for (const name of ['v2-bad', 'v1']) {
    expect(network.some(response => response.url.endsWith('/cart/' + name + '/entry.js') && response.status === 200)).toBeTruthy();
  }
}));

test('Migration runs the three real versions across both screens', ({ context, page, baseURL }) => checkScenario({ context, page, baseURL }, 'migration', async ({ shop, dashboard, network, capture }) => {
  await expect(action(dashboard, 'stage', 'migrate')).toBeDisabled();
  await expect(action(dashboard, 'stage', 'contract')).toBeDisabled();
  await add(shop);
  await badge(shop, 1);
  const catalog = await lap(dashboard, 'catalog');
  const detail = await lap(dashboard, 'detail');

  await action(dashboard, 'stage', 'expand').click();
  await version(dashboard, 'cart', 'v2');
  await health(dashboard, 'cart');
  expect(await lap(dashboard, 'catalog')).toBe(catalog);
  const expandedCart = await lap(dashboard, 'cart');
  await add(shop);
  await badge(shop, 2);
  await capture('expand');

  await action(dashboard, 'stage', 'migrate').click();
  await version(dashboard, 'catalog', 'v2');
  await health(dashboard, 'catalog');
  expect(await lap(dashboard, 'cart')).toBe(expandedCart);
  await add(shop);
  await badge(shop, 3);
  await expect(log(dashboard, 'cart:add:v1').first()).toContainText('"sku"');
  await expect(action(dashboard, 'stage', 'contract')).toBeDisabled();
  await capture('migrate');

  await dashboard.locator('#confirm-contract').check();
  await action(dashboard, 'stage', 'contract').click();
  await version(dashboard, 'cart', 'v3');
  await health(dashboard, 'cart');
  expect(await lap(dashboard, 'detail')).toBe(detail);
  await action(dashboard, 'probe', 'legacy').click();
  await expect(log(dashboard, 'CART_PAYLOAD_UNSUPPORTED')).toContainText('productId');
  await badge(shop, 3);
  await add(shop);
  await badge(shop, 4);
  for (const entry of ['cart/v2', 'catalog/v2', 'cart/v3']) {
    expect(network.some(response => response.url.endsWith('/' + entry + '/entry.js') && response.status === 200)).toBeTruthy();
  }
}));
