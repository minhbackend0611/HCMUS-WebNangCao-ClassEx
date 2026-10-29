// Run the real Taxi → Wallet flow and record only verified, redacted events.
// All services must be running. The demo resets lab data before it begins.
import { spawn } from 'node:child_process';

const child = spawn(process.execPath, ['scripts/live-demo.js', '--evidence'], {
  cwd: process.cwd(), stdio: 'inherit', env: process.env,
});
child.on('error', error => { console.error('Cannot run demo:', error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
