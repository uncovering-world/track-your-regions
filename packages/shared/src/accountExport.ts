/**
 * The files a traveller downloads their own data as (#591): the name each is
 * saved under. The server names it in `Content-Disposition`, for a client that
 * follows the address; the web, which reads the answer through its own fetch
 * and saves it itself, names it here, since a header of another origin's
 * answer is not one a page can read.
 */
export type ExportFormat = 'json' | 'csv';

/**
 * `track-your-regions-2026-12-22.json`: the day it was made, in UTC, and no
 * word of whose it is, since a file's name is seen in more places than its
 * contents.
 */
export function exportFileName(madeAt: Date, format: ExportFormat): string {
  return `track-your-regions-${madeAt.toISOString().slice(0, 10)}.${format}`;
}
