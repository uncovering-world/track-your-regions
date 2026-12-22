import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { repoFile } from '../repo-root.mjs';
import { buildTarget, databaseVolume, envFileText, readEnvFile, stackVariables } from './stack.mjs';

const ROOT = '/checkout';

describe('readEnvFile', () => {
  it('reads an .env as Compose does: quotes, export, a trailing comment and filled-in names', () => {
    const text = [
      '# a comment', 'export A=1', "B='$A # kept'", 'C="${A}-two" # gone', 'D=${A}/x # gone', 'E=${MISSING:-fallback}', 'F=$HOME_DIR/y', 'G=a#b',
      'H=${A:+/srv/tyr-data}', 'I=${MISSING:+x}', 'J=${EMPTY:-e}', 'K=${EMPTY-e}', 'L=${A:?needed}',
      'M=${A:+${HOME_DIR}/dev}', 'N=${MISSING:-${A:+x-${A}}}-end', 'O=${unclosed',
    ].join('\n');
    expect(readEnvFile(text, { HOME_DIR: '/h', EMPTY: '' })).toEqual({
      A: '1', B: '$A # kept', C: '1-two', D: '1/x', E: 'fallback', F: '/h/y', G: 'a#b', H: '/srv/tyr-data', I: '', J: 'e', K: '', L: '1',
      M: '/h/dev', N: 'x-1-end', O: '${unclosed',
    });
  });
});

describe('buildTarget', () => {
  it('defaults to a project, ports and a data directory of its own', () => {
    const target = buildTarget({}, ROOT);
    expect(target).toMatchObject({
      project: 'tyr-build', database: 'track_regions', dbPort: 55532, backendPort: 5401,
      stateDir: '/checkout/.build/tyr-build', dataDir: '/checkout/.build/tyr-build/data', gate: 'off', dumpsFrom: 'newest', continent: null,
    });
  });

  it("reads none of the development stack's own variables, so a shell that sourced its .env still builds apart", () => {
    const target = buildTarget({ DB_PORT: '5432', STACK_NAME: 'tyr-ng', COMPOSE_PROJECT_NAME: 'track-your-regions', DATA_DIR: './data' }, ROOT);
    expect(target).toMatchObject({ project: 'tyr-build', dbPort: 55532, dataDir: '/checkout/.build/tyr-build/data' });
  });

  it.each([
    [{ BUILD_PROJECT: 'tyr-ng' }, /a name the development stack runs as/],
    [{ BUILD_PROJECT: 'track-your-regions' }, /a name the development stack runs as/],
    [{ BUILD_PROJECT: 'checkout' }, /a name the development stack runs as/],
    [{ BUILD_PROJECT: 'personal-dev', COMPOSE_PROJECT_NAME: 'personal-dev' }, /a name the development stack runs as/],
    [{ BUILD_PROJECT: 'personal-dev', STACK_NAME: 'personal-dev' }, /a name the development stack runs as/],
    [{ BUILD_PROJECT: 'Tyr Build' }, /Compose project name/],
    [{ BUILD_DB_PORT: '5432' }, /a port of the development stack/],
    [{ BUILD_BACKEND_PORT: '3001' }, /a port of the development stack/],
    [{ BUILD_BACKEND_PORT: '08' }, /a number from 1 to 65535/],
    [{ BUILD_DATA_DIR: './data' }, /development stack's data directory/],
    [{ BUILD_DATA_DIR: '/checkout/data/' }, /development stack's data directory/],
    [{ BUILD_DB_NAME: 'x; DROP' }, /database name/],
    [{ BUILD_DB_PASSWORD: "it's" }, /quote/],
    [{ BUILD_GATE: 'open' }, /off .* or keep/],
    [{ BUILD_DUMPS_FROM: 'disk' }, /newest .* or local/],
    [{ BUILD_GADM_CONTINENT: 'Oceania; rm' }, /a continent's name/],
  ])('refuses %o', (env, message) => {
    expect(() => buildTarget(env, ROOT)).toThrow(message);
  });

  describe('on a real checkout', () => {
    let root = null;
    afterEach(() => {
      if (root) rmSync(root, { recursive: true, force: true });
      root = null;
    });

    it("refuses a link to the development stack's data directory, and a directory that holds it", () => {
      root = mkdtempSync(join(tmpdir(), 'build-target-'));
      mkdirSync(join(root, 'data'));
      symlinkSync(join(root, 'data'), join(root, 'alias'));
      expect(() => buildTarget({ BUILD_DATA_DIR: 'alias' }, root)).toThrow(/is, or holds, the development stack's data directory/);
      expect(() => buildTarget({ BUILD_DATA_DIR: 'alias/build' }, root)).not.toThrow();
      expect(() => buildTarget({ BUILD_DATA_DIR: '.' }, root)).toThrow(/is, or holds, the development stack's data directory/);
    });

    it("refuses the data directory the development stack's DATA_DIR names, in the environment or in the checkout's .env", () => {
      root = mkdtempSync(join(tmpdir(), 'build-target-'));
      const devData = join(root, 'big-disk');
      expect(() => buildTarget({ DATA_DIR: devData, BUILD_DATA_DIR: devData }, root)).toThrow(/development stack's data directory/);
      writeFileSync(join(root, '.env'), `DB_NAME=track_regions\nDATA_DIR='${devData}'\n`);
      expect(() => buildTarget({ BUILD_DATA_DIR: devData }, root)).toThrow(/development stack's data directory/);
      expect(() => buildTarget({ BUILD_DATA_DIR: join(root, 'elsewhere') }, root)).not.toThrow();
      writeFileSync(join(root, '.env'), `DATA_DIR=${devData} # the big disk\n`);
      expect(() => buildTarget({ BUILD_DATA_DIR: devData }, root)).toThrow(/development stack's data directory/);
      writeFileSync(join(root, '.env'), `DISK=${root}\nDATA_DIR="\${DISK}/big-disk"\n`);
      expect(() => buildTarget({ BUILD_DATA_DIR: devData }, root)).toThrow(/development stack's data directory/);
      writeFileSync(join(root, '.env'), `DISK=1\nDATA_DIR=\${DISK:+${devData}}\n`);
      expect(() => buildTarget({ BUILD_DATA_DIR: devData }, root)).toThrow(/development stack's data directory/);
    });

    it("refuses the project name the checkout's .env gives the development stack", () => {
      root = mkdtempSync(join(tmpdir(), 'build-target-'));
      writeFileSync(join(root, '.env'), 'CUSTOM=1\nCOMPOSE_PROJECT_NAME=${CUSTOM:+personal-dev} # mine\nSTACK_NAME=${COMPOSE_PROJECT_NAME}-x\n');
      expect(() => buildTarget({ BUILD_PROJECT: 'personal-dev' }, root)).toThrow(/a name the development stack runs as/);
      expect(() => buildTarget({ BUILD_PROJECT: 'personal-dev-x' }, root)).toThrow(/a name the development stack runs as/);
      expect(() => buildTarget({ BUILD_PROJECT: 'tyr-build' }, root)).not.toThrow();
      writeFileSync(join(root, '.env'), 'CUSTOM=1\nPROJECT=nested-dev\nCOMPOSE_PROJECT_NAME=${CUSTOM:+${PROJECT}}\n');
      expect(() => buildTarget({ BUILD_PROJECT: 'nested-dev' }, root)).toThrow(/a name the development stack runs as/);
    });
  });

  it('takes a data directory elsewhere, a sample continent, the kept gates of a deployment and the copies on disk', () => {
    expect(buildTarget({ BUILD_DATA_DIR: '/srv/build-data', BUILD_GADM_CONTINENT: 'Oceania', BUILD_GATE: 'keep', BUILD_DUMPS_FROM: 'local' }, ROOT))
      .toMatchObject({ dataDir: '/srv/build-data', continent: 'Oceania', gate: 'keep', dumpsFrom: 'local' });
  });
});

describe('databaseVolume', () => {
  it('is the volume docker-compose.yml mounts for the cluster and declares', () => {
    const compose = readFileSync(repoFile('docker-compose.yml'), 'utf8');
    expect(compose.slice(compose.indexOf('\nvolumes:\n'))).toContain(`\n  ${databaseVolume(compose)}:`);
  });

  it('refuses a file whose db service keeps its cluster in no volume', () => {
    const elsewhere = 'services:\n  db:\n    image: x\n  backend:\n    volumes:\n      - data:/var/lib/postgresql\n';
    expect(() => databaseVolume(elsewhere)).toThrow(/no data volume/);
  });
});

describe('the stack environment', () => {
  it('names the project for Compose and for the container names, and the dumps directory inside the data mount', () => {
    const variables = stackVariables(buildTarget({ BUILD_PROJECT: 'tyr-build-2' }, ROOT));
    expect(variables).toMatchObject({
      COMPOSE_PROJECT_NAME: 'tyr-build-2', STACK_NAME: 'tyr-build-2', DB_HOST: 'localhost', DB_PORT: '55532',
      DATA_DIR: '/checkout/.build/tyr-build-2/data', DUMPS_DIR: '/app/data/dumps',
    });
  });

  it('writes each value quoted, one a line, as Compose and bash both read it', () => {
    expect(envFileText({ DB_NAME: 'track_regions', DATA_DIR: '/a b/data' })).toBe("DB_NAME='track_regions'\nDATA_DIR='/a b/data'\n");
  });
});
