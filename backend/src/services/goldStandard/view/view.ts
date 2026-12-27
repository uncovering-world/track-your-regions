/**
 * The traveller's view of a city's gold (#3277, ADR-0270 decision 5, the third question): what the region list and
 * the place card show of each subject the catalogue found, against what the gold's statements say a good guide shows.
 * Every expectation is read from a statement the gold already holds; none is written for this check.
 *
 * The reads are the ones a traveller's screen makes, fetched by the caller before it asks: a place's card, the list
 * of each region a card names as its own, and the works on a venue's card. This module only judges them.
 */
import { isOpenEnd } from '../edtf.js';
import { statementValue } from '../fileSchema.js';
import type { GoldRegistry } from '../registry.js';
import type { GoldSubject } from '../validate.js';
import { foldName, goldNames, wholesOf, type Alignment } from '../compare/align.js';
import { commonsFile } from '../compare/catalogue.js';
import { table, wholesAbove } from '../compare/report.js';
import { factChecks, type CardFacts, type FactsAsked, type RowFacts, type SeenPlace } from './cardFacts.js';
import { Check, statements, type ViewCase, type ViewCheck } from './check.js';

/** What a place's card shows, of what this check reads (GET /api/experiences/:id). */
export interface CardRead extends CardFacts {
  id: number;
  name: string;
  image_url: string | null;
  image_credit: object | null;
  part_of: { id: number; name: string } | null;
  lies_within: { id: number; name: string }[];
  regions: { id: number; name: string }[];
  /** null where the place is placed in no region */
  leaf_region_names: string[] | null;
}

/** Where a region's list shows its places: the first screen, the tail behind it, the section of what no longer stands. */
export interface ListRead {
  name: string; head: Set<number>; tail: Set<number>; noLonger: Set<number>;
  /** what each place's rows say beside where they stand */
  facts: Map<number, RowFacts>;
}

/** A work on a venue's card (GET /api/experiences/:id/treasures). */
export interface WorkRead { id: number; is_iconic: boolean }

/** The reads, fetched before the check: by place id, by region id, by venue id. */
export interface ViewReads {
  cards: Map<number, CardRead>;
  lists: Map<number, ListRead>;
  works: Map<number, WorkRead[]>;
}

/** The ids a found subject has in the catalogue, by gold key: a place's and a work's. */
function foundIds(alignment: Alignment): { places: Map<string, number>; works: Map<string, number> } {
  const places = new Map<string, number>();
  const works = new Map<string, number>();
  for (const { gold, catalogue } of alignment.found) {
    if (catalogue.waiting) continue;
    (catalogue.sort === 'place' ? places : works).set(gold.key, catalogue.id);
  }
  return { places, works };
}

/** A gold reference written inside its city's folder, made whole. */
function keyOf(reference: string, city: string): string {
  return reference.includes('/') ? reference : `${city}/${reference}`;
}

/** Whether the gold says the place no longer stands: it has periods of standing, and none of them is open. */
export function noLongerStands(subject: GoldSubject): boolean {
  const stood = statements(subject, 'stood');
  return stood.length > 0 && stood.every((statement) => statement !== true && !isOpenEnd((statement as { until?: string }).until));
}

/** The venues a work is held at today, as gold keys: each open `held_at`. */
export function venuesToday(work: GoldSubject): string[] {
  return statements(work, 'held_at')
    .filter((statement) => isOpenEnd((statement as { until?: string }).until))
    .map(statementValue).filter((value): value is string => typeof value === 'string')
    .map((reference) => keyOf(reference, work.city));
}

/** The regions whose own lists hold the card's place: the leaves it is placed in. */
export function ownRegions(card: CardRead): { id: number; name: string }[] {
  const leaves = card.leaf_region_names ?? [];
  return card.regions.filter((region) => leaves.includes(region.name));
}

/**
 * Where a card's own regions' lists show the place, the part the gold expects asked first: a place still offered in
 * one kind is on the list itself while another kind's section of what no longer stands holds it too.
 */
function listedAs(card: CardRead, reads: ViewReads, gone: boolean): { where: 'head' | 'tail' | 'noLonger' | 'absent'; region: string } {
  const own = ownRegions(card);
  for (const where of gone ? ['noLonger', 'head', 'tail'] as const : ['head', 'tail', 'noLonger'] as const) {
    const list = own.map((region) => reads.lists.get(region.id)).find((read) => read?.[where].has(card.id));
    if (list) return { where, region: list.name };
  }
  return { where: 'absent', region: own.map((region) => region.name).join(', ') || 'no region' };
}

/** What the rows of a place on its own regions' lists say of it, taken together; null where no list shows it. */
function rowFacts(card: CardRead, reads: ViewReads): RowFacts | null {
  return ownRegions(card).map((region) => reads.lists.get(region.id)?.facts.get(card.id))
    .reduce<RowFacts | null>((held, row) => (row ? joinRows(held, row) : held), null);
}

/** Two rows of one place as one: a place has a row in each kind, and its mark of delisting only in the one that lost it. */
export function joinRows(one: RowFacts | null, other: RowFacts): RowFacts {
  if (!one) return other;
  return { inDanger: one.inDanger || other.inDanger, dangerSince: one.dangerSince ?? other.dangerSince, delisted: one.delisted ?? other.delisted };
}

const WHERE = { head: 'on the list', tail: 'in the list\'s tail', noLonger: 'under "no longer there"', absent: 'on no list' };

function checkListed(check: Check, label: string, subject: GoldSubject, card: CardRead, reads: ViewReads, tally: Map<string, number>): void {
  const gone = noLongerStands(subject);
  const { where, region } = listedAs(card, reads, gone);
  tally.set(where, (tally.get(where) ?? 0) + 1);
  const shows = `${WHERE[where]} of ${region}`;
  if (where === 'absent') check.add(label, 'missing', gone ? 'no longer stands' : 'stands', shows);
  else check.add(label, gone === (where === 'noLonger') ? 'agree' : 'differ', gone ? 'no longer stands' : 'stands', shows);
}

function checkName(check: Check, label: string, subject: GoldSubject, card: CardRead): void {
  const names = goldNames(subject);
  check.add(label, names.some((name) => foldName(name) === foldName(card.name)) ? 'agree' : 'differ', names[0] ?? '', card.name);
}

function checkPicture(picture: Check, credit: Check, label: string, subject: GoldSubject, card: CardRead): void {
  if (card.image_url) credit.add(label, card.image_credit ? 'agree' : 'differ', 'credited', card.image_credit ? 'credited' : 'no credit');
  const file = statements(subject, 'picture').map(statementValue).find((value): value is string => typeof value === 'string');
  if (!file) return;
  if (!card.image_url) {
    picture.add(label, 'missing', file, 'no picture');
    return;
  }
  const shown = commonsFile(card.image_url) ?? card.image_url;
  picture.add(label, file.replace(/_/g, ' ') === shown ? 'agree' : 'differ', file, shown);
}

function checkWhole(check: Check, label: string, subject: GoldSubject, card: CardRead, places: Map<string, number>): void {
  for (const whole of wholesOf(subject)) {
    const id = places.get(whole);
    if (id === undefined) continue;
    const wholeLabel = whole.replace(`${subject.city}/`, '');
    if (card.part_of?.id === id) check.add(label, 'agree', wholeLabel, `part of ${card.part_of.name}`);
    else if (card.lies_within.some((other) => other.id === id)) check.add(label, 'agree', wholeLabel, 'lies within it');
    else {
      const shown = [card.part_of ? `part of ${card.part_of.name}` : null, ...card.lies_within.map((other) => `within ${other.name}`)].filter(Boolean);
      check.add(label, 'missing', wholeLabel, shown.join('; ') || 'no whole');
    }
  }
}

function checkWork(
  shown: Check, iconic: Check, label: string, work: GoldSubject, workId: number,
  subjects: Map<string, GoldSubject>, places: Map<string, number>, reads: ViewReads,
): void {
  for (const venue of venuesToday(work)) {
    const cards = [venue, ...wholesAbove(venue, subjects)].map((key) => places.get(key)).filter((id) => id !== undefined);
    if (cards.length === 0) continue;
    const venueLabel = venue.replace(`${work.city}/`, '');
    const row = cards.flatMap((id) => reads.works.get(id) ?? []).find((held) => held.id === workId);
    if (!row) {
      shown.add(label, 'missing', `on ${venueLabel}'s card`, 'not on it');
      continue;
    }
    shown.add(label, 'agree', `on ${venueLabel}'s card`, 'on it');
    const goldIconic = statements(work, 'iconic').length > 0;
    iconic.add(label, goldIconic === row.is_iconic ? 'agree' : 'differ', goldIconic ? 'iconic' : 'not iconic', row.is_iconic ? 'marked iconic' : 'not marked');
  }
}

/** The checks' names, which the report prints and the quality sheet finds a check by. */
export const VIEW_CHECKS = {
  listed: 'on its region\'s list',
  name: 'name on the card',
  picture: 'picture on the card',
  credit: 'the picture\'s credit',
  whole: 'its whole on the card',
  works: 'a work on its venue\'s card',
  iconic: 'the Iconic badge',
} as const;

/** The gold class of a field the check reads, from the field table. */
function classOf(registry: GoldRegistry, field: string): string {
  return registry.fields[field]?.goldClass ?? 'strict';
}

/** What the view asks of a city's reading (`readCity`). */
export interface ViewedCity extends FactsAsked { city: string; subjects: Map<string, GoldSubject>; alignment: Alignment }

/** Judge the reads against the gold, check by check. */
export function viewCity(read: ViewedCity, reads: ViewReads): ViewCheck[] {
  const { city, subjects, registry, alignment } = read;
  const listed = new Check(VIEW_CHECKS.listed, 'stood', classOf(registry, 'stood'));
  const name = new Check(VIEW_CHECKS.name, 'name', classOf(registry, 'name'));
  const picture = new Check(VIEW_CHECKS.picture, 'picture', classOf(registry, 'picture'));
  const credit = new Check(VIEW_CHECKS.credit, 'picture', 'strict');
  const whole = new Check(VIEW_CHECKS.whole, 'part_of', classOf(registry, 'part_of'));
  const works = new Check(VIEW_CHECKS.works, 'held_at', classOf(registry, 'held_at'));
  const iconic = new Check(VIEW_CHECKS.iconic, 'iconic', classOf(registry, 'iconic'));
  const { places, works: workIds } = foundIds(alignment);
  const tally = new Map<string, number>();
  const seen: SeenPlace[] = [];
  for (const [key, id] of places) {
    const subject = subjects.get(key)!;
    if (subject.city !== city) continue;
    const card = reads.cards.get(id);
    if (!card) continue;
    const label = key.replace(`${city}/`, '');
    checkListed(listed, label, subject, card, reads, tally);
    checkName(name, label, subject, card);
    checkPicture(picture, credit, label, subject, card);
    checkWhole(whole, label, subject, card, places);
    seen.push({ label, subject, card, row: rowFacts(card, reads) });
  }
  // which part of the list is not this check's to judge: the coverage report asks it of each survey entry
  listed.notes.push(`On the first screen ${tally.get('head') ?? 0}, in the tail ${tally.get('tail') ?? 0}, under "no longer there" ${tally.get('noLonger') ?? 0}.`
    + ' Whether a place belongs on the first screen is the coverage report\'s question (offered or shadowed).');
  for (const [key, id] of workIds) {
    const work = subjects.get(key)!;
    if (work.city === city) checkWork(works, iconic, key.replace(`${city}/`, ''), work, id, subjects, places, reads);
  }
  return [listed, name, picture, credit, whole, works, iconic, ...factChecks(seen, read)];
}

/** The cards, regions and venues the check reads, so the caller fetches each once. */
export function viewWants(city: string, subjects: Map<string, GoldSubject>, alignment: Alignment): { places: number[]; venues: number[] } {
  const { places, works } = foundIds(alignment);
  const own = [...places].filter(([key]) => subjects.get(key)?.city === city).map(([, id]) => id);
  const venues = new Set<number>();
  for (const key of works.keys()) {
    const work = subjects.get(key)!;
    if (work.city !== city) continue;
    for (const venue of venuesToday(work)) {
      for (const at of [venue, ...wholesAbove(venue, subjects)]) {
        const id = places.get(at);
        if (id !== undefined) venues.add(id);
      }
    }
  }
  return { places: own, venues: [...venues] };
}

/** A check's counts as its row prints them. One with no case says so: zeros would read as agreement. */
function countsSaid({ declared, counts, cases, apart }: ViewCheck): string[] {
  if (!declared) return ['not annotated in this city', '', ''];
  if (cases.length === 0) return [apart.length === 0 ? 'no case in this city' : 'none counted', '', ''];
  return [counts.agree, counts.differ, counts.missing].map(String);
}

/** What a check found: its notes, the cases that did not agree, and those counted neither way. */
function sectionOf(check: ViewCheck, shown: ViewCase[]): string {
  const header = ['the gold says', 'the traveller sees'];
  return [
    `## ${check.name}`,
    '',
    ...check.notes.flatMap((note) => [note, '']),
    ...(shown.length === 0 ? [] : [table(['gold', 'outcome', ...header], shown.map((entry) => [entry.gold, entry.outcome, entry.goldSays, entry.viewShows])), '']),
    ...(check.apart.length === 0 ? [] : [
      `Counted neither as right nor as wrong: ${check.apart.length}.`, '',
      table(['gold', 'why', ...header], check.apart.map((entry) => [entry.gold, entry.why, entry.goldSays, entry.viewShows])), '',
    ]),
  ].join('\n');
}

/** The report in Markdown: one row a check, then the cases that did not agree; an agreement is counted, not listed. */
export function renderView(checks: ViewCheck[], header: string): string {
  const rows = checks.map((check) => [check.name, check.field, check.goldClass, ...countsSaid(check)]);
  const shown = (check: ViewCheck): ViewCase[] => check.cases.filter((entry) => entry.outcome !== 'agree');
  const sections = checks.filter((check) => shown(check).length > 0 || check.apart.length > 0 || (check.cases.length > 0 && check.notes.length > 0))
    .map((check) => sectionOf(check, shown(check)));
  return [header, '', table(['check', 'gold field', 'class', 'agree', 'differ', 'missing'], rows), '', ...sections].join('\n');
}
