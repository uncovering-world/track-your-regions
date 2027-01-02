/**
 * Sync change-set computation.
 *
 * Pure: no database, no network. Given the row as it stands and the record the
 * source just produced, decide what actually changed — and how much it matters.
 *
 * The normalisation here is the point. A source that reorders JSONB keys, lists
 * two countries the other way round, or jitters a coordinate by three metres
 * has not changed anything, and reporting it as change would bury the handful
 * of edits that are real.
 */

import { isEmptyValue, jsonEquals } from '@tyr/shared/equality';
import { sameTypography } from '@tyr/shared/labels';
import { distanceMeters, LOCATION_MAJOR_METERS, LOCATION_UNCHANGED_METERS, SHORT_MOVE_METERS } from '@tyr/shared/moves';
import { placeFieldUnseen } from '@tyr/shared/placeFields';
import type { FieldEvidence } from './fieldEvidence.js';
import { fileChange, gateVerdict, nothingFiled, withFiled, type FiledChanges } from './gate.js';

/**
 * The outline a row holds, as the diff compares it: a hash of the geometry the
 * writer stores, and its area for the record a person reads. The hash rather
 * than the WKT, because the stored shape is the repaired, multi-polygon form
 * of what the collector sent (`experienceUpsert.ts` measures the incoming one
 * with the writer's own expression), and a text comparison would report a
 * change on every run for a polygon PostGIS merely rewrote.
 */
export interface BoundarySnapshot {
  hash: string;
  areaKm2: number | null;
}

export interface ExperienceSnapshot {
  name: string;
  nameLocal: Record<string, string> | null;
  subtitle: string | null;
  description: string | null;
  /** The type within the kind; `null` for a museum (ADR-0045, #814). */
  type: string | null;
  tags: string[] | null;
  /** Both null on an incoming record that reports no coordinate, which moves nothing (#3068). */
  lon: number | null;
  lat: number | null;
  /**
   * On an incoming record: `lon`/`lat` is derived from the place's points, a
   * serial site's components, not a coordinate of its own (ADR-0095), so a move is written past the gate. A dispersed whole
   * holds none to move (`noCoordinate`). Absent on a stored row.
   */
  locationIsAnchor?: boolean;
  /**
   * On a stored row: the place holds no coordinate, a dispersed whole
   * (ADR-0210), so the run's coordinate is no change of it.
   */
  noCoordinate?: boolean;
  /**
   * On an incoming record: the move from the stored coordinate is a short move
   * (`shortMovePassesSql`, ADR-0140), which the upsert asks the database under
   * the lock: shorter than `SHORT_MOVE_METERS`, in the same GADM leaf division,
   * and no nearer another place. Absent, a move is held as before.
   */
  shortMovePasses?: boolean;
  /**
   * On an incoming record: the place's own outline decided the coordinate, on
   * the OpenStreetMap area it was read from (`stands` of `place_stands_at()`,
   * `asShown`, `acceptedRunWrite.ts`). Of a serial site's part, an area naming
   * it by its component's reference or its site's number and its item too, or
   * by one id within 500 m; of any other place, one that carries its name
   * (ADR-0352). It passes the gate as `named-object`: the object is the place,
   * and a curator asked about a move onto it could only confirm it. A source's
   * own point on an outline of the place's name, or near one, is not this: it
   * meets the gate as any move does.
   */
  onNamedObject?: boolean;
  /**
   * On an incoming record: the closed vocabulary of the kind the run fills
   * (`publicArt/kindRules.ts`), where it declares one. A type that is a word of it is written past
   * the gate (`type-outside-vocabulary`, `type-within-vocabulary`). Absent on a stored row, and
   * from a source whose kind declares none.
   */
  typeVocabulary?: TypeVocabulary;
  imageUrl: string | null;
  metadata: Record<string, unknown> | null;
  /**
   * The extent, where the source has one (the Archaeology site door; ADR-0059
   * decision 2). Optional because most writers and every older snapshot have
   * none, and absent reads as none.
   */
  boundary?: BoundarySnapshot | null;
  /**
   * On a stored row: the value a curator said no to for a field of the place's
   * own, by field (`experience_held_decisions`). Absent where none was refused.
   */
  refused?: RefusedValues | null;
}

/** The words a kind files its places under. `null` stands among them where no type is an answer of the kind's rule too (ADR-0318). */
export type TypeVocabulary = readonly (string | null)[];

/** What a curator refused of a place's own fields: the value, by the field as the diff names it. */
export type RefusedValues = Readonly<Record<string, unknown>>;

export type FieldSignificance = 'major' | 'minor';

/**
 * Why a rewrite a gated source proposes on a row readers see passes the gate
 * unasked (#1353): it replaces no fact a reader holds (ADR-0099, ADR-0133, ADR-0135).
 * A part's name
 * with a qualifier added and nothing removed (*Church of All Saints* → *…,
 * Blizne*); a picture credit re-read for the same file under the same licence,
 * or arriving for it where the place holds none (ADR-0151);
 * a World Heritage Site's area the source re-took within
 * `REMEASURED_SHARE` (821.7474 ha → 821.748, `heritageWrites.ts`); the Wikidata item a
 * place held none of, written by a run that knows the place by it (`own-item`,
 * ADR-0129); a subtitle where the place held none (`first-subtitle`,
 * ADR-0133), a line where there was none; and a type where the membership
 * holds none, or one its kind's vocabulary has no word for, replaced by one it
 * has (`type-outside-vocabulary`, ADR-0135): a value its kind has no word for
 * answers no filter of the kind, so it is no reader's fact to keep; and a type
 * moved to another word of that vocabulary (`type-within-vocabulary`,
 * ADR-0193): the place is the same either way, and only the filter it answers
 * to changes. Those are the classes a visitor sees. A field no reader is shown
 * (`unseen`, ADR-0139: its mark in `@tyr/shared/placeFields`), and a text
 * rewritten only in its typesetting (`typography`, ADR-0139: `sameTypography`)
 * pass too, and so does a coordinate moved a short way (`short-move`, ADR-0140),
 * and a coordinate the place's own outline decided (`named-object`, ADR-0242
 * decision 3, ADR-0352).
 * A view of the place's periods that only fills in what the place holds
 * passes as well (`first-date`, ADR-0217 decision 3), decided by
 * `lifetimeWrites.ts`; so does a range that only adds a last date to a work's
 * one date (`first-date` too, ADR-0306, `madePass`), and a list of makers where
 * the place shows none (`first-makers`), decided by `makerWrites.ts`. A name where the place
 * holds its own Wikidata item as its name (`first-name`, #3164) fills a name a
 * reader never had: an id is never a name. A Wikipedia article where the place
 * shows none (`first-article`, #1964) gives a reader a page to open and takes
 * none away. A building's creator whose part the source does not state
 * (`unstated-maker`, #3376) goes, or takes the role of their trade: decided by
 * `makerWrites.ts`.
 * Two are a *Commemorates* line's once it is checked against the place's
 * article (ADR-0295 decision 8): `first-commemorates`, a line where the place
 * shows none, and `commemorates-checked`, a line the check took a subject off,
 * unless a curator wrote or confirmed it; `subjectWrites.ts` decides both.
 * The same makers with a mark that one is held by attribution, or without it
 * again (`maker-attribution`, ADR-0320), replace no name a reader holds.
 * The start of a standing that moves because the place's article says the
 * place was finished in another year, or no longer says so (`article-date`,
 * #3477, ADR-0362), passes by our own rule, decided by `lifetimeWrites.ts`.
 * Every other rewrite is held as before (ADR-0099).
 */
export const GATE_PASSES = [
  'qualifier', 'same-file-credit', 'remeasured', 'own-item', 'first-subtitle', 'type-outside-vocabulary',
  'type-within-vocabulary', 'unseen', 'typography', 'short-move', 'first-date', 'first-makers', 'named-object',
  'first-name', 'first-article', 'unstated-maker', 'first-commemorates', 'commemorates-checked',
  'maker-attribution', 'article-date',
] as const;
export type GatePass = (typeof GATE_PASSES)[number];

/** How far a number may move and still be the same measurement re-taken. */
export const REMEASURED_SHARE = 0.1;


/** A Wikidata item id, as a run writes one: `Q` and a number. */
const WIKIDATA_ITEM = /^Q[1-9]\d*$/;

/**
 * Whether a rewrite of a field passes the gate as `unseen` (ADR-0139): no
 * reader is shown the field. The Wikidata item is the one unseen field that
 * does not pass: a different item means the row may now describe another
 * object, which a curator reads (ADR-0129 decision 2).
 */
export function passesAsUnseen(field: string): boolean {
  return field !== `${METADATA_CLAIM_PREFIX}wikidataQid` && placeFieldUnseen(field);
}

interface StoredCreditTerms { author?: unknown; license?: unknown; detailsUrl?: unknown }

/** Whether a credit names nobody and no licence, only the file's page where both are stated (ADR-0303). */
function onlyFilePage(credit: StoredCreditTerms | null): boolean {
  return !!credit && typeof credit === 'object' && !credit.author && !credit.license && !!credit.detailsUrl;
}

/** Whether a credit of the picture the place keeps may replace what is written of it. */
function creditPassesTheGate(old: unknown, next: unknown): boolean {
  const [a, b] = [old as StoredCreditTerms | null, next as StoredCreditTerms | null];
  if (!b || typeof b !== 'object') return false;
  // The file's credit, or its page where the author is not read yet
  // (`creditOnFilePage`), where the place holds none (#1966): the picture
  // stays, and a reader only gains a line under it.
  if (isEmptyValue(old) && onlyFilePage(b)) return true;
  if (typeof b.license !== 'string' || b.license === '') return false;
  // The credit read for a file so far credited by its page is its first.
  // Otherwise a licence on both sides, and the same one: a credit that names
  // none cannot be read as the same terms.
  if (isEmptyValue(old) || onlyFilePage(a)) return true;
  return !!a && typeof a === 'object' && a.license === b.license;
}

/**
 * Whether a metadata key's rewrite passes the gate, and as which class, or
 * null. `sameImage` is whether the place keeps its picture: a credit passes
 * only beside the same file, and only one that names a licence or, as the
 * file's first, its page. A
 * value that disappears, or one that appears other than as the file's first
 * credit, the place's first Wikidata item or its first article, is no re-reading.
 */
export function metadataPassesTheGate(key: string, old: unknown, next: unknown, sameImage: boolean): GatePass | null {
  if (key === 'imageCredit') {
    return sameImage && creditPassesTheGate(old, next) ? 'same-file-credit' : null;
  }
  // Every Wikidata kind writes as the item the id its membership knows the place
  // by, so an item arriving where the place holds none is that id written down:
  // a World Heritage site the UNESCO run made, which writes no item (#1794). An
  // item replaced by another is a different object, and stays a question.
  if (key === 'wikidataQid' && isEmptyValue(old) && typeof next === 'string' && WIKIDATA_ITEM.test(next)) {
    return 'own-item';
  }
  // The article its item links, English or not, where the place shows none
  // (#1964). An article replaced or removed stays a question.
  if (key === 'wikipediaUrl' && isEmptyValue(old) && typeof next === 'string' && !isEmptyValue(next)) {
    return 'first-article';
  }
  return metadataKeyPassesUnseen(key, next) ? 'unseen' : null;
}

/** Whether a rewrite of a metadata key no reader is shown passes the gate. */
function metadataKeyPassesUnseen(key: string, next: unknown): boolean {
  // A key the incoming record lacks says nothing of the fact, so its removal
  // stays a question. A key sent as null is written.
  return next !== undefined && passesAsUnseen(`${METADATA_CLAIM_PREFIX}${key}`);
}

export interface FieldChange {
  field: string;
  old: unknown;
  new: unknown;
  significance: FieldSignificance;
  /** A curator had claimed this field, so the stored value won on purpose. */
  curatedConflict: boolean;
  /**
   * The source's gate kept this write out of a row a reader can already see,
   * so the stored value won *provisionally* and a verdict is waiting (#519).
   *
   * The other half of "why was this not written", and never true beside
   * `curatedConflict`: the two are answered by different endpoints — a claim
   * through `accept-source`, a hold through `POST /:id/publish` — so a field
   * carrying both would raise two contradictory cards over one value.
   *
   * Positive rather than inferred: "refused and not claimed" is not "held",
   * because the gate is not the only other reason a write can be refused.
   */
  held: boolean;
  /**
   * On a row the gate holds, a rewrite it let through unasked, and why
   * (`GatePass`, #1353): written, so filed with the written fields, and saying
   * why no one was asked.
   */
  passedTheGate?: GatePass;
  /** What the run read the proposed value from (`fieldEvidence.ts`), where it knows. */
  evidence?: FieldEvidence;
  /**
   * On a work's `artists` alone: the names of `old` and of `new` held by
   * attribution (ADR-0320). Beside the names rather than among them, so that
   * `new` stays the list an answer is matched by. Absent, nobody is in doubt.
   */
  attributed?: AttributedNames;
}

/** Which of a change's makers are held by attribution, of the list stored and of the one read. */
export interface AttributedNames { old: string[]; new: string[] }

export interface ChangeSetResult {
  changeType: 'created' | 'updated' | 'unchanged';
  changedFields: FieldChange[];
  significance: FieldSignificance | null;
  curatedConflicts: FieldChange[];
  /** Fields the gate refused. Proposed, recorded, and waiting on a curator. */
  heldFields: FieldChange[];
  /**
   * How many lists of the place's periods the gate held back (`lifetimeWrites.ts`,
   * #2865): the place is held as for a held field, and each list is asked on
   * the held-period card from its record, not from this change set.
   */
  periodsAsked?: number;
}

/**
 * Metadata keys a run computes about its own pass, not facts about the object.
 *
 * The rule they name, stated by the maintainer on #570: **a person is asked
 * only about what a reader can eventually see; what the import works out on
 * the way there is not a question.** `sitelinksCount` is how many Wikipedia
 * editions have an article about the item, which is what the import ranks by:
 * it moves whenever anybody anywhere adds a language link, so under a gated
 * source every move became a held proposal — the Louvre's card read a sum of
 * its works' editions `2363 → 2365`, and the next run raised the same card
 * again, for essentially every museum, for ever (#571).
 *
 * Held out of the diff on **both sides**: a run that moved nothing else is
 * `unchanged` and raises no card, and a run that also changed something real
 * shows a card carrying only the something real. Both sides, because a key held
 * out on one only would still differ from the other and would still raise an
 * entry of its own. On a card filed before ADR-0039, where these keys could ride
 * in a shared payload, both sides mattered for a second reason:
 * `publishHeldFields.ts` reads that payload's `old` as the list of keys the
 * entry speaks for, so a counter named there was wiped back to the value the
 * proposal was computed against the moment somebody published the field beside
 * it.
 *
 * `experienceUpsert.ts` writes these keys past the gate for the same reason
 * the membership's `last_seen_at` goes past it, and the two halves have to
 * agree: ignored in the diff but refused by the write would leave the counter
 * frozen at whatever it read when the gate went up. One level down the same
 * rule is already SQL: the treasures upsert writes `sitelinks_count`
 * unconditionally, "a measurement, not a judgement".
 *
 * What a kind's rule read of the place — its classes, the categories it read,
 * a museum's nature, the counts of a venue's works, the item it admitted the
 * place for — is the same shape and is no key of the record at all: it is
 * kept with the membership (`ruleReads.ts`, #2650) and never enters metadata
 * or this diff, and so is why the rule admitted it, its code and figures
 * (`admission_code`, #2650).
 */
export const SYNC_OWNED_METADATA_KEYS = [
  'sitelinksCount',
  // What OpenStreetMap said about a site, and when (ADR-0059 decision 2). The
  // run's own reading, re-derived every pass and stamped with the date it was
  // read: a curator cannot be right about which object carried the tag, and a
  // card asking them to approve a re-tag on somebody else's wiki would be
  // asking about the rule rather than about the place.
  'osm',
  // The object a famous person's marker was read from, and the day the map was
  // current to (ADR-0277): stamped every pass, as `osm` is.
  'markerObject',
  // Which of the row's fields came from UNESCO's dataset, and when it was read
  // (ADR-0149). The run's own record of what it took, stamped every pass, so a
  // new date is no change to the place.
  'unesco',
] as const;

/** Whether a metadata key belongs to the run rather than to the object. */
function isSyncOwned(key: string): boolean {
  return (SYNC_OWNED_METADATA_KEYS as readonly string[]).includes(key);
}

/**
 * The `curated_fields` prefix for a per-key metadata claim (`metadata.website`,
 * never `metadata` itself). Which keys such a claim reaches is
 * `claimedMetadataKeys`, below; the constant is shared with the writers that
 * build a claim's name (`editExperience`) or recognise a metadata entry
 * (`publishHeldFields.ts`), so no second spelling of the prefix can drift (#488).
 */
export const METADATA_CLAIM_PREFIX = 'metadata.';

/**
 * The prefix a language of the local-names map is reported under (`nameLocal.ko`).
 *
 * `name_local` is one jsonb column, and each language that differs is its own
 * entry: one entry carrying the whole map asks six facts with one pair of
 * buttons when a run proposes six local names for Getbol — the shape ADR-0039
 * refuses for `metadata`, one column over (#728). Publishing merges the
 * entries back onto the stored map exactly as it does for metadata keys.
 *
 * Shared with `publishHeldFields.ts`, which has to recognise the family to know
 * it cannot be written by assignment, for the same reason
 * `METADATA_CLAIM_PREFIX` is shared: two spellings of one prefix can drift.
 */
export const NAME_LOCAL_CLAIM_PREFIX = 'nameLocal.';

/** Snapshot fields that are `major` when they differ. `location` is synthetic. */
const MAJOR_FIELDS = new Set(['name', 'location']);

/**
 * The `curated_fields` entry that protects a given change. Column names, because
 * that is what `experiences.curated_fields` holds.
 *
 * No metadata key is here, and no `metadata` either: a claim on metadata is
 * always per key and named for it — `metadata.website`, `metadata.wikipediaUrl` —
 * so `claimKeyFor`'s fallback answers every metadata entry with its own name,
 * and a CHECK on `experiences.curated_fields` refuses the bare column name
 * (ADR-0077 decision 3). A claim is then in the grain the run records, so every
 * key a claim protects is a key a curator can be asked about.
 */
export const CURATED_KEY_BY_FIELD: Record<string, string> = {
  name: 'name',
  nameLocal: 'name_local',
  subtitle: 'subtitle',
  description: 'description',
  type: 'type',
  tags: 'tags',
  location: 'location',
  imageUrl: 'image_url',
};

/**
 * Families of per-part entries that one **whole-column** claim protects, and the
 * column each shares. Keyed by the name before the dot, so `nameLocal.ko` and
 * `nameLocal.en` both resolve to the column the upsert actually guards.
 *
 * `metadata` is deliberately not here, and the asymmetry is the point.
 * `editExperience` claims metadata **per key** — `metadata.website` is a claim
 * name in its own right and no column at all (#488) — so a family rule sending
 * every `metadata.*` to `metadata` would answer a whole-column question of a
 * per-key claim. Nothing claims one language of `name_local`: the upsert's guard
 * is `claimedSql(..., 'name_local')` and keeps or replaces the map whole
 * (`experienceUpsert.ts`), and no editor writes the column at all, so the claim on a
 * language is the claim on all of them.
 *
 * Read in two runtimes. `claimKeyFor` below is one; the queue's conflict SQL is
 * the other, and takes this object as a parameter rather than spelling the rule
 * out again — see `queryConflicts` in `reviewQueueConflicts.ts`.
 */
export const CLAIM_KEY_BY_FAMILY: Record<string, string> = {
  nameLocal: 'name_local',
};

/**
 * The `curated_fields` entry that protects a given field.
 *
 * Three answers in order. The map above answers it for every field that has a
 * column. The families answer it for the per-part entries of a column claimed
 * whole, which is what makes a `name_local` claim reach `nameLocal.ko` (#728) —
 * without it the diff would call the source's local name applied while the
 * upsert kept the curator's, and publishing would write over the claimed column.
 * The fallback answers it for a name that is its own claim: `editExperience`
 * claims `metadata.website` per key, and no column matches that name (#488).
 *
 * One function rather than the same lookup written out at each site, because
 * every caller — the diff below, the queue's conflict lookup, the publish
 * writer — has to reach the same key or one of them protects nothing.
 */
export function claimKeyFor(field: string): string {
  // The family is looked up off the name before the first dot whether or not
  // there is one, which is what `split_part(field, '.', 1)` answers in the SQL
  // mirror. Guarding on the dot here would make the two disagree about a bare
  // field name that is also a family key -- unreachable, since every such name
  // is in the map above and answered before this line, but the two have to be
  // the same function and not two functions that happen to agree.
  return CURATED_KEY_BY_FIELD[field]
    ?? CLAIM_KEY_BY_FAMILY[field.split('.')[0]]
    ?? field;
}

/**
 * The metadata keys a curator's per-key claims hold on a row, as bare key
 * names: the keys the run puts back over the source's object, and the keys the
 * diff files as the curator's rather than as applied (ADR-0077 decision 2).
 *
 * One declaration for every runtime that asks it. The upsert binds this list
 * rather than parsing `curated_fields` in SQL, `metadataChanges` reads it to
 * decide what a claim protects, and publishing a held proposal reads it to put
 * the claimed keys back — so none of them can exclude a key the others honour.
 *
 * Two rules on top of the prefix, both facts about the stored row:
 * - **A key the run computes about its own pass is never held**
 *   (`SYNC_OWNED_METADATA_KEYS`): nobody can be right about a measurement, and
 *   a claimed counter put back over the source's value would be a number no
 *   run could ever correct.
 * - **A key the row no longer carries is not held either.** Presence, not
 *   truth — `Object.hasOwn`, as `'{"a":null}'::jsonb ? 'a'` is in SQL — so a
 *   curator who deliberately cleared a value and still claims it stays
 *   protected, while an orphaned claim falls through and the source's value
 *   lands. Putting back a key the row lacks would overlay a null over what the
 *   source just sent.
 */
export function claimedMetadataKeys(
  curatedFields: readonly string[],
  stored: Record<string, unknown> | null,
): string[] {
  if (stored === null) return [];
  return curatedFields
    .filter(claim => claim.startsWith(METADATA_CLAIM_PREFIX))
    .map(claim => claim.slice(METADATA_CLAIM_PREFIX.length))
    .filter(key => !isSyncOwned(key) && Object.hasOwn(stored, key));
}

interface RawDiff {
  field: string;
  old: unknown;
  new: unknown;
  significance: FieldSignificance;
  /**
   * Whether a claim protects this change, where the name alone cannot say.
   *
   * Every field but a metadata key answers this from `curated_fields` and
   * `claimKeyFor`. A metadata key cannot: a per-key claim holds only the keys
   * `claimedMetadataKeys` answers for the stored row, so an orphaned claim
   * falls through and the source's value lands, and filing it as a conflict
   * would offer a curator "accept" on a value already applied. That is a fact
   * about the stored row, so the answer comes from `metadataChanges`, which
   * has it, rather than from a name lookup that does not.
   *
   * It answers **protection**; the name answers **addressability**, and the two
   * agree because a metadata claim is always per key (ADR-0077 decision 3).
   * Every reader of a conflict or a held entry — the queue, `accept-source`,
   * `decline-source` and publishing's skip list — resolves its claim through
   * `claimKeyFor`, which sends `metadata.<key>` to itself: the very claim that
   * protected it. A claim on the whole column, which would protect every key
   * while matching none of their names, is refused by the schema.
   */
  protectedByClaim?: boolean;
  /**
   * The upsert writes this field whether or not the gate holds the row, so a
   * held row reports its change as written — which it was — rather than as
   * waiting on a verdict. The diff reads two such fields: the extent, since an
   * outline is what somebody surveyed, not a claim about the place
   * (`experienceUpsert.ts`, the `boundary` arm), and the anchor of a place of
   * several points, which is the run's and no coordinate of the place's own
   * (ADR-0095, `locationDiff`). `tags` is written past the gate too and
   * compared nowhere.
   */
  pastTheGate?: boolean;
  /** A rewrite of this class passes the gate on a held row (`metadataPassesTheGate`, #1353). */
  passedTheGate?: GatePass;
}

function textEquals(a: unknown, b: unknown): boolean {
  if (isEmptyValue(a) && isEmptyValue(b)) return true;
  return a === b;
}

function fieldSignificance(field: string): FieldSignificance {
  return MAJOR_FIELDS.has(field) ? 'major' : 'minor';
}

/**
 * One side's value for a metadata key, absent where the side does not own it.
 *
 * `source[key]` is not that question. A key named `__proto__` reaches the
 * accessor on `Object.prototype`, so a side that does not carry it answers with
 * a prototype object rather than with nothing: the diff then reports
 * `old: Object.prototype` — `{}` once it is stored — for a key the row never
 * had, and the comparison that decides whether to report it at all is made
 * against the same wrong value. The keys come from the source, so this is the
 * read-side half of the rule `publishHeldFields.ts` keeps on the write side.
 */
function ownValue(source: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(source, key) ? source[key] : undefined;
}

/**
 * Metadata is diffed **one key at a time**: every key that differs is reported
 * under its own name, `metadata.<key>` (ADR-0039). What the three loops below
 * still decide is significance and protection, not shape — a key a product
 * decision hangs on (a site entering the danger list) counts as major, a key a
 * curator claimed individually is checked against that claim, and the rest are
 * minor.
 *
 * No catch-all entry: an answer is addressed to an entry, so an entry that
 * carried several unclaimed keys would fold those facts into one answer, on a
 * split decided here and invisible to the person being asked.
 *
 * One group is reported nowhere: the keys the run computes about its own
 * pass. They are not a question, so they raise no card — see
 * `SYNC_OWNED_METADATA_KEYS`.
 */

function metadataChanges(
  before: Record<string, unknown> | null,
  incoming: Record<string, unknown> | null,
  curatedFields: string[],
  sameImage: boolean,
): RawDiff[] {
  const changes: RawDiff[] = [];
  const left = before ?? {};
  const right = incoming ?? {};
  // What the claims hold is the list the upsert binds for the same row
  // (`claimedMetadataKeys`), so a key is reported as the curator's exactly
  // where the write kept the curator's value — never by a name lookup, which
  // would ask a whole-column question of a per-key name (#488).
  const claimed = claimedMetadataKeys(curatedFields, before);

  // A claimed key, reported here rather than by the generic loop below.
  for (const key of claimed) {
    if (!jsonEquals(ownValue(left, key), ownValue(right, key))) {
      changes.push({
        field: `${METADATA_CLAIM_PREFIX}${key}`,
        old: ownValue(left, key),
        new: ownValue(right, key),
        significance: 'minor',
        protectedByClaim: true,
      });
    }
  }

  const ignoredKeys = [...SYNC_OWNED_METADATA_KEYS, ...claimed];
  // Everything else, one entry per key, for the same reason the two groups above
  // get one: **a curator answers a fact, and a key is a fact.** A single
  // `metadata` entry folds them into one answer — a run proposing inscription
  // criteria and a picture credit together makes taking the criteria mean
  // taking the credit with them — on a split decided here, invisible to the
  // person being asked. Every key has its own answer.
  //
  // The stripping the catch-all needed goes with it. Its payload had to be
  // trimmed of the keys reported above, or a curator would read a claimed value
  // inside a row marked applied beside the row saying it was refused (#488); with
  // one key per entry there is no shared payload to disagree with itself.
  // A per-key claim the stored row can no longer honour protects nothing, which
  // is not knowable from a field name, so this decides it — see
  // `RawDiff.protectedByClaim`. The claimed keys the row still carries were
  // reported above, so nothing that remains is protected.
  const reported = new Set(ignoredKeys);
  for (const key of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
    if (reported.has(key)) continue;
    if (jsonEquals(ownValue(left, key), ownValue(right, key))) continue;
    const passed = metadataPassesTheGate(key, ownValue(left, key), ownValue(right, key), sameImage);
    changes.push({
      field: `${METADATA_CLAIM_PREFIX}${key}`,
      old: ownValue(left, key),
      new: ownValue(right, key),
      significance: 'minor',
      protectedByClaim: false,
      ...(passed ? { passedTheGate: passed } : {}),
    });
  }

  return changes;
}

/**
 * A difference whose value a curator refused passes the gate as nothing. A pass
 * is for a value nobody has to be asked about, and somebody was asked about
 * this one and said no: it stays held, and the answer keeps the card away
 * (`heldFieldAnsweredSql`). Another value is a new question, and may pass.
 */
function withoutRefusedPass(diff: RawDiff, refused: RefusedValues | null | undefined): RawDiff {
  if (!diff.passedTheGate || !refused || !Object.hasOwn(refused, diff.field)) return diff;
  // A value that is gone is stored as a jsonb null (`answeredValueSql`).
  if (!jsonEquals(refused[diff.field], diff.new ?? null)) return diff;
  return { ...diff, passedTheGate: undefined };
}

/**
 * Whether a credit may pass the gate as the same file's: the place keeps its
 * picture, and no curator owns it — a claimed picture's credit is the claim's,
 * as the upsert's last metadata arm puts it back.
 */
function creditMayPass(sameImage: boolean, curatedFields: string[]): boolean {
  return sameImage && !curatedFields.includes('image_url');
}

/**
 * The place's coordinate as a diff, or none within `LOCATION_UNCHANGED_METERS`,
 * and none for a dispersed whole, which holds no coordinate (ADR-0210). A
 * coordinate derived from a place's points (a serial site's anchor, ADR-0095)
 * moving says nothing a reader sees, so it is minor and written past the
 * gate, recorded rather than asked. A short move (`shortMovePasses`,
 * ADR-0140) passes the gate as `short-move`; the distance is checked here too,
 * so the write, which follows this diff (`keptByTheGate`), and the record agree.
 * A coordinate the place's own outline decided passes as `named-object`.
 */
function locationDiff(before: ExperienceSnapshot, incoming: ExperienceSnapshot): RawDiff | null {
  // A source that reports no coordinate says nothing of where the place stands (#3068).
  if (before.noCoordinate || before.lon === null || before.lat === null
    || incoming.lon === null || incoming.lat === null) return null;
  const moved = distanceMeters(before.lon, before.lat, incoming.lon, incoming.lat);
  if (moved < LOCATION_UNCHANGED_METERS) return null;
  return {
    field: 'location',
    old: { lon: before.lon, lat: before.lat },
    new: { lon: incoming.lon, lat: incoming.lat },
    significance: !incoming.locationIsAnchor && moved > LOCATION_MAJOR_METERS ? 'major' : 'minor',
    ...(incoming.locationIsAnchor ? { pastTheGate: true } : {}),
    ...(!incoming.locationIsAnchor && incoming.shortMovePasses && moved < SHORT_MOVE_METERS
      ? { passedTheGate: 'short-move' as const } : {}),
    ...(!incoming.locationIsAnchor && incoming.onNamedObject ? { passedTheGate: 'named-object' as const } : {}),
  };
}

/**
 * The local names are diffed **one language at a time**: every language that
 * differs is reported under its own name, `nameLocal.<lang>` (#728).
 *
 * The same rule ADR-0039 applied to `metadata`, and for the same reason — an
 * answer is addressed to an entry, so a map reported whole is six facts under
 * one pair of buttons. Run 68 proposes six local names for Getbol, Korean Tidal
 * Flats (Phase II); a curator who wants the corrected Korean name had to take
 * the English one with it, or refuse both.
 *
 * What each entry says is what the card derives for itself with `changedKeys`
 * (`objectDiff.ts`), on the same equality, in the same alphabetical order. So a
 * run files what a reader is shown, and the answer reaches the row rather than
 * the column.
 * Alphabetical because a jsonb column does not keep the order the keys went in,
 * and the same card has to read the same way twice.
 *
 * `jsonEquals` per language rather than `textEquals`, because that is what the
 * card compares — the same import, `@tyr/shared/equality`, in `objectDiff.ts`
 * — and the two agree on a string, while only this one is right about a value
 * that is not one.
 */
function nameLocalChanges(
  before: Record<string, string> | null,
  incoming: Record<string, string> | null,
): RawDiff[] {
  const left: Record<string, unknown> = before ?? {};
  const right: Record<string, unknown> = incoming ?? {};
  const changes: RawDiff[] = [];
  for (const language of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
    if (jsonEquals(ownValue(left, language), ownValue(right, language))) continue;
    const field = `${NAME_LOCAL_CLAIM_PREFIX}${language}`;
    changes.push({
      field,
      old: ownValue(left, language),
      new: ownValue(right, language),
      significance: 'minor',
      ...(passesAsUnseen(field) ? { passedTheGate: 'unseen' as const } : {}),
    });
  }
  return changes;
}

/**
 * The class a type passes the gate as, where the kind declares a vocabulary
 * and the incoming type is a word of it: `type-outside-vocabulary` where the
 * stored type is none or no word of it (ADR-0135), `type-within-vocabulary`
 * where it moves from one word to another (ADR-0193). No type passes the same
 * way where the kind's vocabulary holds `null` (ADR-0318). Null otherwise: a
 * kind with no vocabulary, or a type, or none, that is not in it.
 * The run's record of a put-back's type reads the same rule (`recordPutBackTypes`).
 */
export function typePass(stored: string | null, incoming: string | null, vocabulary: TypeVocabulary | undefined): GatePass | null {
  if (!vocabulary?.includes(incoming)) return null;
  return vocabulary.includes(stored) ? 'type-within-vocabulary' : 'type-outside-vocabulary';
}

/**
 * The place's own text fields that differ. A subtitle arriving where the place
 * holds none fills a line a visitor sees empty, so it is written past the gate
 * (ADR-0133): a World Heritage site the UNESCO run made, which writes none, and
 * which a Wikidata kind also admits. The upsert's subtitle arm is the same rule.
 * A subtitle replaced or removed stays a question. A type its kind's vocabulary
 * has no word for, or none, replaced by one it has, is written past the gate
 * the same way (ADR-0135), and so is a type moved inside the vocabulary
 * (ADR-0193), or taken off where the kind counts none among its answers
 * (ADR-0318).
 * A name, subtitle or description rewritten only in its typesetting passes as
 * `typography` (ADR-0139).
 */
function textDifferences(before: ExperienceSnapshot, incoming: ExperienceSnapshot): RawDiff[] {
  const textFields = ['name', 'subtitle', 'description', 'type', 'imageUrl'] as const;
  return textFields
    .filter(field => !textEquals(before[field], incoming[field]))
    .map(field => ({
      field, old: before[field], new: incoming[field], significance: fieldSignificance(field),
      ...textPass(field, before, incoming),
    }));
}

/**
 * Whether the place holds its own Wikidata item as its name: a run that found
 * no label once wrote the id (#3164). A name that only looks like an id is kept:
 * the Warsaw skyscraper is called "Q22", and its item is Q15661493.
 */
function heldItsIdAsName(before: ExperienceSnapshot): boolean {
  const item = before.metadata?.wikidataQid;
  return typeof item === 'string' && WIKIDATA_ITEM.test(item) && before.name === item;
}

/** The class a text field's rewrite passes the gate as, if any. */
function textPass(
  field: 'name' | 'subtitle' | 'description' | 'type' | 'imageUrl', before: ExperienceSnapshot, incoming: ExperienceSnapshot,
): { passedTheGate?: GatePass } {
  if (field === 'subtitle' && isEmptyValue(before.subtitle)) return { passedTheGate: 'first-subtitle' };
  if (field === 'name' && heldItsIdAsName(before)) return { passedTheGate: 'first-name' };
  const passed = field === 'type' ? typePass(before.type, incoming.type, incoming.typeVocabulary) : null;
  if (passed) return { passedTheGate: passed };
  if (field !== 'type' && field !== 'imageUrl' && sameTypography(before[field], incoming[field])) {
    return { passedTheGate: 'typography' };
  }
  return {};
}

function collectDifferences(
  before: ExperienceSnapshot,
  incoming: ExperienceSnapshot,
  curatedFields: string[],
): RawDiff[] {
  const diffs: RawDiff[] = textDifferences(before, incoming);

  diffs.push(...nameLocalChanges(before.nameLocal, incoming.nameLocal));

  // Tags are compared nowhere. The import derives them from facts it also
  // stores by name -- `monument` from the landmark's type -- and no
  // reader-facing read returns them (#570), so a tags row on a card would
  // restate the row beside it to a person who could change nothing a reader
  // sees by answering. The upsert writes them past the
  // gate for the same reason, and keeps a curator's claim on them for a
  // different one: a person's deliberate write is not a measurement. A claimed
  // value the source disagrees with is therefore kept and not reported either
  // -- there is no decision in it, since nobody reads the outcome (#570).

  const location = locationDiff(before, incoming);
  if (location) diffs.push(location);

  // The extent, by the hash of the geometry the writer stores: a re-traced
  // polygon is a change and a re-read of the same one is not. The record
  // carries the area, which is the number a person reads; the hash decides.
  const beforeHash = before.boundary?.hash ?? null;
  const incomingHash = incoming.boundary?.hash ?? null;
  if (beforeHash !== incomingHash) {
    diffs.push({
      field: 'boundary',
      old: before.boundary ? { areaKm2: before.boundary.areaKm2 } : null,
      new: incoming.boundary ? { areaKm2: incoming.boundary.areaKm2 } : null,
      significance: 'minor',
      pastTheGate: true,
    });
  }

  diffs.push(...metadataChanges(
    before.metadata, incoming.metadata, curatedFields, creditMayPass(before.imageUrl === incoming.imageUrl, curatedFields),
  ));

  return diffs.map(diff => withoutRefusedPass(diff, before.refused));
}

/** One difference through the gate (`gateVerdict`), filed under its verdict. */
function fileDiff(filed: FiledChanges, diff: RawDiff, curated: ReadonlySet<string>, held: boolean): void {
  // A claim key is not always a column: 'metadata.website' is claimed under
  // that literal name (#488), which is what `claimKeyFor`'s fallback is for.
  const claimed = diff.protectedByClaim ?? curated.has(claimKeyFor(diff.field));
  // A class passes a held row (ADR-0099). A trusted source's change is written
  // as any other, and retires a curator's pass over the place (ADR-0025).
  const pass = held ? diff.passedTheGate : undefined;
  // A field the upsert writes past the gate is not held by it, whatever the
  // row's gate state: filed as written, because it was (`pastTheGate`).
  const verdict = gateVerdict({ claimed, held: held && !diff.pastTheGate, pass });
  // Named field by field rather than spread: `protectedByClaim` is how
  // `metadataChanges` answers a question a field name cannot, and it is nobody
  // else's. Spread, it was stored with the run's fields on every per-key metadata
  // entry — an internal flag in provenance that is never deleted, and on an API
  // shape `FieldChange` does not declare.
  fileChange(filed, verdict, { field: diff.field, old: diff.old, new: diff.new, significance: diff.significance }, pass);
}

/**
 * Diff a stored row against the record the source just produced.
 *
 * Every difference lands in exactly one of three buckets, and which one says why
 * the run did or did not write it. `changedFields` means *written*.
 * `curatedConflicts` means a curator had claimed the field, so the stored value
 * won on purpose and nothing is waiting. `heldFields` means the source's gate
 * kept the write out of a row a reader can already see, so the stored value won
 * provisionally and a verdict **is** waiting (#519).
 *
 * A row whose only differences were refused is `unchanged` — because nothing
 * about it changed. Both refusals are still reported: the value the source
 * proposed exists nowhere else, and it is what a curator is being asked about.
 *
 * `held` says whether the run's source holds the place's changes, as
 * `experienceUpsert.ts` read it under the place's lock (`was_held`). The upsert
 * asks this before it writes, and its statement keeps what this files as held
 * or claimed (`keptByTheGate`), so the write and the report cannot disagree.
 */
export function computeChangeSet(
  before: ExperienceSnapshot | null,
  incoming: ExperienceSnapshot,
  curatedFields: string[],
  held: boolean,
): ChangeSetResult {
  const nothing = { changedFields: [], significance: null, curatedConflicts: [], heldFields: [] };
  // An insert writes every column, and what the gate does about a new row is
  // stamp it `pending` — so there is no refused write to report here.
  if (before === null) return { changeType: 'created', ...nothing };

  const curated = new Set(curatedFields);
  const filed = nothingFiled();
  for (const diff of collectDifferences(before, incoming, curatedFields)) fileDiff(filed, diff, curated, held);
  return withFiled({ changeType: 'unchanged', ...nothing }, filed);
}

/**
 * What the place keeps of its own under the change set's verdicts: the columns
 * and the metadata keys of every difference the gate held or a claim refused,
 * for the statement that writes the rest (`experienceUpsert.ts`). A claimed
 * column or key (`claims`, a key as `stored` still carries it) is kept whether
 * or not the run's value differs: two values the diff reads as one may still
 * be spelled apart, and a website a curator cleared is no difference from a
 * run that names none, yet dropped with its key the claim would hold nothing.
 * A column of several entries, the local names, is kept where any of them is. On a held
 * place, whose incoming metadata is `heldFrom`, the keys a run computes about
 * its own pass and did not send this time stay too.
 */
export function keptByTheGate(
  { heldFields, curatedConflicts }: Pick<ChangeSetResult, 'heldFields' | 'curatedConflicts'>,
  claims: readonly string[],
  stored: Record<string, unknown> | null,
  heldFrom: Record<string, unknown> | null,
): { columns: string[]; metadataKeys: string[] } {
  const fields = [...heldFields, ...curatedConflicts].map(change => change.field);
  const ofMetadata = (field: string) => field.startsWith(METADATA_CLAIM_PREFIX);
  const unsent = heldFrom === null ? [] : SYNC_OWNED_METADATA_KEYS.filter(key => !Object.hasOwn(heldFrom, key));
  return {
    columns: [...new Set([...claims, ...fields.map(claimKeyFor)].filter(column => !ofMetadata(column)))],
    metadataKeys: [...new Set([
      ...claimedMetadataKeys(claims, stored), ...fields.filter(ofMetadata).map(field => field.slice(METADATA_CLAIM_PREFIX.length)), ...unsent,
    ])],
  };
}

/**
 * The change set of a run that proposes none of its rewrites: what it wrote
 * stands, and what a claim or the gate refused is dropped rather than asked
 * about. A gated run whose own membership refuses the place reports this
 * (#2391), since no reader sees the place through it and the kind that offers
 * the place asks its own question.
 */
export function nothingProposed(changeSet: ChangeSetResult): ChangeSetResult {
  const { changedFields } = changeSet;
  let significance: FieldSignificance | null = null;
  if (changedFields.length > 0) {
    significance = changedFields.some(f => f.significance === 'major') ? 'major' : 'minor';
  }
  return { ...changeSet, significance, curatedConflicts: [], heldFields: [], periodsAsked: undefined };
}
