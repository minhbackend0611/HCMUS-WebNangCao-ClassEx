import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const version = '36.2';
const platforms: Record<string, string> = {
  'darwin-arm64': 'osx-aarch_64',
  'darwin-x64': 'osx-x86_64',
  'linux-x64': 'linux-x86_64',
  'linux-arm64': 'linux-aarch_64',
};
const platform = platforms[`${process.platform}-${process.arch}`];
if (!platform) throw new Error('Set PROTOC to a locally installed protoc on this platform.');
if (existsSync('.tools/protoc/bin/protoc')) {
  console.log('Local protoc already installed.');
  process.exit(0);
}
const url = `https://github.com/protocolbuffers/protobuf/releases/download/v${version}/protoc-${version}-${platform}.zip`;
const response = await fetch(url);
if (!response.ok) throw new Error(`Download failed: ${response.status}`);
const bytes = Buffer.from(await response.arrayBuffer());
const file = join(tmpdir(), `rest-rpc-protoc-${version}-${platform}.zip`);
writeFileSync(file, bytes);
mkdirSync('.tools/protoc', { recursive: true });
const unpack = spawnSync('unzip', ['-o', file, '-d', '.tools/protoc'], { stdio: 'inherit' });
if (unpack.status !== 0) throw new Error('unzip failed');
mkdirSync('evidence/setup', { recursive: true });
writeFileSync(
  'evidence/setup/protoc.json',
  JSON.stringify(
    {
      version,
      url,
      archiveSha256: createHash('sha256').update(bytes).digest('hex'),
      compilerSha256: createHash('sha256')
        .update(readFileSync('.tools/protoc/bin/protoc'))
        .digest('hex'),
    },
    null,
    2,
  ),
);
