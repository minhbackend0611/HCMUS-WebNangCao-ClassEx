import { setup, modes, type Mode } from './runtime.js';
import { startLab } from './lab.js';
import { runScenario, scenarioNames } from './scenarios.js';
import { saveReport, redact } from './report.js';
const command = process.argv[2] ?? 'start';
if (command === 'setup') {
  await setup();
  console.log(
    'Lab keys ready in ignored .local/lab.json. Demo user: student (password documented in README).',
  );
} else if (command === 'start') {
  const mode = (process.argv.find((a) => a.startsWith('--mode='))?.split('=')[1] ??
    'refresh') as Mode;
  if (!modes.includes(mode)) throw new Error('Invalid mode');
  const lab = await startLab(Number(process.env.LAB_PORT ?? 8080), mode);
  console.log('Block04 lab: ' + lab.url + ' — ' + mode);
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await lab.stop();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
} else if (command === 'scenario') {
  const name = process.argv[3];
  if (!name) throw new Error('Choose: ' + scenarioNames.join(', '));
  const result = await runScenario(name);
  const report = await saveReport([result]);
  console.log(
    JSON.stringify(
      redact({ name, scenarioPassed: result.passed, failure: result.failure, ...report }),
      null,
      2,
    ),
  );
  if (!result.passed) process.exitCode = 1;
} else if (command === 'evidence') {
  const results = [];
  for (const name of scenarioNames) {
    const result = await runScenario(name);
    results.push(result);
    console.log(
      (result.passed ? 'PASS ' : 'FAIL ') +
        name +
        (result.failure ? ' ' + redact(result.failure) : ''),
    );
  }
  const report = await saveReport(results);
  console.log(JSON.stringify(report, null, 2));
  if (!report.allPassed) process.exitCode = 1;
} else throw new Error('Unknown command');
