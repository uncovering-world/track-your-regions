#!/usr/bin/env node
/**
 * What `npm run security:deps` asks of the four npm trees (ADR-0297):
 *
 *   from the lockfiles, without the network
 *     - a package that runs a script while it installs is named here, and the
 *       trees that hold one have scripts off (`ignore-scripts` in `.npmrc`);
 *     - a package comes from npm's registry: `npm audit signatures` passes over
 *       one from a tarball's address or a Git repository without a word;
 *     - a package states a licence the project can live with, or its real one is
 *       written down here;
 *   from the registry
 *     - no known vulnerability of moderate severity or above in what the app
 *       runs, and no critical one in the tools it is built and checked with;
 *     - every installed package carries the registry's signature
 *       (`npm audit signatures`), so one that was changed on the way is refused.
 *
 * Malicious releases that were found are advisories too: `npm audit` names
 * chalk 5.6.1 and debug 4.4.2.
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The trees, and whether the app runs what they hold. The root holds tools alone. */
export const TREES = [
  { dir: '.', shipped: false },
  { dir: 'backend', shipped: true },
  { dir: 'frontend', shipped: true },
  { dir: 'packages/shared', shipped: true },
];

/** Where every installed package comes from. */
const REGISTRY = 'https://registry.npmjs.org/';

/** The packages that have an install script, and why nothing is lost without it. */
export const INSTALL_SCRIPTS = {
  esbuild: 'swaps its launcher for the binary, to start faster; the launcher finds the binary by itself',
  fsevents: 'macOS alone: builds what its package already holds compiled',
};

/**
 * Licences a dependency may state. Everything here lets the app be used and
 * changed; MPL and EPL ask for the changes to their own files, and LGPL for a
 * library that can be swapped, which an installed npm package is.
 */
export const LICENCES = new Set([
  '0BSD', 'Apache-2.0', 'BlueOak-1.0.0', 'BSD-2-Clause', 'BSD-3-Clause', 'CC-BY-4.0', 'CC0-1.0', 'EDL-1.0',
  'EPL-1.0', 'ISC', 'LGPL-3.0-only', 'LGPL-3.0-or-later', 'MIT', 'MIT-0', 'MPL-2.0', 'PSF-2.0', 'Python-2.0',
  'Unlicense',
]);

/** What a package's own licence file says, where its manifest states nothing npm can read. */
export const READ_BY_HAND = {
  'arc@0.2.0': 'BSD-2-Clause',
  'passport-local@1.0.0': 'MIT',
  'passport-strategy@1.0.0': 'MIT',
  'pause@0.0.1': 'MIT',
  'splaytree-ts@1.0.2': 'BSD-3-Clause',
};

/** Whether an SPDX expression can be met from `LICENCES`: any side of an OR, every side of an AND. */
export function allowed(expression) {
  const text = expression.trim().replace(/^\((.*)\)$/, '$1');
  if (/[()]/.test(text)) return false;
  return text.split(/\s+OR\s+/).some((side) => side.split(/\s+AND\s+/).every((id) => LICENCES.has(id.trim())));
}

/** The installed packages of a lockfile: `{ name, version, license, script, resolved }`. A linked folder is ours. */
export function packagesOf(lockfile) {
  return Object.entries(lockfile.packages)
    .filter(([path, entry]) => path.includes('node_modules/') && !entry.link)
    .map(([path, entry]) => ({
      name: entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length),
      version: entry.version,
      license: entry.license,
      script: entry.hasInstallScript === true,
      resolved: entry.resolved,
    }));
}

/** What is wrong with one installed package; `off` says that its tree runs no install script. */
function problemsOf({ name, version, license, script, resolved }, off) {
  const id = `${name}@${version}`;
  const problems = [];
  if (!resolved?.startsWith(REGISTRY)) problems.push(`${id} comes from ${resolved ?? 'no address'}, not from npm's registry, which signs what it serves`);
  if (script && !INSTALL_SCRIPTS[name]) {
    problems.push(`${id} runs a script while it installs: read it, then name it in INSTALL_SCRIPTS`);
  } else if (script && !off) {
    problems.push(`${id} runs a script while it installs, and this tree's .npmrc does not turn scripts off`);
  }
  const stated = READ_BY_HAND[id] ?? license;
  if (!stated) problems.push(`${id} states no licence: read its licence file, then name it in READ_BY_HAND`);
  else if (!allowed(stated)) problems.push(`${id} is under "${stated}", which LICENCES does not hold`);
  return problems;
}

/** The tree's own scripts npm skips once `ignore-scripts` is on: its install hooks, and a `pre` or `post` beside a script. */
function skippedScripts(manifest) {
  const scripts = Object.keys(manifest.scripts ?? {});
  const hooks = ['install', 'postinstall', 'preinstall', 'prepare'];
  return scripts.filter((name) => {
    const beside = name.replace(/^(pre|post)/, '');
    return hooks.includes(name) || (beside !== name && scripts.includes(beside));
  });
}

/** What is wrong in one tree, from its lockfile, its manifest and its `.npmrc`. */
export function readTree({ lockfile, manifest, npmrc }) {
  const off = /^ignore-scripts=true$/m.test(npmrc);
  return [
    ...packagesOf(lockfile).flatMap((entry) => problemsOf(entry, off)),
    ...(off ? skippedScripts(manifest) : [])
      .map((name) => `its own script "${name}" never runs: npm skips it with ignore-scripts on`),
  ];
}

/** An entry of READ_BY_HAND no tree needs any more. */
export function staleReadings(lockfiles) {
  const held = new Map(lockfiles.flatMap(packagesOf).map((entry) => [`${entry.name}@${entry.version}`, entry.license]));
  return Object.keys(READ_BY_HAND)
    .filter((id) => !held.has(id) || (held.get(id) && allowed(held.get(id))))
    .map((id) => `READ_BY_HAND names ${id}, which no tree needs any more`);
}

const read = (dir, file, otherwise) => {
  try {
    return readFileSync(join(ROOT, dir, file), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT' && otherwise !== undefined) return otherwise;
    throw error;
  }
};

/** One npm command in one tree: whether it passed, and what it printed. */
const npm = (dir, args) =>
  new Promise((resolve) => {
    execFile('npm', args, { cwd: join(ROOT, dir), maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) =>
      resolve({ name: `${dir}: npm ${args.join(' ')}`, passed: !error, output: `${stdout}${stderr}`.trim() }));
  });

async function main() {
  const trees = TREES.map(({ dir }) => ({
    dir,
    lockfile: JSON.parse(read(dir, 'package-lock.json')),
    manifest: JSON.parse(read(dir, 'package.json')),
    npmrc: read(dir, '.npmrc', ''),
  }));
  const problems = [
    ...trees.flatMap((tree) => readTree(tree).map((problem) => `${tree.dir}: ${problem}`)),
    ...staleReadings(trees.map((tree) => tree.lockfile)),
  ];
  const answers = await Promise.all(TREES.flatMap(({ dir, shipped }) => [
    ...(shipped ? [npm(dir, ['audit', '--audit-level=moderate', '--omit=dev'])] : []),
    npm(dir, ['audit', '--audit-level=critical']),
    npm(dir, ['audit', 'signatures']),
  ]));
  for (const { name, passed, output } of answers) {
    console.log(`${passed ? 'ok  ' : 'FAIL'} ${name}`);
    if (!passed) console.log(output);
  }
  for (const problem of problems) console.log(`FAIL ${problem}`);
  if (problems.length > 0 || answers.some((answer) => !answer.passed)) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
