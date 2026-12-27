/**
 * Finding an article in a Wikipedia's multistream file (ADR-0336). The file is
 * many bzip2 streams end to end, of a hundred pages each, and its index says of
 * every page at which byte its stream starts: `615:10:Anarchism`, the byte, the
 * page's id and its title. A stream ends where the next one starts, and the last
 * one where the file does. The indexes of the parts were joined into one with
 * the file, so its bytes only grow from line to line.
 */

import { SAMPLE_RECORDS, SHAPE_TOLERANCE, type DumpShape } from '../shapeCheck.js';
import { PageReader, unescapeXml, type DumpPage } from '../xmlPages.js';
import type { PeopleByTitle } from './lookedFor.js';

interface IndexEntry { offset: number; pageId: number; title: string }

/** A title may hold colons itself, `Mission: Impossible`, so only the first two part the line. */
const ENTRY = /^(\d+):(\d+):(.+)$/;

/** The page a line of the index names, its title as Wikidata writes it, or null for a line of another form. */
export function indexEntryOf(line: string): IndexEntry | null {
  const [, offset, pageId, title] = ENTRY.exec(line) ?? [];
  // The title is written as the XML file writes it, `Simon &amp; Garfunkel`.
  return title === undefined ? null : { offset: Number(offset), pageId: Number(pageId), title: unescapeXml(title) };
}

export const INDEX_SHAPE: DumpShape = {
  sample: SAMPLE_RECORDS, tolerance: SHAPE_TOLERANCE,
  rules: [{ missing: 'a page\'s byte, id and title are not where the build reads them', holds: line => ENTRY.test(line) }],
};

/** A stream of the file that holds the article of a person, or of several: its bytes, both ends inclusive, and whose article each page is. */
export interface Block {
  from: number;
  to: number;
  /** The person's item by the page's id. */
  pages: ReadonlyMap<number, string>;
}

/** Reads an index line by line, and tells which streams hold the articles looked for. */
export class BlockFinder {
  readonly blocks: Block[] = [];
  private readonly left: Map<string, string>;
  private from = -1;
  private pages = new Map<number, string>();

  constructor(people: PeopleByTitle) {
    this.left = new Map(people);
  }

  line(text: string): void {
    const entry = indexEntryOf(text);
    if (!entry) return;
    if (entry.offset !== this.from) {
      this.endAt(entry.offset);
      this.from = entry.offset;
    }
    const person = this.left.get(entry.title);
    if (person === undefined) return;
    this.left.delete(entry.title);
    this.pages.set(entry.pageId, person);
  }

  /** The index is read to its end: its last stream runs to the end of the file. */
  finish(fileBytes: number): void {
    this.endAt(fileBytes);
  }

  private endAt(next: number): void {
    if (next <= this.from) throw new Error(`The index goes back from byte ${this.from} to byte ${next}, so where a page's stream ends cannot be told`);
    if (this.pages.size === 0) return;
    this.blocks.push({ from: this.from, to: next - 1, pages: this.pages });
    this.pages = new Map();
  }
}

/** A page of a block that was looked for, and the person it is about. */
export interface FoundPage extends DumpPage { person: string }

/** The pages looked for in a block's text. One that is not there is a block that is not what the index says. */
export function pagesOfBlock(text: string, { from, pages }: Block): FoundPage[] {
  const found = new Map<number, FoundPage>();
  const reader = new PageReader((page) => {
    const person = pages.get(page.id);
    if (person !== undefined) found.set(page.id, { ...page, person });
  });
  for (const line of text.split('\n')) reader.line(line);
  const missing = [...pages.keys()].filter(id => !found.has(id));
  if (missing.length > 0) throw new Error(`The stream from byte ${from} does not hold page ${missing.join(', ')}, which the index says it does`);
  return [...found.values()];
}
