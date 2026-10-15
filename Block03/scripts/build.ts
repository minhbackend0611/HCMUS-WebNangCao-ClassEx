import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const version = process.argv[2];
if (version !== 'v1' && version !== 'v2') throw new Error('Expected v1 or v2');
const dir = resolve(`artifacts/${version}`);
if (version === 'v1' && existsSync(`${dir}/manifest.json`)) {
  const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'));
  for (const [file, expected] of Object.entries(manifest.files)) {
    const actual = createHash('sha256')
      .update(readFileSync(`${dir}/${file}`))
      .digest('hex');
    if (actual !== expected) throw new Error(`Frozen v1 changed: ${file}; refusing rebuild.`);
  }
  for (const [current, frozen] of [
    ['proto/v1/inventory.proto', 'proto/inventory.proto'],
    ['generated/v1/inventory.ts', 'generated/inventory.ts'],
  ]) {
    if (createHash('sha256').update(readFileSync(current)).digest('hex') !== manifest.files[frozen])
      throw new Error(`v1 input changed: ${current}; refusing rebuild.`);
  }
  console.log(`Reusing frozen v1; no rebuild. Original build: ${manifest.builtAt}`);
  process.exit(0);
}
mkdirSync(dir, { recursive: true });
for (const role of ['order', 'inventory']) {
  await build({
    entryPoints: [`src/${role}-${version}.ts`],
    outfile: `${dir}/${role}.cjs`,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
  });
}
if (version === 'v1') {
  // REST artifacts are frozen along with v1, so baseline can be replayed too.
  for (const role of ['order', 'inventory'])
    await build({
      entryPoints: [`src/${role}-rest.ts`],
      outfile: `${dir}/${role}-rest.cjs`,
      bundle: true,
      platform: 'node',
      target: 'node22',
      format: 'cjs',
    });
}
cpSync(`proto/${version}`, `${dir}/proto`, { recursive: true });
cpSync(`generated/${version}`, `${dir}/generated`, { recursive: true });
cpSync('package-lock.json', `${dir}/package-lock.json`);
cpSync(`evidence/codegen/${version}.json`, `${dir}/codegen.json`);
const hash = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const files = [
  'order.cjs',
  'inventory.cjs',
  'proto/inventory.proto',
  'generated/inventory.ts',
  'package-lock.json',
  ...(version === 'v1' ? ['order-rest.cjs', 'inventory-rest.cjs'] : []),
];
const manifest = {
  version,
  builtAt: new Date().toISOString(),
  node: process.version,
  codegen: JSON.parse(readFileSync(`${dir}/codegen.json`, 'utf8')),
  files: Object.fromEntries(files.map((file) => [file, hash(`${dir}/${file}`)])),
};
writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest, null, 2));
