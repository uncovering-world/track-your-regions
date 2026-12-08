/**
 * The directory the backend serves at `/images` with no authentication
 * (`index.ts`), and whether a path lies inside it. A dump kept there would be
 * served too, and GADM's licence forbids passing its file on (#2075), so
 * `dumpsDir()` refuses a `DUMPS_DIR` this answers yes for, symbolic links
 * followed where the path exists.
 */

import { realpathSync } from 'node:fs';
import { join, relative, resolve, isAbsolute, sep } from 'node:path';

export const IMAGES_DIR = join(process.cwd(), 'data', 'images');

/** The path with its links resolved where it exists, else as written. */
function real(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * Whether `dir` is the served images directory or lies under it. Outside means
 * a first path segment of exactly `..`: a child named `..dumps` is inside.
 */
export function liesUnderServedImages(dir: string, imagesDir: string = IMAGES_DIR): boolean {
  const rel = relative(real(imagesDir), real(dir));
  const climbsOut = rel === '..' || rel.startsWith(`..${sep}`);
  return !climbsOut && !isAbsolute(rel);
}
