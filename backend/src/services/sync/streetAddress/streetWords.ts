/**
 * What tells a street's name from a town's, a district's or a house's in an
 * address somebody typed: the words streets are called by, in the languages
 * the addresses of Wikidata are written in. A list of words and of no
 * countries, so a street is known by its own name wherever it stands.
 */

/** Words that open a street's name: "via Ghibellina", "rue Ravel", "ул. Гончарова". */
const OPENING = new Set([
  // Italian
  'via', 'viale', 'piazza', 'piazzetta', 'piazzale', 'corso', 'largo', 'vicolo', 'vico', 'strada', 'lungarno', 'borgo', 'salita', 'corte',
  'campo', 'campiello', 'calle', 'fondamenta', 'discesa',
  // Maltese and Albanian
  'triq', 'misraħ', 'misrah', 'pjazza', 'rruga', 'sheshi',
  // French
  'rue', 'avenue', 'av', 'boulevard', 'bd', 'place', 'quai', 'chemin', 'impasse', 'route', 'allée', 'cours', 'mail', 'passage', 'square', 'grande-rue',
  // Spanish, Catalan, Galician, Portuguese
  'avenida', 'avda', 'plaza', 'plazuela', 'paseo', 'carretera', 'carr', 'carrera', 'cra', 'callejón', 'c', 'c/', 'carrer', 'plaça', 'passeig', 'rambla', 'rúa',
  'praza', 'rua', 'praça', 'travessa', 'ladeira', 'alameda', 'estrada',
  // Polish, Czech, Croatian, Romanian
  'ulica', 'ul', 'aleja', 'al', 'plac', 'pl', 'rynek', 'náměstí', 'nábřeží', 'třída', 'trg', 'šetalište', 'str', 'piața', 'calea', 'bulevardul',
  // Russian, Ukrainian, Bulgarian, Serbian
  'улица', 'вулиця', 'вул', 'проспект', 'просп', 'пр', 'пр-т', 'бульвар', 'бул', 'переулок', 'пер', 'провулок', 'пров', 'площадь', 'площа', 'площад', 'пл',
  'набережная', 'наб', 'набережна', 'шоссе', 'ул', 'булевар', 'трг',
  // Greek, Indonesian, Vietnamese, Hebrew
  'οδός', 'πλατεία', 'λεωφόρος', 'jalan', 'jl', 'đường', 'phố', 'רחוב', 'רח', 'דרך', 'שדרות', 'כיכר',
]);

/** Words that close a street's name as a word of their own: "Brook Street", "Andrássy út", "Садовая улица". */
const CLOSING = new Set([
  'street', 'st', 'road', 'rd', 'avenue', 'ave', 'av', 'lane', 'ln', 'drive', 'dr', 'boulevard', 'blvd', 'square', 'sq', 'place', 'pl', 'row',
  'terrace', 'crescent', 'gardens', 'grove', 'hill', 'walk', 'way', 'court', 'close', 'mews', 'parade', 'esplanade', 'embankment', 'yard', 'approach',
  'highway', 'pike', 'turnpike', 'parkway', 'park', 'gate', 'loop', 'broadway', 'concourse', 'circus', 'quay', 'alley', 'sarani',
  // Dutch, German, Scandinavian and Finnish names written in two words
  'straße', 'strasse', 'str', 'platz', 'weg', 'allee', 'allé', 'vej', 'gata', 'veg', 'plads', 'tie', 'katu', 'markt',
  // Hungarian
  'utca', 'u', 'út', 'útja', 'tér', 'tere', 'körút', 'rakpart',
  // Latvian, Czech, Croatian
  'iela', 'dambis', 'ulica', 'ulice', 'nábřeží', 'náměstí',
  // Turkish and Azerbaijani
  'caddesi', 'cad', 'sokak', 'sokağı', 'yolu', 'bulvarı', 'küçəsi', 'küç', 'prospekti',
  // Russian, Ukrainian, Bulgarian, Serbian, Armenian
  'улица', 'вулиця', 'ул', 'проспект', 'бульвар', 'переулок', 'линия', 'набережная', 'площадь', 'шоссе', 'проезд', 'венац',
  'փողոց', 'փող', 'պող', 'պողոտա',
]);

/** What closes a street's name within one word: "Berggasse", "Museumstraat", "Riihitie". */
const ENDINGS = [
  'straße', 'strasse', 'str', 'gasse', 'gässli', 'gässlein', 'platz', 'weg', 'allee', 'ufer', 'damm', 'markt', 'graben', 'berg', 'steig',
  'straat', 'gracht', 'laan', 'kade', 'kaai', 'plein', 'plaats', 'kerkhof', 'kirchhof', 'steeg', 'singel', 'dijk', 'gade', 'stræde', 'vej', 'vägen', 'gatan', 'gränd', 'allén',
  'gata', 'torget', 'veien', 'stræti', 'katu', 'kuja', 'tie', 'väylä', 'ring', 'lände',
];
/** The endings that close other words too, "Heidelberg", "Neumarkt": a street's only beside a number. */
const TOWN_ENDINGS = new Set(['berg', 'ring', 'tie', 'str', 'weg', 'markt']);

/** What a German street's name opens with where it holds none of the words: "Am Neuen Palais", "Im Reifstecken". */
const GERMAN_OPENING = /^(?:am|im|an der|an den|auf dem|auf der|in der|hinter der|unter den|vor dem|zum|zur)\s+\p{Lu}/iu;

/** What stands after a street's name and is part of it: "First St SE", "avenue Laurier Est". */
const DIRECTION = /^(?:n|s|e|w|ne|nw|se|sw|north|south|east|west|est|ouest|nord|sud)$/;

/** The words by which a house is named: "Villa Griffone", "The Masters House". */
const HOUSES = new Set([
  'villa', 'palazzo', 'casa', 'castello', 'house', 'cottage', 'hall', 'manor', 'castle', 'palace', 'chantry', 'abbey', 'hospital', 'hotel', 'hôtel',
  'château', 'haus', 'schloss', 'schloß', 'torre', 'tower', 'mansion', 'building',
]);

const QUOTES = '„"“”«»\'().,';
/** The word without the quotes, brackets and stops around it. */
function bare(word: string): string {
  let [from, to] = [0, word.length];
  while (from < to && QUOTES.includes(word[from])) from += 1;
  while (to > from && QUOTES.includes(word[to - 1])) to -= 1;
  return word.slice(from, to);
}

const wordsOf = (part: string): string[] => part.split(/\s+/).map(word => bare(word.toLowerCase())).filter(Boolean);

/** An ordinal or a short word before the type of a street, as "2-й пров. Довженка" and "1-ин". */
const ORDINAL = /^\d+(?:[-‑]?\p{L}{1,3})?$/u;

/** Whether the part opens as a street does, at once or after a house's numbers and an ordinal: "88 90 rue Haute". */
function opens(words: readonly string[]): boolean {
  if (OPENING.has(words[0]) && words.length > 1) return true;
  const first = words.findIndex(word => !ORDINAL.test(word) && !/^(?:bis|ter|et|and|no)$/.test(word));
  return first > 0 && words.length > first + 1 && OPENING.has(words[first]);
}

/** Whether a word is a street's name by its ending alone, "Berggasse", and by none that ends a town's name too. */
const streetByEnding = (word: string, sure: boolean): boolean =>
  ENDINGS.some(ending => word.length > ending.length + 1 && word.endsWith(ending) && !(sure && TOWN_ENDINGS.has(ending)));

/** Whether the words close as a street does: the type last, or before a number, a direction or a bracket. */
function closes(words: readonly string[]): boolean {
  return words.some((word, n) => {
    if (n === 0 || !CLOSING.has(word)) return false;
    const next = words[n + 1];
    return next === undefined || /^\d|^№|^no$|^nr$|^бр$|^\p{L}$/u.test(next) || DIRECTION.test(next) || /^(?:cor|esq|and|и|și)$/.test(next);
  });
}

/** "ul.Kopernika", "вул.Музейна": the abbreviation run into the name. */
const RUN_IN = /^(?:ул|вул|ul|jl|бул|пл)\.\p{Lu}/u;

/** Whether the words begin with a street's word, with a name after it: "ul. Św. Jana 19". */
export const opensAsStreet = (part: string): boolean => opens(wordsOf(part)) || RUN_IN.test(part);

/** Whether a part of an address names a street by a street's own word; `german` where the address is written in German. */
export function namesStreet(part: string, german = false): boolean {
  const words = wordsOf(part);
  if (words.length === 0) return false;
  if (opens(words) || closes(words)) return true;
  if (words.some(word => streetByEnding(word, true) || (/\d/.test(part) && streetByEnding(word, false)))) return true;
  if (RUN_IN.test(part)) return true;
  return german && GERMAN_OPENING.test(part);
}

/** Where in the part a street's name begins that a town or a house's name stands before: "гр. Банско пл. „Никола Вапцаров” № 3"; -1 where nothing does. */
export function streetBeginsInside(part: string): number {
  if (!/^(?:гр|г|м|с|град)\.?\s/iu.test(part) && !wordsOf(part).slice(0, 2).some(word => HOUSES.has(word))) return -1;
  for (const { index } of part.matchAll(/(?<=\s)\S+/gu)) {
    if (/^(?:via|viale|piazza|corso|rue|calle|carrer|ul\.|ул\.|пл\.|бул\.|вул\.)\s/iu.test(part.slice(index))) return index;
  }
  return -1;
}

/** Whether a part names a house: it holds a house's word and no number. */
export const namesHouse = (part: string): boolean => !/\d/.test(part) && wordsOf(part).some(word => HOUSES.has(word));
