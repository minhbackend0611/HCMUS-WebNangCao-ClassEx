import { spawn } from 'node:child_process';
import path from 'node:path';

const services = [
  { name: 'WALLET-AS  ', file: 'wallet-as/server.js', port: 4000, color: '\x1b[36m' }, // Cyan
  { name: 'WALLET-API ', file: 'wallet-api/server.js', port: 4001, color: '\x1b[32m' }, // Green
  { name: 'TAXI-SERVER', file: 'taxi-server/server.js', port: 4002, color: '\x1b[33m' }, // Yellow
  { name: 'TAXI-APP   ', file: 'taxi-app/server.js', port: 4003, color: '\x1b[35m' }, // Magenta
];

const RESET = '\x1b[0m';
const children = [];

console.log('================================================================');
console.log('🚀 KHỞI ĐỘNG HỆ THỐNG OAUTH2 TAXI & WALLET (4 TIẾN TRÌNH)');
console.log('================================================================');

for (const s of services) {
  const child = spawn(process.execPath, [s.file], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: s.port },
  });

  child.stdout.on('data', (data) => {
    const lines = data.toString().split('\n').filter(Boolean);
    for (const line of lines) {
      console.log(`${s.color}[${s.name}]${RESET} ${line}`);
    }
  });

  child.stderr.on('data', (data) => {
    const lines = data.toString().split('\n').filter(Boolean);
    for (const line of lines) {
      console.error(`${s.color}[${s.name} ERROR]${RESET} \x1b[31m${line}${RESET}`);
    }
  });

  child.on('exit', (code) => {
    console.log(`${s.color}[${s.name}]${RESET} Process exited with code ${code}`);
  });

  children.push(child);
}

function shutdown() {
  console.log('\n🛑 Đang dừng toàn bộ 4 tiến trình...');
  for (const child of children) {
    try {
      child.kill('SIGINT');
    } catch (e) {}
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

setInterval(() => {}, 1000 * 3600);

