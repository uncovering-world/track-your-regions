/**
 * What of a place's English Wikipedia article is sent to Jev to say in which
 * year the place was finished, and which years it may answer with (#3477,
 * ADR-0362).
 *
 * The article's table of facts (its infobox) holds most finishing years, so
 * its telling lines go first, then the article's opening, then the later
 * sentences that name a year beside a word of building, in their order, up to
 * a length. The years offered are those of the text sent, so an answer is
 * always a year the article gives.
 *
 * The words, the order and the lengths are the measured ones: a change of any
 * moves `ARTICLE_YEAR_QUESTION_VERSION` and is measured again
 * (`npm run article-years:measure -- --ask`). The text is anybody's, so every
 * pattern is bounded or stops at the next opening of its own.
 */

import { plainWikitext } from '../partYears/passages.js';

/** The most sent of one article, in characters. */
const SENT_CHARS = 6000;
/** How much of the article's opening is sent whatever it says. */
const OPENING_CHARS = 1500;
/** The most of one sentence, and of one line of the table of facts. */
const SENTENCE_CHARS = 500;
const FACT_CHARS = 160;
/** The most lines sent of the table of facts. */
const FACTS = 25;

/** Where an article's table of facts opens. */
const TABLE_OPENS = /\{\{\s*(infobox|historic site|nrhp)/i;

/** Whether two characters open a template or a link (1), close one (-1), or neither. */
function nesting(two: string): 1 | -1 | 0 {
  if (two === '{{' || two === '[[') return 1;
  return two === '}}' || two === ']]' ? -1 : 0;
}

/** Where the template that opens at `from` closes, or `from` where it never does. */
function closesAt(wikitext: string, from: number): number {
  let depth = 0;
  for (let at = from; at < wikitext.length; at++) {
    const step = nesting(wikitext.slice(at, at + 2));
    if (step === 0) continue;
    depth += step;
    at++;
    if (depth === 0) return at;
  }
  return from;
}

/** A template's text split at its own bars, those of the templates and links inside it left. */
function partsOf(template: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < template.length; at++) {
    const step = nesting(template.slice(at, at + 2));
    if (step !== 0) {
      depth += step;
      at++;
    } else if (template[at] === '|' && depth === 0) {
      parts.push(template.slice(from, at));
      from = at + 1;
    }
  }
  return [...parts, template.slice(from)];
}

/** The article's table of facts: each field that holds something, by its name in lower case. */
export function tableOfFacts(wikitext: string): Map<string, string> {
  const facts = new Map<string, string>();
  const from = wikitext.search(TABLE_OPENS);
  const closes = from < 0 ? from : closesAt(wikitext, from);
  if (closes <= from) return facts;
  for (const part of partsOf(wikitext.slice(from + 2, closes - 1)).slice(1)) {
    const equals = part.indexOf('=');
    const value = part.slice(equals + 1).trim();
    if (equals >= 0 && value) facts.set(part.slice(0, equals).trim().toLowerCase().replace(/[ -]/g, '_'), value);
  }
  return facts;
}

/** The text without its tables, which open and close at the start of a line; one never closed stays. */
function withoutTables(text: string): string {
  let out = '';
  let at = 0;
  const opening = /^\{\|/gm;
  for (let opens = opening.exec(text); opens; opens = opening.exec(text)) {
    const closes = text.indexOf('\n|}', opens.index + 2);
    if (closes < 0) break;
    out += text.slice(at, opens.index);
    at = closes + 3;
    opening.lastIndex = at;
  }
  return out + text.slice(at);
}

/** A template that holds nothing but a date, whose numbers are kept. */
const DATE_TEMPLATE = /\{\{\s*(?:c\.|circa|start date(?: and age)?|end date|start and end dates|date|birth date|age|as of)\s*((?:\|[^{}]*)?)\}\}/gi;
/** How deep templates inside templates are taken off. */
const TEMPLATE_DEPTH = 6;

/** The headings after which an article says nothing of the place any more. */
const AFTER_THE_ARTICLE = /\n==+\s*(?:see also|references|notes|external links|further reading|bibliography|sources|gallery)\s*==+/i;

/** Wikitext as it reads, without templates but for the numbers of dates, tables, pictures and what follows the article. */
export function proseOf(wikitext: string): string {
  let text = plainWikitext(wikitext);
  for (let depth = 0; depth < TEMPLATE_DEPTH; depth++) {
    text = text.replace(DATE_TEMPLATE, (_whole, numbers: string) => numbers.replace(/\|/g, ' ')).replace(/\{\{[^{}]*\}\}/g, '');
  }
  return withoutTables(text.replace(/<[^>]{0,200}>/g, ''))
    .replace(/^(File|Image):.*$/gmi, '')
    .split(AFTER_THE_ARTICLE, 1)[0]
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** A number that may be a year: no part of a longer number. */
const YEAR = /(?<![\d,.])(1\d{3}|20[0-3]\d|[1-9]\d{2})(?!\d|,\d{3}|\.\d)(s?)/g;
/** What makes a number before it a measure or a count of people or seats. */
const UNITS: ReadonlySet<string> = new Set([
  'm', 'km', 'ft', 'metres', 'meters', 'feet', 'people', 'kg', 'tonnes', 'hectares', 'acres', 'seats', 'square', 'cm', 'mm', 'rooms', '%',
]);
const WORD_AFTER = /^ ?(%(?![a-z])|[a-z]+)/;
const LONGEST_WORD_AFTER = 24;
/** What stands before a number of three digits that is a year, and after one. */
const SAID_AS_YEAR = /\b(AD|CE|in|year|BC|from|since|until|about|c\.|circa)\s*$/i;
const OF_AN_ERA = /^ ?(AD|CE|BC)/;
const BEFORE_CHRIST = /^ ?(BC|BCE)\b/;

/**
 * The years a text names, each once, in its order: `1617`, `188X` for the
 * 1880s, `-0250` for 250 BC. A number of three digits is one only where the
 * text says so.
 */
export function yearsIn(text: string): string[] {
  const years = [...text.matchAll(YEAR)].flatMap((match) => {
    const [whole, digits, decade] = match;
    const end = match.index + whole.length;
    const after = match.index + digits.length;
    if (UNITS.has(WORD_AFTER.exec(text.slice(after, after + LONGEST_WORD_AFTER))?.[1] ?? '')) return [];
    const isYear = digits.length === 4 || SAID_AS_YEAR.test(text.slice(Math.max(0, match.index - 8), match.index))
      || OF_AN_ERA.test(text.slice(end, end + 4));
    if (!isYear) return [];
    const four = digits.padStart(4, '0');
    return [(BEFORE_CHRIST.test(text.slice(end, end + 5)) ? '-' : '') + (decade ? `${four.slice(0, 3)}X` : four)];
  });
  return [...new Set(years)];
}

/** The fields of the table of facts that tell of building, and those among them that only look so. */
const TELLING = [
  'built', 'complet', 'open', 'establish', 'found', 'date', 'year', 'start', 'begin', 'construct', 'architect', 'design', 'sculpt', 'artist', 'builder',
  'engineer', 'consecrat', 'inaugurat', 'restor', 'renovat', 'creator', 'former', 'use', 'type', 'status', 'groundbreak', 'style',
];
const NOT_TELLING = ['image', 'caption', 'coord', 'map', 'ref', 'visit', 'website'];
const holdsAny = (field: string, parts: readonly string[]) => parts.some((part) => field.includes(part));

/** How a word of building, founding or opening begins. */
const OF_BUILDING = [
  'built', 'complet', 'finish', 'open', 'inaugurat', 'consecrat', 'construct', 'design', 'architect', 'erect', 'unveil', 'found', 'establish', 'rebuil',
  'dedicat', 'commission', 'began', 'begun', 'laid', 'sculpt', 'dates', 'dated', 'dating',
];
const tellsOfBuilding = (sentence: string) =>
  (sentence.toLowerCase().match(/\w+/g) ?? []).some((word) => OF_BUILDING.some((beginning) => word.startsWith(beginning)));

/** The telling lines of the table of facts: "completed: 1617". */
function factLines(wikitext: string): string[] {
  return [...tableOfFacts(wikitext)]
    .filter(([field]) => holdsAny(field, TELLING) && !holdsAny(field, NOT_TELLING))
    .map(([field, value]) => `${field.replace(/_/g, ' ')}: ${proseOf(value).replace(/\s+/g, ' ').slice(0, FACT_CHARS)}`)
    .filter((line) => !line.endsWith(': '))
    .slice(0, FACTS);
}

/** What is sent of an article: its table's telling lines, its opening, and the later sentences that date building. */
export function sentOf(wikitext: string): string {
  const text = proseOf(wikitext);
  const sentences = text.slice(OPENING_CHARS).split(/(?<=[.!?])\s+(?=[A-Z"'(])|\n/)
    .filter((sentence) => yearsIn(sentence).length > 0 && tellsOfBuilding(sentence))
    .map((sentence) => sentence.slice(0, SENTENCE_CHARS));
  let out = `${factLines(wikitext).join('\n')}\n\n${text.slice(0, OPENING_CHARS)}\n…`;
  for (const sentence of sentences) {
    if (out.length + sentence.length > SENT_CHARS) break;
    out += ` ${sentence}`;
  }
  return out;
}

/** A category the article is filed in, as far as its name goes. */
const CATEGORY = /\[\[\s*Category\s*:([^\]|\n]{1,200})/gi;
/** A category of what was finished in one year, its era aside. */
const FINISHED_IN = /\b(?:completed|built|opened)\b.* in (\d{3,4})(?!\w)(?! BCE?\b)/i;

/**
 * The years the article's own categories say the place was finished in:
 * "Buildings and structures completed in 1833" for Marble Arch. Never sent to
 * Jev: they are what its answer is held against (`contradicted`, `rule.ts`).
 */
export function yearsFiled(wikitext: string): number[] {
  const years = [...wikitext.matchAll(CATEGORY)].flatMap(([, name]) => FINISHED_IN.exec(name)?.[1] ?? []);
  return [...new Set(years.map(Number))];
}
