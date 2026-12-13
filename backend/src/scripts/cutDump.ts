/**
 * Cuts small pieces of Wikimedia dumps that keep their real format
 * (#2077): every line that is not a row is kept as the dump wrote it, so the
 * header, the table's `CREATE TABLE`, the comments and the `LOCK TABLES` lines
 * stay, and of the rows only those the cut keeps. Wikimedia's dumps write one
 * row a line since 2026, each ended by a comma and a statement's last by a
 * semicolon (`sqlInsert.ts`), so a kept row is ended again by where it now
 * stands, and a statement that keeps no row is left out whole.
 *
 * What each cut keeps, and from which file, is the manifest committed beside
 * the cuts (`services/dumps/cuts/cuts.json`): a row is kept where it starts
 * with one of the cut's `starts` (a page's id, `(1565,`) or holds one of its
 * `holds` (an item or a title between its commas, `,'Q2540426',`). The rules
 * are plain text, never a pattern.
 *
 * A cut of the Wikidata entities dump names its `items` instead: the dump is
 * one JSON array, an entity a line, each line ended by a comma but the last,
 * and the cut keeps the array's brackets and the lines of the entities it
 * names, the last of them written without its comma. The output is gzip, as the dump is, and the
 * same copy always cuts the same bytes, since Node writes no time into a gzip
 * header.
 *
 *   DUMPS_DIR=/path/to/dumps npx tsx src/scripts/cutDump.ts [dump file name …]
 *
 * With no name every cut of the manifest is made; a name makes only the cut of
 * that dump, for a machine that holds some of the dumps.
 */

import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline as connect, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

/**
 * A row line of a dump's `INSERT`: an opening parenthesis, ended by `),` or `);`.
 * A row's free text may hold U+2028 or U+2029, which the dump does not escape
 * and the line reader does not split on, so `.` matches them too (`s`).
 */
const ROW = /^\(.*\)[,;]$/s;

/** The cuts, beside the specs that read them. */
const CUTS = join(import.meta.dirname, '..', 'services', 'dumps', 'cuts');

/** One cut of the manifest: the dump's file, the directory of the cuts it goes in, and the rows it keeps. */
export interface Cut {
  dir: string;
  file: string;
  starts?: string[];
  holds?: string[];
  /** For the entities dump: the ids of the entities kept, `Q4176` or `P31`. */
  items?: string[];
}

/** A line cutter: each call hands back the lines it can write now, `end` what is left, `isRow` what it counts. */
interface LineCutter {
  line(text: string): string[];
  end(): string[];
  isRow(text: string): boolean;
}

/** Whether a cut keeps a row: it starts with one of `starts` or holds one of `holds`. A cut naming neither keeps none. */
export function keeps(cut: Pick<Cut, 'starts' | 'holds'>): (row: string) => boolean {
  const starts = cut.starts ?? [];
  const holds = cut.holds ?? [];
  return row => starts.some(start => row.startsWith(start)) || holds.some(held => row.includes(held));
}

/**
 * A cut read a line at a time: each call hands back the lines it can write
 * now, and `end` what is left once the dump ends. A statement's rows are held
 * until it ends, since only then is its last kept row known.
 */
function cutter(keep: (row: string) => boolean): LineCutter {
  let statement: { head: string; rows: string[] } | null = null;
  const close = (): string[] => {
    const held = statement;
    statement = null;
    if (!held || held.rows.length === 0) return [];
    return [held.head, ...held.rows.map((row, i) => `${row}${i === held.rows.length - 1 ? ';' : ','}`)];
  };
  return {
    line(text) {
      if (text.startsWith('INSERT INTO ')) {
        const done = close();
        statement = { head: text, rows: [] };
        return done;
      }
      if (statement && ROW.test(text)) {
        if (keep(text)) statement.rows.push(text.slice(0, -1));
        return text.endsWith(';') ? close() : [];
      }
      return [...close(), text];
    },
    end: close,
    isRow: text => ROW.test(text),
  };
}

/** An entity line's id: `{"type":"item","id":"Q4176",…` or `{"type":"property","datatype":"…","id":"P31",…`. */
function entityId(text: string): string | null {
  if (!text.startsWith('{"type":"')) return null;
  const at = text.indexOf('"id":"');
  if (at < 0) return null;
  const end = text.indexOf('"', at + 6);
  return end < 0 ? null : text.slice(at + 6, end);
}

/**
 * The entities dump read a line at a time: the brackets are kept, and the
 * lines of the entities named. A kept line is held until the next one comes,
 * since only then is it known whether it is the last and loses its comma.
 */
function entityCutter(ids: ReadonlySet<string>): LineCutter {
  let held: string | null = null;
  const bare = (text: string) => (text.endsWith(',') ? text.slice(0, -1) : text);
  const flush = (): string[] => {
    const last = held;
    held = null;
    return last === null ? [] : [bare(last)];
  };
  return {
    line(text) {
      if (text === ']') return [...flush(), text];
      const id = entityId(text);
      if (id === null) return [text];
      if (!ids.has(id)) return [];
      const before = held;
      held = text;
      return before === null ? [] : [`${bare(before)},`];
    },
    end: flush,
    isRow: text => entityId(text) !== null,
  };
}

/** The lines of a cut of the entities dump: the brackets, and the lines of `ids`, the last of them with no comma. */
export function cutEntities(lines: readonly string[], ids: readonly string[]): string[] {
  const cut = entityCutter(new Set(ids));
  return [...lines.flatMap((line) => cut.line(line)), ...cut.end()];
}

/**
 * The lines of a cut: `lines` with the rows `keep` refuses left out, and the
 * `INSERT` lines of statements that keep no row with them. A row's own ending
 * is written again: a comma, or the semicolon where it is the last its
 * statement keeps.
 */
export function cutLines(lines: readonly string[], keep: (row: string) => boolean): string[] {
  const cut = cutter(keep);
  return [...lines.flatMap((line) => cut.line(line)), ...cut.end()];
}

/** Cut one dump of `dumpsDir` into its place among the cuts, and say how many rows it kept. */
async function cutOne(dumpsDir: string, cut: Cut): Promise<string> {
  const lines = cut.items ? entityCutter(new Set(cut.items)) : cutter(keeps(cut));
  let read = 0;
  let kept = 0;
  const rows = (out: string[]) => out.filter((text) => lines.isRow(text)).length;
  async function* cutText(): AsyncGenerator<string> {
    // Joined by a pipeline rather than `.pipe()`, so a missing dump fails the read instead of the process.
    const input = connect(createReadStream(join(dumpsDir, cut.file)), createGunzip(), () => {});
    const reader = createInterface({ input, crlfDelay: Infinity });
    for await (const line of reader) {
      if (lines.isRow(line)) read += 1;
      const out = lines.line(line);
      kept += rows(out);
      if (out.length) yield `${out.join('\n')}\n`;
    }
    const rest = lines.end();
    kept += rows(rest);
    if (rest.length) yield `${rest.join('\n')}\n`;
  }
  // The committed cut is replaced only by a whole new one: a missing or damaged dump leaves it as it was.
  const target = join(CUTS, cut.dir, cut.file);
  const partial = `${target}.partial`;
  try {
    await pipeline(Readable.from(cutText()), createGzip({ level: 9 }), createWriteStream(partial));
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
  await rename(partial, target);
  return `${cut.dir}/${cut.file}: ${kept} rows of ${read}`;
}

async function main(): Promise<void> {
  const dumpsDir = process.env.DUMPS_DIR;
  if (!dumpsDir) {
    console.error('DUMPS_DIR names the directory holding the dumps to cut');
    process.exit(2);
  }
  const manifest = JSON.parse(await readFile(join(CUTS, 'cuts.json'), 'utf8')) as Cut[];
  const named = new Set(process.argv.slice(2));
  const unknown = [...named].filter(name => !manifest.some(cut => cut.file === name));
  if (unknown.length > 0) {
    console.error(`No cut of the manifest is made from ${unknown.join(', ')}`);
    process.exit(2);
  }
  for (const cut of manifest) {
    if (named.size === 0 || named.has(cut.file)) console.log(await cutOne(dumpsDir, cut));
  }
}

if (process.argv[1]?.endsWith('cutDump.ts')) await main();
