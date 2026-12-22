import { describe, expect, it } from 'vitest';
import { INSTALL_SCRIPTS, READ_BY_HAND, allowed, packagesOf, readTree, staleReadings } from './audit-npm.mjs';
import { behind, pinsOf } from './deps-age.mjs';

const OFF = '# why\nignore-scripts=true\n';
const lockfile = (packages) => ({ packages: { '': { name: 'tree' }, ...packages } });
const mit = { version: '1.0.0', license: 'MIT' };

/** What the dependency gate reads from the lockfiles alone (ADR-0297). */
describe('an npm tree', () => {
  it('passes with every script named and off, and every licence allowed', () => {
    const tree = {
      lockfile: lockfile({ 'node_modules/esbuild': { ...mit, hasInstallScript: true }, 'node_modules/pg': mit }),
      manifest: { scripts: { build: 'tsc', preview: 'vite preview' } },
      npmrc: OFF,
    };
    expect(readTree(tree)).toEqual([]);
  });

  it('stops a package that gained an install script, whatever the settings', () => {
    const problems = readTree({
      lockfile: lockfile({ 'node_modules/a/node_modules/@b/c': { ...mit, hasInstallScript: true } }), manifest: {}, npmrc: OFF,
    });
    expect(problems).toEqual(['@b/c@1.0.0 runs a script while it installs: read it, then name it in INSTALL_SCRIPTS']);
  });

  it('stops a named one in a tree whose scripts are on, or only commented off', () => {
    const [name] = Object.keys(INSTALL_SCRIPTS);
    const tree = { lockfile: lockfile({ [`node_modules/${name}`]: { ...mit, hasInstallScript: true } }), manifest: {} };
    for (const npmrc of ['', '#ignore-scripts=true\n', 'ignore-scripts=false\n']) {
      expect(readTree({ ...tree, npmrc })).toHaveLength(1);
    }
  });

  it('stops a script of our own that npm would silently skip', () => {
    const scripts = { build: 'tsc', prebuild: 'rm -r dist', prepare: 'hooks', preview: 'vite preview', postcss: 'x' };
    const problems = readTree({ lockfile: lockfile({}), manifest: { scripts }, npmrc: OFF });
    expect(problems.map((problem) => problem.match(/"(.*)"/)[1])).toEqual(['prebuild', 'prepare']);
    expect(readTree({ lockfile: lockfile({}), manifest: { scripts }, npmrc: '' })).toEqual([]);
  });

  it('stops a licence that is missing, misspelt or not on the list', () => {
    const of = (license) => readTree({ lockfile: lockfile({ 'node_modules/x': { version: '1.0.0', license } }), manifest: {}, npmrc: OFF });
    expect(of('MIT')).toEqual([]);
    expect(of(undefined)[0]).toContain('states no licence');
    for (const license of ['AGPL-3.0-only', 'GPL-3.0-or-later', 'BDS-3-Clause', 'SEE LICENSE IN LICENSE', 'UNLICENSED']) {
      expect(of(license)[0]).toContain(`under "${license}"`);
    }
  });
});

describe('a licence expression', () => {
  it('needs one side of an OR and every side of an AND', () => {
    expect(allowed('(GPL-3.0-only OR MIT)')).toBe(true);
    expect(allowed('Apache-2.0 AND LGPL-3.0-or-later AND MIT')).toBe(true);
    expect(allowed('Apache-2.0 AND GPL-3.0-only')).toBe(false);
    // One nested deeper is read by a person.
    expect(allowed('(MIT AND (GPL-3.0-only OR ISC))')).toBe(false);
  });
});

describe('a licence read by hand', () => {
  const entry = (id, license) => {
    const at = id.lastIndexOf('@');
    return [`node_modules/${id.slice(0, at)}`, { version: id.slice(at + 1), license }];
  };

  it('stands while its version is installed and states nothing usable', () => {
    const held = lockfile(Object.fromEntries(Object.keys(READ_BY_HAND).map((id) => entry(id, undefined))));
    expect(staleReadings([held])).toEqual([]);
  });

  it('is asked for again when the version moved or states a licence itself', () => {
    const [first, ...rest] = Object.keys(READ_BY_HAND);
    const others = rest.map((id) => entry(id, undefined));
    expect(staleReadings([lockfile(Object.fromEntries(others))])).toHaveLength(1);
    expect(staleReadings([lockfile(Object.fromEntries([...others, entry(first, 'MIT')]))])).toHaveLength(1);
  });
});

it('leaves a linked folder of ours out of a tree', () => {
  const packages = packagesOf(lockfile({
    'node_modules/@tyr/shared': { resolved: '../packages/shared', link: true }, '../packages/shared': { version: '0.0.0' }, 'node_modules/pg': mit,
  }));
  expect(packages.map((entry) => entry.name)).toEqual(['pg']);
});

describe('the age of a dependency', () => {
  it('tells a major version behind from a smaller step', () => {
    expect([behind('4.22.3', '5.3.0'), behind('5.1.0', '5.3.0'), behind('5.3.0', '5.3.0')]).toEqual(['major', 'minor', null]);
  });

  it('reads the pins of a requirements source, comments and extras left out', () => {
    expect(pinsOf('# numpy==1.0\nuvicorn[standard]==0.46.0\ntorch==2.14.1 ; x\n')).toEqual([['uvicorn', '0.46.0'], ['torch', '2.14.1']]);
  });
});
