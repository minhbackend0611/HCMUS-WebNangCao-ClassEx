import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entryFor, gateFixture, gateIssues, shared, stages } from '../src/contract.js';
import { hash, readJson, site } from './build.mjs';
import { variants as labVariants } from '../src/lab/spec.js';
import { checkLabArtifact } from './lab-artifacts.mjs';

export async function checkArtifact(root, remote, version) {
  const entry = join(root, entryFor(remote, version));
  const artifact = await readJson(join(dirname(entry), 'artifact.json'));
  const issues = gateIssues(artifact);
  if (artifact.remote !== remote || artifact.version !== version ||
      artifact.sha256 !== hash(await readFile(entry))) issues.push('INTEGRITY');
  return { remote, version, issues };
}

export async function checkImportMap(root) {
  const html = await readFile(join(root, 'index.html'), 'utf8');
  const map = JSON.parse(html.match(/<script type="importmap">([^<]+)<\/script>/)?.[1] ?? '{}');
  const path = 'vendor/clsx-' + shared.clsx + '.mjs';
  if (map.imports?.clsx !== './' + path) throw new Error('Import Map không khớp phiên bản clsx');
  await readFile(join(root, path));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await checkImportMap(site);
  const active = new Map();
  for (const versions of Object.values(stages)) {
    for (const [slot, version] of Object.entries(versions)) active.set(slot + '/' + version, [slot, version]);
  }
  const candidates = await Promise.all([...active.values()].map(([slot, version]) => checkArtifact(site, slot, version)));
  const labExpected = { 'cart/2.0.0': ['G2'], 'cart/1.4.0': ['G4'], 'catalog/1.6.0': ['G6'] };
  const labCandidates = await Promise.all(Object.entries(labVariants).flatMap(([remote, versions]) =>
    versions.map(async version => {
      const issues = await checkLabArtifact(join(site, 'lab'), remote, version);
      const expected = labExpected[`${remote}/${version}`] ?? [];
      return { remote, version, issues, expected, passed: issues.join(',') === expected.join(',') };
    })));
  const injectedIssues = gateIssues(gateFixture);
  const result = {
    candidates,
    labCandidates,
    rejectFixture: injectedIssues,
    acceptCorrectedFixture: gateIssues({
      ...gateFixture, sharedVersion: shared.clsx, designVersion: '1', scopedCss: true,
    }),
  };
  console.log(JSON.stringify(result, null, 2));
  if (!injectedIssues.length || result.acceptCorrectedFixture.length || candidates.some(candidate => candidate.issues.length) ||
      labCandidates.some(candidate => !candidate.passed)) {
    process.exitCode = 1;
  }
}
