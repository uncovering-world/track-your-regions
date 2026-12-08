/**
 * HTML character references in wikitext, decoded as MediaWiki renders them:
 * a region list writes `Abitibi-T&eacute;miscamingue`, and a traveller reads
 * Abitibi-Témiscamingue (#2879). Numeric references are decoded whole; named
 * ones from HTML 4's Latin-1 set and the few punctuation names wikitext uses,
 * which covers the names Wikivoyage's region lists carry. A name outside them
 * is left as written rather than guessed.
 */

/** The Latin-1 names, in code-point order from U+00A0. */
const LATIN1 = [
  'nbsp', 'iexcl', 'cent', 'pound', 'curren', 'yen', 'brvbar', 'sect', 'uml', 'copy', 'ordf', 'laquo',
  'not', 'shy', 'reg', 'macr', 'deg', 'plusmn', 'sup2', 'sup3', 'acute', 'micro', 'para', 'middot',
  'cedil', 'sup1', 'ordm', 'raquo', 'frac14', 'frac12', 'frac34', 'iquest', 'Agrave', 'Aacute', 'Acirc',
  'Atilde', 'Auml', 'Aring', 'AElig', 'Ccedil', 'Egrave', 'Eacute', 'Ecirc', 'Euml', 'Igrave', 'Iacute',
  'Icirc', 'Iuml', 'ETH', 'Ntilde', 'Ograve', 'Oacute', 'Ocirc', 'Otilde', 'Ouml', 'times', 'Oslash',
  'Ugrave', 'Uacute', 'Ucirc', 'Uuml', 'Yacute', 'THORN', 'szlig', 'agrave', 'aacute', 'acirc', 'atilde',
  'auml', 'aring', 'aelig', 'ccedil', 'egrave', 'eacute', 'ecirc', 'euml', 'igrave', 'iacute', 'icirc',
  'iuml', 'eth', 'ntilde', 'ograve', 'oacute', 'ocirc', 'otilde', 'ouml', 'divide', 'oslash', 'ugrave',
  'uacute', 'ucirc', 'uuml', 'yacute', 'thorn', 'yuml',
];

const NAMED = new Map<string, number>([
  ...LATIN1.map((name, at): [string, number] => [name, 0xA0 + at]),
  ['amp', 0x26], ['quot', 0x22], ['apos', 0x27], ['lt', 0x3C], ['gt', 0x3E],
  ['OElig', 0x152], ['oelig', 0x153], ['Scaron', 0x160], ['scaron', 0x161], ['Yuml', 0x178],
  ['lrm', 0x200E], ['rlm', 0x200F],
  ['ndash', 0x2013], ['mdash', 0x2014], ['lsquo', 0x2018], ['rsquo', 0x2019], ['ldquo', 0x201C], ['rdquo', 0x201D],
]);

/** The highest code point Unicode has. */
const MAX_CODE_POINT = 0x10FFFF;

function fromCodePoint(code: number, written: string): string {
  return code > 0 && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : written;
}

/** The left-to-right and right-to-left marks, which MediaWiki strips from a title and no reader sees. */
const DIRECTION_MARKS = /[\u200E\u200F]/g;

/**
 * A name as a traveller reads it: its character references decoded and its
 * direction marks gone, so `[[Rheingau‎]]` with a trailing U+200E names Rheingau.
 */
export function readableName(text: string): string {
  return decodeHtmlEntities(text).replace(DIRECTION_MARKS, '').trim();
}

/** `text` with its character references decoded; one it cannot read stays as written. */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,7}));/g,
    (written, decimal?: string, hex?: string, name?: string) => {
      if (decimal) return fromCodePoint(Number(decimal), written);
      if (hex) return fromCodePoint(Number.parseInt(hex, 16), written);
      const code = NAMED.get(name ?? '');
      return code === undefined ? written : String.fromCodePoint(code);
    });
}
