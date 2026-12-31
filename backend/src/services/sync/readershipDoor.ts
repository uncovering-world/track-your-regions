/**
 * ADR-0056: a work the world reads opens a second door to the world tier. A
 * work below a kind's sitelinks line whose year of readership (ADR-0055)
 * reaches a percentile of the works at or over the line is Iconic and admits
 * its holder, as a work at the line does; a work it admitted stays while it
 * reads at a lower one. The percentiles are the median and the 35th
 * (`DOOR_PERCENTILES`) unless a source states its own: Art Museums enters at
 * the 12th and stays at the 8th (ADR-0162, `ART_MUSEUM_DOOR`). The bar is a
 * percentile of the tier, never a number.
 *
 * A work another kind already shows a reader brings in no second venue (#1574):
 * the Uffizi's works admit no other museum. Where the run says at which venues
 * it places a work (`DoorWork.venues`), the work still opens the door of the
 * place that shows it: Versailles, offered as a famous person's place, stays
 * an art museum for its own paintings (#3887). A run that names no venues, as
 * Archaeology's (ADR-0103), opens nothing for a work shown anywhere. Every venue the door alone
 * admits arrives for a person, with the work, its reading and its burst flag
 * named (ADR-0056 decision 5), and the door holds it itself, whatever the
 * source's curator gate says (ADR-0258): `doorArrival` marks the arrival, and
 * the run's upsert writes its membership `pending` (`arrivesHeld`). The gate
 * decides nothing here, so a database built with its gates off admits what one
 * built with them on does.
 *
 * ADR-0165 widens what the finds door reads to the finds under the pool's
 * floor the world reads at the bar, or at the exit for one Iconic now
 * (`readUnderFloor`): the readership names them first, and only those are
 * asked of Wikidata.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { pool } from '../../db/index.js';
import { burstsAmong, readAtLeast, readershipYear, readWorks } from '../dumps/readership/workReadership.js';
import { toContent } from './museum/worksCollector.js';
import type { PoolWork } from './museum/queries.js';
import { worksShownAt, type ShowingPlace } from './shownElsewhere.js';
import type { ProcessedContent } from './types.js';

/** ADR-0056 decision 3: the bar is the tier's median. */
export const DOOR_ENTER_PERCENTILE = 0.5;
/** ADR-0056 decision 2: a work the door admitted leaves below the tier's 35th percentile. */
export const DOOR_STAY_PERCENTILE = 0.35;

/** Where in the world tier's reading a work door enters and stays: ADR-0056's, unless a source states its own. */
export interface DoorPercentiles { enter: number; stay: number }
export const DOOR_PERCENTILES: DoorPercentiles = { enter: DOOR_ENTER_PERCENTILE, stay: DOOR_STAY_PERCENTILE };

/** A work the door is asked about: its item, its sitelinks, and the venues the run places it at where it may open for the place that shows it already. */
export interface DoorWork { qid: string; sitelinks: number; venues?: readonly string[] }

/** What the door read of a work it opened for; `onlyAt` are the venues it opened for, where the work is shown already, and absent where it opened for all. */
export interface OpenedWork { views: number; burst: boolean; onlyAt?: ReadonlySet<string> }

/** Whether the door opened for the work, at the venue where one is asked about. */
export function openedAt(door: ReadershipDoor | null, work: string, venue?: string): boolean {
  const read = door?.opened.get(work);
  return !!read && (venue === undefined || !read.onlyAt || read.onlyAt.has(venue));
}

export interface ReadershipDoor {
  /** The works below the line it opened for, by item. */
  opened: Map<string, OpenedWork>;
  /** This year's bar and exit, in views, for the run's log and the curator's note. */
  bar: number;
  exit: number;
  /** The year's readers of every work asked about, and the places that show each already: what a venue it did not open for is told (`whyVenueOut`). */
  views?: ReadonlyMap<string, number>;
  shownAt?: ReadonlyMap<string, readonly ShowingPlace[]>;
  /** The works below the line read enough to open it, those another place shows among them. */
  readEnough?: ReadonlySet<string>;
}

/** The `p`-th percentile of ascending values, interpolated between ranks. */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.POSITIVE_INFINITY;
  const rank = p * (sorted.length - 1);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  return sorted[low] + (sorted[high] - sorted[low]) * (rank - low);
}

/**
 * Which works below the line the reading opens the door for. The bar is read
 * over the works at or over the line that were read at all, so a work the door
 * admits never moves it; a work iconic now keeps its badge down to the exit.
 */
export function doorOf(
  works: readonly DoorWork[],
  views: ReadonlyMap<string, number>,
  line: number,
  iconicNow: ReadonlySet<string>,
  shown: ReadonlySet<string>,
  percentiles: DoorPercentiles = DOOR_PERCENTILES,
): { opened: Map<string, number>; bar: number; exit: number; readEnough: Set<string> } {
  const tier = works
    .filter(work => work.sitelinks >= line)
    .map(work => views.get(work.qid) ?? 0)
    .filter(read => read > 0)
    .sort((a, b) => a - b);
  const bar = percentile(tier, percentiles.enter);
  const exit = percentile(tier, percentiles.stay);
  const opened = new Map<string, number>();
  const readEnough = new Set<string>();
  for (const work of works) {
    if (work.sitelinks >= line) continue;
    const read = views.get(work.qid) ?? 0;
    if (read < bar && !(iconicNow.has(work.qid) && read >= exit)) continue;
    readEnough.add(work.qid);
    if (!shown.has(work.qid)) opened.set(work.qid, read);
  }
  return { opened, bar, exit, readEnough };
}

/** The works among `items` the catalogue marks Iconic now, which the exit applies to. */
async function iconicNow(items: readonly string[]): Promise<Set<string>> {
  const result = await pool.query<{ external_id: string }>(
    'SELECT external_id FROM treasures WHERE is_iconic AND external_id = ANY($1::text[])',
    [items],
  );
  return new Set(result.rows.map(row => row.external_id));
}

/**
 * What the places showing the works already leave the door to open for (ADR-0056
 * decision 2): `shut`, the works a place other than the run's own venues shows,
 * and `onlyAt`, the venues that show the rest, which alone those may admit.
 */
export function shownAlready(
  works: readonly DoorWork[], places: ReadonlyMap<string, readonly ShowingPlace[]>,
): { shut: Set<string>; onlyAt: Map<string, Set<string>> } {
  const shut = new Set<string>();
  const onlyAt = new Map<string, Set<string>>();
  for (const { qid, venues = [] } of works) {
    const showing = places.get(qid) ?? [];
    if (showing.length === 0) continue;
    const own = showing.map((place) => venues.filter((venue) => place.items.includes(venue)));
    if (own.some((at) => at.length === 0)) shut.add(qid);
    else onlyAt.set(qid, new Set(own.flat()));
  }
  return { shut, onlyAt };
}

/**
 * The door for one run of a source, over the works its pool holds, or null
 * when the year cannot be read (none built, or one a rebuild is still folding
 * with the redirects in place): the run then admits by its line alone.
 */
export async function openReadershipDoor(
  sourceId: number,
  works: readonly DoorWork[],
  line: number,
  percentiles: DoorPercentiles = DOOR_PERCENTILES,
): Promise<ReadershipDoor | null> {
  const shownAt = await worksShownAt(sourceId);
  const { shut, onlyAt } = shownAlready(works, shownAt);
  const door = await readDoor(works, async (views, items) => (
    doorOf(works, views, line, await iconicNow(items), shut, percentiles)
  ));
  for (const [qid, read] of door?.opened ?? []) {
    const at = onlyAt.get(qid);
    if (at) read.onlyAt = at;
  }
  return door && { ...door, shownAt };
}

/**
 * The items under a pool's floor a readership door may open for: the bar and
 * the exit read over `items` as the door reads them, then every item the year
 * reads in fewer than `floor` editions at the bar, or at the exit for an item
 * the catalogue marks Iconic now — the finds door's (ADR-0165), at the door's
 * own percentiles. The answer is empty where no year is read or the tier is
 * empty, since the door then opens for nothing, so a run may ask it whatever
 * its source's gate.
 *
 * ADR-0238: the exit is `doorOf`'s stay (ADR-0056 decision 2, ADR-0164
 * decision 1) and reaches what it reaches there: a work Iconic now, and no
 * other. An item the door did not open for last time enters at the bar,
 * wherever it reads. The pool asks for no find under its floor by id, as it
 * asks for a held site (ADR-0152 decision 2), so without the exit here an
 * Iconic find under the floor would leave at the bar: the Golden Hat of
 * Schifferstadt, read between the two, would take the Historical Museum of the
 * Palatinate out with it (#2760). One read at the exit, narrowed to the bar for
 * the rest, answers both.
 */
export async function readUnderFloor(
  items: readonly DoorWork[], line: number, floor: number, percentiles: DoorPercentiles = DOOR_PERCENTILES,
): Promise<string[]> {
  const year = await readershipYear();
  if (!year) return [];
  const { views } = await readWorks(year, items.map(item => item.qid));
  const { bar, exit } = doorOf(items, views, line, new Set(), new Set(), percentiles);
  if (!Number.isFinite(bar)) return [];
  const read = [...await readAtLeast(year, exit, floor)];
  const between = read.filter(([, sum]) => sum < bar).map(([qid]) => qid);
  const staying = between.length ? await iconicNow(between) : new Set<string>();
  return read.filter(([qid, sum]) => sum >= bar || staying.has(qid)).map(([qid]) => qid);
}

/** The items under the pool's floor a run's door may open for (`readUnderFloor`), over the items the pool holds. */
export type UnderFloorReader = (items: DoorWork[]) => Promise<string[]>;

/** The year's reading of the items, the door it opens, and the burst flag on what it opened for. */
async function readDoor(
  items: readonly DoorWork[],
  open: (views: ReadonlyMap<string, number>, qids: string[]) => Promise<ReturnType<typeof doorOf>>,
): Promise<ReadershipDoor | null> {
  const year = await readershipYear();
  if (!year) return null;
  const qids = items.map(item => item.qid);
  const { views, counted } = await readWorks(year, qids);
  const door = await open(views, qids);
  const bursts = await burstsAmong(year, [...door.opened.keys()], counted);
  const opened = new Map<string, OpenedWork>();
  for (const [qid, read] of door.opened) opened.set(qid, { views: read, burst: bursts.has(qid) });
  return { opened, bar: door.bar, exit: door.exit, views, readEnough: door.readEnough };
}

const shutForYear = (logPrefix: string) => console.log(
  `${logPrefix} The readership door is shut: no year of readership is folded with the redirects in place`,
);

/**
 * The door a run of a source passes its pipeline: it reads the year whatever
 * the source's curator gate says, since the door holds what it admits itself
 * (`doorArrival`, ADR-0258), and says in the run's log what it opened.
 */
export function readershipDoorFor(
  sourceId: number,
  line: number,
  logPrefix: string,
  percentiles: DoorPercentiles = DOOR_PERCENTILES,
): (works: DoorWork[]) => Promise<ReadershipDoor | null> {
  return async (works) => {
    const door = await openReadershipDoor(sourceId, works, line, percentiles);
    if (door) {
      console.log(`${logPrefix} The readership door opened for ${door.opened.size} works below the line `
        + `(bar ${Math.round(door.bar)} views, exit ${Math.round(door.exit)})`);
    } else shutForYear(logPrefix);
    return door;
  };
}

/**
 * The work that names why a venue is in: one at the line before one the door
 * opened for, then the most famous by sitelinks, and among works of equal
 * sitelinks the most read.
 */
export function admittingWork(
  iconic: readonly string[],
  pool: ReadonlyMap<string, PoolWork>,
  door: ReadershipDoor | null,
): { work: PoolWork; read: OpenedWork | undefined } | undefined {
  const readOf = (work: PoolWork) => door?.opened.get(work.qid);
  const work = iconic
    .map((qid) => pool.get(qid))
    .filter((held): held is PoolWork => !!held)
    .sort((a, b) => Number(!!readOf(a)) - Number(!!readOf(b))
      || b.sitelinks - a.sitelinks
      || (readOf(b)?.views ?? 0) - (readOf(a)?.views ?? 0))[0];
  return work ? { work, read: readOf(work) } : undefined;
}

/** A work as a treasure is written, Iconic by its reading where the door opened for it. */
export function readContent(work: PoolWork, door: ReadershipDoor | null): ProcessedContent {
  return door?.opened.has(work.qid) ? { ...toContent(work), readIconic: true } : toContent(work);
}

/**
 * What a venue the door alone admitted is admitted for: the work and the year
 * it was read, with the burst flag. The door's bar is the run's, read off its
 * record, not evidence (#2650).
 */
export function doorWhy(work: { qid: string; label: string }, read: OpenedWork): AdmissionWhy {
  return why('held-work', { item: work.qid, label: work.label, views: Math.round(read.views), burst: read.burst });
}

/** What a venue the door alone admitted arrives with: the curator's question, and the hold. */
export interface DoorArrival { admissionWhy: AdmissionWhy; arrivesHeld: true }

/**
 * A venue the door alone admitted waits for a person whatever its source's
 * gate (ADR-0258): its membership arrives `pending`, through the upsert's
 * `arrivesHeld`, and a curator reads it with the work and its flags (ADR-0056
 * decision 5). A membership that exists keeps its state, as every run's does.
 */
export function doorArrival(work: { qid: string; label: string }, read: OpenedWork): DoorArrival {
  return { admissionWhy: doorWhy(work, read), arrivesHeld: true };
}
