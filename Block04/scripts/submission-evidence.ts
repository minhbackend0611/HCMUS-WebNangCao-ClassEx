import { mkdir, writeFile, readFile, readdir } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { root } from './runtime.js';
import { runScenario, scenarioNames } from './scenarios.js';
import { saveReport } from './report.js';
import { signatureExamples } from './signature-example.js';
import { captureUserEvidence } from './capture-evidence.js';
const directory = resolve(
  root,
  'evidence',
  'submission-' + new Date().toISOString().replaceAll(':', '-'),
);
await mkdir(directory, { recursive: true });
const stages: any[] = [];
try {
  const typecheck = execFileSync(
    process.execPath,
    [resolve(root, 'node_modules/typescript/bin/tsc'), '--noEmit'],
    { cwd: root, encoding: 'utf8' },
  );
  await writeFile(resolve(directory, 'typecheck.log'), typecheck || 'tsc --noEmit: PASS\n');
  stages.push({ stage: 'typecheck', passed: true });
  const results = [];
  for (const name of scenarioNames) {
    const result = await runScenario(name);
    results.push(result);
    console.log((result.passed ? 'PASS' : 'FAIL') + ' ' + name);
  }
  const api = await saveReport(results, resolve(directory, 'api'));
  stages.push({
    stage: 'API evidence scenarios',
    passed: api.allPassed,
    passedCount: api.passed,
    total: api.total,
  });
  await writeFile(
    resolve(directory, 'api-run.log'),
    results
      .map(
        (result) =>
          (result.passed ? 'PASS' : 'FAIL') +
          ' ' +
          result.name +
          (result.failure ? ' · ' + result.failure : ''),
      )
      .join('\n') + '\n',
  );
  await writeFile(
    resolve(directory, 'signature-examples.json'),
    JSON.stringify(await signatureExamples(), null, 2),
  );
  const images = await captureUserEvidence(resolve(directory, 'ui'));
  stages.push({
    stage: 'capture user UI only',
    complete: true,
    screenshots: images.captures.length * 2 + 1,
    pageErrors: images.pageErrors,
  });
  const files: string[] = [];
  const walk = async (dir: string) => {
    for (const entry of await readdir(resolve(root, dir), { withFileTypes: true })) {
      const file = dir + '/' + entry.name;
      if (entry.isDirectory()) await walk(file);
      else files.push(file);
    }
  };
  for (const dir of ['src', 'client', 'scripts', 'tests']) await walk(dir);
  files.push(
    'package.json',
    'package-lock.json',
    'tsconfig.json',
    '.gitignore',
    '.env.example',
    'PLAN.md',
    'PLAN-ARCHIVE.md',
  );
  const manifest = [];
  for (const file of files.sort()) {
    try {
      const bytes = await readFile(resolve(root, file));
      manifest.push({
        path: file,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
    } catch (error) {
      if ((error as any).code !== 'ENOENT') throw error;
    }
  }
  const assignment = 'Bài tập Block 4_ Xác thực server-to-server và JWT.html';
  const assignmentHash = createHash('sha256')
    .update(await readFile(resolve(root, assignment)))
    .digest('hex');
  const sourceDigest = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  await writeFile(
    resolve(directory, 'source-manifest.json'),
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        gitBase: revision,
        workingTreeContainsUncommittedChanges: true,
        sourceDigest,
        assignment,
        assignmentHash,
        files: manifest,
      },
      null,
      2,
    ),
  );
  const summary = {
    directory: relative(root, directory).replaceAll('\\', '/'),
    capturedAt: new Date().toISOString(),
    api: { passed: api.passed, total: api.total, allPassed: api.allPassed },
    ui: {
      kind: 'capture-only, no browser regression suite rerun',
      scenarios: images.captures.length,
      imageFiles: images.captures.length * 2 + 1,
      pageErrors: images.pageErrors,
    },
    sourceDigest,
    stages,
  };
  await writeFile(resolve(directory, 'summary.json'), JSON.stringify(summary, null, 2));
  await writeFile(
    resolve(root, 'evidence/latest-submission.json'),
    JSON.stringify(summary, null, 2),
  );
  console.log('SUBMISSION EVIDENCE: ' + directory);
  if (!api.allPassed || images.pageErrors.length) process.exitCode = 1;
} catch (error) {
  await writeFile(
    resolve(directory, 'collection-failure.json'),
    JSON.stringify({ stages, message: (error as Error).message }, null, 2),
  );
  throw error;
}
