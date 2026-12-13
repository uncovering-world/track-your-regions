#!/usr/bin/env node
/**
 * The GeoPackage of GADM's release already on this machine, which the GADM
 * load commands read before they fetch the zip (#2961). `db-cli.sh` asks it
 * which file to use: it prints the file's path on stdout, prints nothing when
 * no file is there (the commands then hold the zip as before, downloading it
 * where it is missing), and exits 3 when a file it was given or found is not
 * the release, saying why on stderr. Any other exit is a failure of its own,
 * which the shell reports as it is.
 *
 * A file is GADM 4.1's when it has the release's exact size and its one
 * feature layer is `gadm_410`, read from `gpkg_contents` with the file opened
 * read-only. A name alone is never enough: a file in the dumps directory
 * called `gadm_410.gpkg` is checked like any other.
 *
 * The file is read where it is: `db-cli.sh` mounts it read-only into the
 * loader. GADM's terms (https://gadm.org/license.html) forbid passing it on,
 * so its path is never written to a dump, and the file is never copied.
 */

import { realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

/** GADM 4.1's world GeoPackage, `gadm_410.gpkg` in `gadm_410-gpkg.zip`, released 2022-07-16. */
export const GADM_RELEASE = { size: 2_759_749_632, layer: 'gadm_410' };

/**
 * Where a GeoPackage is looked for, in order: the path the operator named,
 * then the deployment folder, then the dumps directory on this machine.
 */
export function candidates({ named, projectRoot, hostDumpsDir }) {
  if (named) return [{ path: resolve(named), named: true }];
  return [
    { path: join(projectRoot, 'deployment', 'gadm_410.gpkg'), named: false },
    ...(hostDumpsDir ? [{ path: join(hostDumpsDir, 'gadm_410.gpkg'), named: false }] : []),
  ];
}

/** Why the file is not the release, or null when it is. */
export function refusal(path, release = GADM_RELEASE) {
  const { size } = statSync(path);
  if (size !== release.size) {
    return `${path} is ${size} bytes; GADM's release (${release.layer}) is ${release.size}`;
  }
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    const layers = db.prepare("SELECT table_name FROM gpkg_contents WHERE data_type = 'features'").all();
    const names = layers.map(row => row.table_name);
    if (names.length !== 1 || names[0] !== release.layer) {
      return `${path} holds the layers [${names.join(', ')}]; GADM's release holds one, ${release.layer}`;
    }
    return null;
  } catch (err) {
    return `${path} is not a GeoPackage that can be read (${err instanceof Error ? err.message : err})`;
  } finally {
    db?.close();
  }
}

/**
 * The GeoPackage to use: `{ path }` for a file that is the release,
 * `{ path: null }` when none is there, `{ refused }` when one is there and is
 * not. A file the operator named must exist; a known place may be empty.
 */
export function chooseGpkg(options, release = GADM_RELEASE) {
  for (const { path, named } of candidates(options)) {
    let exists;
    try {
      exists = statSync(path).isFile();
    } catch {
      exists = false;
    }
    if (!exists) {
      if (named) return { refused: `GADM_GPKG names ${path}, and no file is there` };
      continue;
    }
    const why = refusal(path, release);
    return why ? { refused: why } : { path };
  }
  return { path: null };
}

function main() {
  const [projectRoot, hostDumpsDir] = process.argv.slice(2);
  if (!projectRoot) {
    console.error('Usage: gadm-gpkg.mjs <project root> [<dumps directory on this machine>]');
    process.exit(2);
  }
  const chosen = chooseGpkg({ named: process.env.GADM_GPKG, projectRoot, hostDumpsDir });
  if (chosen.refused) {
    console.error(chosen.refused);
    process.exit(3);
  }
  if (chosen.path) process.stdout.write(`${chosen.path}\n`);
}

/**
 * Whether the module at `moduleUrl` is the one node was asked to run. The URL
 * is percent-decoded and the path node was given is resolved through its
 * links, since the loader names the main module by its real path: a checkout
 * under a symlink, or with a space in its path, would otherwise never run.
 */
export function invokedDirectly(moduleUrl, argvPath) {
  if (!argvPath) return false;
  try {
    return fileURLToPath(moduleUrl) === realpathSync(argvPath);
  } catch {
    return false;
  }
}

if (invokedDirectly(import.meta.url, process.argv[1])) main();
