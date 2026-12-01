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
import { reconcileLinks } from './linkWithdrawal.js';
import { publishedContentSql } from '../../../db/readerPredicates.js';
import { lockExperience } from '../../../db/experienceWriter.js';
import { MEMBERSHIPS, contentArrivesHeldSql } from '../../../db/membership.js';
import { claimedSql } from '../../../db/claims.js';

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
 * One object with the find spot's three states applied to it — the run's own
 * `EXCLUDED.metadata` where the source owns the column, the stored
 * `treasures.metadata` where a curator's picture claim has frozen it.
 *
 * Parametrised on the base rather than written twice because it is one rule.
 * The credit is the *picture's* and is frozen with it; the find spot is the
 * *source's* and follows the source in both arms. Frozen behind the claim, a
 * P189 correction would never reach a work whose photograph a curator once
 * chose — the object would keep a wrong find spot for as long as the claim
 * stood, which is a fact about the world held hostage to a fact about a
 * photograph.
 *
 * `foundAt` is asked of the **parameter** (`$9`) in both arms and never of
 * `EXCLUDED.metadata`, because the question is always "what did this run say
 * about the find spot" — and `EXCLUDED` is the *evaluated* VALUES row, which
 * `INSERTED_METADATA` below has already stripped of a null key, so read there
 * the remove signal is gone before this arm sees it. The base only decides
 * what the answer is applied *to*.
 *
 * A treasure is global by `external_id` and more than one kind places the same
 * object: an ancient sculpture in the Louvre is a work of the Art Museums run
 * and a find of the Archaeology run, and they write the same row. Replacing
 * `metadata` whole makes the last run to pass the arbiter of a key it knows
 * nothing about — the art run, whose `ProcessedContent.foundAt` is `undefined`,
 * would erase where the Archaeology run said the sculpture was dug up, and the
 * next archaeology run would put it back, on and on.
 *
 * So the key is written from three states and not two (`metadataPatch`, which
 * spells them):
 *   - **no key** — a kind that does not read find spots: whatever the row holds
 *     is merged back in and kept;
 *   - **the key with JSON `null`** — this kind read the item and Wikidata
 *     records no discovery place: the key is stripped, which is how a find spot
 *     is ever removed;
 *   - **the key with an object** — replaced.
 *
 * `COALESCE` on both sides because either may be SQL `NULL`: a work with no
 * picture and no find spot stores nothing at all (`serialiseMetadata`), and
 * `NULL || anything` is `NULL`. `NULLIF` at the end restores that contract —
 * stripping the only key leaves `{}`, and an empty object in the column would
 * report a change on every run to something nobody reads.
 */
/**
 * The same rule on the row's first write, where there is no stored spot to keep
 * and only the *remove* signal can arrive: a new find the run read and found no
 * discovery place for is sent as `{"foundAt": null}`, and the key is a signal
 * for the update arm, not a value for the column. Without this a first live run
 * would store a meaningless key on most finds — about half the pool enters
 * through the artefact tree with no spot — and a `metadata` that is non-null
 * where the writer's own contract says NULL.
 */
const INSERTED_METADATA = `NULLIF(CASE
          WHEN $9::jsonb -> 'foundAt' = 'null'::jsonb THEN $9::jsonb - 'foundAt'
          ELSE $9::jsonb END
          - CASE WHEN $9::jsonb -> 'placedBy' = 'null'::jsonb THEN 'placedBy' ELSE '' END, '{}'::jsonb)`;

const metadataWithFindSpot = (base: string): string => `NULLIF((COALESCE(CASE
          WHEN NOT (COALESCE($9::jsonb, '{}'::jsonb) ? 'foundAt')
            THEN CASE WHEN treasures.metadata ? 'foundAt'
                      THEN COALESCE(${base}, '{}'::jsonb)
                           || jsonb_build_object('foundAt', treasures.metadata -> 'foundAt')
                      ELSE ${base} END
          WHEN $9::jsonb -> 'foundAt' = 'null'::jsonb
            THEN COALESCE(${base}, '{}'::jsonb) - 'foundAt'
          ELSE COALESCE(${base}, '{}'::jsonb)
               || jsonb_build_object('foundAt', $9::jsonb -> 'foundAt')
        END, '{}'::jsonb) - 'placedBy') ${PLACED_BY_STATES}, '{}'::jsonb)`;

/**
 * The shelf mark's three states (ADR-0166), the find spot's own, added to the
 * object the arm builds rather than nested around it, so the statement spells
 * each arm once. The key is first taken off the base, whichever base the arm
 * builds from, and the CASE puts back what stands: the stored mark where the
 * patch is silent, the run's value where it sends one, nothing where it sends
 * null. Taken off first because \`-\` binds tighter than \`||\`: subtracted after
 * the CASE, the key would come off the CASE's object and never off the base.
 */
const PLACED_BY_STATES = `|| CASE
          WHEN NOT (COALESCE($9::jsonb, '{}'::jsonb) ? 'placedBy') AND treasures.metadata ? 'placedBy'
            THEN jsonb_build_object('placedBy', treasures.metadata -> 'placedBy')
          WHEN COALESCE($9::jsonb, '{}'::jsonb) ? 'placedBy' AND $9::jsonb -> 'placedBy' <> 'null'::jsonb
            THEN jsonb_build_object('placedBy', $9::jsonb -> 'placedBy')
          ELSE '{}'::jsonb END`;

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
 * What a run should store beside a work: who took its picture, and where the
 * object was dug up.
 *
 * `null` and not an empty object where there is neither: the upsert takes what
 * this composes as the new value (`INSERTED_METADATA` on a first write,
 * `metadataWithFindSpot` on an update), so an empty object would
 * replace a `null` on every work with no picture and report a change to a
 * column nobody reads. The rule about *which* credit — this run's, the row's own, or none —
 * is `creditToWrite`'s and is the same one the three experience collectors go
 * through, claim included: `treasures.curated_fields` holds `image_url` in its
 * claimable set, and a claimed picture must not be described by whoever took a
 * different one.
 *
 * Its own exported function rather than a line inside the loop because that is
 * where it can be read against a claim without a database: the loop below is
 * twelve positional parameters, and this promise is the ninth of them.
 */
export function treasureMetadata(
  artwork: ProcessedContent,
  fetched: Map<string, ImageCredit>,
  stored: Map<string, StoredCredit>,
): string | null {
  return serialiseMetadata(metadataPatch(artwork, creditPatch(artwork, fetched, stored)));
}

/**
 * The whole of what a run writes into a work's metadata: the credit it decided
 * on, and where the object was found where the kind knows.
 *
 * `foundAt` is offered by the kind whose works were dug up somewhere other than
 * where they are shown (ADR-0058 decision 3): the Rosetta Stone is in London
 * and was found at Fort Julien, and a card that cannot say so describes the
 * display case rather than the object.
 *
 * It does *not* follow the credit's rule about replacement, and that is the
 * whole of the difference between the two keys. The credit is written whole
 * because every run that writes a work has asked Commons about its picture; a
 * find spot is asked about by the one kind that reads `P189`, and a treasure is
 * global (ADR-0025), so the Art Museums run and the Archaeology run write the
 * same ancient sculpture in the Louvre. A run that never asked must not answer,
 * so the patch says which of the three things happened and the upsert obeys it
 * (`metadataWithFindSpot`; `INSERTED_METADATA` on a first write):
 *   - **no key** — this kind does not read find spots, as the art and the
 *     worship runs do not: the stored spot is kept;
 *   - **the key with `null`** — this kind read the item and Wikidata records no
 *     discovery place: the stored spot is removed, and on a first write the key
 *     is not stored at all (`INSERTED_METADATA`). The one way a spot ever goes;
 *   - **the key with an object** — replaced.
 */
function metadataPatch(
  artwork: ProcessedContent,
  credit: { imageCredit?: ImageCredit | null },
): { imageCredit?: ImageCredit | null; foundAt?: { qid: string; label: string } | null; placedBy?: 'wikipedia' | null } {
  return {
    ...credit,
    ...(artwork.foundAt === undefined ? {} : { foundAt: artwork.foundAt }),
    // The shelf mark's three states, the find spot's own (ADR-0166).
    ...(artwork.placedBy === undefined ? {} : { placedBy: artwork.placedBy }),
  };
}

/** What the upsert's metadata parameter takes: the object, or `null` where it holds nothing. */
function serialiseMetadata(patch: Record<string, unknown>): string | null {
  return Object.keys(patch).length > 0 ? JSON.stringify(patch) : null;
}

/** The credit the run would write, as `metadataPatch` composes it. */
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
 * The entry that reports a moved find spot.
 *
 * Its own function beside the credit's rather than a term in `workChanges`,
 * because it is not a column: it lives in `metadata`, and the comparison is
 * against what the *run said* rather than against what the statement wrote — the
 * same contract every other entry here keeps.
 *
 * Silent for a kind that never asked (`foundAt` absent from the patch): the art
 * and worship runs read no `P189`, the upsert keeps whatever the row holds, and
 * an entry there would report a change nobody made. Loud for the other two
 * states, which are the two a curator has reason to see — a discovery place
 * arriving, moving, or going away — including `null` over a stored spot, which
 * is the one way a find spot is ever removed (#887).
 *
 * Never a `curatedConflict`: `treasures.curated_fields` claims `name`,
 * `artists`, `year` and `image_url`, and nothing claims where a thing was found.
 * Never `held` either — the find spot is written through both arms of the
 * upsert's metadata guard, so unlike the credit it does not wait on a claim or
 * a gate.
 */
function findSpotChange(
  before: { qid: string; label: string } | null,
  patch: { foundAt?: { qid: string; label: string } | null },
): FieldChange | null {
  if (!('foundAt' in patch)) return null;
  const after = patch.foundAt ?? null;
  if (jsonEquals(before, after)) return null;
  return {
    field: 'metadata.foundAt', old: before, new: after,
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
  year: number | null;
  imageUrl: string | null;
  imageCredit: ImageCredit | null;
  /** Where the row says the object was dug up, for the entry `findSpotChange` builds. */
  foundAt: { qid: string; label: string } | null;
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
    name: artwork.name, artists: artwork.artists, year: artwork.year, imageUrl: artwork.imageUrl,
  }, was.curatedFields, wasHeld);
  const credit = creditChange(fields, was.imageCredit, patch);
  if (credit) fields.push(credit);
  // Off the whole patch the statement writes, which is where the find spot's
  // three states are spelled — the credit's alone would not carry them.
  const spot = findSpotChange(was.foundAt, metadataPatch(artwork, patch));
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
    ...(artwork.handedBy ? { handed_by: artwork.handedBy } : {}),
    ...(artwork.placedBy ? { placed_by: artwork.placedBy } : {}),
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

  // What the run is about to write over, read once for the whole museum rather
  // than once per work. The upsert cannot answer this itself — it is a single
  // `INSERT … ON CONFLICT` and `RETURNING` gives back the new values — and
  // without a "before" there is nothing to compare, so a source rewriting a
  // title or an attribution would land silently on a work a curator has already
  // passed. The claim set comes with it, because a field the source proposed and
  // the guard above refused is the *reason* to report rather than a case to skip.
  const refs = artworks.map(a => a.externalId);
  const before = new Map<string, StoredWork>();
  if (refs.length > 0) {
    // The credit comes with the picture, for the entry `creditChange` builds: a
    // held picture's proposal has to carry who took the new one. The find spot
    // comes for `findSpotChange`, which is the only thing that puts a moved
    // discovery place in front of a curator (#887).
    const stored = await pool.query(
      `SELECT external_id, name, artists, year, image_url, curated_fields,
              metadata->'imageCredit' AS image_credit,
              metadata->'foundAt' AS found_at
         FROM treasures WHERE external_id = ANY($1::text[])`,
      [refs],
    );
    for (const row of stored.rows) {
      before.set(row.external_id, {
        name: row.name, artists: row.artists ?? [], year: row.year,
        imageUrl: row.image_url, imageCredit: row.image_credit ?? null,
        foundAt: row.found_at ?? null,
        curatedFields: row.curated_fields ?? [],
      });
    }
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

    // Once per work, and read twice: composed into the ninth parameter with
    // whatever else the run stores about the work, and compared against the
    // stored credit where the picture is held.
    const patch = creditPatch(artwork, credits.fetched, credits.stored);

    // A work the run has just inserted has no "before" and is an arrival.
    const was = before.get(artwork.externalId);
    // The same question `workChanges` asks below, asked once and bound as $13 —
    // see the `artists` arm. Against the snapshot rather than the locked row, as
    // the whole comparison is: a claim or the gate decides the row on its own
    // arm, and this one only ever chooses between two orders of one answer.
    const sameMakers = !!was && sameLabelSet(was.artists, artwork.artists);

    // Step 1: Upsert into treasures (globally unique by external_id)
    //
    // `curation_state` is bound to `run.sourceId`, the gate of the run's own
    // source: a treasure is globally shared and is not owned by any one
    // experience. The venue it is found at counts only where that venue was
    // let in at a dated end in this run, which brings what it holds with it
    // (ADR-0228). It is set on insert only — absent from
    // `DO UPDATE SET` — because a work already stored may already have been
    // passed by a curator, and this run must not reset that (ADR-0025).
    const treasureResult = await pool.query(
      `INSERT INTO treasures (
        external_id, name, treasure_type, artists, year,
        image_url, sitelinks_count, is_iconic, metadata, curation_state, created_at, updated_at,
        wikipedia_url, wikipedia_read_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, ${INSERTED_METADATA},
        CASE WHEN ${contentArrivesHeldSql('$17::int', '$12', '$18::int')} THEN 'pending' ELSE 'auto' END,
        NOW(), NOW(),
        $14, CASE WHEN $15::boolean THEN NOW() END)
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
        year = CASE WHEN ${claimedSql('treasures', 'year')} OR ${HELD_WORK}
                    THEN treasures.year ELSE EXCLUDED.year END,
        image_url = CASE WHEN ${claimedSql('treasures', 'image_url')} OR ${HELD_WORK}
                         THEN treasures.image_url ELSE EXCLUDED.image_url END,
        sitelinks_count = EXCLUDED.sitelinks_count,
        -- The English article is a measurement too (#1608): written by a run that
        -- asked ($15), the stored one kept by a run that did not, never claimed
        -- and never held.
        wikipedia_url = CASE WHEN $15::boolean THEN EXCLUDED.wikipedia_url ELSE treasures.wikipedia_url END,
        wikipedia_read_at = CASE WHEN $15::boolean THEN NOW() ELSE treasures.wikipedia_read_at END,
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
        -- row above keeps their picture; without this line the metadata beside it
        -- would still be replaced, printing the source photographer's name under
        -- a photograph they chose -- the one thing this feature promises never to
        -- do. Read at write time, so the window closes.
        --
        -- Held with the picture, and only with it. The credit follows its
        -- photograph: a run that held the picture and wrote the credit would
        -- name the source's photographer under the photograph the hold just
        -- kept, and that credit travels in the record instead (creditChange).
        -- A credit fetched for the picture the row already shows is the row's
        -- own, and is written -- held, every visible work under a gated museum
        -- would be unable to gain a credit for as long as the gate stood, with
        -- nothing recorded and no card to apply it from, which is the licence
        -- rule and the gate's own promise broken at once.
        --
        -- And the find spot is the one key a run that knows nothing about it
        -- does not get to erase, because a treasure is global and two kinds
        -- write the same ancient sculpture -- nor one a *claim* gets to freeze,
        -- because the claim is about a photograph and the find spot is about the
        -- object. So the guard still chooses which object is kept, and both
        -- arms then let the source have its say on that one key
        -- (metadataWithFindSpot): the credit stays with the picture it belongs
        -- to, and a P189 correction reaches a work whose photograph a curator
        -- chose. What the claim still freezes whole is everything else in there,
        -- which today is the credit alone (#887).
        metadata = CASE WHEN ${claimedSql('treasures', 'image_url')}
                             OR (${HELD_WORK}
                                 AND treasures.image_url IS DISTINCT FROM EXCLUDED.image_url)
                        THEN ${metadataWithFindSpot('treasures.metadata')}
                        ELSE ${metadataWithFindSpot('EXCLUDED.metadata')} END,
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
        artwork.year,
        artwork.imageUrl,
        artwork.sitelinksCount,
        artwork.sitelinksCount >= iconicEnter || artwork.readIconic === true,
        // What `treasureMetadata` serialises, from the patch computed above and
        // the find spot the work carries.
        serialiseMetadata(metadataPatch(artwork, patch)),
        iconicEnter,
        iconicStay,
        run.sourceId,
        sameMakers,
        artwork.wikipediaUrl ?? null,
        artwork.wikipediaUrl !== undefined,
        artwork.readIconic === true,
        experienceId,
        run.syncLogId,
      ]
    );

    const stored = treasureResult.rows[0];
    const treasureId = stored.id;
    offeredIds.push(treasureId);

    const rewrite = was && rewriteOf(was, artwork, patch, Boolean(stored.was_held));
    if (rewrite) changed.push(rewrite);

    // Step 2: Link treasure to experience via junction table. The gate is the
    // run's own source (`run.sourceId`), as for the treasure above: a place two
    // sources fill is gated per source, and the place's first source says
    // nothing about this one's (ADR-0084), and a venue let in at a dated end
    // brings it (ADR-0228). Links are never deleted (ADR-0023),
    // so a link a curator already passed must keep that state when a later run
    // finds it again — insert-only, same as above.
    //
    // The run's placement is recorded in the same statement, on the link it
    // inserted or the one already there (ADR-0084): a museum whose write throws
    // after this line never reaches `reconcileLinks`, and a link born there
    // without its placement would be one no run of this source answers for.
    const link = await pool.query(
      `WITH ins AS (
         INSERT INTO experience_treasures (experience_id, treasure_id, curation_state)
         VALUES ($1, $2, CASE WHEN ${contentArrivesHeldSql('$1', '$3', '$4::int')} THEN 'pending' ELSE 'auto' END)
         ON CONFLICT (experience_id, treasure_id) DO NOTHING
         RETURNING id, treasure_id
       ), this_link AS (
         SELECT id FROM ins
         UNION ALL
         SELECT et.id FROM experience_treasures et
          WHERE et.experience_id = $1 AND et.treasure_id = $2
            AND NOT EXISTS (SELECT 1 FROM ins)
       ), placed AS (
         INSERT INTO experience_treasure_placements (link_id, membership_id)
         SELECT this_link.id, m.id
           FROM this_link
           JOIN ${MEMBERSHIPS} m ON m.experience_id = $1 AND m.source_id = $3
         ON CONFLICT DO NOTHING
       )
       SELECT treasure_id FROM ins`,
      [experienceId, treasureId, run.sourceId, run.syncLogId]
    );
    // `DO NOTHING` returns no row when the link was already there, so this is
    // "the museum gained a work", not "the run mentioned one".
    //
    // Named from the row the statement wrote, not from the artwork in hand: on a
    // work whose name a curator has claimed those are different strings, and the
    // one a reader will see is the stored one. Reporting the source's title for a
    // link to a work the catalogue calls something else names a work nobody can
    // find.
    if (link.rows.length > 0) {
      // A work another kind handed over says so (ADR-0102).
      added.push(addedLink(stored.name, artwork));
    }
  }

  // The museum's other links, once every work is written and not before: a
  // throw above leaves `reconcileLinks` unreached, so nothing is marked on the
  // strength of a list the run did not finish. Restoring is unconditional;
  // marking waits on the floor the collector measured the whole run against
  // (ADR-0044) — floor first, withdrawal second, never the reverse.
  const { returned, withdrawn } = await reconcileLinks(experienceId, {
    sourceId: run.sourceId,
    offered: offeredIds,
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
  const pointAtRun = changed.some(entry => entry.fields.some(field => field.held));
  let proposed = changed;
  // Both under the museum's lock, taken first in a statement of its own
  // (`db/locks.ts`): each chooses the membership rows it writes by their
  // state, and a statement's snapshot predates the lock it waits for — a lock
  // folded into the UPDATE itself waits for a publish in flight and then skips
  // the very membership that publish passed. The rest of this writer stays on
  // the pool, one statement per transaction.
  if (retirePass || pointAtRun) {
    await underMuseumLock(experienceId, async client => {
      if (retirePass) await retirePassAfterNewContent(client, experienceId);
      if (pointAtRun) proposed = await proposeHeldParts(client, experienceId, run, changed);
    });
  }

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
 * One transaction holding the museum's lock for the writes that choose
 * membership rows by their state — the museum first, as every writer of an
 * object's rows takes it (`OBJECT_LOCK`, `db/locks.ts`), in a statement of
 * its own, so what follows sees what a publish that held the lock committed.
 * The repo's pooled-transaction shape: a ROLLBACK that fails marks the client
 * unusable, so it is destroyed rather than returned to the pool mid-transaction.
 */
async function underMuseumLock(
  experienceId: number,
  write: (client: PoolClient) => Promise<void>,
): Promise<void> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    await lockExperience(client, experienceId);
    await write(client);
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
