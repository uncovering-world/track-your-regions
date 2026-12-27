/**
 * How long an article is, and which of a person's are kept (ADR-0336 decision
 * 3). Length is the letters of the prose: bytes would favour Cyrillic, with two
 * to a letter, and references, templates and tables may be half an article's
 * wikitext, and tell of no place.
 */

import { PERSON_EDITIONS, type PersonEdition } from './editions.js';

type Mark = 'ref' | 'template' | 'table';

/** What opens or closes a part that is no prose. `{{foo|}}` ends a template, so a table's end is none where a brace follows it. */
const MARKS = /<!--|<ref\b[^<>]*>|<\/ref\s*>|\{\{|\}\}|\{\||\|\}(?!\})/gi;
const COMMENT_END = '-->';

/** What a mark of `MARKS` opens or closes. A reference that ends in its own tag, `<ref name="a" />`, is whole. */
function readMark(mark: string): { kind: Mark; does: 'opens' | 'closes' | 'whole' } {
  switch (mark) {
    case '{{': return { kind: 'template', does: 'opens' };
    case '}}': return { kind: 'template', does: 'closes' };
    case '{|': return { kind: 'table', does: 'opens' };
    case '|}': return { kind: 'table', does: 'closes' };
    default: break;
  }
  if (mark.startsWith('</')) return { kind: 'ref', does: 'closes' };
  return { kind: 'ref', does: mark.endsWith('/>') ? 'whole' : 'opens' };
}

/** The parts of a wikitext that are no prose, in order and apart from one another. */
class Asides {
  readonly ranges: { from: number; to: number }[] = [];
  private readonly open: { kind: Mark; at: number }[] = [];
  private readonly waiting: Record<Mark, number> = { ref: 0, template: 0, table: 0 };

  opened(kind: Mark, at: number): void {
    this.open.push({ kind, at });
    this.waiting[kind] += 1;
  }

  /** The nearest part of its kind ends, and with it whatever was left open inside. An end of nothing is text. */
  closed(kind: Mark, end: number): void {
    if (this.waiting[kind] === 0) return;
    for (let part = this.open.pop(); part; part = this.open.pop()) {
      this.waiting[part.kind] -= 1;
      if (part.kind === kind) {
        this.add(part.at, end);
        return;
      }
    }
  }

  /** A part swallows those that stood inside it. */
  add(from: number, to: number): void {
    while (this.ranges.length > 0 && this.ranges.at(-1)!.from >= from) this.ranges.pop();
    this.ranges.push({ from, to });
  }
}

/** The text without its references, templates, tables and comments. One that is never closed is left in: it would swallow the rest of the article. */
export function proseOf(wikitext: string): string {
  const asides = new Asides();
  const marks = new RegExp(MARKS);
  let comments = true;
  for (let found = marks.exec(wikitext); found; found = marks.exec(wikitext)) {
    if (found[0] === '<!--') {
      const end: number = comments ? wikitext.indexOf(COMMENT_END, marks.lastIndex) : -1;
      comments = end >= 0;
      if (!comments) continue;
      // Nothing inside a comment is a mark.
      marks.lastIndex = end + COMMENT_END.length;
      asides.add(found.index, marks.lastIndex);
      continue;
    }
    const { kind, does } = readMark(found[0]);
    if (does === 'opens') asides.opened(kind, found.index);
    else if (does === 'closes') asides.closed(kind, marks.lastIndex);
    else asides.add(found.index, marks.lastIndex);
  }
  let at = 0;
  const kept = asides.ranges.map(({ from, to }) => {
    const prose = wikitext.slice(at, from);
    at = to;
    return prose;
  });
  return [...kept, wikitext.slice(at)].join(' ');
}

/** How many letters of any script the prose of an article holds. */
export function lettersOf(wikitext: string): number {
  return proseOf(wikitext).match(/\p{L}/gu)?.length ?? 0;
}

/** An article as the choice between a person's sees it. */
export interface Measured {
  person: string;
  wiki: PersonEdition;
  letters: number;
}

/** How many of a person's articles are kept. */
const KEPT_OF_A_PERSON = 2;

/** The longest two articles of each person; of two equally long, that of the edition named first. */
export function longestOfEach(articles: readonly Measured[]): Measured[] {
  const byPerson = new Map<string, Measured[]>();
  for (const article of articles) byPerson.set(article.person, [...(byPerson.get(article.person) ?? []), article]);
  return [...byPerson.values()].flatMap(theirs => theirs
    .sort((a, b) => b.letters - a.letters || PERSON_EDITIONS.indexOf(a.wiki) - PERSON_EDITIONS.indexOf(b.wiki))
    .slice(0, KEPT_OF_A_PERSON));
}
