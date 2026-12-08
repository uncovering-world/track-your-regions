/**
 * The GADM copy `npm run db:load-gadm` loads (#2075): the verified copy of
 * GADM's GeoPackage zip in `DUMPS_DIR`, fetched first by the dump pipeline's
 * own code where none is there, with or without a terminal. `db-cli.sh` runs
 * this in a one-off backend container, reads the path it prints on stdout,
 * and mounts the dumps directory into the loader's container to read it
 * there. Progress goes to stderr, so stdout carries the path alone.
 *
 * The copy stays in the dumps directory: GADM's terms forbid passing the file
 * on, so it is never served, never copied out, and never in a public dump.
 */

import { holdCopy } from '../services/dumps/heldCopies.js';

const MB = 1024 * 1024;

/** The verified copy's path in `DUMPS_DIR`, fetched first where none is there. */
export async function gadmCopyPath(signal: AbortSignal, say: (line: string) => void = () => undefined): Promise<string> {
  let shown = 0;
  const held = await holdCopy('gadm', {
    runner: 'script:load-gadm',
    signal,
    onProgress: downloaded => {
      if (downloaded - shown < 100 * MB) return;
      shown = downloaded;
      say(`Downloaded ${Math.round(downloaded / MB)} MB of GADM's GeoPackage...`);
    },
  });
  say(held.fetched ? `Fetched and verified ${held.file.fileName}` : `Using the verified copy ${held.file.fileName}`);
  return held.path;
}

async function main(): Promise<void> {
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort(new Error('Stopped.')));
  process.once('SIGTERM', () => controller.abort(new Error('Stopped.')));
  const path = await gadmCopyPath(controller.signal, line => console.error(line));
  process.stdout.write(`${path}\n`);
  process.exit(0);
}

// Only run main() when invoked directly (extension-agnostic: works under tsx
// and a compiled build), not when imported by tests.
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
