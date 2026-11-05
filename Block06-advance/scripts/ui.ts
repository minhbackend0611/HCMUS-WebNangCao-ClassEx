import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const browser = await chromium.launch({ headless: true, channel: "chromium" });
try {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1100 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.LAB_URL || "http://localhost:3100");
  await page.getByRole("button", { name: "05 Suspension" }).click();
  await page.getByRole("button", { name: /Fixed: suspension defeats/ }).click();
  await page.getByTestId("outcome").waitFor();
  assert.match(
    await page.getByTestId("outcome").innerText(),
    /False \/ DENIED/,
  );
  assert.match(await page.getByTestId("outcome").innerText(), /PASS/);
  await page.getByRole("button", { name: /Step 1:/ }).click();
  await page.getByRole("heading", { name: "03 / Step inspector" }).waitFor();
  await page.getByRole("button", { name: "graph", exact: true }).click();
  await page.getByRole("img", { name: "Live relationship graph" }).waitFor();
  fs.mkdirSync(".runtime", { recursive: true });
  await page.screenshot({ path: ".runtime/ui.png", fullPage: true });
  await page.getByRole("button", { name: "01 Basic & inheritance" }).click();
  await page.getByRole("button", { name: /Leak: membership opens/ }).click();
  await page.getByText("FAIL · Authorization leak", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: version switching, scenario colors, policy badges, step selection, live graph. Screenshot .runtime/ui.png",
  );
} finally {
  await browser.close();
}
