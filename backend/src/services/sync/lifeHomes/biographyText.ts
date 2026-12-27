/**
 * What a biography says of a building it links (ADR-0336 decision 5): the links
 * of an article, and the passages that name one place, with the heading each
 * stands under and the name between `>>>` and `<<<`.
 *
 * The lengths and the order are those the question was measured with on
 * 2026-12-27 (`jev/biographyQuestion.ts`). An article links a building once and
 * may tell what matters paragraphs later, so those that name it without a link
 * are read too: the Tower of London for Anne Boleyn.
 */

import { wordsOf } from './words.js';

/** How many paragraphs that link a place are read, and how many that name it in all. */
const LINKING = 3;
export const PASSAGES = 5;

/** The characters read before and after the name where it is linked, and where it only stands. */
const LINKED_AROUND = { before: 700, after: 450 };
const NAMED_AROUND = { before: 350, after: 250 };
/** As much wikitext gives them: the links and templates within are cut to their words. */
const WIKITEXT_AROUND = { before: 1200, after: 900 };
/** Of the paragraph after the first, and the least it holds to be one of prose. */
const NEXT_CHARS = 400;
const NEXT_LEAST = 80;
/** Paragraphs looked through for it: a blank line and a picture stand between. */
const NEXT_WITHIN = 3;

/**
 * A link: its title, and the words shown for it. The bounds keep the search
 * linear in an article whose brackets are never closed.
 */
const LINK = /\[\[([^\]|#]{1,300})(?:#[^\]|]{0,300})?(?:\|([^\]]{0,3000}))?\]\]/g;

/** A title as the wiki spells it: spaces, and a capital first. */
const titleOf = (target: string): string => {
  const title = target.trim().replaceAll('_', ' ');
  return title.charAt(0).toUpperCase() + title.slice(1);
};

/** Whether a link leads to a page that is no article: `Файл:X.jpg`, `:de:Schloss`. A title may hold a colon with a space after it: "2001: A Space Odyssey". */
const leadsOutside = (target: string): boolean => /:(?! )/.test(target);

/** The wikitext without its comments and references. One that is never closed is left in: it would swallow the rest of the article. */
function withoutNotes(wikitext: string): string {
  const marks = /<ref[^>]{0,2000}\/>|<ref|\{\{sfn[^}]{0,2000}\}\}|<!--/g;
  const closed: Record<string, string> = { '<ref': '</ref>', '<!--': '-->' };
  const kept: string[] = [];
  const open = new Set(Object.keys(closed));
  let at = 0;
  for (let mark = marks.exec(wikitext); mark; mark = marks.exec(wikitext)) {
    const end = closed[mark[0]];
    if (end !== undefined) {
      const until: number = open.has(mark[0]) ? wikitext.indexOf(end, marks.lastIndex) : -1;
      if (until < 0) {
        open.delete(mark[0]);
        continue;
      }
      marks.lastIndex = until + end.length;
    }
    kept.push(wikitext.slice(at, mark.index));
    at = marks.lastIndex;
  }
  return [...kept, wikitext.slice(at)].join('');
}

/** A picture's opening up to its caption, in any language: what it names ends like a file. */
const PICTURE = /\[\[[^[\]|:]{1,40}:[^[\]|]{1,300}\.\w{3,4}\s?\|(?:[^\]|]{0,300}\|){0,20}/g;
/** Templates that name an article the edition lacks, by its name there first: {{iw|Дом Ипатьева||en|Ipatiev House}}. */
const LACKING = /\{\{(?:iw|ill|interlanguage link|lien|не переведено\d?|нп\d?)\|([^|}]{0,300})[^}]{0,600}\}\}/gi;

/** Wikitext as its words on one line. */
function plainOf(wikitext: string): string {
  return wikitext
    .replace(PICTURE, '')
    .replace(LINK, (_link, target: string, shown: string | undefined) => shown || target)
    .replace(/'{2,}|<\/?[a-z][^>]{0,2000}>|\[https?:\/\/\S*/g, '')
    .replace(LACKING, '$1')
    .replace(/\{\{[^{}|]{0,300}\|([^{}]{0,3000})\}\}/g, '$1')
    .trim().replace(/\s+/g, ' ');
}

/** The first or, where `count` is negative, the last characters, none of them cut in half. */
const cut = (text: string, count: number): string => {
  const characters = [...text];
  return (count < 0 ? characters.slice(count) : characters.slice(0, count)).join('');
};

/** The piece of `text` from `from` to `to`, without half a character at either end. */
const piece = (text: string, from: number, to: number): string =>
  text.slice(Math.max(0, from), to).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '');

/** A paragraph of an article, and the articles it links. */
interface Paragraph {
  wikitext: string;
  /** `label` is the words shown for a link, empty where it shows its target. */
  links: { title: string; target: string; label: string; from: number; to: number }[];
  /** Its words, once asked for. */
  words: string | null;
}

/** An article read by its paragraphs. */
export class BiographyText {
  private readonly paragraphs: Paragraph[];

  constructor(wikitext: string) {
    this.paragraphs = withoutNotes(wikitext).split('\n').map(paragraph => ({
      wikitext: paragraph,
      links: [...paragraph.matchAll(LINK)].filter(([, target]) => !leadsOutside(target)).map(({ 0: link, 1: target, 2: shown, index }) =>
        ({ title: titleOf(target), target, label: shown ?? '', from: index, to: index + link.length })),
      words: null,
    }));
  }

  /** The titles the article links. */
  titles(): Set<string> {
    return new Set(this.paragraphs.flatMap(({ links }) => links.map(({ title }) => title)));
  }

  private wordsAt(at: number): string {
    const paragraph = this.paragraphs[at];
    paragraph.words ??= plainOf(paragraph.wikitext);
    return paragraph.words;
  }

  private headingOf(at: number): string {
    for (let n = at - 1; n >= 0; n -= 1) {
      if (this.paragraphs[n].wikitext.startsWith('==')) return this.wordsAt(n).replace(/^[= ]+|(?<![= ])[= ]+$/g, '');
    }
    return '';
  }

  /** The start of the next paragraph of prose, which often goes on about the place. */
  private after(at: number): string {
    for (let n = at + 1; n < Math.min(at + 1 + NEXT_WITHIN, this.paragraphs.length); n += 1) {
      const { wikitext } = this.paragraphs[n];
      if (wikitext.length > NEXT_LEAST && !/^[={|*]/.test(wikitext)) return cut(this.wordsAt(n), NEXT_CHARS);
    }
    return '';
  }

  /** The passages that link a place by any of `titles`, in the order of the article. */
  private linking(titles: ReadonlySet<string>): string[] {
    const passages: string[] = [];
    for (const [at, { wikitext, links }] of this.paragraphs.entries()) {
      const link = links.find(({ title }) => titles.has(title));
      if (!link) continue;
      const before = cut(plainOf(piece(wikitext, link.from - WIKITEXT_AROUND.before, link.from)), -LINKED_AROUND.before);
      const after = cut(plainOf(piece(wikitext, link.to, link.to + WIKITEXT_AROUND.after)), LINKED_AROUND.after);
      const next = passages.length === 0 ? this.after(at) : '';
      const heading = this.headingOf(at);
      const said = [`${before} >>>${link.label || link.target}<<< ${after}`, next].filter(Boolean).join('\n').trim();
      passages.push(heading ? `[${heading}] ${said}` : said);
      if (passages.length === LINKING) break;
    }
    return passages;
  }

  /** The passages about the place these titles lead to: those that link it, then those that name it without a link. */
  passages(titles: ReadonlySet<string>, shared: SharedWords): string[] {
    const passages = this.linking(titles);
    const labels = this.paragraphs.flatMap(({ links }) => links.filter(({ title }) => titles.has(title)).map(({ label }) => label));
    const findName = nameFinder([...[...titles].map(withoutNote), ...labels], shared);
    if (!findName) return passages;
    for (const [at, { links }] of this.paragraphs.entries()) {
      if (passages.length >= PASSAGES) break;
      if (links.some(({ title }) => titles.has(title))) continue;
      const words = this.wordsAt(at);
      const named = findName(words);
      if (!named) continue;
      const { from, to } = named;
      passages.push(`${cut(words.slice(0, from), -NAMED_AROUND.before)}>>>${words.slice(from, to)}<<<${cut(words.slice(to), NAMED_AROUND.after)}`.trim());
    }
    return passages;
  }
}

/** A title without what tells it from its namesakes: "Тампль (замок)" is Тампль. */
const withoutNote = (title: string): string => title.replace(/\s?\([^()]*\)/g, '');

const WORDS = /[\p{L}\p{N}_]+/gu;
/** Shorter words are articles and prepositions: of, der, de la. */
const NAME_LETTERS = 4;
/** Words of a name that are looked for: a label may be a whole sentence. */
const NAME_WORDS = 40;

/** A word without its ending, which a language that inflects its names changes: Букингемского, Букингемском. */
const stemOf = (word: string): string => {
  const letters = [...word];
  return letters.slice(0, letters.length < 8 ? Math.max(NAME_LETTERS, letters.length - 2) : -3).join('');
};

/** Whether many places have all of these words in their titles, so that the words name no one of them. */
export type SharedWords = (words: readonly string[]) => boolean;

/**
 * Whether a name of these words is of one place: a word in capitals that few
 * places have, or several that few have together. "Palace" and "the palace" are
 * none, and "Tower of London" is one though there are many towers, and many places in London.
 */
function isOwnName(words: readonly string[], shared: SharedWords): boolean {
  const capitals = words.filter(word => /^\p{Lu}/u.test(word));
  return capitals.some(word => !shared([word])) || (capitals.length > 1 && !shared(capitals));
}

/** Finds the first of a place's names in a text, from where to where. */
type FindName = (text: string) => { from: number; to: number } | null;

/**
 * Where the stems follow each other from the word `at` on, with one other word between two of them at most; null
 * where they do not. Each place of each stem is tried once, so a label of one word many times over costs no more than its length.
 */
function endOfName(stems: readonly string[], words: readonly string[], at: number): number | null {
  const failed = new Set<number>();
  const follow = (stem: number, word: number): number | null => {
    const key = stem * words.length + word;
    if (word >= words.length || failed.has(key) || !words[word].startsWith(stems[stem])) return null;
    const end = stem === stems.length - 1 ? word : follow(stem + 1, word + 2) ?? follow(stem + 1, word + 1);
    if (end === null) failed.add(key);
    return end;
  };
  return follow(0, at);
}

/** What finds any of a place's names in a text, with other endings and a word between; null where none is a name of its own. */
function nameFinder(names: readonly string[], shared: SharedWords): FindName | null {
  const stems = names.flatMap((name) => {
    const words = (name.match(WORDS) ?? []).filter(word => [...word].length >= NAME_LETTERS);
    return isOwnName(words, shared) ? [words.slice(0, NAME_WORDS).map(stemOf)] : [];
  });
  if (stems.length === 0) return null;
  const longestFirst = stems.sort((a, b) => b.length - a.length || b.join('').length - a.join('').length);
  return (text) => {
    const found = [...text.matchAll(WORDS)];
    const words = found.map(([word]) => word);
    for (const [at, { index: from }] of found.entries()) {
      for (const name of longestFirst) {
        const end = endOfName(name, words, at);
        if (end !== null) return { from, to: found[end].index + words[end].length };
      }
    }
    return null;
  };
}

/**
 * What the titles of an edition's places share: palace and church, Schloss, собор,
 * in whatever language they are. A word is shared where more than one title and at least `share` of them have
 * it, and so are several words by the titles that have them all. What stands
 * in brackets counts, since it says where a place is: "(Paris)".
 */
export function sharedWords(titles: Iterable<string>, share: number): SharedWords {
  const withWord = new Map<string, Set<number>>();
  let count = 0;
  for (const title of titles) {
    for (const word of wordsOf(title)) withWord.set(word, (withWord.get(word) ?? new Set()).add(count));
    count += 1;
  }
  return (words) => {
    const [first, ...others] = words.flatMap(wordsOf).map(word => withWord.get(word) ?? new Set<number>());
    const held = [...first ?? []].filter(title => others.every(titlesWith => titlesWith.has(title))).length;
    return held > 1 && held >= count * share;
  };
}
