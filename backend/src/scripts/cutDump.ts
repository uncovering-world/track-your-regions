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
 * names, the last of them written without its comma.
 *
 * A month of page views (`pageviews-YYYYMM-user.bz2`) has no statements: every
 * line is a row, one article's month in one way of reading it, and a line is
 * kept where it starts with one of the cut's `starts` (an edition and a title,
 * `en.wikipedia Cologne_Cathedral `).
 *
 * The output is compressed as the dump is, gzip or bzip2, and the same copy
 * always cuts the same bytes, since neither Node's gzip nor bzip2 writes a
 * time into what it writes.
 *
 *   DUMPS_DIR=/path/to/dumps npx tsx src/scripts/cutDump.ts [dump file name …]
 *
 * With no name every cut of the manifest is made; a name makes only the cut of
 * that dump, for a machine that holds some of the dumps.
 */

import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline as connect, Duplex, Readable } from 'node:stream';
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

/** A dump of plain lines, such as a month of page views: every line is a row, and kept or not on its own. */
function plainCutter(keep: (row: string) => boolean): LineCutter {
  return { line: (text) => (keep(text) ? [text] : []), end: () => [], isRow: () => true };
}

/** The lines of a cut of a dump of plain lines: those `keep` keeps, in the dump's order. */
export function cutPlain(lines: readonly string[], keep: (row: string) => boolean): string[] {
  const cut = plainCutter(keep);
  return [...lines.flatMap((line) => cut.line(line)), ...cut.end()];
}

/** How a cut reads its dump's lines: the entities it names, a SQL dump's rows, or plain lines. */
function cutterOf(cut: Cut): LineCutter {
  if (cut.items) return entityCutter(new Set(cut.items));
  return cut.file.endsWith('.sql.gz') ? cutter(keeps(cut)) : plainCutter(keeps(cut));
}

/** A codec as a stream, and its verdict: a bzip2 child's exit code says whether it read or wrote the whole stream. */
interface Codec {
  stream: Duplex;
  done: Promise<void>;
}

/**
 * bzip2 through its child process, by its absolute path, as `read.ts` reads
 * it: Node has no bzip2 of its own.
 */
function bzip2(args: string[]): Codec {
  const child = spawn('/usr/bin/bzip2', args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
  const done = new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`bzip2 ${args.join(' ')} failed (${code}): ${stderr.trim()}`))));
  });
  // The child may fail while the pipeline still runs, before the cut awaits its verdict: handled here, so that
  // failure cannot end the process before the cut removes its partial file, and still rejects where it is awaited.
  done.catch(() => undefined);
  return { stream: Duplex.from({ writable: child.stdin, readable: child.stdout }), done };
}

/** The codecs of a dump's compression, its name's last extension: bzip2 for `.bz2`, gzip for the rest. */
function codecsOf(file: string): { decode: Codec; encode: Codec } {
  if (file.endsWith('.bz2')) return { decode: bzip2(['-dc']), encode: bzip2(['-9c']) };
  return { decode: { stream: createGunzip(), done: Promise.resolve() }, encode: { stream: createGzip({ level: 9 }), done: Promise.resolve() } };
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
  const lines = cutterOf(cut);
  const { decode, encode } = codecsOf(cut.file);
  let read = 0;
  let kept = 0;
  const rows = (out: string[]) => out.filter((text) => lines.isRow(text)).length;
  async function* cutText(): AsyncGenerator<string> {
    // Joined by a pipeline rather than `.pipe()`, so a missing dump fails the read instead of the process.
    const input = connect(createReadStream(join(dumpsDir, cut.file)), decode.stream, () => {});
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
    await pipeline(Readable.from(cutText()), encode.stream, createWriteStream(partial));
    await Promise.all([decode.done, encode.done]);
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
