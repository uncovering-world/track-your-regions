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
import { pool, rollbackQuietly } from '../../../db/index.js';
import { creditToWrite, type ImageCredit, type StoredCredit } from '../imageCredit.js';
import { retirePassAfterNewContent } from '../curationDecay.js';
import { proposeHeldParts, type WriteRun } from '../heldProposalPointer.js';
import { workChanges } from '../contentsChangeSet.js';
import { tidyLabel } from '@tyr/shared/labels';
import { sameLabelSet } from '../labelFold.js';
import { jsonEquals } from '@tyr/shared/equality';
import { type FieldChange } from '../changeSet.js';
import type {
  ContentItem, ContentItemChange, ContentsDelta, ProcessedContent,
} from '../types.js';
import { ICONIC_SITELINKS, ICONIC_RELEASE } from './tier1.js';
import type { LinePair } from '../sourceLine.js';
import { isCommonsPictureUrl } from '../../../types/urlSafety.js';
import { reconcileLinks, restoreLinks } from './linkWithdrawal.js';
import { linkedForReaderSql, publishedContentSql } from '../../../db/readerPredicates.js';
import { lockExperience, type LockedExperience } from '../../../db/experienceWriter.js';
import { withLinkTimes, writeLinkTimes, type LinkView } from './linkPeriodWrites.js';
import { hereBy } from '../../../db/linkPeriodsWriter.js';
import {
  MEMBERSHIPS, contentArrivesHeldSql, kindRecordSql, membershipAdmittedSql, membershipVisibleSql, placeOfferedSql,
} from '../../../db/membership.js';
import { claimedSql } from '../../../db/claims.js';
import { MADE_COLUMNS, madeOfRow, madeParams } from '../../../db/workColumns.js';
import type { CheckValue } from '../../../db/schema.generated.js';
import type { PlaceDate } from '@tyr/shared/lifetime';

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
 * source (`run.sourceId`), bound as the same parameter the insert reads it
 * from, so the two cannot disagree. Evaluated inside `DO UPDATE` on the row
 * the statement locked and again in its RETURNING, so the record cannot
 * disagree with the write (`PLACE_HELD` in experienceUpsert.ts, and #519 for why
 * the answer has to come back).
 *
 * `treasures.` is not decoration: inside `ON CONFLICT DO UPDATE` both the table
 * and `EXCLUDED` are in scope, and `EXCLUDED.curation_state` is what the insert's
 * own CASE just computed — `pending` under a gate — which would make the guard
 * `true AND false` for every row.
 */
const HELD_WORK = `((SELECT requires_curation FROM experience_sources WHERE id = $12)
                    AND ${publishedContentSql('treasures')})`;

/**
 * Whether a work or its link arrives held for a curator: the gate over a
 * place's contents (`contentArrivesHeldSql`), except on a source's first works
 * at a museum (ADR-0230, ADR-0231). `first` is the SQL boolean of
 * `firstWorksHere`, bound once for the museum.
 */
const workArrivesHeldSql = (experience: string, source: string, run: string, first: string): string =>
  `(${contentArrivesHeldSql(experience, source, run)} AND NOT ${first})`;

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
 * before, do not make Art Museums' first paintings a second batch. A work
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
                              WHERE p.link_id = et.id AND pm.source_id = $2)) AS first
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
  return { ...offered, name: tidyLabel(offered.name), artists: offered.artists.map(tidyLabel) };
}

/** A work as the run found it, read once for the whole museum before any is written. */
interface StoredWork {
  name: string | null;
  artists: string[];
  made: PlaceDate | null;
  imageUrl: string | null;
  imageCredit: ImageCredit | null;
  /** Where the row says the object was dug up, for the entry `findSpotChange` builds. */
  findSpot: { qid: string; label: string } | null;
  curatedFields: string[];
}

/**
 * What this run did to a work it already held, or tried to.
 *
 * **The "after" is the source's offer, not the row the statement wrote** — the
 * same pair `keptChanges` compares for a point, and for the same reason. The
 * upsert's own `CASE` keeps the stored value wherever a claim holds, so a claimed
 * field written back over itself compares equal: read from the written row,
 * exactly the refusals worth reporting are the ones that disappear, and
 * `curatedConflict` could never be true for a work. Read from the offer, a claim
 * marks the entry rather than erasing it.
 *
 * `wasHeld` is the statement's own answer about the row (ADR-0037): the diff
 * marks every unclaimed change with it, and the record then says which of these
 * the run wrote and which a curator is being asked about. A held picture carries
 * its credit beside it (`creditChange`).
 */
function rewriteOf(
  was: StoredWork,
  artwork: ProcessedContent,
  patch: { imageCredit?: ImageCredit | null },
  wasHeld: boolean,
): ContentItemChange | null {
  const fields = workChanges(was, {
    name: artwork.name, artists: artwork.artists, made: artwork.made, imageUrl: artwork.imageUrl,
  }, was.curatedFields, wasHeld);
  const credit = creditChange(fields, was.imageCredit, patch);
  if (credit) fields.push(credit);
  const spot = findSpotChange(was.findSpot, artwork);
  if (spot) fields.push(spot);
  if (fields.length === 0) return null;
  return { item: { name: was.name, ref: artwork.externalId }, fields };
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
 * `changed` is the one arm computed per work, and its contract is the part a
 * caller cannot see: the "after" side is the **source's offer**, not the row the
 * upsert wrote. That is what makes `curatedConflict` reachable for a work at all
 * — the upsert's own `CASE` writes a claimed value back over itself, so against
 * the written row a claimed field equals itself and the refusal disappears. The
 * comparison is argued where it happens, in the loop below.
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
  // Works this run places at another admitted museum and not here, by the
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

  // What the run is about to write over, read once for the whole museum rather
  // than once per work. The upsert cannot answer this itself — it is a single
  // `INSERT … ON CONFLICT` and `RETURNING` gives back the new values — and
  // without a "before" there is nothing to compare, so a source rewriting a
  // title or an attribution would land silently on a work a curator has already
  // passed. The claim set comes with it, because a field the source proposed and
  // the guard above refused is the *reason* to report rather than a case to skip.
  const refs = artworks.map(a => a.externalId);
  const before = new Map<string, StoredWork>();
  // Whether these are the source's first works at the museum, decided once for all of them (ADR-0230, ADR-0231).
  let firstWorks = false;
  if (refs.length > 0) {
    // The credit comes with the picture, for the entry `creditChange` builds: a
    // held picture's proposal has to carry who took the new one. The find spot
    // comes for `findSpotChange`, which is the only thing that puts a moved
    // discovery place in front of a curator (#887).
    const stored = await pool.query(
      `SELECT external_id, name, artists, ${MADE_COLUMNS.join(', ')}, image_url, curated_fields,
              metadata->'imageCredit' AS image_credit, found_at_item, found_at_label
         FROM treasures WHERE external_id = ANY($1::text[])`,
      [refs],
    );
    for (const row of stored.rows) {
      before.set(row.external_id, {
        name: row.name, artists: row.artists ?? [], made: madeOfRow(row),
        imageUrl: row.image_url, imageCredit: row.image_credit ?? null,
        findSpot: row.found_at_item ? { qid: row.found_at_item, label: row.found_at_label ?? row.found_at_item } : null,
        curatedFields: row.curated_fields ?? [],
      });
    }
    firstWorks = await firstWorksHere(experienceId, run.sourceId);
  }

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

    // A work the run has just inserted has no "before" and is an arrival.
    const was = before.get(artwork.externalId);
    // The same question `workChanges` asks below, asked once and bound as $13 —
    // see the `artists` arm. Against the snapshot rather than the locked row, as
    // the whole comparison is: a claim or the gate decides the row on its own
    // arm, and this one only ever chooses between two orders of one answer.
    const sameMakers = !!was && sameLabelSet(was.artists, artwork.artists);
    const made = madeParams(artwork.made);
    const placement = placementEvidence(artwork);

    // Step 1: Upsert into treasures (globally unique by external_id)
    //
    // `curation_state` is bound to `run.sourceId`, the gate of the run's own
    // source: a treasure is globally shared and is not owned by any one
    // experience. The venue it is found at counts only where that venue was
    // let in at a dated end in this run, which brings what it holds with it
    // (ADR-0228), and so does a museum's first works (ADR-0230). It is set on
    // insert only — absent from `DO UPDATE SET` — because a work already stored
    // may already have been passed by a curator, and this run must not reset
    // that (ADR-0025).
    const treasureResult = await pool.query(
      `INSERT INTO treasures (
        external_id, name, treasure_type, artists, made_year,
        image_url, sitelinks_count, is_iconic, metadata, curation_state, created_at, updated_at,
        wikipedia_url, made_month, made_day, made_span, made_circa,
        found_at_item, found_at_label
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb,
        CASE WHEN ${workArrivesHeldSql('$17::int', '$12', '$18::int', '$26::boolean')} THEN 'pending' ELSE 'auto' END,
        NOW(), NOW(),
        $14, $19, $20, $21, $22,
        $24, $25)
      ON CONFLICT (external_id) DO UPDATE SET
        -- Four of these are things a curator can be right about, and the guard is
        -- the one an experience's columns have carried since #488: a claimed field
        -- keeps what was decided, and everything else still follows the source.
        -- sitelinks_count and is_iconic are outside it deliberately -- a count and a
        -- threshold on that count are a measurement, not a judgement -- and so is
        -- external_id, which is identity and is the conflict target above.
        --
        -- And behind the gate, since ADR-0037: a visible work keeps every one of
        -- these four where the source is gated, exactly as the museum's own
        -- columns do, and the record below says so. treasure_type stays the
        -- source's: a class label the pipeline collected the work under, not a
        -- fact a curator is asked about, and nothing reports a change to it.
        name = CASE WHEN ${claimedSql('treasures', 'name')} OR ${HELD_WORK}
                    THEN treasures.name ELSE EXCLUDED.name END,
        treasure_type = EXCLUDED.treasure_type,
        -- The makers, with one arm the other columns have no use for: where the
        -- source names the same people in another order, the stored order stays
        -- (#720). A row that moved while the record said it did not is the one
        -- thing the record exists to prevent.
        --
        -- The answer is computed in TypeScript and bound as $13, not written as
        -- SQL containment, and that is the whole point: the diff asks
        -- sameLabelSet, which folds case, dashes and whitespace, while array
        -- containment compares byte for byte. A maker whose label gains a
        -- typographic edit *and* moves position would have been reported as no
        -- change and written anyway. One rule, asked once, in one runtime.
        artists = CASE
          WHEN ${claimedSql('treasures', 'artists')} OR ${HELD_WORK} THEN treasures.artists
          WHEN $13::boolean THEN treasures.artists
          ELSE EXCLUDED.artists END,
        -- When it was made, five columns that move together as one claim.
        ${MADE_COLUMNS.map((column) => `${column} = CASE WHEN ${claimedSql('treasures', 'made')} OR ${HELD_WORK}
                    THEN treasures.${column} ELSE EXCLUDED.${column} END`).join(',\n        ')},
        image_url = CASE WHEN ${claimedSql('treasures', 'image_url')} OR ${HELD_WORK}
                         THEN treasures.image_url ELSE EXCLUDED.image_url END,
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
        -- Except where a curator owns the picture, and that guard has to be here
        -- rather than only in treasureMetadata: the claim set it reads is a
        -- snapshot taken before the collection, and a museum run takes long
        -- enough that a curator can claim image_url while it is still going. The
        -- row above keeps their picture; without this line the credit beside it
        -- would still be replaced, printing the source photographer's name under
        -- a photograph they chose. Read at write time, so the window closes.
        --
        -- Held with the picture, and only with it. The credit follows its
        -- photograph: a run that held the picture and wrote the credit would
        -- name the source's photographer under the photograph the hold just
        -- kept, and that credit travels in the record instead (creditChange).
        -- A credit fetched for the picture the row already shows is the row's
        -- own, and is written.
        metadata = CASE WHEN ${claimedSql('treasures', 'image_url')}
                             OR (${HELD_WORK}
                                 AND treasures.image_url IS DISTINCT FROM EXCLUDED.image_url)
                        THEN treasures.metadata ELSE EXCLUDED.metadata END,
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
      -- Nothing else off this row: the comparison that reports a rewrite reads
      -- the pre-run snapshot instead, and taking its claim set from here would be
      -- taking it from the statement that already honoured it. The hold is the
      -- one exception, and it is the guards' own expression rather than a value
      -- off the row: the record has to say whether the write happened, and only
      -- the statement that decided it can answer that without a second reading.
      RETURNING id, name, ${HELD_WORK} AS was_held`,
      [
        artwork.externalId,
        artwork.name,
        artwork.treasureType,
        artwork.artists,
        made[0],
        artwork.imageUrl,
        artwork.sitelinksCount,
        artwork.sitelinksCount >= iconicEnter || artwork.readIconic === true,
        // What `treasureMetadata` serialises, from the patch computed above.
        serialiseMetadata(patch),
        iconicEnter,
        iconicStay,
        run.sourceId,
        sameMakers,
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
        firstWorks,
      ]
    );

    const stored = treasureResult.rows[0];
    const treasureId = stored.id;

    const rewrite = was && rewriteOf(was, artwork, patch, Boolean(stored.was_held));
    if (rewrite) changed.push(rewrite);

    // A work the run reads as gone from here on a stated day (#2622) is linked
    // under the museum's lock with its ended period, in one transaction, so it
    // never stands on today's list in between: not offered, not an arrival.
    if (leftHere(artwork)) {
      departures.push({ treasureId, name: stored.name, artwork, placement });
      continue;
    }
    offeredIds.push(treasureId);

    // Step 2: Link treasure to experience via junction table. The gate is the
    // run's own source (`run.sourceId`), as for the treasure above: a place two
    // sources fill is gated per source, and the place's first source says
    // nothing about this one's (ADR-0084), and a venue let in at a dated end
    // brings it (ADR-0228), as a museum's first works do (ADR-0230). Links are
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
    const linked = await writeLink(pool, { experienceId, treasureId, run, placement, firstWorks });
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
      added.push(addedLink(stored.name, artwork));
    }
    times.push(...linkTimeOf(linked, treasureId, stored.name, artwork));
  }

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

/** Who placed a link, as the link statement records it (`placementEvidence`). */
type Placement = ReturnType<typeof placementEvidence>;

/**
 * Link the work to the museum, or find the link, and record the run's
 * placement on it in the same statement: its id, whether it was new, and
 * whether a reader saw it before. On the pool for a work here today; on the
 * museum's locked client for one that left, whose period follows it.
 * `firstWorks` is the museum's answer, read before its first work (`firstWorksHere`).
 */
async function writeLink(
  db: Pick<PoolClient, 'query'>,
  { experienceId, treasureId, run, placement, firstWorks }: {
    experienceId: number; treasureId: number; run: TreasureWriteRun; placement: Placement; firstWorks: boolean;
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
     )
     -- Whether the link is new to readers this run, for the gate over its periods (#2622):
     -- inserted, or hidden by a mark until now. Whether a reader sees it is read under the lock.
     SELECT this_link.id AS link_id, EXISTS (SELECT 1 FROM ins) AS inserted,
            COALESCE((SELECT et.missing_since IS NOT NULL FROM experience_treasures et WHERE et.id = this_link.id), false) AS hidden
       FROM this_link`,
    [experienceId, treasureId, run.sourceId, run.syncLogId, placement.evidence, placement.handedBySourceId, firstWorks]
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
    const linked = await writeLink(client, { experienceId, treasureId, run, placement, firstWorks });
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
 * The repo's pooled-transaction shape: a ROLLBACK that fails marks the client
 * unusable, so it is destroyed rather than returned to the pool mid-transaction.
 */
async function underMuseumLock(
  experienceId: number,
  write: (client: PoolClient, lock: LockedExperience) => Promise<void>,
): Promise<void> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, experienceId);
    if (!locked) throw new Error(`treasureWriter: museum ${experienceId} is gone`);
    await write(client, locked.lock);
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
