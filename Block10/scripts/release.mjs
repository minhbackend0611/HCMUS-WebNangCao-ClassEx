import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { entryFor, products, stages } from '../src/contract.js';
import { buildRemote, hash, manifestFor, project, readJson, writeJson, writeShell } from './build.mjs';
import { checkArtifact, checkImportMap } from './gate.mjs';
import { serve } from './serve.mjs';

const working = join(project, 'dist', 'release');
await mkdir(working, { recursive: true });
const run = await mkdtemp(join(working, 'shoplite-'));
const site = join(run, 'Block10');
const evidence = join(project, process.env.SHOPLITE_EVIDENCE_DIR || 'evidence', 'release');
await mkdir(evidence, { recursive: true });
const manifestPath = join(site, 'manifest.json');
const unchangedFiles = ['index.html', 'shell.js', 'dashboard.js', entryFor('catalog', 'v1'), entryFor('detail', 'v1')];
const unchangedHashes = async () => Object.fromEntries(await Promise.all(unchangedFiles.map(async file =>
  [file, hash(await readFile(join(site, file)))])));

await writeShell(site);
await Promise.all(Object.entries(stages.healthy).map(([remote, version]) =>
  buildRemote(remote, version, site, { immutable: true })));
await checkImportMap(site);
const baseline = await unchangedHashes();
const server = await serve(run, 0);
let browser;
try {
  browser = await chromium.launch({ channel: process.env.SHOPLITE_BROWSER_CHANNEL });
  const page = await browser.newPage();
  const url = 'http://127.0.0.1:' + server.address().port + '/Block10/?session=00000000-0000-0000-0000-000000000008';
  const records = [];
  async function activate(label, version, expected = 'healthy') {
    const manifest = manifestFor(label, { ...stages.healthy, cart: version });
    await writeJson(manifestPath + '.next', manifest);
    await rename(manifestPath + '.next', manifestPath);
    await page.goto(url);
    if (expected === 'healthy') {
      await page.getByTestId('cart-total').waitFor();
    } else {
      await page.locator('#cart [role="alert"]').waitFor();
    }
    await page.locator('[data-remote="catalog"]').waitFor();
    await page.locator('[data-remote="detail"]').waitFor();
    const entry = manifest.remotes.cart.entry;
    const fixedHashes = await unchangedHashes();
    assert.deepEqual(fixedHashes, baseline);
    records.push({
      action: label, browserStatus: expected, manifest,
      artifact: await readJson(join(site, entry.replace(/entry\.js$/, 'artifact.json'))), unchangedHashes: fixedHashes,
    });
    await page.screenshot({ path: join(evidence, label + '.png') });
  }

  async function stage(version) {
    await buildRemote('cart', version, site, { immutable: true });
    assert.deepEqual((await checkArtifact(site, 'cart', version)).issues, []);
    const healthyOnMount = await page.evaluate(async ({ entry, products }) => {
      const module = await import(new URL(entry, document.baseURI).href);
      const root = document.createElement('div');
      const cleanups = [];
      let ready = false;
      try {
        await module.mount(root, {
          api: { products: () => products, sessionId: 'preflight' },
          events: { on() {}, emit(type) { ready ||= type === 'cart:updated:v1'; } },
          demo: {}, signal: new AbortController().signal,
          onCleanup: cleanup => cleanups.push(cleanup), reportError() {},
        });
        return ready && Boolean(root.querySelector('[data-testid="cart-total"]'));
      } finally {
        for (const cleanup of cleanups.reverse()) cleanup();
      }
    }, { entry: entryFor('cart', version), products });
    assert.ok(healthyOnMount, 'Cart ' + version + ' phải qua smoke test mount');
  }

  await activate('01-v1', 'v1');
  await stage('v2');
  await activate('02-v2', 'v2');
  await stage('v2-bad');
  // This candidate passes the initial render check. Its later render fails during canary use.
  await activate('03-v2-bad', 'v2-bad', 'fallback');
  await activate('04-rollback-v1', 'v1');
  assert.equal(records[0].artifact.sha256, records[3].artifact.sha256);
  assert.notEqual(records[0].artifact.sha256, records[1].artifact.sha256);
  await writeJson(join(evidence, 'release.json'), { result: 'PASS', records });
  console.log('PASS: v1 → v2 → v2-bad → v1. Bằng chứng: ' + evidence);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
