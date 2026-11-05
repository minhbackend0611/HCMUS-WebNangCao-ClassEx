import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ headless: true, channel: "chromium" });
try {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1100 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://localhost:3100");
  await page.getByRole("button", { name: "05 Suspension" }).click();
  const overview = page.locator(".human-state");
  await overview
    .getByRole("button", { name: "Carol · roadmap.txt: Chỉ xem", exact: true })
    .click();
  assert.equal(await overview.locator(".everyone-matrix tbody tr").count(), 6);
  assert.equal(await overview.locator(".everyone-matrix td").count(), 36);
  await page.waitForFunction(
    () =>
      document.querySelector(".state-summary>div:nth-child(2)>strong")
        ?.textContent === "2",
  );
  await overview
    .getByRole("button", {
      name: "Carol · budget.txt: Không có quyền",
      exact: true,
    })
    .click();
  assert.match(
    await overview.locator(".access-detail").innerText(),
    /Tư cách thành viên tự nó không cấp quyền xem/,
  );
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".access-detail .access-badge.no").length === 3,
  );
  assert.equal(
    await overview.locator(".access-detail .access-badge.no").count(),
    3,
  );
  await overview
    .getByRole("button", { name: "Carol · roadmap.txt: Chỉ xem", exact: true })
    .click();
  assert.match(
    await overview.locator(".access-detail").innerText(),
    /Qua nhóm acme-engineering/,
  );
  await page
    .locator(".panel.state")
    .screenshot({ path: ".runtime/overview.png" });
  await page.getByRole("button", { name: "schema", exact: true }).click();
  assert.ok(await page.locator(".state pre").innerText());
  await page.getByRole("button", { name: "01 Basic & inheritance" }).click();
  assert.deepEqual(errors, []);
  console.log(
    "PASS overview: real Carol access, denied Finance, group explanation, technical schema, screenshot .runtime/overview.png",
  );
} finally {
  await browser.close();
}
