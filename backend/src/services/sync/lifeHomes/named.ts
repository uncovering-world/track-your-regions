/**
 * Whom an article names (ADR-0293 decision 3): the listed people its text
 * speaks of, and, for a house known well enough of its own, the people it both
 * links and names. Jev is asked of these and of nobody else, so this rule
 * decides whom a house can be found by, and never that it is theirs.
 *
 * - **A listed person needs no link.** A text names them where it holds their
 *   surname and one more word of their name, or its initial: "Ф. М. Достоевский",
 *   "Theo van Gogh" is not Vincent. A name of one word is looked for whole.
 *   A word is held by its stem, since most languages bend it (Гагарина, Goethes).
 *   A name that ends in one or two letters, "Elizabeth II", is held only as it is
 *   written, word after word: a lone "I" or "G" stands in half of all articles.
 *   A name of one word is nobody's where it only stands in a longer name.
 * - **Anybody else is a linked title** the text holds whole, or by its longest
 *   word cut by two letters, as the articles of the ADR were read. A relative is
 *   not asked about: somebody the text holds by a surname alone, where it names a
 *   listed person of that surname, or another one with their first name. Finca
 *   Vigía's article links a dozen Hemingways and names Ernest.
 */

import type { ListedPerson } from '../../famousPeople/people.js';
import type { NamesByLanguage } from './statements.js';
import { plain, wordsOf } from './words.js';

/** As many people as one article is asked about. */
export const PEOPLE_AN_ARTICLE = 40;

/** Scripts written with no space between words, where a name is looked for whole. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}]/u;

/** A word without the ending a language bends: "гагарин" → "гагар", "kahlo" → "kahl", "marx" → "marx". */
function stemOf(word: string): string {
  const letters = [...word];
  if (letters.length <= 4) return word;
  return letters.slice(0, Math.max(4, letters.length - (letters.length > 6 ? 2 : 1))).join('');
}

/** A name as it is looked for: whole in a script with no spaces, word after word, or by its surname, of so many letters, and the words before it. */
type LookedFor = { whole: string } | { inOrder: string[] } | { surname: string; letters: number; others: string[] };

/** The words of a name but its particles, "van" and "de", which half a country shares; all of them where nothing else is left. */
function tellingWords(words: readonly string[]): string[] {
  const telling = words.filter(word => word !== word.toLowerCase());
  return (telling.length > 0 ? telling : words).flatMap(wordsOf);
}

function lookedFor(written: string): LookedFor | null {
  // Martin Luther King Jr. is named without his "Jr." as often as with it.
  const name = written.replace(/,? (Jr|Sr)\.?$/, '');
  if (UNSPACED.test(name)) {
    const whole = plain(name).replace(/[\s·・]/gu, '');
    return whole === '' ? null : { whole };
  }
  const words = wordsOf(name);
  const surname = words.at(-1);
  if (surname === undefined) return null;
  if (words.length > 1 && [...surname].length < 3) return { inOrder: words.map(stemOf) };
  const before = name.trim().split(/\s+/).slice(0, -1);
  return { surname: stemOf(surname), letters: [...surname].length, others: tellingWords(before) };
}

/** A text as names are looked for in it. */
interface ReadText { words: string[]; letters: string }

/** Whether two words of a name and of a text can be the same one: by stem, or one of them the other's initial. */
const sameName = (ofName: string, inText: string): boolean =>
  isWord(stemOf(ofName), inText) || ([...inText].length === 1 && ofName.startsWith(inText));

/** Whether a word of a text is this stem's: begun by it, or, of three letters or fewer, the very word. */
const isWord = (stem: string, word: string | undefined): boolean =>
  word !== undefined && ([...stem].length > 3 ? word.startsWith(stem) : word === stem);

/** How far before or after the surname another word of the name may stand. */
const NEAR_WORDS = 4;

/** How far into a text it first holds a name, from 0 to 1; null where it does not. */
function whereHeld(text: ReadText, name: LookedFor): number | null {
  const at = 'whole' in name ? text.letters.indexOf(name.whole) : wordHeld(text, name);
  const { length } = 'whole' in name ? text.letters : text.words;
  return at < 0 || length === 0 ? null : at / length;
}

function wordHeld(text: ReadText, name: Exclude<LookedFor, { whole: string }>): number {
  if ('inOrder' in name) return text.words.findIndex((_word, at) => name.inOrder.every((part, i) => isWord(part, text.words[at + i])));
  const { surname, letters, others } = name;
  return text.words.findIndex((word, at) => {
    // An ending bends a name and never shortens it: "home" is not Homer, nor "August" Augustus.
    if (!isWord(surname, word) || [...word].length < letters) return false;
    if (others.length === 0) return true;
    const around = [...text.words.slice(Math.max(0, at - NEAR_WORDS), at), ...text.words.slice(at + 1, at + 1 + NEAR_WORDS)];
    return around.some(near => others.some(other => sameName(other, near)));
  });
}

const readText = (text: string): ReadText => ({ words: wordsOf(text), letters: plain(text).replace(/[\s·・]/gu, '') });

/** The listed people by the names an edition writes them under, looked up by the first letters of a surname. */
export class ListedNames {
  private readonly byStart = new Map<string, Array<{ person: ListedPerson; name: LookedFor }>>();
  private readonly whole: Array<{ person: ListedPerson; name: LookedFor }> = [];

  constructor(people: Iterable<ListedPerson>, names: NamesByLanguage, language: string) {
    for (const person of people) {
      const known = new Set([person.name, names.get(language)?.get(person.wikidata)].filter(name => name !== undefined));
      for (const one of known) this.add(person, lookedFor(one));
    }
  }

  private add(person: ListedPerson, name: LookedFor | null): void {
    if (name === null) return;
    if ('whole' in name) this.whole.push({ person, name });
    else {
      const start = ('inOrder' in name ? name.inOrder[0] : name.surname).slice(0, 3);
      this.byStart.set(start, [...(this.byStart.get(start) ?? []), { person, name }]);
    }
  }

  /** The people a text names, in the order it names them. */
  in(text: string): ListedPerson[] {
    const read = readText(text);
    const starts = new Set(read.words.flatMap(word => [word.slice(0, 1), word.slice(0, 2), word.slice(0, 3)]));
    const near = [...starts].flatMap(start => this.byStart.get(start) ?? []);
    const held = [...near, ...this.whole].flatMap(({ person, name }) => {
      const at = whereHeld(read, name);
      return at === null ? [] : [{ person, at }];
    });
    return [...new Set(held.sort((a, b) => a.at - b.at).map(({ person }) => person))];
  }
}

/**
 * Where a text first holds a linked title, whole or by its longest word cut by two
 * letters; -1 where it does not. Both are read without accents, since a Russian
 * article writes the stress into its first words: "Васнецо́ва".
 */
export function whereNamed(text: string, title: string): number {
  const read = plain(text);
  const name = plain(title.split('(')[0]).trim();
  if (name === '') return -1;
  const whole = read.indexOf(name);
  if (whole >= 0) return whole;
  const longest = name.replaceAll(',', ' ').split(/\s+/)
    .map(word => [...word]).filter(word => word.length > 3)
    .reduce<string[]>((long, word) => (word.length > long.length ? word : long), []);
  return longest.length === 0 ? -1 : read.indexOf(longest.slice(0, Math.max(4, longest.length - 2)).join(''));
}

/** The linked titles a text names, in the order it names them. */
export const titlesNamed = (text: string, titles: readonly string[]): string[] => titles
  .map(title => ({ title, at: whereNamed(text, title) }))
  .filter(({ at }) => at >= 0)
  .sort((a, b) => a.at - b.at)
  .map(({ title }) => title);

/**
 * Whether a text writes a name of one word only inside the longer names of
 * others: "Muhammad" in "the birthplace of Muhammad Iqbal" is not the prophet.
 * The small words of a longer name are no part of it: Jesus stands in "the
 * birthplace of Jesus" by himself, though "Mary, mother of Jesus" is named too.
 */
function onlyInside(text: ReadText, name: string, others: readonly string[]): boolean {
  const words = wordsOf(name);
  if (words.length !== 1) return false;
  const [word] = words;
  const longer = others.map(other => tellingWords(other.split(/\s+/))).filter(other => other.length > 1 && other.includes(word))
    .map(other => other.filter(one => one !== word).map(stemOf));
  const places = text.words.flatMap((one, at) => (isWord(stemOf(word), one) ? [at] : []));
  return longer.length > 0 && places.length > 0 && places.every(at =>
    longer.some(rest => rest.some(one => isWord(one, text.words[at - 1]) || isWord(one, text.words[at + 1]))));
}

/** Somebody a text links: who they are, the title it links them by, in the language of the text, and whether they are on a list. */
export interface LinkedByTitle { wikidata: string; name: string; title: string; onList?: boolean }

/** A title as a name is written: without its bracket, and "Толстой, Алексей Николаевич" the first name first. */
function nameOfTitle(title: string): string {
  const [surname, ...rest] = title.replace(/ \([^()]*\)$/, '').split(', ');
  return [...rest, surname].join(' ');
}

/** A name's surname by its stem; none where it ends in a number or in one or two letters, "Umberto II". */
const surnameOf = (name: string): string[] =>
  wordsOf(name).slice(-1).filter(word => [...word].length > 2 && !/^[ivx]+$/.test(word)).map(stemOf);

const surnamesOf = ({ name, title }: LinkedByTitle): string[] => [name, nameOfTitle(title)].flatMap(surnameOf);

/** The linked people but the relatives of somebody the text names. */
function withoutRelatives(text: ReadText, listed: readonly ListedPerson[], linked: readonly LinkedByTitle[]): LinkedByTitle[] {
  const inFull = (person: LinkedByTitle) => [person.name, nameOfTitle(person.title)].some((name) => {
    const looked = lookedFor(name);
    return looked !== null && whereHeld(text, looked) !== null;
  });
  const isListed = new Set(listed.map(({ wikidata }) => wikidata));
  const named = linked.filter(person => isListed.has(person.wikidata) || inFull(person));
  const taken = new Set([...named.flatMap(surnamesOf), ...listed.flatMap(({ name }) => surnameOf(name))]);
  return linked.filter(person => named.includes(person) || !surnamesOf(person).some(surname => taken.has(surname)));
}

/**
 * Whom an article is asked about, the listed first, each in the order the text
 * names them. A listed person it only links is one of the listed: the article of
 * Sizergh Castle writes "Katherine Parr". Whoever is not `askable` takes nobody's place.
 */
export function askedAbout(
  text: string, listed: readonly ListedPerson[], linked: readonly LinkedByTitle[],
  askable: (person: { wikidata: string; name: string }) => boolean = () => true,
): Array<{ wikidata: string; name: string }> {
  const read = readText(text);
  const byItem = new Map<string, { wikidata: string; name: string }>();
  for (const { wikidata, name } of [...listed, ...linked.filter(({ onList }) => onList), ...withoutRelatives(read, listed, linked)]) {
    if (!byItem.has(wikidata)) byItem.set(wikidata, { wikidata, name });
  }
  const people = [...byItem.values()];
  return people.filter(person => askable(person) && !onlyInside(read, person.name, people.map(({ name }) => name))).slice(0, PEOPLE_AN_ARTICLE);
}
