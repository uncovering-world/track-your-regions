/**
 * Why a kind admitted or refused a place, in a curator's words (#2650).
 *
 * The run records a code and the figures it read (`AdmissionWhy`,
 * `@tyr/shared/admission`), never a sentence. This is the one place that turns
 * them into words: a short line for the card, and how the rule decides behind ⓘ
 * where a curator may want it. A curator works down nineteen of these at a
 * sitting, so the line says what was found and nothing else.
 *
 * A curator's own refusal is worded from the curator's reason, the curation
 * log's (`keptOut`), never as a rule's. A rule's refusal with no code yet is one
 * its source's next run will record, and says so.
 */

import { CURATION_REASON_WORDS, type CurationReasonCode } from '@tyr/shared/curationLog';
import { ADMISSION_CODES, type AdmissionWhy, type EvidenceValue } from '@tyr/shared/admission';
import { plural } from '../../utils/plural';

export interface AdmissionLine {
  text: string;
  /** The phrase in `text` the works are behind, when there are works to show. */
  highlight?: string;
  /**
   * How many works the phrase claims, when it claims a number. The card carries
   * at most twelve of them, so the preview has to say what it is not showing.
   */
  worksTotal?: number;
  /** The single work the phrase names, which the preview puts first. */
  namedWork?: string;
}

/** A curator's refusal standing on the membership: the reason they gave, where they gave one. */
export interface KeptOutBy {
  reasonCode: CurationReasonCode | null;
}

/** What the line needs besides the code: whose refusal it is, and the place's own name. */
export interface AdmissionContext {
  /** Set where a curator kept the place out (a pinned refusal); null or absent for a rule's. */
  keptOut?: KeptOutBy | null;
  /** The place's own name, so a note that opens with it need not repeat the heading. */
  name?: string;
  /** The kind as a noun with its article ("a tower", `kindNoun`), where the kind has one. */
  kindNoun?: string | null;
}

const NOT_READ_YET = 'No reason recorded. The next run that turns it down records one.';

/** The codes a curator's refusal is written with; every other code is a rule's. */
export const CURATOR_CODES = new Set<AdmissionWhy['code']>(['curator', 'no-longer-listed', 'nothing-to-see']);

const text = (value: EvidenceValue | undefined): string | null =>
  (typeof value === 'string' && value.trim() ? value.trim() : null);
const count = (value: EvidenceValue | undefined): number | null => (typeof value === 'number' ? value : null);
const list = (value: EvidenceValue | undefined): string[] => {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  const one = text(value);
  return one ? [one] : [];
};
const numeral = (value: number) => value.toLocaleString();

/**
 * The class the rule named, as the opening of a sentence. The classes are
 * written for a rule: `archaeological park` takes "an", `roman ruins` is plural
 * and takes no article.
 */
function openingFor(kind: string): string {
  if (/[^s]s$/.test(kind)) return kind[0].toUpperCase() + kind.slice(1);
  return `${/^[aeiou]/i.test(kind) ? 'An' : 'A'} ${kind}`;
}

/** The object's own name dropped from a note that opens with it: the heading already says it. */
function withoutLeadingName(note: string, name: string | undefined): string {
  if (!name) return note;
  for (const separator of [' — ', ': ', ', ']) {
    if (note.startsWith(name + separator)) return note.slice(name.length + separator.length);
  }
  return note;
}

const sentence = (words: string) => (/[.!?]$/.test(words) ? words : `${words}.`);

/** How the art test read, in words that bend with its two counts. */
function paintingShareLine(paintings: number, total: number): AdmissionLine {
  if (total === 1) {
    // Both open with the phrase, in the same casing: the card finds it by an exact `indexOf`.
    const one = 'The one famous work listed here';
    return paintings === 1
      ? { text: `${one} is a painting, and one work is not a collection.`, highlight: one, worksTotal: 1 }
      : { text: `${one} is a sculpture, not a painting.`, highlight: one, worksTotal: 1 };
  }
  const works = `${plural(total, 'famous work')} listed here`;
  if (paintings === 0) {
    return { text: `None of the ${works} is a painting. It reads as sculpture or antiquities.`, highlight: works, worksTotal: total };
  }
  return {
    text: `Only ${paintings} of the ${works} ${paintings === 1 ? 'is a painting' : 'are paintings'}.`,
    highlight: works,
    worksTotal: total,
  };
}

/** What a museum's works of art lack: the best known of those read, against the line. */
function noFamousWorkLine(evidence: AdmissionWhy['evidence']): AdmissionLine {
  const best = list(evidence.works)[0];
  if (!best) return { text: 'The last update found no well-known work of art here.' };
  const editions = Array.isArray(evidence.editions) ? Number(evidence.editions[0]) : null;
  const line = count(evidence.line);
  const figures = editions === null || line === null ? '' : `, has ${plural(editions, 'Wikipedia edition')}, under the line of ${line}`;
  return {
    text: figures ? `None of its works of art is famous enough: the best known, ${best}${figures}.` : `None of its works of art is famous enough. The best known is ${best}.`,
    highlight: best,
    namedWork: best,
  };
}

/** What became of a place where its source has it no more as what it was listed for. */
function goneLine(source: string | null, what: string | null, noun: string): string {
  if (source === 'wikidata') return what === 'class' ? `Wikidata no longer calls it ${noun}.` : 'Wikidata no longer lists this place.';
  if (what === 'object') return 'The marker is gone from OpenStreetMap.';
  if (what === 'marker') return 'OpenStreetMap no longer maps it as a plaque or a memorial stone.';
  if (what === 'people') return 'It names nobody on the lists of famous people any more.';
  return `Its source no longer offers it as ${noun}.`;
}

/** A curator's refusal, in the curator's own reason where they gave one. */
function curatorLine(code: AdmissionWhy['code'] | null, keptOut: KeptOutBy | null | undefined): AdmissionLine {
  if (code === 'no-longer-listed') return { text: 'Kept out by a curator: its source no longer lists it.' };
  if (code === 'nothing-to-see') return { text: 'Kept out by a curator: there is nothing to see.' };
  const said = keptOut?.reasonCode ? CURATION_REASON_WORDS[keptOut.reasonCode] : null;
  return { text: said && keptOut?.reasonCode !== 'other' ? `Kept out by a curator: ${said.toLowerCase()}.` : 'Kept out by a curator.' };
}

/** One line per code: what the rule found, in a curator's words. */
type Words = (evidence: AdmissionWhy['evidence'], context: Pick<AdmissionContext, 'name' | 'kindNoun'>) => AdmissionLine;
const LINES: { [Code in AdmissionWhy['code']]: Words } = {
  'below-world-bars': () => ({ text: 'Below the bars a place needs to be in this kind worldwide.' }),
  'admitted-by-a-mark': () => ({ text: 'In by a guide or list and its readership minimum.' }),
  'kept-as-last-read': (e) => ({
    text: `Kept as it was last read, since this run could not read its ${text(e.unread) ?? 'figures'}.`,
  }),
  'admitted-surroundings': () => ({ text: 'In as one of the best known places around it.' }),
  'stays-surroundings': () => ({ text: 'Stays as one of the best known places around it.' }),
  'kept-surroundings-unread': (e) => ({
    text: `Kept, since this run could not read its ${text(e.unread) ?? 'figures'}.`,
  }),
  'below-surroundings-cut': () => ({ text: 'Not among the best known places around it.' }),
  'under-surroundings-editions': (e) => {
    const editions = count(e.editions);
    return { text: editions === null ? 'Too few Wikipedia editions for its surroundings.' : `${plural(editions, 'Wikipedia edition')}, too few for its surroundings.` };
  },
  'under-surroundings-readers': (e) => {
    const readers = count(e.readers);
    return { text: readers === null ? 'Too few readers for its surroundings.' : `${numeral(readers)} readers a year, too few for its surroundings.` };
  },
  'too-few-neighbours': (e) => {
    const radius = count(e.radius);
    return { text: radius === null ? 'Too few places around it to compare.' : `Too few places within ${radius} km to compare.` };
  },
  'needs-a-guide': (e) => ({
    text: e.unread === true
      ? 'A place of this type needs a travel guide that uses it, and guides were not read this run.'
      : 'A place of this type needs a travel guide that uses it, and none does.',
  }),
  'no-class': () => ({ text: 'Wikidata gives it no class this kind reads.' }),
  'not-this-kind': (e, { kindNoun }) => {
    const label = text(e.label);
    const not = kindNoun ?? 'a place of this kind';
    return { text: label ? `${openingFor(label)}, not ${not}.` : `Not ${not}.` };
  },
  'another-kind': (e) => {
    const label = text(e.label);
    return { text: label ? `${openingFor(label)}, which another kind offers.` : 'Another kind offers it.' };
  },
  'no-kind-yet': (e) => {
    const label = text(e.label);
    return { text: label ? `${openingFor(label)}. No kind offers these yet.` : 'No kind offers places like this yet.' };
  },
  'not-built': (e) => {
    const label = text(e.label) ?? text(e.state);
    return { text: label ? `Not built: ${label}.` : 'Not built, or not finished.' };
  },
  'not-a-place-to-visit': (e) => {
    const labels = list(e.labels);
    return { text: labels.length ? `Not a place you visit: ${labels.join(', ')}.` : 'Not a place you visit.' };
  },
  'no-coordinate': (e) => ({
    text: e.gone === true
      ? 'Wikidata no longer says where it stands, which this list asks for.'
      : 'No coordinates of its own, so it cannot be put on the map.',
  }),
  'off-earth': () => ({ text: 'Its coordinates are not on Earth.' }),
  'inside-a-venue': (e) => {
    const where = text(e.containerLabel);
    return { text: where ? `Kept inside ${where}, and shown with it.` : 'Kept inside another place, and shown with it.' };
  },
  'held-by': (e) => {
    const owner = text(e.ownerLabel);
    return { text: owner ? `Held by ${owner}, and shown with it.` : 'Held by a museum, and shown with it.' };
  },
  'part-of-a-whole': (e) => {
    const whole = text(e.wholeLabel);
    return { text: whole ? `Part of ${whole}, which stands for it.` : 'Part of a larger place, which stands for it.' };
  },
  'folded-into': (e) => {
    const into = text(e.intoLabel);
    const metres = count(e.metres);
    if (!into) return { text: 'Folded into a place beside it.' };
    return { text: metres === null ? `Folded into ${into}.` : `Folded into ${into}, ${numeral(metres)} m away.` };
  },
  'container-unread': (e) => {
    const what = text(e.what);
    return { text: what ? `Inside ${what}, which this run could not read.` : 'Inside a place this run could not read.' };
  },
  'typed-not-this-kind': (e) => {
    const labels = list(e.labels);
    return { text: labels.length ? `Wikidata types it as ${labels.join(', ')}, not as this kind.` : 'Wikidata types it as another kind of place.' };
  },
  'type-not-place': () => ({ text: 'A type of object, not one place you can visit.' }),
  'placed-at-no-venue': () => ({ text: 'Kept at no place this catalogue holds.' }),
  'ambiguous-venue': () => ({ text: 'Two places could hold it, so it is placed at neither.' }),
  'painting-share': (e) => {
    const paintings = count(e.paintings) ?? 0;
    return paintingShareLine(paintings, paintings + (count(e.sculptures) ?? 0));
  },
  'another-purpose': (e) => {
    const purpose = text(e.label);
    return { text: purpose ? `${openingFor(purpose)}, not an art museum.` : 'A museum with another purpose, not an art museum.' };
  },
  'nothing-to-judge': () => ({ text: 'Wikidata lists no famous work here, so there was nothing to judge it by.' }),
  'site-not-venue': (e) => {
    const kind = list(e.classes)[0];
    const work = text(e.namedBy);
    const opening = kind ? openingFor(kind) : 'A building';
    return work
      ? { text: `${opening}, not a museum. It is listed because ${work} is kept there.`, highlight: work, namedWork: work }
      : { text: `${opening}, not a museum you buy a ticket to.` };
  },
  'kill-list': (e) => {
    const labels = list(e.labels);
    return { text: labels.length ? `Not a place you visit: ${labels.join(', ')}.` : 'Not a place you visit.' };
  },
  'not-a-museum-class': (e) => {
    const noun = text(e.noun);
    return { text: noun && noun !== 'museum' ? `Wikidata does not call this a ${noun}.` : 'Wikidata does not call this a museum of any kind.' };
  },
  'works-unseen': (e) => {
    // Each work beside why it cannot be seen, where the run read one: lost, destroyed, whereabouts unknown.
    const works = list(e.works);
    const unseen = list(e.unseen);
    const named = works.map((work, i) => (unseen[i] ? `${work} (${unseen[i]})` : work)).join(', ');
    if (works.length === 0) return { text: 'Its famous works cannot be seen.' };
    return works.length === 1
      ? { text: `Its famous work cannot be seen: ${named}.`, highlight: works[0], namedWork: works[0] }
      : { text: `Its famous works cannot be seen: ${named}.` };
  },
  'editorial': (e, { name }) => {
    const note = text(e.note);
    return { text: note ? `Kept out by hand: ${sentence(withoutLeadingName(note, name))}` : 'Kept out by hand.' };
  },
  'no-row': () => ({ text: 'Wikidata holds no item the rule could read for it.' }),
  'natural-history': () => ({ text: 'A natural history museum, not an archaeology museum.' }),
  'not-archaeology-museum': (e) => ({
    text: count(e.held) === 0
      ? 'Not an archaeology museum, and this list’s last run placed no famous find in it.'
      : 'Not an archaeology museum, and every famous find it holds is shown elsewhere.',
  }),
  'antiquities-department': (e) => {
    const museum = text(e.artMuseum);
    return { text: museum ? `An art museum with an antiquities department: ${museum}.` : 'An art museum with an antiquities department.' };
  },
  'below-line': (e) => {
    const sitelinks = count(e.sitelinks);
    return { text: sitelinks === null ? 'Under the line of Wikipedia editions.' : `${plural(sitelinks, 'Wikipedia edition')}, under the line.` };
  },
  'held-part': (e) => {
    const part = text(e.partLabel);
    return { text: part ? `Shown through ${part}, the part of it a kind holds.` : 'Shown through a part of it that a kind holds.' };
  },
  'in-use-today': (e) => {
    const use = text(e.use);
    return { text: use ? `In use today as ${use}, not an archaeological site.` : 'In use today, not an archaeological site.' };
  },
  'living-place': () => ({ text: 'A living town, not an archaeological site.' }),
  'no-ruin': () => ({ text: 'The map shows no ruin or dig here.' }),
  'retreat-center': () => ({ text: 'A retreat centre, not a place of worship you visit.' }),
  'tower-not-worship': (e) => {
    const labels = list(e.labels);
    return { text: labels.length ? `A tower, not a place of worship: ${labels.join(', ')}.` : 'A tower, not a place of worship.' };
  },
  'street-art-kind': (e) => {
    const kind = text(e.kind);
    return { text: kind ? `Street art of a kind this list does not hold: ${kind}.` : 'Street art of a kind this list does not hold.' };
  },
  'street-art-unmarked': () => ({ text: 'No guide or list marks this street art, and too few read about it.' }),
  'held-work': (e) => {
    const work = text(e.label);
    return work
      ? { text: `In for ${work}, a work kept here.`, highlight: work, namedWork: work }
      : { text: 'In for a work kept here.' };
  },
  'named-by-category': (e) => {
    const category = list(e.category)[0];
    return { text: category ? `In because Wikipedia files it under ${category}.` : 'In because a Wikipedia category names it.' };
  },
  'osm-site': () => ({ text: 'In because OpenStreetMap maps a site here.' }),
  'famous-life': () => ({ text: 'In because it was part of a famous person’s life.' }),
  'no-famous-work': noFamousWorkLine,
  'work-shown-elsewhere': (e) => {
    const work = text(e.work);
    const at = text(e.at);
    if (!work || !at) return { text: 'Its best known work of art is already shown at another place.' };
    return { text: `${work} would bring it in, but is already shown at ${at}.`, highlight: work, namedWork: work };
  },
  'work-held-widely': (e) => {
    const work = text(e.work);
    const holders = count(e.holders);
    if (!work || holders === null) return { text: 'Wikidata names several places for its famous work of art, so it brings none of them in.' };
    return { text: `Wikidata names ${holders} places for ${work}, so it brings none of them in.`, highlight: work, namedWork: work };
  },
  'only-studied': (e) => {
    const people = list(e.people);
    return { text: `${people.length ? people.join(' and ') : 'The person it names'} only studied here, and this list leaves such places out.` };
  },
  'no-part-of-life': (e) => {
    const people = list(e.people).join(' or ');
    if (!people) return { text: 'Nothing read says that a famous person was born, lived, worked or died here.' };
    return { text: `${e.readFrom === 'photo' ? 'The words on its photo do not say' : 'Its words do not say'} that ${people} was born, lived, worked or died here.` };
  },
  'beside-their-place': (e) => {
    const into = text(e.intoLabel);
    const metres = count(e.metres);
    const away = metres === null ? '' : `, ${numeral(metres)} m away`;
    const where = `${into ?? 'another place of the same person'}${away}`;
    return { text: e.offered === false ? `It marks the same life as ${where}, which is kept out.` : `It marks the same life as ${where}, which is in the list instead.` };
  },
  'gone-from-source': (e, { kindNoun }) => ({ text: goneLine(text(e.source), text(e.what), kindNoun ?? 'a place of this kind') }),
  'not-in-run': () => ({ text: 'The last run of its source did not select it, and recorded no reason.' }),
  'curator': () => ({ text: 'Kept out by a curator.' }),
  'no-longer-listed': () => ({ text: 'Kept out by a curator: its source no longer lists it.' }),
  'nothing-to-see': () => ({ text: 'Kept out by a curator: there is nothing to see.' }),
};

/**
 * What a site's line adds where the object that once showed it keeps it in
 * (`keptObject`, ADR-0359): that the ruin is still mapped, links to the place
 * no longer, and is called what. Beside whatever the frame says, since the ruin
 * answers the map's condition and the fame is measured all the same. Null where
 * the evidence names no such object; a null name is a ruin the map leaves
 * unnamed.
 */
function keptObjectWords(evidence: AdmissionWhy['evidence']): string | null {
  if (evidence.keptObject === undefined) return null;
  const now = text(evidence.keptObject);
  const mapped = 'OpenStreetMap still maps its ruin, though no longer with a link to this place.';
  return now ? `${mapped} The map calls the ruin “${now}” now.` : mapped;
}

/** Why a site is in by the object that once showed it, on the place's own card; null for a place in by anything else. */
export function keptObjectLine(why: AdmissionWhy | null | undefined): string | null {
  const kept = why ? keptObjectWords(why.evidence) : null;
  return kept && `In because ${kept}`;
}

/** The line on the card: what was found, short enough to read nineteen times. */
export function admissionLine(why: AdmissionWhy | null | undefined, { keptOut, name, kindNoun }: AdmissionContext = {}): AdmissionLine {
  if (why && CURATOR_CODES.has(why.code)) return curatorLine(why.code, keptOut);
  // A curator kept it out over no code a rule recorded: the curator's own reason, never "not read yet".
  if (!why) return keptOut ? curatorLine(null, keptOut) : { text: NOT_READ_YET };
  const kept = keptObjectWords(why.evidence);
  if (kept && why.code === 'osm-site') return { text: `In because ${kept}` };
  const line = LINES[why.code](why.evidence, { name, kindNoun });
  return kept ? { ...line, text: `${line.text} ${kept}` } : line;
}

/** The rule's code and figures a curation-log act recorded, where it recorded one. */
export function recordedWhy(value: unknown): AdmissionWhy | null {
  if (typeof value !== 'object' || value === null) return null;
  const { code, evidence } = value as { code?: unknown; evidence?: unknown };
  if (!(ADMISSION_CODES as readonly unknown[]).includes(code)) return null;
  const figures = typeof evidence === 'object' && evidence !== null ? evidence : {};
  return { code: code as AdmissionWhy['code'], evidence: figures as AdmissionWhy['evidence'] };
}

/** Where every count of works comes from, said once. */
const WHERE_THE_WORKS_COME_FROM =
  'The count is the works Wikidata lists as held here with their own page in several languages. '
  + 'Nobody publishes whole collections.';

/** How the rule decides, behind ⓘ: only for the codes a curator asks about. */
const HELP: Partial<Record<AdmissionWhy['code'], string>> = {
  'needs-a-guide': 'This type must also be used by a Wikivoyage guide. Passing a fame threshold alone does not complete its rule. A heritage designation can stand for a guide for the types the kind allows.',
  'held-work': 'This kind can admit a place for a qualifying work it holds. The saved reason names that work. The place does not need to qualify by its own fame.',
  'named-by-category': 'This kind read a Wikipedia category as evidence of what the place is. The saved reason names that category. A fame measurement is not the reason for this admission.',
  'osm-site': 'The Archaeology rule found a mapped archaeological site here. A map-based admission has its own conditions, separate from the fame routes.',
  'famous-life': 'A marker’s inscription, the house’s Wikipedia article or the person’s own data on Wikidata says the place was part of their life. The person is on the list of world-famous people or on the local list. A house of somebody else needs articles in three or more Wikipedias and a person a traveller would come for.',
  'no-famous-work': 'An art museum is in for a work kept there with enough Wikipedia editions, or enough readers in a year. '
    + 'Only the works Wikidata places at the museum are read. It may hold a better known one that Wikidata does not place there.',
  'work-shown-elsewhere': 'A work under the line of Wikipedia editions can still bring its museum in when enough people read about it. '
    + 'A work we already show at another place brings in no second one.',
  'work-held-widely': 'A painting or a statue is one thing in one place. Where Wikidata names three or more museums for it, it is not clear which one to travel to. Prints and casts, which exist in several copies, are not held to this.',
  'only-studied': 'A place is in for where a famous person was born, lived, worked or died. A school or a university where they only studied is left out.',
  'antiquities-department': 'A museum department and an independent venue follow different rules. The saved reason records which one was found and, where needed, asks for a curator’s decision.',
  'painting-share': 'A venue Wikidata calls an art museum is let in whatever it holds. '
    + 'This one it does not, so the rule weighed what is kept there. '
    + `It stays only if at least half are paintings.\n\n${WHERE_THE_WORKS_COME_FROM}`,
  'another-purpose': 'A military museum, a natural history museum, a library or an archive may hold a painting. '
    + 'None of them is where a traveller goes to see art, so the rule refuses it before weighing what it holds.',
  'nothing-to-judge': 'A venue Wikidata calls an art museum is let in whatever it holds. '
    + `This one it does not, and no famous work is listed here to weigh.\n\n${WHERE_THE_WORKS_COME_FROM}`,
  'site-not-venue': 'This list is of places you buy a ticket to. '
    + 'A famous work kept in a church or a villa pulls the building in, so a building is refused. '
    + 'Wikidata may call it an art museum as well, and then it stays.',
  'editorial': 'A person decided this one. The automatic tests would have let it in, so no count explains it.',
  'kill-list': 'Some things Wikidata types as museums are not places at all: a curatorial department, a network of museums. '
    + 'An art collection is refused too, unless it is one house with coordinates of its own.',
  'not-a-museum-class': 'Everything in this list has to be typed as a museum of some kind on Wikidata. '
    + 'This one carries no such class, so nothing further was tested.',
  'no-coordinate': 'A place with no coordinate of its own cannot be put on the map or counted into a region. '
    + 'Wikidata property P625 is the one missing.',
};

const KEPT_OBJECT_HELP = 'A site already in stays while the same ruin or dig that showed it is still mapped, whatever its name now. '
  + 'We draw no outline from it, since the map no longer says it is this place.';

/** The rest, behind ⓘ: how the rule decides, where a curator may want to check it. */
export function admissionHelp(why: AdmissionWhy | null | undefined): string | null {
  if (!why) return null;
  const help = HELP[why.code] ?? null;
  if (why.evidence.keptObject === undefined) return help;
  return why.code === 'osm-site' || !help ? KEPT_OBJECT_HELP : `${help}\n\n${KEPT_OBJECT_HELP}`;
}
