/**
 * The stack a build runs in (#2076, ADR-0257): a Compose project of its own,
 * with its own database volume, ports and data directory, never the
 * development stack's.
 *
 * Every value comes from a `BUILD_*` variable or its default, never from the
 * names the development stack reads (`DB_PORT`, `STACK_NAME`, ...), so a shell
 * that sourced the checkout's .env still builds into its own stack. The stack's
 * values are written to an environment file of its own (`stack.env`), which
 * Compose reads instead of the checkout's .env (`COMPOSE_ENV_FILES`) and the
 * database scripts read instead of .env and .active-db (`TYR_ENV_FILE`,
 * `scripts/lib/db-env.sh`). Anything else the services read, such as a model's
 * key, comes from the environment the command runs in and nowhere else.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

/** The development stack's names and ports, which a build refuses (`docker-compose.yml`, `.env.example`). */
const DEV_PROJECTS = ['track-your-regions', 'tyr-ng'];
const DEV_PORTS = [5432, 3001, 3000, 5173];

const PROJECT_NAME = /^[a-z0-9][a-z0-9_-]{0,62}$/;
const DATABASE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/** `path` with every link resolved, through its nearest ancestor that exists where the path itself does not yet. */
export function canonicalPath(path) {
  const absolute = resolve(path);
  if (existsSync(absolute)) return realpathSync(absolute);
  const parent = dirname(absolute);
  return parent === absolute ? absolute : join(canonicalPath(parent), basename(absolute));
}

/** The value of `${name<op>word}`, the word already filled in, as Compose gives it. */
function substitute(found, op, word) {
  const set = found !== undefined;
  const filled = set && found !== '';
  switch (op) {
    case ':-': return filled ? found : word;
    case '-': return set ? found : word;
    case ':+': return filled ? word : '';
    case '+': return set ? word : '';
    default: return found ?? '';
  }
}

/** Where the `}` closing the `${` at `open` is, counting the ones nested in its word; -1 where none closes it. */
function closingBrace(value, open) {
  let depth = 0;
  for (let at = open; at < value.length; at++) {
    if (value.startsWith('${', at)) {
      depth += 1;
      at += 1;
    } else if (value[at] === '}' && --depth === 0) {
      return at;
    }
  }
  return -1;
}

/**
 * `$NAME`, `${NAME}` and its forms `:-` and `-` (a default), `:+` and `+` (an
 * alternative) and `:?` and `?` (an error, read here as the value) in `value`,
 * from `lookup`, as Compose fills them, a word holding further ones included.
 */
function interpolate(value, lookup) {
  let out = '';
  let at = 0;
  while (at < value.length) {
    const bare = /^\$([A-Za-z_]\w*)/.exec(value.slice(at));
    const close = value.startsWith('${', at) ? closingBrace(value, at) : -1;
    const braced = close < 0 ? null : /^([A-Za-z_]\w*)(?:(:?[-+?])([\s\S]*))?$/.exec(value.slice(at + 2, close));
    if (braced) {
      const [, name, op, word = ''] = braced;
      out += substitute(lookup(name), op, interpolate(word, lookup));
      at = close + 1;
    } else if (bare) {
      out += lookup(bare[1]) ?? '';
      at += bare[0].length;
    } else {
      out += value[at];
      at += 1;
    }
  }
  return out;
}

/**
 * The variables of an .env file as Compose reads them: `export` allowed, a
 * single-quoted value taken as it stands, a double-quoted one filled in, an
 * unquoted one cut at a ` #` comment and filled in, from `env` and then the
 * file's earlier lines.
 */
export function readEnvFile(text, env = {}) {
  const values = {};
  const lookup = (name) => env[name] ?? values[name];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const [, name, raw] = match;
    const single = /^'([^']*)'/.exec(raw);
    const double = /^"((?:[^"\\]|\\.)*)"/.exec(raw);
    if (single) values[name] = single[1];
    else if (double) values[name] = interpolate(double[1].replace(/\\(["\\$])/g, '$1'), lookup);
    else values[name] = interpolate(raw.replace(/\s+#.*$/, '').trim(), lookup);
  }
  return values;
}

/** A directory's name as Compose makes a project name of it. */
const projectNameOf = (name) => name.toLowerCase().replace(/[^a-z0-9_-]/g, '');

/**
 * What the development stack may run as, from this process's environment and
 * the checkout's .env, as Compose resolves them: its project and container
 * names (`COMPOSE_PROJECT_NAME`, `STACK_NAME`, the directory's name, the
 * defaults) and the data directories it may mount (`DATA_DIR`, default
 * `./data`, resolved against the checkout).
 */
export function devStack(env, root) {
  const envFile = join(root, '.env');
  const file = existsSync(envFile) ? readEnvFile(readFileSync(envFile, 'utf8'), env) : {};
  const named = (name) => [env[name], file[name]].filter(Boolean);
  return {
    projects: new Set([...DEV_PROJECTS, projectNameOf(basename(root)), ...named('COMPOSE_PROJECT_NAME'), ...named('STACK_NAME')]),
    dataDirs: [join(root, 'data'), ...named('DATA_DIR').map((value) => resolve(root, value))],
  };
}

function port(env, name, fallback) {
  const text = env[name] ?? String(fallback);
  if (!/^[1-9]\d{0,4}$/.test(text) || Number(text) > 65535) throw new Error(`${name} is ${text}: a port is a number from 1 to 65535.`);
  const value = Number(text);
  if (DEV_PORTS.includes(value)) throw new Error(`${name} is ${value}, a port of the development stack: pick another.`);
  return value;
}

/**
 * The build's stack, read from `env` with the repository at `root`. Throws,
 * naming the variable, on a value that would reach the development stack or
 * that a Compose project or a database cannot be called.
 */
export function buildTarget(env, root) {
  const project = env.BUILD_PROJECT ?? 'tyr-build';
  if (!PROJECT_NAME.test(project)) throw new Error(`BUILD_PROJECT is ${project}: a Compose project name is lower-case letters, digits, - and _.`);
  const dev = devStack(env, root);
  if (dev.projects.has(project)) throw new Error(`BUILD_PROJECT is ${project}, a name the development stack runs as: a build runs in a project of its own.`);
  const database = env.BUILD_DB_NAME ?? 'track_regions';
  if (!DATABASE_NAME.test(database)) throw new Error(`BUILD_DB_NAME is ${database}: a database name is lower-case letters, digits and _.`);
  const password = env.BUILD_DB_PASSWORD ?? 'postgres';
  if (!password || /['\n\r]/.test(password)) throw new Error('BUILD_DB_PASSWORD is empty or holds a quote or a line break.');
  const stateDir = join(root, '.build', project);
  const dataDir = env.BUILD_DATA_DIR ? resolve(root, env.BUILD_DATA_DIR) : join(stateDir, 'data');
  if (/['\n\r]/.test(dataDir)) throw new Error('BUILD_DATA_DIR holds a quote or a line break.');
  // Compared through links: a directory that is, or holds, the development stack's would be mounted into the build.
  const buildData = canonicalPath(dataDir);
  const shared = dev.dataDirs.map(canonicalPath).some((devData) => devData === buildData || devData.startsWith(`${buildData}${sep}`));
  if (shared) {
    throw new Error("BUILD_DATA_DIR is, or holds, the development stack's data directory: a build keeps its copies in a directory of its own.");
  }
  const gate = env.BUILD_GATE ?? 'off';
  if (!['off', 'keep'].includes(gate)) throw new Error(`BUILD_GATE is ${gate}: off (a build with no curator) or keep (a deployment's gates as configured).`);
  const dumpsFrom = env.BUILD_DUMPS_FROM ?? 'newest';
  if (!['newest', 'local'].includes(dumpsFrom)) {
    throw new Error(`BUILD_DUMPS_FROM is ${dumpsFrom}: newest (the host's newest dumps) or local (the copies on disk, downloading nothing).`);
  }
  const continent = env.BUILD_GADM_CONTINENT || null;
  if (continent !== null && !/^[A-Za-z][A-Za-z ]{0,40}$/.test(continent)) throw new Error(`BUILD_GADM_CONTINENT is ${continent}: a continent's name, e.g. Oceania.`);
  return {
    root, project, database, password, stateDir, dataDir, gate, dumpsFrom, continent,
    // Below Linux's range for outgoing connections, as in scripts/test-stack.sh.
    dbPort: port(env, 'BUILD_DB_PORT', 15532),
    backendPort: port(env, 'BUILD_BACKEND_PORT', 5401),
  };
}

/** The variables the stack's services and the database scripts read, as the build sets them. */
export function stackVariables(target) {
  return {
    COMPOSE_PROJECT_NAME: target.project,
    STACK_NAME: target.project,
    DB_HOST: 'localhost',
    DB_PORT: String(target.dbPort),
    DB_NAME: target.database,
    DB_USER: 'postgres',
    DB_PASSWORD: target.password,
    BACKEND_PORT: String(target.backendPort),
    DATA_DIR: target.dataDir,
    // Inside /app/data, the data directory every container mounts (`gadm_dumps_dir` in db-cli.sh).
    DUMPS_DIR: '/app/data/dumps',
  };
}

/** The stack's environment file's text: one quoted value a line, read alike by Compose and by bash. */
export function envFileText(variables) {
  const lines = Object.entries(variables).map(([key, value]) => `${key}='${value}'`);
  return `${lines.join('\n')}\n`;
}

/**
 * The stack's directories and environment file, made where missing, and the
 * environment every command of the build runs in: the caller's, with the
 * stack's values over it.
 */
export function prepareStack(target, env = process.env) {
  mkdirSync(join(target.dataDir, 'dumps'), { recursive: true });
  const envFile = join(target.stateDir, 'stack.env');
  const variables = stackVariables(target);
  writeFileSync(envFile, envFileText(variables), { mode: 0o600 });
  return { ...env, ...variables, COMPOSE_ENV_FILES: envFile, TYR_ENV_FILE: envFile };
}

/**
 * Run `command` with `args` in the repository; resolves with its exit code and,
 * when `capture` is set, its standard output, which is then not printed. A
 * captured output may be a credential: it is never logged here.
 */
export function run(command, args, { cwd, env, capture = false, input = null }) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: [input === null ? 'ignore' : 'pipe', capture ? 'pipe' : 'inherit', 'inherit'] });
    let out = '';
    if (capture) child.stdout.on('data', (chunk) => { out += chunk; });
    if (input !== null) child.stdin.end(input);
    child.on('error', reject);
    child.on('close', (code) => resolvePromise({ code: code ?? 1, stdout: out }));
  });
}

/** Run a command and throw, naming `what`, unless it exits 0. */
export async function mustRun(what, command, args, options) {
  const result = await run(command, args, options);
  if (result.code !== 0) throw new Error(`${what} failed (exit ${result.code}); its output above says why.`);
  return result.stdout;
}

/** The volume `docker-compose.yml` gives its `db` service for its cluster: the name, which changes with the major version, stays said once. */
export function databaseVolume(compose) {
  const service = /^ {2}db:\n((?: {4}.*\n|\s*\n)+)/m.exec(compose);
  const volume = service && /^ {6}- ([\w-]+):\/var\/lib\/postgresql/m.exec(service[1]);
  if (!volume) throw new Error('docker-compose.yml names no data volume for its db service.');
  return volume[1];
}

/** The commands a build runs against its stack, each in the stack's environment. */
export function stackCommands(target, env) {
  const options = { cwd: target.root, env };
  const compose = (what, args, extra = {}) => mustRun(what, 'docker', ['compose', ...args], { ...options, ...extra });
  return {
    compose,
    script: (what, path, args) => mustRun(what, join(target.root, path), args, options),
    /** The database alone, healthy: what the schema and GADM's load need. */
    upDatabase: () => compose('Starting the database', ['up', '-d', '--wait', 'db']),
    /** The backend and the dump worker, built from this checkout, beside the database. */
    upApp: () => compose('Starting the backend and the dump worker', ['up', '-d', '--build', '--wait', 'db', 'backend', 'dump-worker']),
    /** Postgres's system identifier, which a new volume changes. */
    systemIdentifier: async () => (await compose('Reading the database identifier', [
      'exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', target.database, '-tAc', 'SELECT system_identifier FROM pg_control_system()',
    ], { capture: true })).trim(),
    /** How many administrative divisions the database holds. */
    divisionCount: async () => Number((await compose('Counting the divisions', [
      'exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', target.database, '-tAc', 'SELECT count(*) FROM administrative_divisions',
    ], { capture: true })).trim()),
    /** Whether the stack's database volume exists, which Compose labels with its project and its name. */
    databaseVolumeExists: async () => (await mustRun('Looking for the database volume', 'docker', [
      'volume', 'ls', '-q', '--filter', `label=com.docker.compose.project=${target.project}`, '--filter',
      `label=com.docker.compose.volume=${databaseVolume(readFileSync(join(target.root, 'docker-compose.yml'), 'utf8'))}`,
    ], { ...options, capture: true })).trim() !== '',
    /** A fresh access token of the build's account (`backend/src/scripts/buildToken.ts`), never printed. */
    mintToken: async () => (await compose('Minting the build\'s session', [
      'exec', '-T', 'backend', 'npx', 'tsx', 'src/scripts/buildToken.ts',
    ], { capture: true })).trim().split('\n').at(-1),
  };
}
