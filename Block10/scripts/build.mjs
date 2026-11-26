import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contractVersion, designVersion, entryFor, shared, stages } from '../src/contract.js';
import { buildLab, buildLabRemote } from './lab-artifacts.mjs';

export const project = fileURLToPath(new URL('../', import.meta.url));
export const outputRoot = resolve(project, process.env.SHOPLITE_DIST_DIR || 'dist');
export const site = join(outputRoot, 'Block10');
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export const readJson = async path => JSON.parse(await readFile(path, 'utf8'));

export async function writeJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2) + '\n');
}

export function manifestFor(id, versions) {
  return {
    id,
    remotes: Object.fromEntries(Object.entries(versions).map(([slot, version]) =>
      [slot, { version, contractVersion, entry: entryFor(slot, version) }])),
  };
}

const copy = async (from, to) => {
  await mkdir(dirname(to), { recursive: true });
  await copyFile(join(project, from), to);
};

export async function writeShell(root) {
  const files = ['index.html', 'dashboard.html', 'shell.js', 'dashboard.js', 'dashboard-lab.js', 'contract.js', 'product-db.js', 'session.js', 'styles.css', 'remote.css'];
  await Promise.all(files.map(file => copy('src/' + file, join(root, file))));
  await copy('node_modules/clsx/dist/clsx.mjs', join(root, 'vendor', 'clsx-' + shared.clsx + '.mjs'));
  await writeJson(join(root, 'demo-manifests.json'), Object.fromEntries(
    Object.entries(stages).filter(([id]) => id !== 'healthy').map(([id, versions]) => [id, manifestFor(id, versions)])));
}

function scoped(css) {
  return css.split('}').filter(rule => rule.trim()).every(rule => {
    const selector = rule.split('{')[0];
    return selector.split(',').every(part => /^:host(?:\s|$|\()/.test(part.trim()));
  });
}

export async function buildRemote(slot, version, root = site, { immutable = false } = {}) {
  if (!Object.keys(stages.healthy).includes(slot)) throw new Error('Remote không hợp lệ: ' + slot);
  const incompat = slot === 'detail' && version === 'v1-incompatible';
  const actualContract = incompat ? 99 : contractVersion;
  const entry = join(root, entryFor(slot, version));
  const result = await build({
    absWorkingDir: project,
    entryPoints: ['src/remotes/' + slot + '.js'],
    outfile: entry,
    bundle: true,
    write: false,
    metafile: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    external: ['clsx'],
    define: {
      SHOPLITE_VERSION: JSON.stringify(version),
      SHOPLITE_CONTRACT: String(actualContract),
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
  });
  const [output] = result.outputFiles;
  const [metadata] = Object.values(result.metafile.outputs);
  const integrity = hash(output.contents);
  if (immutable) {
    const previous = await readFile(entry).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (previous) {
      if (hash(previous) !== integrity) throw new Error('Phiên bản bất biến đã tồn tại: ' + entry);
      return readJson(join(dirname(entry), 'artifact.json'));
    }
  }
  const css = await readFile(join(project, 'src', 'remote.css'), 'utf8');
  const artifact = {
    remote: slot, version, sha256: integrity, bytes: output.contents.length,
    contractVersion: actualContract, designVersion,
    contractExports: ['contractVersion', 'version', 'mount'].every(name => metadata.exports.includes(name)),
    sharedVersion: shared.clsx,
    sharedExternal: metadata.imports.some(item => item.path === 'clsx' && item.external),
    scopedCss: scoped(css),
  };
  await mkdir(dirname(entry), { recursive: true });
  await writeFile(entry, output.contents, immutable ? { flag: 'wx' } : undefined);
  await writeJson(join(dirname(entry), 'artifact.json'), artifact);
  return artifact;
}

const variants = {
  catalog: ['v1', 'v2'],
  cart: ['v1', 'v2', 'v3', 'v2-bad'],
  detail: ['v1', 'v1-incompatible'],
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [slot, version, labVersion] = process.argv.slice(2);
  if (slot === 'lab') {
    console.log(await buildLabRemote(join(site, 'lab'), version, labVersion));
  } else if (slot) {
    if (!variants[slot]?.includes(version)) throw new Error('Cú pháp: npm run build -- <remote> <version>');
    console.log(await buildRemote(slot, version, site, { immutable: true }));
  } else {
    await writeShell(site);
    const builds = Object.entries(variants).flatMap(([remote, versions]) =>
      versions.map(number => buildRemote(remote, number)));
    const report = await Promise.all(builds);
    await writeJson(join(site, 'manifest.json'), manifestFor('shoplite-v1', stages.healthy));
    await buildLab(join(site, 'lab'));
    for (const item of report) console.log(item.remote, item.version, item.sha256);
  }
}
