/**
 * The facts a place's card composes itself (#3336): whom it commemorates and what it depicts, the starts its dates
 * line gives, the badge of a World Heritage site in danger, its listing, and its type in each kind. Each can be right
 * in the tables and wrong on the card, so each is judged from what the card's own reads carry.
 *
 * The rule and the words are the card's, through the modules it reads them from: which start is the founding's, the
 * building's or the museum's arrival is `besideFounding`, a start's word is `startWord`, a line of subjects is
 * `subjectLineParts`. A date is printed to its year or span: how the card writes a day is not checked.
 */
import { lifePlaceName, subjectLineParts, type LifeAct } from '@tyr/shared/commemorates';
import { spanWords } from '@tyr/shared/dateWords';
import { besideFounding, startWord, type PlaceDate, type StartOf } from '@tyr/shared/lifetime';
import { FAMOUS_PEOPLES_PLACES_KIND_ID, typeLabelOf, typesOfActs } from '@tyr/shared/placeTypes';
import { edtfEnd } from '../compare/catalogue.js';
import { compareField, goldStatements } from '../compare/fields.js';
import { endsAgree, endsBeforeItStarts, isOpenEnd } from '../edtf.js';
import { statementValue } from '../fileSchema.js';
import type { GoldRegistry } from '../registry.js';
import type { GoldSubject } from '../validate.js';
import { Check, kindStatements, statements, type ViewOutcome } from './check.js';

const WORLD_HERITAGE = 'world-heritage';

interface CardSubject { qid: string; label: string; role: string | null; acts?: LifeAct[]; near?: boolean }
type CardStart = PlaceDate & { opening: boolean };

/** What a place's card shows of these facts (GET /api/experiences/:id). */
export interface CardFacts {
  commemorates: CardSubject[];
  depicts: CardSubject[];
  time: { stood: { from: CardStart | null }[]; founded: CardStart | null };
  /** the year UNESCO inscribed the site, null on one no longer listed */
  date_inscribed: string | null;
  /** when a part of a World Heritage site joined the List */
  joined_list: { year: number } | null;
  kinds: { kind_id: number; kind_name: string; type: string | null }[];
}

/** A row's mark in the section of what ended (`no_longer`), of what these checks read. */
export interface EndMark { cause: 'place' | 'kind' | 'delisted'; ending: string | null; until: PlaceDate | null }

/** What a place's rows on its region's list show beside its card: the place page takes its badge and its mark from them. */
export interface RowFacts { inDanger: boolean; dangerSince: number | null; delisted: EndMark | null }

/** A found place, as these checks read it; `row` is null where no list shows it. */
export interface SeenPlace { label: string; subject: GoldSubject; card: CardFacts; row: RowFacts | null }

/** What the checks ask of the city: its declared fields, the field table, and the slug of each kind's id. */
export interface FactsAsked { declared: Record<string, number>; registry: GoldRegistry; kindSlugs: Map<number, string> }

interface Period { from?: string; until?: string }

/** A period as the gold writes it, `true` read as one with no dates. */
const periodOf = (statement: unknown): Period => (statement === true ? {} : statement as Period);

/** Words that follow only where there is something to say: `after(' since ', '1989')`. */
const after = (word: string, said: string | number | null | undefined): string => (said === undefined || said === null || said === '' ? '' : word + String(said));

/** Whether one date lies wholly before another. */
const isBefore = (one: string, other: string): boolean => endsBeforeItStarts(other, one);

/** The start the gold states first, by its order in time, or undefined where it states none. */
function firstStart(stated: unknown[]): string | undefined {
  const starts = stated.map((statement) => periodOf(statement).from).filter((from) => from !== undefined);
  return starts.reduce<string | undefined>((first, from) => (first === undefined || isBefore(from, first) ? from : first), undefined);
}

/** A date to its year or span, its finer or rougher precision beside it where that says more. */
function dateSaid(date: PlaceDate): string {
  const said = spanWords({ ...date, month: null, day: null })!;
  const exact = edtfEnd(date)!;
  return date.month !== null || date.circa ? `${said} (${exact})` : said;
}

const startSaid = (of: StartOf, from: CardStart): string => `${startWord(of, from)} ${dateSaid(from)}`;

/** The subjects as the card's line names them, each with its item; those whose life the place was part of by what they did there. */
function subjectsSaid(subjects: CardSubject[]): string {
  const named = subjects.map((subject) => ({ ...subject, label: `${subject.label} (${subject.qid})` }));
  const line = subjectLineParts(named.filter((subject) => !subject.acts)).map((part) => ('text' in part ? part.text : part.subject.label)).join('');
  return [line, lifePlaceName(named.filter((subject) => subject.acts))].filter(Boolean).join('; ');
}

/**
 * Whom the card says the place commemorates, or what it depicts, by `gold:compare`'s rule: the gold names the items it
 * accepts, so a card that names another differs. A line the gold says nothing of is `gold:compare`'s to send to review.
 */
function checkSubjects(check: Check, line: 'commemorates' | 'depicts', { label, subject, card }: SeenPlace, { registry }: FactsAsked): void {
  const field = registry.fields[line]!;
  const gold = goldStatements((subject.data.statements as Record<string, unknown>)[line], field, subject);
  if (gold.length === 0) return;
  const said = gold.map((statement) => String(statement.value ?? statement.rule) + after(' as ', statement.role)).join(', ');
  const shown = card[line].map((named) => ({ value: named.qid, role: named.role ?? undefined }));
  if (shown.length === 0) check.add(label, 'missing', said, 'names nobody');
  else check.add(label, compareField(field, gold, shown)?.outcome === 'agree' ? 'agree' : 'differ', said, subjectsSaid(card[line]));
}

/** Judge a start the card gives against the one the gold states, or set it apart where the gold states none. */
function judgeStart(check: Check, label: string, gold: string | undefined, shown: CardStart, said: string): void {
  if (gold === undefined) check.setApart(label, 'the gold states no date for it', 'no statement', said);
  else check.add(label, endsAgree(gold, edtfEnd(shown)) ? 'agree' : 'differ', gold, said);
}

/**
 * The construction that begins only after the place already stood, where the gold states none before it: a church of
 * 1846 on a site of 1195. Undefined where the gold holds no such case.
 */
function builtLater(subject: GoldSubject, stood: string | undefined): string | undefined {
  if (stood === undefined) return undefined;
  const built = statements(subject, 'construction').map(periodOf);
  const later = (date: string | undefined): boolean => date !== undefined && isBefore(stood, date);
  // a building with an end alone began at some time before it: it says nothing where that end is later than the start
  const earlier = built.some(({ from, until }) => (from ? !later(from) : Boolean(until) && !later(until)));
  return earlier ? undefined : firstStart(built.filter(({ from }) => later(from)));
}

interface StartChecks { stood: Check; arrived: Check; founded: Check }

/** The dates line's starts, each against the statement it stands for: the founding, the arrival in a building, the building's own. */
function checkStarts(checks: StartChecks, { label, subject, card }: SeenPlace): void {
  const { founded, stood } = card.time;
  const beside = besideFounding(founded, stood);
  const goldStood = firstStart(statements(subject, 'stood'));
  const standing = beside.stood[0]?.from ?? null;
  // one sentence for both: the standing starts on the founding, which alone is said
  const oneSentence = Boolean(founded && stood[0]?.from && !beside.arrived && !standing);
  checkFounding(checks.founded, label, firstStart(statements(subject, 'founded')), oneSentence ? goldStood : undefined, founded);
  if (beside.arrived) checkArrival(checks.arrived, label, subject, goldStood, beside.arrived);
  // a line that says when the museum came, or was founded where it stands, leaves out the building's own start
  checkStanding(checks.stood, label, subject, standing, oneSentence || beside.arrived !== null);
}

/** The founding, held to the gold's, or to the start of the standing the same sentence says where the gold states none. */
function checkFounding(check: Check, label: string, stated: string | undefined, stood: string | undefined, founded: CardStart | null): void {
  if (founded) judgeStart(check, label, stated ?? stood, founded, startSaid('founding', founded));
  else if (stated !== undefined) check.add(label, 'missing', stated, 'no founding');
}

/** The building's own start; `saidOtherwise` where the line gives another start in its place. */
function checkStanding(check: Check, label: string, subject: GoldSubject, standing: CardStart | null, saidOtherwise: boolean): void {
  if (!standing && saidOtherwise) return;
  const stood = firstStart(statements(subject, 'stood'));
  const shown = standing ? startSaid('place', standing) : 'no start';
  const later = builtLater(subject, stood);
  if (stood !== undefined && later !== undefined) {
    check.setApart(label, '#3209: the site or the building on it', `stood from ${stood}, built from ${later}`, shown);
  } else if (standing) judgeStart(check, label, stood, standing, shown);
  else if (stood !== undefined) check.add(label, 'missing', stood, shown);
}

/**
 * When a museum came to its building: the start of a use the gold states of it today, or of the building itself where
 * it was put up for the museum. A building older than its museum, with no dated use, is no statement of the arrival.
 */
function checkArrival(check: Check, label: string, subject: GoldSubject, stood: string | undefined, arrived: CardStart): void {
  const uses = statements(subject, 'use').map(periodOf)
    .flatMap(({ from, until }) => (from !== undefined && isOpenEnd(until) ? [from] : []));
  const starts = stood !== undefined && endsAgree(stood, edtfEnd(arrived)) ? [stood, ...uses] : uses;
  const agreeing = starts.find((from) => endsAgree(from, edtfEnd(arrived)));
  judgeStart(check, label, agreeing ?? starts[0], arrived, `in this building since ${dateSaid(arrived)}`);
}

/** The danger badge today: there while a stay the gold states is open, and nowhere else. */
function checkDanger(check: Check, { label, subject, row }: SeenPlace): void {
  const stays = kindStatements(subject, WORLD_HERITAGE, 'danger').map(periodOf);
  const open = stays.find(({ until }) => isOpenEnd(until));
  if (open) checkBadge(check, label, open, row);
  else if (row && (stays.length > 0 || row.inDanger)) {
    const past = stays.map(({ from, until }) => `${from ?? ''}/${until ?? ''}`).join(', ');
    check.add(label, row.inDanger ? 'differ' : 'agree', past ? `not in danger today (${past})` : 'never in danger', badgeSaid(row));
  }
}

const badgeSaid = ({ inDanger, dangerSince }: RowFacts): string => (inDanger ? `badged in danger${after(' since ', dangerSince)}` : 'no badge');

/** The badge of a site in danger today, and the year it gives. */
function checkBadge(check: Check, label: string, stay: Period, row: RowFacts | null): void {
  const said = `in danger${after(' since ', stay.from)}`;
  if (!row?.inDanger) check.add(label, 'missing', said, row ? badgeSaid(row) : 'on no list');
  else check.add(label, sameYear(stay.from, row.dangerSince) ? 'agree' : 'differ', said, badgeSaid(row));
}

/** Whether a stated date may be in the year shown; a side that gives none disputes nothing. */
function sameYear(stated: string | undefined, year: number | null): boolean {
  return stated === undefined || year === null || endsAgree(stated, edtfEnd({ year, span: null, circa: false }));
}

/** What the card says of the site's listing: its year, or that it ended. */
function listingShown({ card, row }: SeenPlace): { year: number | null; delisted: EndMark | null; said: string } {
  if (card.date_inscribed !== null) return { year: Number(card.date_inscribed), delisted: null, said: `inscribed ${card.date_inscribed}` };
  if (row?.delisted) {
    const { ending, until } = row.delisted;
    return { year: null, delisted: row.delisted, said: `no longer listed: ${ending ?? 'delisted'}${after(' ', until && dateSaid(until))}` };
  }
  if (card.joined_list) return { year: card.joined_list.year, delisted: null, said: `joined the list ${card.joined_list.year}` };
  return { year: null, delisted: null, said: 'no listing' };
}

/** The World Heritage listing: its year while the gold's listing is open, and that it ended once the gold says so. */
function checkListing(check: Check, place: SeenPlace): void {
  const { label, subject, card } = place;
  const listings = kindStatements(subject, WORLD_HERITAGE, 'listed').map(periodOf);
  const { year, delisted, said } = listingShown(place);
  if (listings.length === 0) {
    // a part's year of joining is its site's line, which the gold states of the site
    if (card.date_inscribed !== null || delisted) check.add(label, 'differ', 'never listed', said);
    return;
  }
  const open = listings.find(({ until }) => isOpenEnd(until));
  const ended = listings.at(-1)!.until;
  const goldSays = open ? `listed${after(' since ', open.from)}` : `no longer listed${after(', until ', ended)}`;
  if (year === null && !delisted) {
    check.add(label, 'missing', goldSays, said);
    return;
  }
  const agrees = open ? !delisted && sameYear(open.from, year) : endedAsStated(ended, delisted);
  check.add(label, agrees ? 'agree' : 'differ', goldSays, said);
}

/** Whether the row says the listing ended, on the day the gold gives where it gives one itself. */
const endedAsStated = (ended: string | undefined, delisted: EndMark | null): boolean =>
  delisted !== null && (!delisted.until || endsAgree(ended, edtfEnd(delisted.until)));

/** The types a card shows a place under in a kind: its own, or in Famous people's places one for each thing done there. */
function typesShown(kind: CardFacts['kinds'][number], card: CardFacts): readonly string[] {
  const lives = card.commemorates.filter((subject) => subject.acts);
  if (kind.kind_id === FAMOUS_PEOPLES_PLACES_KIND_ID && lives.length > 0) return typesOfActs(lives);
  return kind.type === null ? [] : [kind.type];
}

function typeOutcome(gold: string[], types: readonly string[]): ViewOutcome {
  if (types.length === 0) return 'missing';
  return gold.length > 0 && gold.every((type) => types.includes(type)) ? 'agree' : 'differ';
}

const typeSaid = (kind: string, types: readonly string[]): string => `${kind}: ${types.map((type) => typeLabelOf(type) ?? type).join(', ') || 'no type'}`;

/** The type in each kind the gold files the place under and its card shows it in. */
function checkTypes(check: Check, { label, subject, card }: SeenPlace, { kindSlugs }: FactsAsked): void {
  for (const slug of Object.keys(subject.data.kinds ?? {})) {
    const gold = kindStatements(subject, slug, 'type').map(statementValue).map(String);
    const kind = card.kinds.find((held) => kindSlugs.get(held.kind_id) === slug);
    if (!kind) continue;
    const types = typesShown(kind, card);
    if (gold.length === 0 && types.length === 0) continue;
    check.add(label, typeOutcome(gold, types), typeSaid(slug, gold), typeSaid(kind.kind_name, types));
  }
}

/** Judge the five facts on every place's card. A field the city has not declared is not scored. */
export function factChecks(places: SeenPlace[], asked: FactsAsked): Check[] {
  const check = (name: string, field: string): Check =>
    new Check(name, field, asked.registry.fields[field]?.goldClass ?? 'strict', Object.hasOwn(asked.declared, field));
  const commemorates = check('whom it commemorates', 'commemorates');
  const depicts = check('what it depicts', 'depicts');
  const starts = { stood: check('the start on its dates line', 'stood'), arrived: check('its arrival in the building', 'use'), founded: check('its founding on the dates line', 'founded') };
  const danger = check('the danger badge', 'danger');
  const listing = check('its World Heritage listing', 'listed');
  const type = check('its type in a kind', 'type');
  for (const place of places) {
    checkSubjects(commemorates, 'commemorates', place, asked);
    checkSubjects(depicts, 'depicts', place, asked);
    checkStarts(starts, place);
    checkDanger(danger, place);
    checkListing(listing, place);
    checkTypes(type, place, asked);
  }
  starts.stood.notes.push('Compared with the start of the first period the gold says the place stood. The first start the line gives is read, in the word the card uses'
    + ' ("Built", or "Opened"); how it writes a day is not checked. A museum that came to its building later is under "its arrival in the building".');
  starts.arrived.notes.push('Compared with the start of a use the gold states of today, or of the building where it was put up for the museum.');
  type.notes.push('Asked only of a kind the card shows the place in; which kinds it is in is gold:compare\'s question.');
  return [commemorates, depicts, starts.stood, starts.arrived, starts.founded, danger, listing, type];
}
