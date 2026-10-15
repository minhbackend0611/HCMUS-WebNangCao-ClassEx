import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startLab } from './lab.js';
import { root } from './runtime.js';
// Evidence capture only: no browser test assertions or isolated-scenario tab screenshots.
export async function captureUserEvidence(directory: string) {
  process.env.ORDER_PORT = '18081';
  process.env.INVENTORY_PORT = '19090';
  await mkdir(directory, { recursive: true });
  const lab = await startLab(18080, 'baseline');
  const executable =
    process.env.PLAYWRIGHT_EXECUTABLE_PATH ??
    [
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      '/usr/bin/chromium',
    ].find(existsSync);
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  const captures: any[] = [],
    actions: any[] = [],
    recorded = new Set<string>(),
    pageErrors: string[] = [];
  try {
    browser = await chromium.launch({
      headless: true,
      ...(executable ? { executablePath: executable } : {}),
    });
    const context = await browser.newContext({ viewport: { width: 1500, height: 1050 } }),
      page = await context.newPage();
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(lab.url);
    await page.locator('#connection').filter({ hasText: 'SERVICES ĐANG CHẠY' }).waitFor();
    const state = () =>
      page.evaluate(async () => {
        const r = await fetch('/lab/state');
        return r.json();
      });
    const topic = async (name: string) => {
      await page.locator('[data-section="' + name + '"]').click();
    };
    const mode = async (name: string) => {
      const target = (
        {
          baseline: 'baseline',
          hmac: 'signature',
          jwt: 'jwt',
          refresh: 'refresh',
          asymmetric: 'rotation',
        } as Record<string, string>
      )[name];
      await topic(target);
      if ((await state()).mode !== name) await page.locator('#section-mode').click();
      await page.waitForFunction(
        (name) =>
          document.querySelector<HTMLElement>('#demo-panel')?.dataset.mode === name &&
          !document.querySelector<HTMLFieldSetElement>('#user-actions')?.disabled,
        name,
      );
    };
    const click = async (selector: string) => {
      const previous = (await state()).calls.at(-1)?.id;
      await page.locator(selector).click();
      await page.waitForFunction((id) => {
        const select = document.querySelector<HTMLSelectElement>('#call-history');
        return (
          !!select?.value &&
          select.value !== id &&
          !document.querySelector<HTMLFieldSetElement>('#user-actions')?.disabled
        );
      }, previous);
      const observed = await state();
      for (const call of observed.calls || [])
        if (!recorded.has(call.id)) {
          recorded.add(call.id);
          actions.push({
            mode: observed.mode,
            call,
            events: observed.events.filter((event: any) => event.requestId === call.id),
          });
        }
      return observed;
    };
    const capture = async (id: string, caption: string) => {
      const observed = await state();
      const call = observed.calls.at(-1);
      await page.screenshot({ path: resolve(directory, id + '.png'), fullPage: true });
      await page
        .locator('.evidence-panel')
        .screenshot({ path: resolve(directory, id + '-detail.png') });
      captures.push({
        id,
        caption,
        mode: observed.mode,
        requestId: call?.id,
        status: call?.status,
        full: id + '.png',
        detail: id + '-detail.png',
        capturedAt: new Date().toISOString(),
      });
      console.log('CAPTURE ' + id + ' · HTTP ' + (call?.status ?? 'none'));
    };
    await topic('baseline');
    await click('[data-quantity="2"]');
    await capture('01-baseline-order', 'Baseline: không JWT vẫn tạo đơn');
    await click('[data-quantity="20"]');
    await capture('02-baseline-insufficient', 'Thiếu hàng là lỗi nghiệp vụ, không trừ thêm kho');
    await click('#baseline-direct');
    await capture('03-baseline-direct', 'Baseline: gọi thẳng Inventory không ký vẫn giữ hàng');
    await mode('hmac');
    for (const [action, id, caption] of [
      ['unsigned', '04-hmac-unsigned', 'Cùng request không chữ ký: sau bảo vệ bị401'],
      ['signed', '05-hmac-valid', 'Chữ ký hợp lệ: tạo reservation'],
      ['tamper', '06-hmac-tamper', 'Body lúc ký2 nhưng gửi3: chữ ký sai'],
      ['replay', '07-hmac-replay', 'Cùng request và nonce: lần đầu200, replay401'],
      ['stale', '08-hmac-timestamp', 'Timestamp quá cửa sổ ±60 giây'],
      ['wrong-key', '09-hmac-wrong-key', 'Canonical giống nhau nhưng sai secret thì chữ ký sai'],
    ]) {
      await click('#signature-actions [data-live="' + action + '"]');
      await capture(id, caption);
    }
    await mode('jwt');
    for (const [action, id, caption] of [
      ['login-wrong', '10-login-wrong', 'Sai mật khẩu nhận401'],
      ['login-unknown', '11-login-unknown', 'User không tồn tại nhận cùng401'],
      ['login-correct', '12-login-claims', 'Login cấp JWT: header và toàn bộ claims'],
      ['jwt-valid', '13-jwt-valid', 'JWT hợp lệ: Order kiểm rồi mới gọi Inventory'],
      ['jwt-missing', '14-jwt-missing', 'Không có JWT: Order từ chối, Inventory không được gọi'],
      ['jwt-bad', '15-jwt-bad-signature', 'JWT sai chữ ký bị từ chối'],
      ['jwt-none', '16-jwt-none', 'JWT alg=none bị từ chối'],
    ]) {
      await click('[data-action="' + action + '"]');
      await capture(id, caption);
    }
    await page.locator('#ttl').selectOption('5');
    await click('#apply-ttl');
    await click('[data-action="login-correct"]');
    await page.locator('#countdown').filter({ hasText: '0s' }).waitFor({ timeout: 10000 });
    await click('[data-action="jwt-expired"]');
    await capture('17-jwt-expired', 'Chờ hết hạn thật rồi gửi trực tiếp token cũ:401');
    await mode('refresh');
    await click('[data-action="login-correct"]');
    await click('#refresh');
    await capture('18-refresh-rotation', 'Refresh A đổi B, cùng family');
    await click('[data-action="refresh-reuse"]');
    await capture('19-refresh-reuse', 'Dùng lại A: thu hồi cả family');
    await click('#refresh');
    await capture('20-refresh-b-rejected', 'Refresh B cũng bị từ chối sau reuse A');
    await click('[data-action="login-correct"]');
    await click('#logout');
    await capture('21-logout', 'Logout thu hồi family');
    await click('[data-live="refresh-after-logout"]');
    await capture('22-refresh-after-logout', 'Gửi lại token đã giữ trước logout:401');
    await click('[data-action="old-access"]');
    await capture('23-access-after-logout', 'Access JWT offline còn hạn vẫn được nhận sau logout');
    await mode('asymmetric');
    await click('[data-live="key2"]');
    await capture(
      '24-k2-before-trust',
      'Private K2 ký đúng nhưng Inventory chưa tin public K2:401',
    );
    await click('[data-action="login-correct"]');
    await page.locator('#quantity').fill('1');
    await click('#submit-order');
    await click('[data-live="key-add"]');
    await page
      .locator('.rotation-explainer')
      .screenshot({ path: resolve(directory, 'key-pairs-overlap.png') });
    await click('[data-live="key2"]');
    await capture(
      '25-k2-after-public',
      'Thêm public K2: request ký private K2 được nhận, Order vẫn chọn K1',
    );
    await click('[data-live="key-sign"]');
    await page.locator('#quantity').fill('1');
    await click('#submit-order');
    await capture('26-order-signs-k2', 'Order chuyển private K2, đơn hàng vẫn thành công');
    await click('[data-live="key-remove"]');
    await click('[data-live="old-key"]');
    await capture('27-k1-retired', 'Ngừng tin public K1: request K1 mới bị401');
    await click('[data-live="key2"]');
    await capture('28-k2-still-valid', 'Sau khi loại K1, chữ ký K2 vẫn được nhận');
    const manifest = {
      kind: 'User UI screenshots and observed logs; not a browser regression-test run',
      capturedAt: new Date().toISOString(),
      viewport: { width: 1500, height: 1050 },
      captures,
      pageErrors,
    };
    await writeFile(resolve(directory, 'captures.json'), JSON.stringify(manifest, null, 2));
    await writeFile(resolve(directory, 'observed-actions.json'), JSON.stringify(actions, null, 2));
    await writeFile(
      resolve(directory, 'events.ndjson'),
      actions
        .flatMap((action) =>
          action.events.map((event: any) => JSON.stringify({ mode: action.mode, ...event })),
        )
        .join('\n') + '\n',
    );
    return manifest;
  } catch (error) {
    await writeFile(
      resolve(directory, 'capture-failure.json'),
      JSON.stringify({ message: (error as Error).message, captures, pageErrors }, null, 2),
    );
    throw error;
  } finally {
    await browser?.close();
    await lab.stop();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const directory = resolve(
    root,
    'evidence',
    'ui-capture-' + new Date().toISOString().replaceAll(':', '-'),
  );
  console.log(JSON.stringify({ directory, ...(await captureUserEvidence(directory)) }, null, 2));
}
