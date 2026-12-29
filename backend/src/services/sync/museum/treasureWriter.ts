/**
 * The works a museum puts on show: writing them, and saying who photographed them.
 *
 * Its own file because it is its own responsibility — a work's identity, the
 * fields a curator may claim on it, the link that says it hangs here, and the
 * credit under its picture — and because `museumSyncService.ts` was the file the
 * development guide calls a stop at 800 lines. What is left there is the run:
 * collecting, admitting and writing the venues.
 */

import type { PoolClient } from 'pg';
import { inTransaction, pool } from '../../../db/index.js';
import { creditToWrite, type ImageCredit, type StoredCredit } from '../imageCredit.js';
import { retirePassAfterNewContent } from '../curationDecay.js';
import { proposeHeldParts, settlePartialRead, type WriteRun } from '../heldProposalPointer.js';
import { keptValues } from '../heldValues.js';
import { keptOfWork, makersToWrite, workChanges, type WorkMakers } from '../contentsChangeSet.js';
import { tidyLabel } from '@tyr/shared/labels';
import { jsonEquals } from '@tyr/shared/equality';
import { type FieldChange } from '../changeSet.js';
import type {
  ContentItem, ContentItemChange, ContentsDelta, HeldCopy, ProcessedContent,
} from '../types.js';
import { writeCopies } from './linkCopies.js';
import { ICONIC_SITELINKS, ICONIC_RELEASE } from './tier1.js';
import type { LinePair } from '../sourceLine.js';
import { isCommonsPictureUrl } from '../../../types/urlSafety.js';
import { reconcileLinks, restoreLinks } from './linkWithdrawal.js';
import { seriesOnShowHere } from './seriesOnShow.js';
import { linkedForReaderSql, publishedContentSql } from '../../../db/readerPredicates.js';
import { lockExperience, type LockedExperience } from '../../../db/experienceWriter.js';
import { withLinkTimes, writeLinkTimes, type LinkView } from './linkPeriodWrites.js';
import { hereBy } from '../../../db/linkPeriodsWriter.js';
import {
  MEMBERSHIPS, contentArrivesHeldSql, kindRecordSql, membershipAdmittedSql, membershipVisibleSql, placeOfferedSql,
} from '../../../db/membership.js';
import { MADE_COLUMNS, madeOfRow, madeParams } from '../../../db/workColumns.js';
import type { CheckValue } from '../../../db/schema.generated.js';
import type { MadeDate } from '@tyr/shared/lifetime';

/**
 * The hold, as one SQL expression over the stored row: a gated source may not
 * overwrite what a reader can already see (ADR-0025 decision 5), and since
 * ADR-0037 that covers a work's fields as it covers the museum's own columns.
 *
 * The row's **own** state decides it, not the link's: a work is passed once,
 * globally (ADR-0025 decision 2), so one verified through another venue is on
 * show there even where this venue's link is still pending, and its attribution
 * is exactly what a reader can already see. A work still `pending` has nothing
 * to protect and keeps being refreshed in place. The gate is the run's own
 * source, bound as `$2` of `lockStoredWork`, which reads this under the work's
 * lock, so that nothing changes it before the write.
 */
const HELD_WORK = `((SELECT requires_curation FROM experience_sources WHERE id = $2)
                    AND ${publishedContentSql('treasures')})`;

/**
 * Whether a work or its link arrives held for a curator: the gate over a
 * place's contents (`contentArrivesHeldSql`), except on a source's first works
 * at a museum (ADR-0230, ADR-0231) and on a version of a series readers see
 * there (ADR-0340). `passes` is the SQL boolean of either, from
 * `firstWorksHere` and `seriesOnShowHere`, each read once for the museum.
 */
const workArrivesHeldSql = (experience: string, source: string, run: string, passes: string): string =>
  `(${contentArrivesHeldSql(experience, source, run)} AND NOT ${passes})`;

/**
 * Whether the run's works here are the source's first at the museum (ADR-0230,
 * ADR-0231): the run's own source offers the place, its membership admitted
 * and published, and no work this source places there is on show today. The
 * verified Louvre, showing none of Art Museums' paintings, takes them without a
 * question, since a curator has nothing of that source's to compare them with.
 * Both halves are per source (ADR-0084, ADR-0228). Another kind's offer does
 * not count: a cathedral verified as a place of worship, whose Art Museums
 * arrival is unread, keeps that source's works waiting on the arrival, and a
 * curator's no to it keeps them out. Another source's works on show do not
 * count either: the Louvre's antiquities, which Archaeology placed minutes
 * before, do not make Art Museums' first paintings a second batch. Nor does a
 * work a curator placed there under this source (#1751). A work
 * arriving where this source's works are already shown is held as before, and
 * a link a curator refused here is already there and stays as it is. Read
 * once, before the first work is written, so the museum's second work does not
 * find the first one's link and wait.
 */
async function firstWorksHere(experienceId: number, sourceId: number): Promise<boolean> {
  const { rows } = await pool.query<{ first: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m
                     WHERE m.experience_id = e.id AND m.source_id = $2
                       AND ${membershipAdmittedSql('m')} AND ${membershipVisibleSql('m')} AND ${kindRecordSql('m')})
            AND NOT EXISTS (
              SELECT 1 FROM experience_treasures et JOIN treasures t ON t.id = et.treasure_id
               WHERE et.experience_id = e.id AND ${linkedForReaderSql('e', 'et')} AND ${publishedContentSql('t')}
                 AND EXISTS (SELECT 1 FROM experience_treasure_placements p
                               JOIN ${MEMBERSHIPS} pm ON pm.id = p.membership_id
                              WHERE p.link_id = et.id AND pm.source_id = $2 AND p.evidence <> 'curator')) AS first
       FROM experiences e WHERE e.id = $1`,
    [experienceId, sourceId],
  );
  return Boolean(rows[0]?.first);
}

/**
 * What placed a link, as its placement holds it (ADR-0225 narrowing ADR-0166
 * decision 3): handed over by another kind (ADR-0102), filed by Wikipedia's
 * shelf, found from the venue's side (#890), or the work's own statement.
 */
export function placementEvidence(artwork: Pick<ProcessedContent, 'handedBy' | 'placedBy'>): {
  evidence: CheckValue<'experience_treasure_placements', 'evidence'>; handedBySourceId: number | null;
} {
  if (artwork.handedBy) return { evidence: 'hand_over', handedBySourceId: artwork.handedBy.sourceId };
  return { evidence: artwork.placedBy ?? 'statement', handedBySourceId: null };
}

/** What a run knows about who took the pictures: what it fetched, and what the rows hold. */
export interface TreasureCredits {
  fetched: Map<string, ImageCredit>;
  stored: Map<string, StoredCredit>;
}

/** What a run knows about itself that this writer needs: its log id, and the floor's verdict. */
export interface TreasureWriteRun extends WriteRun {
  /**
   * Why the run may not withdraw a work, or null when it may — the works
   * coverage floor's answer (ADR-0044), carried from the collector through the
   * run context. Required, with no default, for the reason the credits are:
   * a default of null would mark links on a run nothing measured, and a
   * default reason would never mark one.
   */
  withdrawalSkippedReason: string | null;
  /** The day the run read its Wikidata answers (`SyncRunContext.readAt`), what a link's periods were read on; absent, today. */
  readAt?: string;
  /**
   * The source whose gate the treasure's curation_state reads, and whose
   * links the withdrawal arm reconciles.
   */
  sourceId: number;
  /**
   * The line this run badges a work at, where it is not the art museums' own.
   *
   * A kind whose contents carry fewer articles than the places showing them
   * states a line for them (ADR-0058 decision 5, `contentsLine`), and its world
   * tier is read at that line: an archaeology museum is badged for holding a
   * find above it. The work's own flag has to be read at the same numbers, or
   * the museum's badge and the find's would disagree about the same find
   * (ADR-0023 decision 2) — a museum marked must-see for a work shown without
   * the mark. Absent for the museum run, whose works are the constants below.
   *
   * **A work both kinds place is badged at whichever line reached it, and that
   * is accepted.** `treasures.is_iconic` is one flag per work, globally, because
   * a work is passed once (ADR-0025): a find at 19 articles in the Louvre is
   * badged by the archaeology run at 18 and then kept by the art run, whose
   * release arm holds anything at or above 18 — so the Louvre's *art* card shows
   * a must-see the art rule alone (22 to enter) would not have granted. The flag
   * is the object's and not the room's: an object the archaeology rule calls a
   * must-see find is one wherever it hangs, and the reader is shown a real
   * highlight either way. Scoping the flag per kind is a schema change and
   * belongs to #603.
   */
  iconicLine?: LinePair;
}

/**
 * What a run stores in a work's metadata: who took its picture, and nothing
 * else (the CHECK `treasures_metadata_is_credit`, #2651).
 *
 * `null` and not an empty object where there is none: an empty object would
 * replace a `null` on every work with no picture and report a change to a
 * column nobody reads. The rule about *which* credit — this run's, the row's
 * own, or none — is `creditToWrite`'s and is the same one the three experience
 * collectors go through, claim included: `treasures.curated_fields` holds
 * `image_url` in its claimable set, and a claimed picture must not be
 * described by whoever took a different one.
 */
export function treasureMetadata(
  artwork: ProcessedContent,
  fetched: Map<string, ImageCredit>,
  stored: Map<string, StoredCredit>,
): string | null {
  return serialiseMetadata(creditPatch(artwork, fetched, stored));
}

/** What the upsert's metadata parameter takes: the object, or `null` where it holds nothing. */
function serialiseMetadata(patch: Record<string, unknown>): string | null {
  return Object.keys(patch).length > 0 ? JSON.stringify(patch) : null;
}

/** The credit the run would write. */
function creditPatch(
  artwork: ProcessedContent,
  fetched: Map<string, ImageCredit>,
  stored: Map<string, StoredCredit>,
): { imageCredit?: ImageCredit | null } {
  return creditToWrite(
    artwork.imageUrl ? fetched.get(artwork.imageUrl) : undefined,
    stored.get(artwork.externalId),
    artwork.imageUrl,
  );
}

/**
 * The credit entry that rides beside a changed picture in the record.
 *
 * A hosted picture carries a credit, and a picture the gate holds is published
 * by a curator rather than by the next run — so the credit the run fetched for
 * it has to travel with the proposal, or publishing would put the new
 * photograph on show under the old photographer's name, or under none. The
 * entry takes the picture's own flags: held with it, and absent where a claim
 * refused the picture, since `accept-source` drops the credit with the picture
 * it releases and a second entry would ask the same question twice.
 *
 * The object's own diff reports the same key under the same name, so the
 * curator's vocabulary needs nothing new to say "picture credit".
 */
/**
 * The entry that reports a moved find spot (`found_at_item`, `found_at_label`).
 *
 * Silent for a kind that never asked (`findSpot` absent): the art and worship
 * runs read no `P189`, the upsert keeps whatever the row holds, and an entry
 * there would report a change nobody made. Loud for the other two states,
 * which are the two a curator has reason to see — a discovery place arriving,
 * moving, or going away — including `null` over a stored spot, which is the
 * one way a find spot is ever removed (#887).
 *
 * Never a `curatedConflict`: nothing claims where a thing was found. Never
 * `held` either — the find spot is the source's and follows the source even
 * on a work whose photograph a curator chose, since it is a fact about the
 * object and the claim is about a picture.
 */
function findSpotChange(
  before: { qid: string; label: string } | null,
  artwork: Pick<ProcessedContent, 'findSpot'>,
): FieldChange | null {
  if (artwork.findSpot === undefined) return null;
  const after = artwork.findSpot;
  if (jsonEquals(before, after)) return null;
  return {
    field: 'found_at', old: before, new: after,
    significance: 'minor', curatedConflict: false, held: false,
  };
}

function creditChange(
  fields: FieldChange[],
  before: ImageCredit | null,
  patch: { imageCredit?: ImageCredit | null },
): FieldChange | null {
  const picture = fields.find(field => field.field === 'image_url');
  if (!picture || picture.curatedConflict) return null;
  const after = patch.imageCredit ?? null;
  if (jsonEquals(before, after)) return null;
  return {
    field: 'metadata.imageCredit', old: before, new: after,
    significance: 'minor', curatedConflict: false, held: picture.held,
  };
}

/** The work as offered, or the same work with its picture withheld. */
function withShowablePicture(offered: ProcessedContent): ProcessedContent {
  if (!offered.imageUrl || isCommonsPictureUrl(offered.imageUrl)) return offered;
  return { ...offered, imageUrl: null };
}

/**
 * A work's title and makers as a person would type them (`tidyLabel`, #835).
 * Wikidata's labels carry runs — *St. John  on Patmos* (Q2390197), *Portrait
 * of a Man (Self      Portrait?)* (Q2392901) — and this writer is where every
 * museum's works pass. Before the diff, so `workChanges` compares tidied to
 * tidied; the makers' dedupe upstream already folds, so tidying two names it
 * kept apart cannot make them one.
 */
function withTidyNames(offered: ProcessedContent): ProcessedContent {
  return {
    ...offered, name: tidyLabel(offered.name), artists: offered.artists.map(tidyLabel),
    attributedArtists: offered.attributedArtists?.map(tidyLabel),
  };
}

/** A work as the run found it, under its lock (`lockStoredWork`). */
interface StoredWork {
  name: string | null;
  artists: string[];
  attributedArtists: string[];
  made: MadeDate | null;
  imageUrl: string | null;
  imageCredit: ImageCredit | null;
  /** Where the row says the object was dug up, for the entry `findSpotChange` builds. */
  findSpot: { qid: string; label: string } | null;
  curatedFields: string[];
  /** A reader sees it, and the run's source holds its changes (`HELD_WORK`). */
  held: boolean;
  /** A curator answered a date proposed for it, at whichever venue (`experience_held_decisions`). */
  madeAnswered: boolean;
}

/**
 * The run's offer as the work keeps it: a picture or a made date the row holds
 * stays while the item states it as equally good (ADR-0341), the picture with
 * its credit. A field a curator claimed is theirs, and the offer is the run's.
 */
function keepingHeld(
  was: StoredWork, artwork: ProcessedContent, patch: { imageCredit?: ImageCredit | null },
): { artwork: ProcessedContent; patch: { imageCredit?: ImageCredit | null } } {
  const its = <Value>(field: string, value: Value): Value | null => (was.curatedFields.includes(field) ? null : value);
  const { imageUrl, made } = keptValues(artwork, artwork.stated, { imageUrl: its('image_url', was.imageUrl), made: its('made', was.made) });
  const stored = { credit: was.imageCredit, hasCredit: was.imageCredit !== null, imageUrl: was.imageUrl, imageClaimed: false };
  return {
    artwork: { ...artwork, ...(imageUrl ? { imageUrl } : {}), ...(made ? { made } : {}) },
    patch: imageUrl ? creditToWrite(undefined, stored, imageUrl) : patch,
  };
}

/**
 * What this run would change of a work it already held, through the gate, and
 * the columns that therefore stay the work's own (`keptOfWork`), and the
 * makers to write where they do not (`makersToWrite`).
 *
 * The "after" is the source's offer, not a row read back: a claimed or a held
 * field written over itself compares equal, and exactly the refusals worth
 * reporting would be the ones that disappear. A held picture carries its credit
 * beside it (`creditChange`).
 */
function rewriteOf(
  was: StoredWork,
  artwork: ProcessedContent,
  patch: { imageCredit?: ImageCredit | null },
): { change: ContentItemChange | null; kept: string[]; makers: WorkMakers } {
  const fields = workChanges(was, artwork, was.curatedFields, was.held, was.madeAnswered);
  const kept = keptOfWork(fields, was.curatedFields);
  const credit = creditChange(fields, was.imageCredit, patch);
  if (credit) fields.push(credit);
  const spot = findSpotChange(was.findSpot, artwork);
  if (spot) fields.push(spot);
  return {
    change: fields.length === 0 ? null : { item: { name: was.name, ref: artwork.externalId }, fields },
    kept, makers: makersToWrite(was, artwork),
  };
}

/**
 * The work as stored, locked to the end of the transaction, or `null` for one
 * the catalogue does not hold. A museum's run is long, and a curator may claim
 * a field or publish the work while it goes: what the gate is asked with is
 * what the write meets.
 */
async function lockStoredWork(client: PoolClient, externalId: string, sourceId: number): Promise<StoredWork | null> {
  const { rows: [row] } = await client.query(
    `SELECT name, artists, attributed_artists, ${MADE_COLUMNS.join(', ')}, image_url, curated_fields,
            metadata->'imageCredit' AS image_credit, found_at_item, found_at_label, ${HELD_WORK} AS held,
            EXISTS (SELECT 1 FROM experience_held_decisions d WHERE d.treasure_id = treasures.id AND d.field = 'made') AS made_answered
       FROM treasures WHERE external_id = $1 FOR UPDATE`,
    [externalId, sourceId],
  );
  if (!row) return null;
  return {
    name: row.name, artists: row.artists ?? [], attributedArtists: row.attributed_artists ?? [], made: madeOfRow(row),
    imageUrl: row.image_url, imageCredit: row.image_credit ?? null,
    findSpot: row.found_at_item ? { qid: row.found_at_item, label: row.found_at_label ?? row.found_at_item } : null,
    curatedFields: row.curated_fields ?? [], held: Boolean(row.held), madeAnswered: Boolean(row.made_answered),
  };
}

/**
 * A link the changeset names: the work as the row stores it, and who put it
 * here when not the kind itself — the kind that handed it over (ADR-0102), or
 * English Wikipedia's shelf where Wikidata placed it nowhere (ADR-0166).
 */
function addedLink(name: string, artwork: ProcessedContent): { name: string; ref: string; handed_by?: string; placed_by?: 'wikipedia' } {
  return {
    name,
    ref: artwork.externalId,
    ...(artwork.handedBy ? { handed_by: artwork.handedBy.words } : {}),
    ...(artwork.placedBy === 'shelf' ? { placed_by: 'wikipedia' as const } : {}),
  };
}

/**
 * Upsert artworks as treasures and link to experience via junction table.
 *
 * `is_iconic` is sticky on the way down: a work joins the highlights at the run's enter line and
 * only leaves below its stay line, so the badge does not flicker on and off as Wikipedia
 * grows. Selection upstream uses the single threshold; only the stored flag has hysteresis.
 * The line is the run's where it states one (`iconicLine`) and the art museums'
 * `ICONIC_SITELINKS` / `ICONIC_RELEASE` where it does not.
 *
 * Returns what the museum gained, lost and got back, and what the run rewrote
 * about what it already held, named (ADR-0026). `withdrawn` and `returned`
 * were empty by decision until ADR-0044: nothing unlinked a work, because no
 * coverage floor existed for works and a run that under-fetched would have
 * taken real works off the walls and reported success. Now the collector
 * measures the run against that floor before anything is written, and this
 * writer marks a link only where `run.withdrawalSkippedReason` is null — after
 * every work is written, so a museum whose write throws part-way keeps every
 * link, and in one transaction with the restore (`linkWithdrawal.ts`). A link
 * the source places here again is restored on every run, floor or no floor. A
 * visible link of a work this run places at another museum (`placedElsewhere`)
 * is held while no reader can see it there yet.
 *
 * `changed` is the one arm computed per work, against the source's offer
 * (`rewriteOf`).
 *
 * Exported for its test as well as for the sync: one of its promises lives in a
 * parameter number, which no caller can observe.
 */
export async function upsertVenueTreasures(
  experienceId: number,
  artworks: ProcessedContent[],
  // Required, with no default: the run's credits live a file away now, and a
  // default of empty maps would be the one shape that quietly destroys data.
  //
  // **`stored` is the half that must not be empty.** The upsert replaces
  // `metadata` outright, so a caller passing two empty maps writes `null` over
  // every credit the rows already hold — a run that could not reach Commons
  // survives only because it resends what it read at the start. Which is why
  // `readStoredTreasureCredits` is awaited in `fetchMuseumItems`, before the
  // first museum is written, rather than beside the fetch it protects.
  credits: TreasureCredits,
  // Required for the reason `credits` is: a caller that left it out would hold
  // a visible work's attribution and never point the museum at the run that
  // held it — a proposal recorded in the changeset with no card able to find it.
  // And, since ADR-0044, would mark links on a run nothing measured.
  run: TreasureWriteRun,
  // Works this run places at another venue and not here, by the
  // source's id: the ones whose visible link is held while their new place is
  // not yet readable (ADR-0044 decision 5). From the run's proposal, because
  // the new museum may be written after this one. Required, with no default,
  // for the reason the two above are: an empty default would mark a moved
  // work's old link while its new one is still unread, and the work would be
  // visible nowhere until a curator published it.
  placedElsewhere: string[],
): Promise<ContentsDelta> {
  const added: ContentItem[] = [];
  const changed: ContentItemChange[] = [];
  // The two numbers the flag is decided on, read once for the whole museum:
  // this run's line where its kind states one, and the art museums' constants
  // where it does not. Only the values bound change — the statement asks the
  // same question of whatever it is told.
  const iconicEnter = run.iconicLine?.enterSitelinks ?? ICONIC_SITELINKS;
  const iconicStay = run.iconicLine?.staySitelinks ?? ICONIC_RELEASE;
  // Every work the run offers here, by the id the upsert answered with: what
  // `reconcileLinks` compares the museum's links against after the loop.
  const offeredIds: number[] = [];
  // Each link's view of when the work was there, written under the museum's lock once every work is (#2622).
  const times: LinkView[] = [];
  // The works the run reads as gone from here, linked under that lock with their periods.
  const departures: Departure[] = [];
  // Which copy of a print the museum holds, written once its links are (#1733).
  const copies = new Map<number, HeldCopy | null>();

  // Whether these are the source's first works at the museum, decided once for all of them (ADR-0230, ADR-0231).
  const firstWorks = artworks.length > 0 && await firstWorksHere(experienceId, run.sourceId);
  // The series readers see here that a work of this run takes the place of, read before the first of them too (ADR-0340).
  const seriesOnShow = await seriesOnShowHere(experienceId, artworks);

  for (const offered of artworks) {
    // The same line an experience's picture is held to, held here too: a work is
    // shown with its photograph like an object is, so a file that is not a
    // Commons picture is not stored (ADR-0043) — the run's rule, not the wider
    // one a curator's edit is held to, since a source's picture is a Commons
    // file by construction and no run writes a path of ours. Applied
    // before the credit patch and the write, so a refused picture takes its
    // credit with it rather than naming a photographer beside an empty frame.
    // Every one of the 1324 stored today is a Commons file; this is what keeps
    // it that way when a source starts answering with something else.
    const artwork = withShowablePicture(withTidyNames(offered));

    // Once per work, and read twice: the ninth parameter, and compared against
    // the stored credit where the picture is held.
    const patch = creditPatch(artwork, credits.fetched, credits.stored);

    const placement = placementEvidence(artwork);

    const passes = firstWorks || (artwork.versionOf ?? []).some(series => seriesOnShow.has(series));

    // Step 1: the work itself, globally unique by external_id.
    const { id: treasureId, name: storedName, change } = await writeWork(artwork, patch, {
      experienceId, run, passes, iconicEnter, iconicStay,
    });
    if (change) changed.push(change);

    // A work the run reads as gone from here on a stated day (#2622) is linked
    // under the museum's lock with its ended period, in one transaction, so it
    // never stands on today's list in between: not offered, not an arrival.
    if (leftHere(artwork)) {
      departures.push({ treasureId, name: storedName, artwork, placement });
      continue;
    }
    offeredIds.push(treasureId);
    if (artwork.copy !== undefined) copies.set(treasureId, artwork.copy);

    // Step 2: Link treasure to experience via junction table. The gate is the
    // run's own source (`run.sourceId`), as for the treasure above: a place two
    // sources fill is gated per source, and the place's first source says
    // nothing about this one's (ADR-0084), and a venue let in at a dated end
    // brings it (ADR-0228), as a museum's first works do (ADR-0230) and a
    // version of a series on show here does (ADR-0340). Links are
    // never deleted (ADR-0023), so a link a curator already passed must keep
    // that state when a later run finds it again — insert-only, same as above.
    //
    // The run's placement is recorded in the same statement, on the link it
    // inserted or the one already there (ADR-0084): a museum whose write throws
    // after this line never reaches `reconcileLinks`, and a link born there
    // without its placement would be one no run of this source answers for.
    // The placement says what placed the link this run, and a later run's
    // answer replaces it: a shelf's word gives way once Wikidata names the
    // holder.
    const linked = await writeLink(pool, { experienceId, treasureId, run, placement, passes });
    // `DO NOTHING` returns no row when the link was already there, so this is
    // "the museum gained a work", not "the run mentioned one".
    //
    // Named from the row the statement wrote, not from the artwork in hand: on a
    // work whose name a curator has claimed those are different strings, and the
    // one a reader will see is the stored one. Reporting the source's title for a
    // link to a work the catalogue calls something else names a work nobody can
    // find.
    if (linked?.inserted) {
      // A work another kind handed over says so (ADR-0102).
      added.push(addedLink(storedName, artwork));
    }
    times.push(...linkTimeOf(linked, treasureId, storedName, artwork));
  }

  await writeCopies(pool, experienceId, copies, credits.fetched);

  // The museum's other links, once every work is written and not before: a
  // throw above leaves `reconcileLinks` unreached, so nothing is marked on the
  // strength of a list the run did not finish. Restoring is unconditional;
  // marking waits on the floor the collector measured the whole run against
  // (ADR-0044) — floor first, withdrawal second, never the reverse.
  const { returned, withdrawn } = await reconcileLinks(experienceId, {
    sourceId: run.sourceId,
    offered: offeredIds,
    kept: departures.map(departure => departure.treasureId),
    placedElsewhere,
    versions: artworks.flatMap(artwork => (artwork.versionOf ?? []).map(series => ({ series, version: artwork.externalId }))),
    withdraw: run.withdrawalSkippedReason === null,
  });

  // Once for the museum rather than once per painting: the fact is that a
  // curator's pass no longer covers everything on show, and it is the same fact
  // whether one work arrived or twelve. Arrivals only, as with a point: a work
  // given its place back was on show when the pass was made.
  const retirePass = added.length > 0;
  // A held field is a proposal a curator has to be able to find, and the card
  // finds it through the museum's pointer (ADR-0037). Once for the museum, after
  // the works: the pointer names the run, not the work, and twelve held
  // attributions are one card.
  const proposed = await settleUnderLock(experienceId, run, { retirePass, changed, times, departures, firstWorks });

  // `changed` is expected to be empty most runs and is still computed. Re-asking
  // a museum's works of Wikidata weeks after importing them turned up no
  // differences at all in name, makers, year or image — but that says how often a
  // card will appear, not whether the run should be able to raise one. The axis
  // that moves for a work is which venue holds it, and the day a source does
  // rewrite an attribution is the day a curator needs to hear about it rather
  // than the day we discover the run could not say.
  // Read off the statements that performed the writes, which is what keeps the
  // delta and the table from disagreeing: a held withdrawal is absent here
  // because the mark passed it over, and the link is still on show.
  return { added, withdrawn, returned, changed: proposed };
}

/**
 * Write what a source says now of works the catalogue holds and no run places
 * (`curatorWorks.ts`), at the place whose card carries what the gate holds of
 * them. Their links, periods and placements are not read or written. Answers
 * what the run changed or proposes.
 */
export async function rewriteStoredWorks(
  experienceId: number, works: readonly ProcessedContent[], credits: TreasureCredits, source: Pick<TreasureWriteRun, 'sourceId' | 'syncLogId'>,
): Promise<ContentItemChange[]> {
  const run: TreasureWriteRun = { ...source, withdrawalSkippedReason: 'no link is read' };
  const changed: ContentItemChange[] = [];
  for (const offered of works) {
    const artwork = withShowablePicture(withTidyNames(offered));
    const { change } = await writeWork(artwork, creditPatch(artwork, credits.fetched, credits.stored), {
      experienceId, run, passes: false, iconicEnter: ICONIC_SITELINKS, iconicStay: ICONIC_RELEASE,
    });
    if (change) changed.push(change);
  }
  let asked = changed;
  await underMuseumLock(experienceId, async (client) => {
    asked = await settlePartialRead(client, experienceId, source, works.map((work) => work.externalId), changed);
  });
  return asked;
}

/** Whether the work keeps `column` as it has it (`keptOfWork`, bound as `$13`). */
const KEPT = (column: string): string => `('${column}' = ANY($13::text[]))`;

/** The columns of a range's last date, bound after the rest. */
const MADE_UNTIL = MADE_COLUMNS.filter((column) => column.startsWith('made_until'));

/** Every column of a work a curator can be asked about. */
const ASKED_ABOUT = ['name', 'artists', 'made', 'image_url'];

/**
 * Write one work the run offers, and say what it changed of a work the
 * catalogue held: read under the work's lock, asked of the gate, then written,
 * in one transaction that holds nothing else.
 *
 * `curation_state` is bound to `run.sourceId`, the gate of the run's own
 * source: a treasure is globally shared and is not owned by any one
 * experience. The venue it is found at counts only where that venue was
 * let in at a dated end in this run, which brings what it holds with it
 * (ADR-0228). A museum's first works pass too (ADR-0230), and so does a
 * version of a series on show there (ADR-0340): `passes`. It is set on
 * insert only — absent from `DO UPDATE SET` — because a work already stored
 * may already have been passed by a curator, and this run must not reset
 * that (ADR-0025).
 */
async function writeWork(
  artwork: ProcessedContent, patch: { imageCredit?: ImageCredit | null },
  { experienceId, run, passes, iconicEnter, iconicStay }: {
    experienceId: number; run: TreasureWriteRun; passes: boolean; iconicEnter: number; iconicStay: number;
  },
): Promise<{ id: number; name: string; change: ContentItemChange | null }> {
  return inTransaction(async (client) => {
    const was = await lockStoredWork(client, artwork.externalId, run.sourceId);
    const its = was ? keepingHeld(was, artwork, patch) : { artwork, patch };
    const made = madeParams(its.artwork.made);
    // A work nobody held is written whole. One another run stores between the
    // read and this statement was not asked about, so it keeps its own.
    const { change, kept, makers } = was
      ? rewriteOf(was, its.artwork, its.patch)
      : { change: null, kept: ASKED_ABOUT, makers: makersToWrite(null, artwork) };
    const { rows: [stored] } = await client.query<{ id: number; name: string }>(
      `INSERT INTO treasures (
        external_id, name, treasure_type, artists, made_year,
        image_url, sitelinks_count, is_iconic, metadata, curation_state, created_at, updated_at,
        wikipedia_url, made_month, made_day, made_span, made_circa,
        found_at_item, found_at_label, ${MADE_UNTIL.join(', ')}, attributed_artists
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb,
        CASE WHEN ${workArrivesHeldSql('$17::int', '$12', '$18::int', '$26::boolean')} THEN 'pending' ELSE 'auto' END,
        NOW(), NOW(),
        $14, $19, $20, $21, $22,
        $24, $25, $27, $28, $29, $30, $31, $32)
      ON CONFLICT (external_id) DO UPDATE SET
        -- Four of these are things a curator can be right about, and stay the
        -- work's own where the gate held the run's value or a curator claimed
        -- the field ($13, keptOfWork()); the record says so. The rest follows the
        -- source: sitelinks_count and is_iconic are a measurement and a threshold
        -- on it, and treasure_type is the class the work was collected under.
        name = CASE WHEN ${KEPT('name')} THEN treasures.name ELSE EXCLUDED.name END,
        treasure_type = EXCLUDED.treasure_type,
        artists = CASE WHEN ${KEPT('artists')} THEN treasures.artists ELSE EXCLUDED.artists END,
        attributed_artists = CASE WHEN ${KEPT('artists')} THEN treasures.attributed_artists ELSE EXCLUDED.attributed_artists END,
        -- When it was made, its first date and its last, columns that move together as one claim.
        ${MADE_COLUMNS.map((column) => `${column} = CASE WHEN ${KEPT('made')} THEN treasures.${column} ELSE EXCLUDED.${column} END`).join(',\n        ')},
        image_url = CASE WHEN ${KEPT('image_url')} THEN treasures.image_url ELSE EXCLUDED.image_url END,
        sitelinks_count = EXCLUDED.sitelinks_count,
        -- The article is a measurement too (#1608, #2717): written by a run that
        -- asked ($15), the stored one kept by a run that did not, never claimed
        -- and never held.
        wikipedia_url = CASE WHEN $15::boolean THEN EXCLUDED.wikipedia_url ELSE treasures.wikipedia_url END,
        is_iconic = CASE
          -- A work the readership door opened for this run is Iconic below the
          -- line (ADR-0056), and the door keeps it open down to its exit. Below
          -- the exit a work of 18 to 21 sitelinks still stays by the next arm,
          -- as every Iconic work in that band does: no column says which door
          -- a badge came through.
          WHEN EXCLUDED.sitelinks_count >= $10 OR $16::boolean THEN true
          WHEN treasures.is_iconic THEN EXCLUDED.sitelinks_count >= $11
          ELSE false
        END,
        -- Replaced whole, like the experiences upsert replaces theirs, which is
        -- why a run that could not reach Commons resends the stored credit
        -- instead of omitting it: a key left out of the object is a key dropped,
        -- and one Commons 5xx would otherwise strip the photographer's name off
        -- every work in the batch. That decision is treasureMetadata's, above.
        --
        -- Except where the work keeps its picture: the credit follows its
        -- photograph, or it would name the source's photographer under another
        -- one. A held picture's credit travels in the record (creditChange()), and
        -- one fetched for the picture the row already shows is the row's own.
        metadata = CASE WHEN ${KEPT('image_url')} THEN treasures.metadata ELSE EXCLUDED.metadata END,
        -- Where a find was dug up is written by a kind that reads it ($23) and
        -- kept by one that does not: a work is global, and the Art Museums run
        -- writes the ancient sculpture in the Louvre the Archaeology run says was
        -- found at Fort Julien. Neither a claim nor the gate freezes it: it is a
        -- fact about the object, and a claim is about a picture or a title.
        found_at_item = CASE WHEN $23::boolean THEN EXCLUDED.found_at_item ELSE treasures.found_at_item END,
        found_at_label = CASE WHEN $23::boolean THEN EXCLUDED.found_at_label ELSE treasures.found_at_label END,
        updated_at = NOW()
      -- The name beside the id because a link is named by what the catalogue
      -- calls the work, which on a claimed field is not what the source sent.
      RETURNING id, name`,
      [
        artwork.externalId,
        artwork.name,
        artwork.treasureType,
        makers.artists,
        made[0],
        its.artwork.imageUrl,
        artwork.sitelinksCount,
        artwork.sitelinksCount >= iconicEnter || artwork.readIconic === true,
        // What `treasureMetadata` serialises, from the patch computed above.
        serialiseMetadata(its.patch),
        iconicEnter,
        iconicStay,
        run.sourceId,
        kept,
        artwork.wikipediaUrl ?? null,
        artwork.wikipediaUrl !== undefined,
        artwork.readIconic === true,
        experienceId,
        run.syncLogId,
        made[1],
        made[2],
        made[3],
        made[4],
        artwork.findSpot !== undefined,
        artwork.findSpot?.qid ?? null,
        artwork.findSpot?.label ?? null,
        passes,
        ...made.slice(-MADE_UNTIL.length),
        makers.attributedArtists,
      ]
    );
    return { ...stored, change };
  });
}

/** Who placed a link, as the link statement records it (`placementEvidence`). */
type Placement = ReturnType<typeof placementEvidence>;

/**
 * Link the work to the museum, or find the link, and record the run's
 * placement on it in the same statement: its id, whether it was new, and
 * whether a reader saw it before. On the pool for a work here today; on the
 * museum's locked client for one that left, whose period follows it.
 * `passes` is whether the link meets no gate here (`workArrivesHeldSql`), read before the museum's first work.
 */
async function writeLink(
  db: Pick<PoolClient, 'query'>,
  { experienceId, treasureId, run, placement, passes }: {
    experienceId: number; treasureId: number; run: TreasureWriteRun; placement: Placement; passes: boolean;
  },
): Promise<LinkedRow | undefined> {
  const { rows: [linked] } = await db.query<LinkedRow>(
    `WITH ins AS (
       INSERT INTO experience_treasures (experience_id, treasure_id, curation_state)
       VALUES ($1, $2, CASE WHEN ${workArrivesHeldSql('$1', '$3', '$4::int', '$7::boolean')} THEN 'pending' ELSE 'auto' END)
       ON CONFLICT (experience_id, treasure_id) DO NOTHING
       RETURNING id, treasure_id
     ), this_link AS (
       SELECT id FROM ins
       UNION ALL
       SELECT et.id FROM experience_treasures et
        WHERE et.experience_id = $1 AND et.treasure_id = $2
          AND NOT EXISTS (SELECT 1 FROM ins)
     ), placed AS (
       INSERT INTO experience_treasure_placements (link_id, membership_id, evidence, handed_by_source_id)
       SELECT this_link.id, m.id, $5, $6
         FROM this_link
         JOIN ${MEMBERSHIPS} m ON m.experience_id = $1 AND m.source_id = $3
       ON CONFLICT (link_id, membership_id) DO UPDATE
         SET evidence = EXCLUDED.evidence, handed_by_source_id = EXCLUDED.handed_by_source_id
       -- Where a curator said the work is shown stays the curator's word (ADR-0345).
       WHERE experience_treasure_placements.evidence <> 'curator'
     )
     -- Whether the link is new to readers this run, for the gate over its periods (#2622):
     -- inserted, or hidden by a mark until now. Whether a reader sees it is read under the lock.
     SELECT this_link.id AS link_id, EXISTS (SELECT 1 FROM ins) AS inserted,
            COALESCE((SELECT et.missing_since IS NOT NULL FROM experience_treasures et WHERE et.id = this_link.id), false) AS hidden
       FROM this_link`,
    [experienceId, treasureId, run.sourceId, run.syncLogId, placement.evidence, placement.handedBySourceId, passes]
  );
  return linked;
}

/** The link the statement wrote or found: its id, whether it was new, and whether a mark hid it until now. */
interface LinkedRow {
  link_id: number;
  inserted: boolean;
  hidden: boolean;
}

/** The link's view of when the work was here, where the run read one (#2622); none otherwise. */
function linkTimeOf(linked: LinkedRow | undefined, treasureId: number, name: string, artwork: ProcessedContent): LinkView[] {
  if (!linked || artwork.linkPeriods === undefined) return [];
  return [{
    linkId: linked.link_id, treasureId, name, ref: artwork.externalId,
    seen: false, fresh: linked.inserted || linked.hidden, periods: artwork.linkPeriods,
  }];
}

/** A work the run reads as gone from the museum on a stated day, linked with its periods under the lock. */
interface Departure {
  treasureId: number;
  name: string;
  artwork: ProcessedContent;
  placement: Placement;
}

/** Whether the run read the work as here once and gone from here on a stated day: periods, none open. */
const leftHere = (artwork: ProcessedContent): boolean =>
  artwork.linkPeriods !== undefined && artwork.linkPeriods.length > 0 && !hereBy(artwork.linkPeriods);

/** Whether any field of the entries is held for a curator. */
const holdsAny = (entries: readonly ContentItemChange[]): boolean => entries.some(entry => entry.fields.some(field => field.held));

/**
 * Link each work that left the museum, or find its link, on the locked client:
 * the periods written next in the same transaction say it is gone, so a new
 * link is on no reader's today list in between. A link a mark hid was seen by
 * no reader, so its end is written, not asked; its mark stays until then
 * (`unhideDeparted`).
 */
async function linkDepartures(
  client: PoolClient, experienceId: number, run: TreasureWriteRun, departures: readonly Departure[], firstWorks: boolean,
): Promise<LinkView[]> {
  const views: LinkView[] = [];
  for (const { treasureId, name, artwork, placement } of departures) {
    const linked = await writeLink(client, { experienceId, treasureId, run, placement, passes: firstWorks });
    views.push(...linkTimeOf(linked, treasureId, name, artwork));
  }
  return views;
}

/**
 * Take back the mark on a departed work's link once its periods say it left:
 * it is then listed under "No longer here", never on today's list. A link whose
 * periods still say it is here (a curator's list the gate kept) stays marked,
 * as the run that stopped placing it left it, so the source's word that the
 * work left never puts it back on today's list unasked.
 */
async function unhideDeparted(client: PoolClient, experienceId: number, departures: readonly Departure[]): Promise<void> {
  if (departures.length === 0) return;
  const { rows } = await client.query<{ treasure_id: number }>(
    `SELECT treasure_id FROM experience_treasures
      WHERE experience_id = $1 AND treasure_id = ANY($2::int[]) AND missing_since IS NOT NULL AND NOT here_today`,
    [experienceId, departures.map(departure => departure.treasureId)],
  );
  if (rows.length > 0) await restoreLinks(client, experienceId, rows.map(row => row.treasure_id));
}

/**
 * Whether a reader sees each link, read under the museum's lock so a publish
 * that committed while the run wrote the works is counted: placed, the link and
 * the work published, the museum offered. A link new to readers this run
 * (inserted, or hidden by a mark until now) was seen by none, whatever it is now.
 */
async function seenUnderLock(client: PoolClient, views: LinkView[]): Promise<LinkView[]> {
  const asked = views.filter(view => !view.fresh).map(view => view.linkId);
  if (asked.length === 0) return views;
  const { rows } = await client.query<{ id: number }>(
    `SELECT et.id FROM experience_treasures et
       JOIN treasures t ON t.id = et.treasure_id
       JOIN experiences e ON e.id = et.experience_id
      WHERE et.id = ANY($1::int[]) AND et.missing_since IS NULL
        AND ${publishedContentSql('et')} AND ${publishedContentSql('t')} AND ${placeOfferedSql('e')}`,
    [asked],
  );
  const seen = new Set(rows.map(row => row.id));
  return views.map(view => ({ ...view, seen: !view.fresh && seen.has(view.linkId) }));
}

/**
 * The writes after the works, all under the museum's lock, taken first in a
 * statement of its own (`db/locks.ts`): each chooses the membership rows it
 * writes by their state, and a statement's snapshot predates the lock it waits
 * for — a lock folded into the UPDATE itself waits for a publish in flight and
 * then skips the very membership that publish passed. The links' periods are
 * written there too, as every write of them is (`db/linkPeriodsWriter.ts`), and
 * filed with the works' rewrites. Answers what the run proposes of them.
 */
async function settleUnderLock(
  experienceId: number,
  run: TreasureWriteRun,
  { retirePass, changed, times, departures, firstWorks }: {
    retirePass: boolean; changed: ContentItemChange[]; times: LinkView[]; departures: Departure[]; firstWorks: boolean;
  },
): Promise<ContentItemChange[]> {
  if (!retirePass && times.length === 0 && departures.length === 0 && !holdsAny(changed)) return changed;
  let proposed = changed;
  await underMuseumLock(experienceId, async (client, lock) => {
    if (retirePass) await retirePassAfterNewContent(client, experienceId);
    const left = await linkDepartures(client, experienceId, run, departures, firstWorks);
    const views = await seenUnderLock(client, [...times, ...left]);
    proposed = withLinkTimes(changed, await writeLinkTimes(client, lock, run, views));
    await unhideDeparted(client, experienceId, departures);
    if (holdsAny(proposed)) proposed = await proposeHeldParts(client, experienceId, run, proposed);
  });
  return proposed;
}

/**
 * One transaction holding the museum's lock for the writes that choose
 * membership rows by their state — the museum first, as every writer of an
 * object's rows takes it (`OBJECT_LOCK`, `db/locks.ts`), in a statement of
 * its own, so what follows sees what a publish that held the lock committed.
 */
async function underMuseumLock(
  experienceId: number,
  write: (client: PoolClient, lock: LockedExperience) => Promise<void>,
): Promise<void> {
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, experienceId);
    if (!locked) throw new Error(`treasureWriter: museum ${experienceId} is gone`);
    await write(client, locked.lock);
  });
}
