import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const version = process.argv[2];
if (version !== 'v1' && version !== 'v2') throw new Error('Expected v1 or v2');
const out = resolve(`generated/${version}`);
mkdirSync(out, { recursive: true });
mkdirSync('evidence/codegen', { recursive: true });
const compiler = process.env.PROTOC ?? resolve('.tools/protoc/bin/protoc');
const args = [
  `--plugin=protoc-gen-ts_proto=${resolve('node_modules/.bin/protoc-gen-ts_proto')}`,
  `--ts_proto_out=${out}`,
  '--ts_proto_opt=outputServices=grpc-js,env=node,esModuleInterop=true',
  `--proto_path=proto/${version}`,
  'inventory.proto',
];
const info = spawnSync(compiler, ['--version'], { encoding: 'utf8' });
const result = spawnSync(compiler, args, { encoding: 'utf8' });
const record = {
  timestamp: new Date().toISOString(),
  version,
  node: process.version,
  command: [compiler, ...args],
  compiler: info.stdout.trim(),
  exitCode: result.status,
  stdout: result.stdout,
  stderr: result.stderr,
  error: result.error?.message,
};
writeFileSync(`evidence/codegen/${version}.json`, JSON.stringify(record, null, 2));
console.log(JSON.stringify(record, null, 2));
if (result.status !== 0) process.exit(1);
