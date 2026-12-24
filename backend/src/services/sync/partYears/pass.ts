/**
 * The World Heritage run's last step (#3562, ADR-0322): once its sites are
 * written, the year each part of an extended one joined the List is worked out
 * (`reading.ts`) and written on the part's record in the site.
 *
 * It reads the database and not the run, so a year does not depend on what
 * this run happened to change: a database built anew gets its years from its
 * first runs, and a part left unread is read by the next. A year is written
 * over what the record holds only where the step is sure of another. A part it
 * is not sure of keeps the year it has, or stays not known. A curator's word is
 * read again under the site's lock and never written over.
 *
 * What goes wrong costs only itself: a reading that fails leaves what the
 * numbers and the runs say to be written, and one site's failed write leaves
 * the others'. The tally names both, for the run's closing line.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import type { PoolClient } from 'pg';
import { inTransaction } from '../../../db/index.js';
import { holdPairingShared, lockExperience, lockPartsAndRegionKeys } from '../../../db/experienceWriter.js';
import { MEMBERSHIPS } from '../../../db/membership.js';
import { jevConfigured } from '../../jev/jevClient.js';
import { writeStarts, type StartToWrite } from '../componentListingStarts.js';
import type { DecisionYears } from '../decisionYears.js';
import { wholeArticlesOfRun } from '../places/articleOpenings.js';
import type { PartYearsTally } from '../types.js';
import type { CategoryOptions } from '../wikipediaCategories.js';
import { HELD_START_JOIN, HELD_START_SQL, type HeldStart, type ListingStart } from './heldStart.js';
import { planSite, readPartYears, startsOf, toBeRead, type PartReadings, type SitePlan } from './reading.js';
import { databasePartYears } from './readingStore.js';
import { extendedSites } from './sites.js';

/** Whether `start` says something the record does not hold: never over a curator's word, and never that a start is not known. */
function saysMore(held: HeldStart, start: ListingStart, inscribed: number): boolean {
  if (held.settled || start === 'not-known') return false;
  // A part held as its site's says already that it was there before the extension.
  if (held.with_site && start.basis === 'arrival' && start.year === inscribed) return false;
  return held.year !== start.year || held.basis !== start.basis;
}

/** Whether a record says when its part joined. A listing a curator settled may still say that nobody knows. */
const isKnown = ({ year, with_site }: HeldStart): boolean => year !== null || with_site;

/**
 * Write a site's starts under its lock, each against what its record holds by
 * then. Answers the records that say when their part joined once it is done.
 */
async function writeSite({ site, decisions }: SitePlan, starts: readonly StartToWrite[]): Promise<Set<number>> {
  return inTransaction(async (client: PoolClient) => {
    // The order every writer of a whole follows (`writeComponentLines`).
    await holdPairingShared(client);
    const locked = await lockExperience(client, site.place);
    if (!locked) return new Set();
    await lockPartsAndRegionKeys(client, [locked.lock]);
    const { rows } = await client.query<{ id: number; held: HeldStart }>(
      `SELECT rec.id, ${HELD_START_SQL} AS held
         FROM ${MEMBERSHIPS} rec ${HELD_START_JOIN}
        WHERE rec.id = ANY($1::int[]) AND rec.whole_id = $2 AND rec.missing_since IS NULL`,
      [starts.map(({ recordId }) => recordId), site.place],
    );
    const held = new Map(rows.map((row) => [row.id, row.held]));
    const written = starts.filter(({ recordId, start }) => {
      const now = held.get(recordId);
      return now !== undefined && saysMore(now, start, decisions.inscribed);
    });
    await writeStarts(client, locked.lock, written);
    return new Set([...rows.filter((row) => isKnown(row.held)).map(({ id }) => id), ...written.map(({ recordId }) => recordId)]);
  });
}

export interface PartYearsOptions extends CategoryOptions {
  /** Told what the step is doing, for the run's status. */
  onStep?: (message: string) => void;
}

/** What was read of the sites, `step` for a reading that failed as a whole. */
type StepReadings = Omit<PartReadings, 'why'> & Pick<PartYearsTally, 'why'>;

/** What the articles say, or nothing where this deployment asks no Jev: the articles are then not fetched either. */
async function readings(plans: readonly SitePlan[], { onStep, ...options }: PartYearsOptions): Promise<StepReadings> {
  const unread = plans.filter(toBeRead);
  if (unread.length === 0) return { bySite: new Map(), why: null, silent: new Set() };
  if (!jevConfigured()) return { bySite: new Map(), why: 'not-configured', silent: new Set() };
  onStep?.(`Reading when the parts of ${unread.length} extended sites joined the List...`);
  return readPartYears(unread, {
    door: wholeArticlesOfRun(options), store: databasePartYears, isCancelled: options.isCancelled,
    onAsked: (asked, of) => onStep?.(`Reading when the parts of extended sites joined the List: ${asked} of ${of} asked...`),
  });
}

/** `readings`, and nothing read where it fails, or where a Cancel stops a request with an error. */
async function readingsOrNone(plans: readonly SitePlan[], options: PartYearsOptions): Promise<StepReadings> {
  try {
    return await readings(plans, options);
  } catch (error) {
    const cancelled = options.isCancelled?.() ?? false;
    if (!cancelled) console.error('[part years] The articles on the extended sites could not be read:', error);
    return { bySite: new Map(), why: cancelled ? 'cancelled' : 'step', silent: new Set() };
  }
}

/** Date one site's parts and add them to `tally`. */
async function dateSite(plan: SitePlan, { bySite, silent }: StepReadings, tally: PartYearsTally): Promise<void> {
  const answers = bySite.get(plan.site.site) ?? null;
  const starts = startsOf(plan, answers);
  const said = starts.filter(({ part, start }) => saysMore(part.held, start, plan.decisions.inscribed));
  let written = new Set<number>();
  if (said.length > 0) {
    written = await writeSite(plan, said.map(({ part, start }) => ({ recordId: part.record, start }))).catch((error: unknown) => {
      console.error('[part years] The years of the parts of %s could not be written:', plan.site.site, error);
      tally.unwritten += said.length;
      return written;
    });
  }
  const known = starts.filter(({ part }) => isKnown(part.held) || written.has(part.record)).length;
  tally.parts += starts.length;
  tally.known += known;
  // A site with no answers was not read, and a part with none was refused one. A part a curator settled is not asked about.
  if (toBeRead(plan) && !silent.has(plan.site.site)) {
    tally.unread += starts.filter(({ part, start }) => start === 'not-known' && !part.held.settled && !isKnown(part.held) && !answers?.get(part.record)).length;
  }
}

/** Date the parts of the sites `decisions` names with their years, those decided on again since they were inscribed. */
export async function datePartsOfExtendedSites(
  decisions: ReadonlyMap<string, DecisionYears>, options: PartYearsOptions,
): Promise<PartYearsTally> {
  const extended = [...decisions].filter(([, { later }]) => later.length > 0);
  const tally: PartYearsTally = { parts: 0, known: 0, unread: 0, why: null, unwritten: 0 };
  try {
    const plans = (await extendedSites(extended.map(([site]) => site))).map((site) => planSite(site, decisions.get(site.site)!));
    const read = await readingsOrNone(plans, options);
    tally.why = read.why;
    for (const plan of plans) await dateSite(plan, read, tally);
    return tally;
  } catch (error) {
    console.error('[part years] The parts of the extended sites could not be dated:', error);
    return { ...tally, failed: true };
  }
}
