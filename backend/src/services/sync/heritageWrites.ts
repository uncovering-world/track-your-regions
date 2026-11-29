/**
 * What the UNESCO run writes of what the list says of a World Heritage Site
 * (#2648): the inscription's criteria and area, the stays on the List of World
 * Heritage in Danger and the periods the site is on the List, held on its
 * World Heritage membership (`db/heritageWriter.ts`), each through the gate
 * as one field (`heritage.*`, `@tyr/shared/heritage`).
 *
 * - **The criteria and the area pass the gate** (`unseen`, ADR-0139): no reader
 *   is shown either. An area re-taken within a tenth of the stored one is filed
 *   as `remeasured` (Danube Limes, 821.7474 ha -> 821.748).
 * - **The stays and the listing are shown**: a card draws the In Danger badge
 *   while a stay is open, and says the year the site was inscribed while it is
 *   listed. Under a gated source on a place a reader sees, a change is held for
 *   a curator, as any shown field is; on a record this model never wrote (no
 *   inscription yet: a fresh catalogue, or the first run after migration 269)
 *   the first listing and the first stays fill it in and pass (`first-date`,
 *   ADR-0217 decision 3), so Aleppo keeps its badge whatever the gate.
 * - **A site the list names again is listed again**: its last listing opens,
 *   only ever toward more visibility (ADR-0020), whatever a curator answered
 *   when the list stopped naming it.
 * - **The run never ends a listing**: the list's silence is a question
 *   (`missing_since`), and a curator's former ends it on the day they choose
 *   (`closeListing`), but for a delisted site the run takes in, whose listing
 *   arrives ended as Wikidata dates it (`delistedSites.ts`).
 * - **A field a curator claimed** (`curated_fields`, `heritage.danger`) is
 *   left as it stands, and so is a curator's stay.
 *
 * The stays the run proposes are one list, read from three places (`staysOf`):
 * the open stay UNESCO's dataset gives (Aleppo, since 2013); the stays
 * Wikidata states on the site's items and its components' (`siteStays`:
 * Cologne Cathedral 2004 -> 2006); and the stays the record holds that ended,
 * which a source no longer stating them does not take away (the Simien
 * Mountains, 1996 -> 2017, whose end Wikidata does not state).
 */

import type { PoolClient } from 'pg';
import { periodOf } from '@tyr/shared/lifetime';
import { criteriaSet, HERITAGE_FIELDS, type HeritageCriterion, type HeritageField } from '@tyr/shared/heritage';
import { placeFieldUnseen } from '@tyr/shared/placeFields';
import type { LockedExperience } from '../../db/experienceWriter.js';
import {
  heritageOf, writeDangerStays, writeInscription, writeListings,
  type HeldHeritage, type HeritagePeriod, type Inscription, type ListingPeriod, type StoredListing, type StoredStay,
} from '../../db/heritageWriter.js';
import { CURATOR_SOURCE_ID } from '../../db/membership.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import { REMEASURED_SHARE, type ChangeSetResult, type FieldChange, type GatePass } from './changeSet.js';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';

export { UNESCO_SOURCE_ID };

/** What the run reads of one site. */
export interface HeritageReading extends Inscription {
  /** The listing the list gives: open from the year of inscription, or ended for a delisted site taken in. */
  listing: ListingPeriod;
  /** The open stay on the Danger List the dataset gives, from the year it gives; null where it reads none. */
  openStay: HeritagePeriod | null;
  /** The stays Wikidata states for the site; null where they were not read. */
  stated: readonly HeritagePeriod[] | null;
}

/** What the gate needs to know of the run and the place. */
export interface HeritageGate {
  /** The source holds what it finds for a curator (`requires_curation`). */
  gated: boolean;
  /** A reader sees the place, so a gated source's change to a shown field is held. */
  held: boolean;
  /** A curator's claims on the membership (`curated_fields`). */
  claimed: readonly string[];
}

export interface HeritageDecision {
  inscription?: Inscription;
  stays?: StoredStay[];
  listings?: StoredListing[];
  /** What it wrote, a pass marked as such. */
  written: FieldChange[];
  /** What it holds back for a curator. */
  held: FieldChange[];
}

const NEVER = Number.POSITIVE_INFINITY;

/**
 * The days a period may cover, as the schema's `danger_periods_hold` reads
 * them: from its start, or with none from always; to its end, or, ended at a
 * date not known, to its start, or with neither for ever.
 */
function spanOf(period: HeritagePeriod): { first: number; last: number } {
  const first = period.from ? periodOf(period.from).first : -NEVER;
  if (!period.ended) return { first, last: NEVER };
  if (period.until) return { first, last: periodOf(period.until).last };
  return { first, last: period.from ? first : NEVER };
}

const overlap = (a: HeritagePeriod, b: HeritagePeriod): boolean =>
  spanOf(a).first <= spanOf(b).last && spanOf(b).first <= spanOf(a).last;

/** The later of two ends by the last day each may be. */
const laterOf = (a: SourcedDate | null, b: SourcedDate | null) =>
  (!a || (b && periodOf(b).last > periodOf(a).last) ? b : a);

/**
 * Stays Wikidata states on several items as one list per stay (ported from the
 * held history of #2127): a stay with no date at all says only that the site
 * stood on the list, so it is left out once another is dated (the Bamiyan
 * Valley's item, beside the Buddhas' stay from 2003); two that overlap, one
 * stay stated on two components, are one, from the earlier start to the later
 * end (site 144's components state 2004 -> 2014 and 2004 -> 2015).
 */
export function siteStays(stays: readonly HeritagePeriod[]): HeritagePeriod[] {
  const dated = stays.filter((stay) => stay.from !== null || stay.until !== null);
  if (dated.length === 0) return stays.slice(0, 1).map((stay) => ({ ...stay }));
  const merged: HeritagePeriod[] = [];
  // The last day the newest stay's group reaches: a merged end not known reads
  // as its start (`spanOf`), while the stays in the group reached further.
  let reach = -NEVER;
  for (const stay of [...dated].sort((a, b) => spanOf(a).first - spanOf(b).first)) {
    const last = merged.at(-1);
    if (!last || spanOf(stay).first > reach) { merged.push({ ...stay }); reach = spanOf(stay).last; continue; }
    reach = Math.max(reach, spanOf(stay).last);
    const from = last.from && (!stay.from || periodOf(last.from).first <= periodOf(stay.from).first) ? last.from : stay.from;
    // Open if either is; ended at the later end, or at a date not known where either end is.
    const ended = last.ended && stay.ended;
    const until = ended && last.until && stay.until ? laterOf(last.until, stay.until) : null;
    merged[merged.length - 1] = { from, ended, until };
  }
  return merged;
}

/** Which of two overlapping stays stands: the open one, then one whose end is dated, then the earlier. */
function stands(a: HeritagePeriod, b: HeritagePeriod): HeritagePeriod {
  if (a.ended !== b.ended) return a.ended ? b : a;
  if ((a.until === null) !== (b.until === null)) return a.until ? a : b;
  return spanOf(a).first <= spanOf(b).first ? a : b;
}

const byStart = (a: HeritagePeriod, b: HeritagePeriod): number => spanOf(a).first - spanOf(b).first;

/**
 * The stays the run proposes for a site (the header's three places): a stay
 * Wikidata leaves open stands only as the dataset's open stay; on a site the
 * dataset reads in no danger it ended at a date not known, and on a delisted
 * site it ended with the listing (Liverpool, 2012 -> 21 July 2021). A stay
 * the record holds open that the dataset no longer reads ended too. Stays that
 * overlap are one (`stands`), and a curator's stay stands over any of them:
 * the run's own stays are answered, the curator's left as they stand.
 */
export function staysOf(
  reading: HeritageReading, stored: readonly StoredStay[], listingsKept: readonly StoredListing[] | null = null,
): StoredStay[] {
  // The end of the listing that stands after this run: the record's where it
  // keeps one ended (a later reading of the day does not move the stay alone).
  const standing = listingsKept?.at(-1);
  const readEnd = reading.listing.ended ? reading.listing.until : null;
  const delistedOn = standing?.ended ? standing.until : readEnd;
  const closed = (stay: HeritagePeriod): HeritagePeriod =>
    (stay.ended ? stay : { ...stay, ended: true, until: delistedOn });
  const theirs = curators(stored);
  const ours = runs(stored).map(({ from, ended, until }) => ({ from, ended, until }));
  const candidates: HeritagePeriod[] = [
    ...siteStays(reading.stated ?? []).filter((stay) => stay.ended || !reading.openStay).map(closed),
    ...ours.filter((stay) => stay.ended || !reading.openStay).map(closed),
    ...(reading.openStay ? [reading.openStay] : []),
  ];
  const kept: HeritagePeriod[] = [];
  for (const stay of candidates.sort(byStart)) {
    const clash = kept.findIndex((other) => overlap(other, stay));
    if (clash < 0) kept.push(stay);
    else kept[clash] = stands(kept[clash], stay);
  }
  return kept.filter((stay) => !theirs.some((other) => overlap(other, stay)))
    .map((stay): StoredStay => ({ ...stay, sourceId: UNESCO_SOURCE_ID, decidedBy: null }));
}

const curators = (stays: readonly StoredStay[]) => stays.filter((stay) => stay.sourceId === CURATOR_SOURCE_ID);
const runs = (stays: readonly StoredStay[]) => stays.filter((stay) => stay.sourceId !== CURATOR_SOURCE_ID);

/** A list's periods as the change record files them: dates and ends, not who stated them or from which statement. */
const filedPeriods = (periods: readonly (HeritagePeriod & { ending?: unknown })[]) => (periods.length === 0 ? null : periods.map(
  (period) => ({ from: period.from, ended: period.ended, until: period.until, ...('ending' in period ? { ending: period.ending } : {}) }),
));
/** A date as the calendar reads it, without the statement it was read from. */
const calendarOf = (date: SourcedDate | null) => (date && { year: date.year, month: date.month, day: date.day, span: date.span, circa: date.circa });
/**
 * Whether two lists say the same: the same dates, ends and endings. A statement
 * Wikidata replaced with one giving the same dates changes nothing a curator is
 * asked about; the change record still files the dates with their statement.
 */
const samePeriods = (a: readonly HeritagePeriod[], b: readonly HeritagePeriod[]): boolean => {
  const said = (periods: readonly HeritagePeriod[]) => JSON.stringify((filedPeriods(periods) ?? []).map(
    (period) => ({ ...period, from: calendarOf(period.from), until: calendarOf(period.until) }),
  ));
  return said(a) === said(b);
};

/**
 * The listings the run proposes: the list's own where the record holds none;
 * the last one opened again where the list names a site it had ended; the open
 * one with the start the list gives.
 */
function listingsOf(reading: HeritageReading, stored: readonly StoredListing[]): { listings: StoredListing[]; pass?: GatePass; always?: boolean } {
  const last = stored.at(-1);
  if (!last) return { listings: [{ ...reading.listing, sourceId: UNESCO_SOURCE_ID, decidedBy: null }], pass: 'first-date' };
  if (last.ended && !reading.listing.ended) {
    return { listings: [...stored.slice(0, -1), { ...last, ended: false, until: null, ending: null, decidedBy: null, sourceId: UNESCO_SOURCE_ID }], always: true };
  }
  if (last.ended || last.sourceId === CURATOR_SOURCE_ID) return { listings: [...stored] };
  return { listings: [...stored.slice(0, -1), { ...last, from: reading.listing.from }] };
}

/** One field's change, written or held. */
function change(field: HeritageField, old: unknown, next: unknown, held: boolean, pass?: GatePass): FieldChange {
  const significance = placeFieldUnseen(field) ? 'minor' : 'major';
  return { field, old, new: next, significance, curatedConflict: false, held, ...(pass ? { passedTheGate: pass } : {}) };
}

/** The pass an area's rewrite takes: re-taken within a tenth, or else unseen. */
function areaPass(old: number | null, next: number | null): GatePass {
  return old !== null && next !== null && Math.abs(next - old) / old < REMEASURED_SHARE ? 'remeasured' : 'unseen';
}

/**
 * The dataset's criteria, with (vi) where the site's own Wikidata items state
 * it and agree with the dataset on the other nine. A missing criterion is an
 * omission, and a wrong one is a false claim about the place: Wikidata agrees
 * with the dataset on the nine on 1,234 of 1,270 sites, measured on
 * 2026-11-29, and where it does not it mostly holds a nomination's criteria
 * rather than the inscription's (Hopewell Ceremonial Earthworks, (iii)(vi) for
 * the inscribed (i)(iii)), so a (vi) beside a disagreement is not taken.
 */
export function withSixth(
  dataset: readonly HeritageCriterion[] | null, wikidata: readonly HeritageCriterion[] | null,
): HeritageCriterion[] | null {
  const kept = dataset ? [...dataset] : null;
  if (!wikidata?.includes('(vi)')) return kept;
  const others = wikidata.filter((criterion) => criterion !== '(vi)');
  const agree = others.length === (dataset?.length ?? 0) && others.every((criterion) => dataset?.includes(criterion));
  return agree ? criteriaSet([...(dataset ?? []), '(vi)']) : kept;
}

/**
 * The inscription's two unseen fields: written whatever the gate, each where
 * unclaimed. A run that did not read the site's items (`stated` null: the
 * subset is not built) cannot see (vi), so a stored (vi) whose other nine
 * still agree with the dataset is kept, as the stays are: Seville keeps
 * (i)(ii)(iii)(vi) against the dataset's (i)(ii)(iii), and Hiroshima keeps
 * (vi) against none.
 */
function decideInscription(stored: HeldHeritage, reading: HeritageReading, gate: HeritageGate, decision: HeritageDecision): void {
  const before = stored.inscription ?? { criteria: null, areaHa: null };
  const next = { ...before };
  const criteria = reading.stated === null ? withSixth(reading.criteria, before.criteria) : reading.criteria;
  if (!gate.claimed.includes(HERITAGE_FIELDS.criteria) && JSON.stringify(before.criteria) !== JSON.stringify(criteria)) {
    next.criteria = criteria;
    decision.written.push(change(HERITAGE_FIELDS.criteria, before.criteria, criteria, false, 'unseen'));
  }
  if (!gate.claimed.includes(HERITAGE_FIELDS.area) && before.areaHa !== reading.areaHa) {
    next.areaHa = reading.areaHa;
    decision.written.push(change(HERITAGE_FIELDS.area, before.areaHa, reading.areaHa, false, areaPass(before.areaHa, reading.areaHa)));
  }
  if (stored.inscription === null || next.criteria !== before.criteria || next.areaHa !== before.areaHa) decision.inscription = next;
}

/**
 * The gate over one site: what of the run's reading it writes and holds back.
 * Pure: `stored` is what the record holds, read under the place's lock.
 */
export function decideHeritage(stored: HeldHeritage, reading: HeritageReading, gate: HeritageGate): HeritageDecision {
  const decision: HeritageDecision = { written: [], held: [] };
  decideInscription(stored, reading, gate, decision);
  const holds = gate.gated && gate.held;

  // A record this model never wrote (no inscription row yet: a fresh catalogue,
  // or the first run after migration 269) takes its stays as a first date, as
  // the listing does: holding them would take every In Danger badge away until
  // a curator answered each site, which migration 035 turned down.
  const first = stored.inscription === null;
  const listing = listingDecision(stored, reading, gate, holds);
  const stays = staysOf(reading, stored.stays, listing.written ? listing.listings : stored.listings);
  if (!gate.claimed.includes(HERITAGE_FIELDS.danger) && !samePeriods(runs(stored.stays), stays)) {
    const holdsStays = holds && !first;
    const entry = change(HERITAGE_FIELDS.danger, filedPeriods(runs(stored.stays)), filedPeriods(stays), holdsStays, first ? 'first-date' : undefined);
    if (holdsStays) decision.held.push(entry);
    else { decision.stays = [...stays, ...curators(stored.stays)].sort(byStart); decision.written.push(entry); }
  }

  if (listing.changed) {
    const entry = change(HERITAGE_FIELDS.listing, filedPeriods(stored.listings), filedPeriods(listing.listings), !listing.written, listing.pass);
    if (!listing.written) decision.held.push(entry);
    else { decision.listings = listing.listings; decision.written.push(entry); }
  }
  return decision;
}

/** The listings the run proposes, and whether the gate lets them through: a first date and a reopening always pass. */
function listingDecision(stored: HeldHeritage, reading: HeritageReading, gate: HeritageGate, holds: boolean) {
  const { listings, pass, always } = listingsOf(reading, stored.listings);
  const changed = !gate.claimed.includes(HERITAGE_FIELDS.listing) && !samePeriods(stored.listings, listings);
  return { listings, pass, changed, written: changed && (!holds || pass !== undefined || always === true) };
}

/**
 * Write what the gate lets through for a site's World Heritage membership,
 * under the place's lock. Answers the decision, whose changes the caller files
 * on the run's change set.
 */
export async function writeHeritage(
  client: PoolClient, lock: LockedExperience, recordId: number, reading: HeritageReading, gate: HeritageGate,
): Promise<HeritageDecision> {
  const decision = decideHeritage(await heritageOf(client, recordId), reading, gate);
  if (decision.inscription) await writeInscription(client, lock, recordId, decision.inscription);
  if (decision.stays) await writeDangerStays(client, lock, recordId, decision.stays);
  if (decision.listings) await writeListings(client, lock, recordId, decision.listings);
  return decision;
}

/** The run's change set with what it wrote and held of a site's inscription. */
export function withHeritageChanges(changeSet: ChangeSetResult, decision: HeritageDecision | undefined): ChangeSetResult {
  if (!decision || (decision.written.length === 0 && decision.held.length === 0)) return changeSet;
  const all = [...decision.written, ...decision.held];
  const significance = all.some((entry) => entry.significance === 'major') ? 'major' : changeSet.significance ?? 'minor';
  return {
    ...changeSet,
    changedFields: [...changeSet.changedFields, ...decision.written],
    heldFields: [...changeSet.heldFields, ...decision.held],
    // Only what was written makes a row updated, as in `computeChangeSet`: a held row stays unchanged.
    changeType: changeSet.changeType === 'unchanged' && decision.written.length > 0 ? 'updated' : changeSet.changeType,
    significance,
  };
}

/** Whether a field of a change record is one of the inscription's. */
export const isHeritageField = (field: string): field is HeritageField =>
  (Object.values(HERITAGE_FIELDS) as string[]).includes(field);

/**
 * A held change a curator publishes (`publishHeldFields.ts`): each field's
 * proposed value written onto the membership being published, as the run would
 * have written it, the stays and listings as UNESCO's run's.
 */
export async function publishHeritage(
  client: PoolClient, lock: LockedExperience, recordId: number, entries: ReadonlyArray<{ field: HeritageField; value: unknown }> | undefined,
): Promise<void> {
  if (!entries || entries.length === 0) return;
  const stored = await heritageOf(client, recordId);
  const asRun = (value: unknown) => ((value ?? []) as HeritagePeriod[]).map((period) => ({ ...period, sourceId: UNESCO_SOURCE_ID, decidedBy: null }));
  for (const { field, value } of entries) {
    if (field === HERITAGE_FIELDS.danger) await writeDangerStays(client, lock, recordId, [...asRun(value), ...curators(stored.stays)].sort(byStart));
    if (field === HERITAGE_FIELDS.listing) await writeListings(client, lock, recordId, asRun(value).map((period) => ({ ending: null, ...period })) as StoredListing[]);
  }
}
