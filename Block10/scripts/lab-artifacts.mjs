import { build } from 'esbuild';
import { createHash, randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baseline, shellMeta, variants, versionRoot } from '../src/lab/spec.js';

const source = fileURLToPath(new URL('../src/lab/', import.meta.url));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
export const manifestPath = root => join(root, 'config', 'remotes.json');
export const deploymentLog = root => join(root, 'deploy-log.jsonl');

async function writeImmutable(file, value) {
  await mkdir(dirname(file), { recursive: true });
  try { await writeFile(file, value, { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    if (sha(await readFile(file)) !== sha(value)) throw new Error(`Artifact bất biến đã tồn tại: ${file}`);
  }
}

export async function writeManifest(root, manifest) {
  const file = manifestPath(root);
  await mkdir(dirname(file), { recursive: true });
  const next = `${file}.${randomUUID()}.tmp`;
  await writeFile(next, json(manifest), { flag: 'wx' });
  await rename(next, file);
}

export async function entryFor(root, remote, version) {
  if (!Object.hasOwn(variants, remote) || !variants[remote].includes(version)) {
    throw new Error('Remote hoặc phiên bản không tồn tại');
  }
  const path = versionRoot(remote, version);
  const meta = await readJson(join(root, path, 'remote-meta.json'));
  return { entry: `./${path}/entry.js`, version, contractMajor: meta.contractMajor };
}

export async function defaultManifest(root) {
  const pairs = await Promise.all(Object.entries(baseline).map(async ([remote, version]) =>
    [remote, await entryFor(root, remote, version)]));
  return { remotes: Object.fromEntries(pairs) };
}

const bundle = ({ define, ...options }) => build({
  absWorkingDir: source, bundle: true, write: false, metafile: true, format: 'esm',
  target: 'es2022', minify: true, define: { 'process.env.NODE_ENV': '"production"', ...define },
  ...options,
});

export async function buildLabRemote(root, remote, version) {
  if (!Object.hasOwn(variants, remote) || !variants[remote].includes(version)) throw new Error('Unknown artifact');
  const directory = join(root, versionRoot(remote, version));
  const contractMajor = remote === 'cart' && version === '2.0.0' ? 2 : 1;
  const bundledDS = remote === 'cart' && version === '1.4.0';
  const runtime = remote === 'cart' ? '@shop/ui-angular' : '@shop/ui-react';
  const cssFile = remote === 'catalog' ? `remotes/catalog${version === '1.6.0' ? '-global' : ''}.css` : null;
  const css = cssFile ? await readFile(join(source, cssFile), 'utf8') : null;
  const result = await bundle({
    entryPoints: [`remotes/${remote}.js`],
    external: bundledDS ? [runtime] : ['@shop/ds', runtime],
    alias: {
      ...(bundledDS ? { '@shop/ds': './ds.js' } : {}),
      ...(cssFile ? { 'shoplite-catalog-css': './' + cssFile } : {}),
    },
    loader: { '.css': 'text' },
    define: { LAB_VERSION: JSON.stringify(version), LAB_MAJOR: String(contractMajor) },
  });
  const contents = result.outputFiles[0].contents;
  const output = Object.values(result.metafile.outputs)[0];
  const meta = {
    remote, version, contractMajor, route: shellMeta.routes[remote],
    sha256: sha(contents), css: css ? { path: 'remote.css', sha256: sha(css) } : null,
    shared: { '@shop/ds': '^3.2.0', [runtime]: '^' + shellMeta.shared[runtime] },
    externalImports: output.imports.filter(item => item.external).map(item => item.path),
    bundledPackages: Object.hasOwn(output.inputs, 'ds.js') ? ['@shop/ds'] : [],
  };
  await writeImmutable(join(directory, 'entry.js'), contents);
  if (css) await writeImmutable(join(directory, 'remote.css'), css);
  await writeImmutable(join(directory, 'remote-meta.json'), json(meta));
  return meta;
}

export async function buildLab(root) {
  const shellFiles = await Promise.all(['index.html', 'shell.js', 'loader.js'].map(file => readFile(join(source, file), 'utf8')));
  const styles = await readFile(join(source, '..', 'styles.css'), 'utf8');
  const dsCss = await readFile(join(source, 'ds.css'), 'utf8');
  const [index, loaderEntry, loader] = shellFiles;
  const shellHash = sha(JSON.stringify([shellFiles, styles, dsCss, shellMeta]));
  const shellPath = `shell/${shellHash}`;
  await mkdir(root, { recursive: true });
  await Promise.all([
    writeImmutable(join(root, shellPath, 'shell.js'), loaderEntry),
    writeImmutable(join(root, shellPath, 'loader.js'), loader),
    writeFile(join(root, 'index.html'), index.replace('src="./shell.js"', `src="./${shellPath}/shell.js"`)),
    writeFile(join(root, 'styles.css'), styles),
    writeImmutable(join(root, 'vendor/ds-3.2.0.css'), dsCss),
    writeImmutable(join(root, 'vendor/ds-3.2.0.js'), await readFile(join(source, 'ds.js'))),
    writeFile(join(root, 'shell-meta.json'), json({ ...shellMeta, sha256: shellHash, entry: `./${shellPath}/shell.js` })),
  ]);
  await Promise.all(Object.entries({ 'ui-react': '19.2.0', 'ui-angular': '21.0.0' }).map(async ([name, version]) => {
    const result = await bundle({ entryPoints: [`${name}.js`] });
    await writeImmutable(join(root, `vendor/${name}-${version}.js`), result.outputFiles[0].contents);
  }));
  await Promise.all(Object.entries(variants).flatMap(([remote, versions]) =>
    versions.map(version => buildLabRemote(root, remote, version))));
  try { await readFile(manifestPath(root)); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    await writeManifest(root, await defaultManifest(root));
  }
}

function supports(version, requirement) {
  const parse = value => /^(\d+)\.(\d+)\.(\d+)$/.exec(value ?? '')?.slice(1).map(Number);
  const provider = parse(version);
  if (!provider || typeof requirement !== 'string') return false;
  if (!requirement.startsWith('^')) return version === requirement;
  const required = parse(requirement.slice(1));
  return Boolean(required && provider[0] === required[0] &&
    (provider[1] > required[1] || provider[1] === required[1] && provider[2] >= required[2]));
}

function scoped(css, remote) {
  const prefix = `[data-remote="${remote}"]`;
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').trim().split('}');
  return rules.filter(rule => rule.trim()).every(rule => {
    const brace = rule.indexOf('{');
    return brace > 0 && rule.slice(0, brace).split(',').every(text => {
      const selector = text.trim();
      if (selector === prefix) return true;
      const remainder = selector.slice(prefix.length);
      return selector.startsWith(prefix) && /^\s+[^+~\s]/.test(remainder) && !remainder.includes('||');
    });
  });
}

export async function checkLabArtifact(root, remote, version) {
  let entry, meta, css;
  try {
    entry = await entryFor(root, remote, version);
    const directory = join(root, versionRoot(remote, version));
    meta = await readJson(join(directory, 'remote-meta.json'));
    if (meta.remote !== remote || meta.version !== version ||
        meta.sha256 !== sha(await readFile(join(directory, 'entry.js')))) return ['G1'];
    if (meta.css) {
      if (meta.css.path !== 'remote.css') return ['G1'];
      css = await readFile(join(directory, meta.css.path), 'utf8');
      if (sha(css) !== meta.css.sha256) return ['G1'];
    }
  } catch { return ['G1']; }
  const provider = await readJson(join(root, 'shell-meta.json'));
  const dependencies = ['@shop/ds', remote === 'catalog' ? '@shop/ui-react' : '@shop/ui-angular'];
  const failures = [];
  if (!provider.contractMajors.includes(entry.contractMajor)) failures.push('G2');
  if (!dependencies.every(name => supports(provider.shared[name], meta.shared?.[name]))) failures.push('G3');
  if (!dependencies.every(name => meta.externalImports?.includes(name) && !meta.bundledPackages?.includes(name))) failures.push('G4');
  if (provider.routes[remote] !== meta.route) failures.push('G5');
  if (remote === 'catalog' && (css === undefined || !scoped(css, remote))) failures.push('G6');
  return failures;
}

export async function changeDeployment(root, { action, remote, version }) {
  const manifest = await readJson(manifestPath(root));
  const from = manifest.remotes[remote]?.version;
  const failures = await checkLabArtifact(root, remote, version);
  if (!failures.length) {
    manifest.remotes[remote] = await entryFor(root, remote, version);
    await writeManifest(root, manifest);
  }
  const record = { at: new Date().toISOString(), action, remote, from, to: version, ok: !failures.length, failures };
  await appendFile(deploymentLog(root), JSON.stringify(record) + '\n');
  return record;
}
