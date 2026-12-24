/**
 * What of a World Heritage site's Wikipedia articles is sent to Jev to say
 * when each part joined the List (#3562, ADR-0322).
 *
 * An article on a site of thirty churches runs to a hundred thousand
 * characters, and the sentence that dates a part stands anywhere in it, often
 * as a row of a table. So an article is read block by block (a paragraph, a
 * heading, a table's row), and the blocks that name a decision's year, a part
 * or the List are kept, the most telling first, up to a length. They are sent
 * in the article's own order, a table's rows under its header.
 *
 * Nothing here knows a language: a year and a proper name are found in any,
 * and "UNESCO" is written so in most.
 */

/** An article read whole. */
export interface ArticleText {
  /** The edition: `en`, `ja`. */
  wiki: string;
  title: string;
  revid: number;
  wikitext: string;
}

/** What is sent of one article. */
export interface Passages {
  article: string;
  language: string;
  text: string;
}

/**
 * The most sent of all the articles, in bytes of UTF-8; of the parts' own among them; and of the site's first
 * article and each further one. With the questions of one call it stays within what Jev reads: a call of 72 000
 * bytes and forty parts under seven options was refused as too long.
 */
export const ALL_ARTICLES_BYTES = 45_000;
export const PARTS_ARTICLES_BYTES = 20_000;
export const FIRST_ARTICLE_BYTES = 20_000;
export const FURTHER_ARTICLE_BYTES = 10_000;
/** The most of one block. */
const BLOCK_CHARS = 2500;

const bytes = (text: string): number => Buffer.byteLength(text, 'utf8');

/** A link's target that is a picture, in any edition's word for a file. */
const IS_PICTURE = /^[^:]{1,40}:.{1,300}\.(?:jpe?g|png|svg|gif|webp|tiff?)$/i;

/** Text without its comments. One never closed takes the rest with it, as on Wikipedia. */
function withoutComments(text: string): string {
  const [first, ...rest] = text.split('<!--');
  // A piece that never closes ends nothing: the next opening stands inside the same comment.
  return first + rest.map((piece) => {
    const end = piece.indexOf('-->');
    return end < 0 ? '' : piece.slice(end + 3);
  }).join('');
}

/**
 * Wikitext as it reads: a link is its words, and notes, comments and pictures are gone.
 * Each pattern is bounded and stops at the next opening of its own, for the text is anybody's.
 */
export function plainWikitext(wikitext: string): string {
  return withoutComments(wikitext)
    .replace(/<ref\b[^<>/]{0,300}\/>/gi, '')
    .replace(/<ref\b[^<>]{0,300}>(?:(?!<ref\b)[\s\S]){0,5000}?<\/ref>/gi, '')
    // The links first, a picture's own left standing, so a caption holds no link by the time its picture goes.
    .replace(/\[\[([^[\]|]{0,500})(?:\|([^[\]|]{0,500}))?\]\]/g, (link, target: string, words?: string) =>
      (IS_PICTURE.test(target) ? link : words ?? target))
    .replace(/\[\[([^[\]|]{1,340})(?:\|[^[\]]{0,3000})?\]\]/g, (link, target: string) => (IS_PICTURE.test(target) ? '' : link))
    .replace(/\[https?:\/\/[^\s[\]]{1,2000}(?: ([^[\]]{0,500}))?\]/g, '$1')
    .replace(/'{2,}|&nbsp;/g, ' ')
    .replace(/[ \t]+/g, ' ');
}

/** The words of a name long enough to be found by, in lower case. */
export const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) ?? [];

/**
 * The words that tell the parts of a site apart, by which a block names one:
 * a word most of the parts share (*Church* in Chiloé, *Getbol*) names none.
 */
export function tellingWords(names: readonly string[]): Set<string> {
  const held = new Map<string, number>();
  for (const name of names) for (const word of new Set(wordsOf(name))) held.set(word, (held.get(word) ?? 0) + 1);
  const common = Math.max(2, names.length / 4);
  return new Set([...held].filter(([, times]) => times <= common).map(([word]) => word));
}

interface Block {
  text: string;
  /** The header of the table the block is a row of. */
  header: number | null;
  score: number;
}

/** A cell that heads its row, however its attribute is quoted and spaced. */
const HEADS_A_ROW = /\bscope\s{0,9}=\s{0,9}["']?row/i;

/** The article's blocks in their order, a table's rows each knowing its header. */
function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  let header: number | null = null;
  for (const piece of text.split(/\n(?=\{\||\|-|\|\}|=)|\n[ \t]*\n/)) {
    const trimmed = piece.trim();
    // A table opens with its header, or with a row of headed cells that head no row.
    if (trimmed.startsWith('{|') || (/^\|-[^\n]*\n\s*!/.test(trimmed) && !HEADS_A_ROW.test(trimmed))) header = blocks.length;
    else if (!trimmed.startsWith('|')) header = null;
    // The row that only opens the table's body, and the table's end, say nothing.
    if (/^\|[-}]?$/.test(trimmed) || trimmed === '') continue;
    blocks.push({ text: trimmed.slice(0, BLOCK_CHARS), header: header === blocks.length ? null : header, score: 0 });
  }
  return blocks;
}

/** How telling a block is: a decision's year, the parts it names and the List, a year beside a part most. */
function scoreOf(text: string, years: readonly number[], words: ReadonlySet<string>): number {
  const year = years.some((one) => text.includes(String(one)));
  const parts = new Set(wordsOf(text).filter((word) => words.has(word))).size;
  const list = /UNESCO|World Heritage/i.test(text);
  return (year ? 3 : 0) + Math.min(parts, 4) + (list ? 1 : 0) + (year && parts > 0 ? 2 : 0) + (year && list ? 2 : 0);
}

/** The blocks of one article worth sending, within `most` bytes, in its own order. */
function chosen(blocks: Block[], most: number, opening: boolean): string {
  const kept = new Set<number>();
  let size = 0;
  const take = (at: number): boolean => {
    const wanted = [at, ...(blocks[at].header === null ? [] : [blocks[at].header])].filter((one) => !kept.has(one));
    const more = wanted.reduce((total, one) => total + bytes(blocks[one].text) + 1, 0);
    if (size + more > most) return false;
    for (const one of wanted) kept.add(one);
    size += more;
    return true;
  };
  // The opening of the site's own article says what the site is, whatever it names.
  if (opening) for (const at of [0, 1]) if (at < blocks.length) take(at);
  const ranked = blocks.map((block, at) => ({ at, score: block.score }))
    .filter(({ score }) => score >= 3).sort((a, b) => b.score - a.score || a.at - b.at);
  for (const { at } of ranked) take(at);
  return [...kept].sort((a, b) => a - b).map((at) => blocks[at].text).join('\n');
}

/** What is sent of one article within `most` bytes, or null where nothing in it is telling. */
function passageOf({ wiki, title, wikitext }: ArticleText, most: number, opening: boolean, years: readonly number[], words: ReadonlySet<string>): Passages | null {
  const blocks = blocksOf(plainWikitext(wikitext));
  for (const block of blocks) block.score = scoreOf(block.text, years, words);
  const text = chosen(blocks, most, opening);
  return text === '' ? null : { article: title, language: wiki, text };
}

/** The articles read about a site: its own, in the order they are sent, and its parts'. */
export interface SiteArticles {
  own: readonly ArticleText[];
  parts: readonly ArticleText[];
}

/** What is sent of a site's articles about its parts `names` and its decisions `years`: its own first, then its parts'. */
export function passagesOf({ own, parts }: SiteArticles, names: readonly string[], years: readonly number[]): Passages[] {
  const words = tellingWords(names);
  const each = Math.min(FURTHER_ARTICLE_BYTES, Math.floor(PARTS_ARTICLES_BYTES / parts.length));
  const ofParts = parts.flatMap((article) => passageOf(article, each, false, years, words) ?? []);
  let left = ofParts.reduce((total, { text }) => total - bytes(text), ALL_ARTICLES_BYTES);
  const ofSite = own.flatMap((article, at) => {
    const passage = passageOf(article, Math.min(left, at === 0 ? FIRST_ARTICLE_BYTES : FURTHER_ARTICLE_BYTES), true, years, words);
    left -= passage ? bytes(passage.text) : 0;
    return passage ?? [];
  });
  return [...ofSite, ...ofParts];
}
