/**
 * A source that changed its format, caught at intake (#2077). A builder reads
 * a dump through code that leans on how the source writes it: the Wikidata
 * subset's first pass scans each line's text for the main snaks rather than
 * parsing it, and readership reads a page views line from its end. A source
 * that changes that layout does not fail such a read. It reads as nothing,
 * and the build keeps an empty or a thinned table as if the world had changed.
 *
 * So the build judges the first `sample` records of the file against the
 * shape its reader relies on before anything is written: each rule a builder
 * declares beside its reader (`wikidata/entityShape.ts`,
 * `readership/pageviewShape.ts`) says what one record must hold. A rule that
 * fails on more than `tolerance` of the records it applies to stops the build,
 * naming the dump, its date and what changed, as "wikidata-entities
 * 2026-11-12: a statement's item value is missed by the first pass's scan in
 * 4,812 of 5,000 records". The tolerance lets an odd record through: a format
 * change fails nearly every record, and a few odd ones never stop a build of
 * hours.
 *
 * A consumer that writes as it reads (readership stages its rows) is handed
 * the sample only once it is judged; one that writes nothing before its
 * commit (the subset's first pass) is handed it as it comes, since the
 * Wikidata dump's first 5,000 records weigh some 270 MB (the 2026-12-07
 * dump), more than is worth holding back for nothing.
 *
 * A dump's SQL tables need none: `InsertReader` (`wikipedia/sqlInsert.ts`)
 * already refuses a table whose columns changed before its first row.
 */

import type { DumpConsumer } from './read.js';
import type { DumpFile } from './catalog.js';
import { linesOf } from './wikidata/textLines.js';

/** One thing a record must hold for its reader to read it as the source means it. */
export interface ShapeRule {
  /** What the record fails to hold, as the refusal says it: "a statement's item value is missed by the first pass's scan". */
  missing: string;
  /** Whether the record holds it, or null where the rule does not apply to it (the JSON array's brackets). */
  holds(record: string): boolean | null;
}

export interface DumpShape {
  /** How many records, from the start of the file, are checked: the first several thousand. */
  sample: number;
  /** The share of the records a rule applies to that may fail it without stopping the build. */
  tolerance: number;
  rules: readonly ShapeRule[];
}

/**
 * How many records, from the start of a file, a shape judges. A builder that
 * writes as it reads holds them back until judged: readership's lines, a few
 * hundred kilobytes. Wikidata's first pass passes them on as they come, since
 * its first 5,000 entities weigh some 270 MB.
 */
export const SAMPLE_RECORDS = 5000;
/** One record in a hundred may be odd: a format change fails nearly all of them. */
export const SHAPE_TOLERANCE = 0.01;

export class ShapeChanged extends Error {}

/** The records judged so far, rule by rule: how many each applies to and how many fail it. */
class Tally {
  records = 0;
  private readonly applies: number[];
  private readonly fails: number[];

  constructor(private readonly shape: DumpShape) {
    this.applies = shape.rules.map(() => 0);
    this.fails = shape.rules.map(() => 0);
  }

  /** Every rule reads a record before the next record is read, so a rule may keep its last parse. */
  add(record: string): void {
    this.records += 1;
    this.shape.rules.forEach((rule, i) => {
      const held = rule.holds(record);
      if (held === null) return;
      this.applies[i] += 1;
      if (!held) this.fails[i] += 1;
    });
  }

  findings(): string[] {
    return this.shape.rules.flatMap((rule, i) => (this.fails[i] > this.applies[i] * this.shape.tolerance
      ? [`${rule.missing} in ${this.fails[i].toLocaleString('en')} of ${this.applies[i].toLocaleString('en')} records`]
      : []));
  }
}

/** The rules the records fail beyond the tolerance, as the refusal's words; none when the shape holds. */
export function shapeFindings(records: readonly string[], shape: DumpShape): string[] {
  const tally = new Tally(shape);
  for (const record of records) tally.add(record);
  return tally.findings();
}

/**
 * The consumer with the file's first records judged against the shape. A
 * shape that fails throws `ShapeChanged`, and `readDump` then aborts the
 * consumer, as on any of its failures; a file shorter than the sample is
 * judged on all of it before its commit. With `writesAsItReads` the records
 * are held back until they are judged and then handed on in the order read,
 * so a failed shape leaves nothing written; without it they are handed on as
 * they come.
 */
export function shapeChecked(
  consumer: DumpConsumer, file: DumpFile, shape: DumpShape, { writesAsItReads }: { writesAsItReads: boolean },
): DumpConsumer {
  const tally = new Tally(shape);
  let judged = false;
  const heldLines: string[] = [];
  const heldPieces: Array<{ text: Uint8Array; piece: number }> = [];

  const judge = async (): Promise<void> => {
    judged = true;
    const findings = tally.findings();
    if (findings.length > 0) throw new ShapeChanged(`${file.key} ${file.date}: ${findings.join('; ')}`);
    for (const line of heldLines.splice(0)) await consumer.line(line);
    for (const held of heldPieces.splice(0)) await consumer.chunk!(held.text, held.piece);
  };
  const sample = (records: readonly string[]): void => {
    for (const record of records) {
      if (tally.records >= shape.sample) return;
      tally.add(record);
    }
  };

  const checked: DumpConsumer = {
    async line(text) {
      if (judged) return consumer.line(text);
      sample([text]);
      if (writesAsItReads) heldLines.push(text);
      else await consumer.line(text);
      if (tally.records >= shape.sample) await judge();
    },
    async commit() {
      if (!judged) await judge();
      await consumer.commit();
    },
    abort: () => consumer.abort(),
  };
  if (consumer.chunk) {
    checked.chunk = async (text, piece) => {
      if (judged) return consumer.chunk!(text, piece);
      sample(linesOf(text));
      if (writesAsItReads) heldPieces.push({ text, piece });
      else await consumer.chunk!(text, piece);
      if (tally.records >= shape.sample) await judge();
    };
  }
  if (consumer.lineCount) checked.lineCount = () => consumer.lineCount!();
  return checked;
}
