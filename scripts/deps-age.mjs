#!/usr/bin/env node
/**
 * `npm run deps:age`: what is behind its latest version, and what its publisher
 * stops supporting (ADR-0297). A report and no gate: it fails only when it could
 * not read something. Who reads it and when is docs/security/SECURITY.md
 * § How soon a component is fixed.
 *
 *   - the direct packages of the four npm trees, by `npm outdated`;
 *   - the versions named in cv-python's two .in files, from PyPI;
 *   - the runtimes and the database the images are built on, from endoflife.date;
 *   - the npm packages their publisher marked deprecated, from the lockfiles.
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TREES = ['.', 'backend', 'frontend', 'packages/shared'];
const USER_AGENT = 'TrackYourRegions (npm run deps:age)';

/** Where each long-lived base is named, and what endoflife.date calls it. */
export const BASES = [
  { product: 'nodejs', file: 'backend/Dockerfile', pattern: /^FROM node:(\d+)/m },
  { product: 'nodejs', file: 'frontend/Dockerfile', pattern: /^FROM node:(\d+)/m },
  { product: 'python', file: 'cv-python/Dockerfile', pattern: /^FROM python:(\d+\.\d+)/m },
  { product: 'postgresql', file: 'docker-compose.yml', pattern: /image: postgis\/postgis:(\d+)/ },
];

const text = (file) => readFileSync(join(ROOT, file), 'utf8');

async function json(url) {
  const answer = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20_000) });
  if (!answer.ok) throw new Error(`${url} answered ${answer.status}`);
  return answer.json();
}

/** `major` when the first number moved, `minor` when a later one did, `null` when the version is the latest. */
export function behind(current, latest) {
  if (current === latest) return null;
  return current.split('.')[0] === latest.split('.')[0] ? 'minor' : 'major';
}

/** The pins of a requirements .in file: `[name, version]`, an extra left out of the name. */
export function pinsOf(source) {
  return [...source.matchAll(/^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?==([^\s;]+)/gm)].map(([, name, version]) => [name, version]);
}

/**
 * Direct npm packages behind their latest version. `npm outdated` exits 1 when
 * it finds one, and prints `{}` when it finds none: any other exit and an empty
 * answer are failures.
 */
export const npmBehind = (dir) =>
  new Promise((resolve, reject) => {
    execFile('npm', ['outdated', '--json'], { cwd: join(ROOT, dir) }, (error, stdout) => {
      if (error && error.code !== 1) {
        reject(new Error(`npm outdated did not run in ${dir}: ${error.message}`));
        return;
      }
      let answer;
      try {
        answer = JSON.parse(stdout);
      } catch {
        reject(new Error(`npm outdated gave no answer in ${dir}: ${error?.message ?? 'it printed nothing'}`));
        return;
      }
      if (answer.error) {
        reject(new Error(`npm outdated failed in ${dir}: ${answer.error.summary}`));
        return;
      }
      const rows = Object.entries(answer);
      const missing = rows.find(([, entry]) => !entry.current);
      if (missing) reject(new Error(`${missing[0]} is not installed in ${dir}: npm ci there first`));
      else resolve(rows.map(([name, { current, latest }]) => ({ where: dir, name, current, latest })));
    });
  });

const pythonBehind = (file) =>
  Promise.all(pinsOf(text(file)).map(async ([name, current]) => {
    const { info } = await json(`https://pypi.org/pypi/${name}/json`);
    return { where: file, name, current, latest: info.version };
  }));

const supported = ({ product, file, pattern }) => {
  const version = pattern.exec(text(file))?.[1];
  if (!version) throw new Error(`no ${product} version found in ${file}`);
  return json(`https://endoflife.date/api/v1/products/${product}/releases/${version}`)
    .then(({ result }) => ({ where: file, name: product, current: version, until: result.eolFrom ?? 'no date yet' }));
};

function deprecated(dir) {
  const { packages } = JSON.parse(text(join(dir, 'package-lock.json')));
  return Object.entries(packages).filter(([, entry]) => entry.deprecated)
    .map(([path, entry]) => ({ where: dir, name: path.replace(/^.*node_modules\//, ''), current: entry.version, says: entry.deprecated }));
}

async function main() {
  const [npm, python, bases] = await Promise.all([
    Promise.all(TREES.map(npmBehind)), Promise.all(['cv-python/requirements.in', 'cv-python/requirements-dev.in'].map(pythonBehind)),
    Promise.all(BASES.map(supported)),
  ]);
  const old = [...npm, ...python].flat();
  const list = (title, rows, line) => {
    console.log(`\n${title}: ${rows.length}`);
    for (const row of rows) console.log(`  ${line(row)}`);
  };
  const moved = ({ where, name, current, latest }) => `${name} ${current} → ${latest} (${where})`;
  list('Supported until', bases, ({ where, name, current, until }) => `${name} ${current}: ${until} (${where})`);
  list('No longer supported by its publisher', TREES.flatMap(deprecated), ({ where, name, current, says }) => `${name} ${current} (${where}): ${says}`);
  list('A major version behind', old.filter(({ current, latest }) => behind(current, latest) === 'major'), moved);
  list('Behind within its major version', old.filter(({ current, latest }) => behind(current, latest) === 'minor'), moved);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main().catch((error) => {
    console.error(`deps-age: ${error.message}`);
    process.exit(2);
  });
}
