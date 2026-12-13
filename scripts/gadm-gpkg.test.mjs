import { mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GADM_RELEASE, chooseGpkg, invokedDirectly } from './gadm-gpkg.mjs';

/**
 * A GeoPackage's table of contents with the given feature layers: the part of
 * the format the check reads. The release's size is taken from the file built
 * here, since a 2.76 GB fixture is not.
 */
function gpkg(path, layers) {
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE gpkg_contents (table_name TEXT PRIMARY KEY, data_type TEXT NOT NULL)');
  const insert = db.prepare("INSERT INTO gpkg_contents VALUES (?, 'features')");
  for (const layer of layers) {
    db.exec(`CREATE TABLE ${layer} (fid INTEGER PRIMARY KEY)`);
    insert.run(layer);
  }
  db.close();
  return path;
}

describe('the GeoPackage the GADM commands read', () => {
  let root;
  let dumps;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'gadm-gpkg-'));
    mkdirSync(join(root, 'deployment'));
    dumps = join(root, 'data', 'dumps');
    mkdirSync(dumps, { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const releaseOf = path => ({ ...GADM_RELEASE, size: statSync(path).size });

  it('uses the release in the deployment folder, so nothing is downloaded', () => {
    const file = gpkg(join(root, 'deployment', 'gadm_410.gpkg'), ['gadm_410']);
    expect(chooseGpkg({ projectRoot: root, hostDumpsDir: dumps }, releaseOf(file))).toEqual({ path: file });
  });

  it('uses the release in the dumps directory when the deployment folder has none', () => {
    const file = gpkg(join(dumps, 'gadm_410.gpkg'), ['gadm_410']);
    expect(chooseGpkg({ projectRoot: root, hostDumpsDir: dumps }, releaseOf(file))).toEqual({ path: file });
  });

  it('uses the file the operator names before any known place', () => {
    gpkg(join(root, 'deployment', 'gadm_410.gpkg'), ['gadm_410']);
    const named = gpkg(join(root, 'elsewhere.gpkg'), ['gadm_410']);
    expect(chooseGpkg({ named, projectRoot: root, hostDumpsDir: dumps }, releaseOf(named))).toEqual({ path: named });
  });

  it('answers no file when none is there, so the command downloads as before', () => {
    expect(chooseGpkg({ projectRoot: root, hostDumpsDir: dumps })).toEqual({ path: null });
  });

  it('refuses a file of another size, naming it, and never falls through to a download', () => {
    const file = gpkg(join(root, 'deployment', 'gadm_410.gpkg'), ['gadm_410']);
    const chosen = chooseGpkg({ projectRoot: root, hostDumpsDir: dumps });
    expect(chosen.refused).toContain(file);
    expect(chosen.refused).toContain(`${GADM_RELEASE.size}`);
  });

  it('refuses a file of the right size whose layer is not the release', () => {
    const file = gpkg(join(dumps, 'gadm_410.gpkg'), ['gadm_36']);
    const chosen = chooseGpkg({ projectRoot: root, hostDumpsDir: dumps }, releaseOf(file));
    expect(chosen.refused).toContain('[gadm_36]');
  });

  it('refuses a file of the right size that holds a second layer', () => {
    const file = gpkg(join(dumps, 'gadm_410.gpkg'), ['gadm_410', 'extra']);
    expect(chooseGpkg({ projectRoot: root, hostDumpsDir: dumps }, releaseOf(file)).refused).toContain('[gadm_410, extra]');
  });

  it('refuses a file of the right size that is not a GeoPackage', () => {
    const file = join(root, 'deployment', 'gadm_410.gpkg');
    writeFileSync(file, 'not sqlite at all, padded '.repeat(200));
    expect(chooseGpkg({ projectRoot: root, hostDumpsDir: dumps }, releaseOf(file)).refused).toContain('not a GeoPackage');
  });

  it('refuses a named path with no file, rather than downloading', () => {
    const named = join(root, 'missing.gpkg');
    expect(chooseGpkg({ named, projectRoot: root, hostDumpsDir: dumps }).refused).toContain(named);
  });
});

describe('whether the script was run directly', () => {
  let root;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'gadm main #% é-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('knows itself in a path with a space, a #, a % and a non-ASCII letter', () => {
    const file = join(root, 'gadm-gpkg.mjs');
    writeFileSync(file, '');
    expect(invokedDirectly(pathToFileURL(file).href, file)).toBe(true);
  });

  it('knows itself when node was given a path through a symlink', () => {
    const real = join(root, 'real');
    mkdirSync(real);
    writeFileSync(join(real, 'gadm-gpkg.mjs'), '');
    symlinkSync(real, join(root, 'link'));
    expect(invokedDirectly(pathToFileURL(join(real, 'gadm-gpkg.mjs')).href, join(root, 'link', 'gadm-gpkg.mjs'))).toBe(true);
  });

  it('is not the main module when imported by another', () => {
    const file = join(root, 'gadm-gpkg.mjs');
    writeFileSync(file, '');
    expect(invokedDirectly(pathToFileURL(file).href, join(root, 'other.mjs'))).toBe(false);
    expect(invokedDirectly(pathToFileURL(file).href, undefined)).toBe(false);
  });
});
