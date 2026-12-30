/**
 * One card of the review queue, from the row a query answered to the shape the
 * answer declares (`ReviewQueueItem`, `api/responses/reviewQueue.ts`, ADR-0066).
 *
 * Every query of the queue (`reviewQueueController.ts`, `reviewQueueConflicts.ts`,
 * `reviewQueueContents.ts`, `reviewQueueRefusedParts.ts`) passes its rows through
 * here, so what a card carries is decided in one place. A column a query selects
 * reaches the curator only once this names it, and a key a query does not select
 * is written as `undefined`, which JSON drops.
 */

import type {
  ApproximatePoint, ChangedField, ComponentItemProposal, CountedWork, AnsweredPoint, HeldPart, PartOf,
  PendingPoint, PendingWork,
  PinQuestion, ProposedField, QuietField, RefusedPoint, RefusedWork, ReviewQueueItem, SourceViewField,
  HeldPeriod, TimeProposal, VisitQuestion, WithdrawnPoint,
} from '../../api/responses/reviewQueue.js';
import type { ImageCredit } from '../../api/responses/imageCredit.js';
import type { CommonsCredit } from '../../api/responses/placeOutline.js';
import type { SitePoint } from '../../api/responses/sitePoint.js';
import type { CheckValue } from '../../db/schema.generated.js';
import type { QueueItemKind } from './reviewQueueVocabulary.js';
import { sameQuestion, type AdmissionWhy } from '@tyr/shared/admission';
import type { CurationReasonCode } from '@tyr/shared/curationLog';
import type { TextSource } from '@tyr/shared/textCredits';
import type { ListingEndOffer } from '../../services/sync/heritageStatements.js';
import type { HeritageFacts } from '../../api/responses/reviewQueue.js';
import type { HandPlacement } from '../../api/responses/handPlacement.js';
import type { SeriesQuestion } from '../../api/responses/seriesQuestion.js';
import type { BorderAsk } from '../../api/responses/borderAsk.js';
import type { SuccessorProposal } from '../../api/responses/replacement.js';
import type { MergeGroup, MergeGroupPlace } from '../../api/responses/mergeGroup.js';

/**
 * A near-places group as its statement reads it (`queryMergeProposals`): each
 * place's regions and the group's common region twice, as the card's own are
 * (#2830, #3263), in the views a reader may see and in every view.
 */
export type MergeGroupRow = Omit<MergeGroup, 'places'> & {
  places: Array<MergeGroupPlace & { everyRegionNames: string[] }>;
  everyCommonRegion: string | null;
};

/**
 * A queue row as the driver hands it over, after `withDangerFields`: the
 * columns the queries select, each optional because each query selects its
 * own. Timestamps are `Date`s. The JSON a query builds arrives parsed, in the
 * shape its `jsonb_build_object` gives it, which the answer's parse holds.
 */
export interface QueueRow {
  id: number;
  external_id: string;
  name: string;
  kind_id: number;
  kind_name: string;
  /** The membership's type within its kind (#2217); null where it has none. */
  kind_type?: string | null;
  missing_since: Date | null;
  source_membership: CheckValue<'experiences', 'source_membership'>;
  /** Gone: standing periods, none open (`experiences.gone`). */
  gone: boolean;
  kind: QueueItemKind;
  /** Selected by the four membership cards (#1264). */
  membership_id?: number | null;
  seen_in?: string[];
  list_kept_outside?: boolean;
  /** On a missing card whose former ends a World Heritage listing: the day Wikidata states it ended, or null (#2648). */
  listing_end_offer?: { wikidata: (ListingEndOffer & { label: string | null }) | null };
  /** On a World Heritage arrival: what the List says of the site, as the run wrote it (#2648). */
  heritage?: HeritageFacts | null;
  proposed: StoredProposal[] | null;
  image_url?: string | null;
  image_credit?: ImageCredit | null;
  latitude?: number | null;
  longitude?: number | null;
  /** Where the pin comes from when the place holds no coordinate of its own: its outline or its line (ADR-0235). */
  pin_from?: 'outline' | 'line' | null;
  pin_commons?: CommonsCredit | null;
  website_url?: string | null;
  /** UNESCO's page about a World Heritage site (#1538), apart from the site's own. */
  unesco_url?: string | null;
  wikipedia_url?: string | null;
  /** The title of its English article (`experiences.article_name`, `27-article-names.sql`). */
  article_name?: string | null;
  /** The object's subtitle where it has one, else its description (#1780). */
  object_description?: string | null;
  /** Whose text that line is, where it is the description (ADR-0149). */
  object_description_source?: TextSource | null;
  object_description_adapted?: boolean;
  /** That line is Wikidata's description of the item, not a curator's line (#2187). */
  object_description_wikidata?: boolean;
  /** The regions the object counts in, in the world views a reader may see (#2830). */
  region_names?: string[] | null;
  /** The broadest of those regions: a world view's roots and their children (#2195). */
  top_region_names?: string[] | null;
  /** The same two in every world view, hidden ones included: what an admin is shown (#2830). */
  every_region_names?: string[] | null;
  every_top_region_names?: string[] | null;
  /** The serial site the object is a component of (#2158). */
  part_of?: PartOf | null;
  admission_whys?: Array<{ kindId: number; why: AdmissionWhy }> | null;
  in_danger?: boolean;
  danger_since?: number | null;
  admission_why?: AdmissionWhy | null;
  answer_reason_code?: CurationReasonCode | null;
  answered_at?: Date | null;
  answer_note?: string | null;
  /** What the system recorded about how the kept-out answer came about (#2195). */
  answer_system_note?: string | null;
  run_completed_at?: Date | null;
  first_asked_run_id?: number | null;
  first_asked_at?: Date | null;
  proposed_parts?: StoredPart[] | null;
  counted_works?: CountedWork[] | null;
  counted_works_total?: number | null;
  sync_log_id?: number | null;
  pending_locations?: number;
  pending_treasures?: number;
  pending_treasures_on_show?: number;
  pending_points?: PendingPoint[];
  pending_works?: PendingWork[];
  curation_state?: string;
  offered_locations?: number;
  /** How many parts the object is the whole of (#2183). */
  parts_total?: number;
  withdrawn_points?: WithdrawnPoint[] | null;
  answered_points?: AnsweredPoint[] | null;
  answered_points_total?: number;
  refused_points?: RefusedPoint[] | null;
  refused_points_total?: number;
  refused_works?: RefusedWork[] | null;
  refused_works_total?: number;
  takeable?: boolean;
  object_admission?: string | null;
  object_curation_state?: string | null;
  source_views?: SourceViewField[] | null;
  quiet_fields?: QuietField[];
  component_items?: ComponentItemProposal[] | null;
  site_points?: SitePoint[] | null;
  approximate_points?: ApproximatePoint[] | null;
  /** How many finds a `find-sites` card asks about (#2304). */
  find_proposals?: number | null;
  /** What a `successors` card asks about (#3022). */
  successor_proposals?: SuccessorProposal[] | null;
  /** What a `merge-proposals` card asks about: its group of near places and its pairs (#1249, #2829). */
  merge_group?: MergeGroupRow | null;
  /**
   * Postgres's jsonb renders the dates as strings, in the schema's shape;
   * `restated` is worked out here, as a run compares two reasons (`sameQuestion`).
   */
  pin_question?: Omit<PinQuestion, 'restated'> | null;
  /** The question of a `visit-question` card (#1770), dated as `pin_question` is. */
  visit_question?: VisitQuestion | null;
  /** The list of a `held-periods` card (#2649), dated as `pin_question` is. */
  held_period?: HeldPeriod | null;
  /** The placement of a `hand-placements` card (#2652), dated as `pin_question` is. */
  hand_placement?: HandPlacement | null;
  /** The question of a `series-questions` card (#2126), dated as `pin_question` is. */
  series_question?: SeriesQuestion | null;
  /** The ask of a `border-asks` card (#2999): the point, its leaf and the leaves within reach. */
  border_ask?: BorderAsk | null;
  /** The proposal of a `time-proposals` card (#2649), dated as `pin_question` is. */
  time_proposal?: TimeProposal | null;
}

/**
 * One field of a stored changeset, with whatever else the record carries. Runs
 * before 2026-08-31 also stored the writer's own `protectedByClaim`, which
 * `changedFieldOf` leaves behind.
 */
export type StoredProposal = ProposedField & Record<string, unknown>;

/** A held part as its statement builds it, the part's record included whole. */
type StoredPart = Omit<HeldPart, 'fields'> & { fields: StoredProposal[] };

/** A stored field change, key by key, so a key the writer once leaked into the record stays there. */
export function changedFieldOf(f: StoredProposal): ChangedField {
  return {
    field: f.field,
    old: f.old,
    new: f.new,
    significance: f.significance,
    curatedConflict: f.curatedConflict,
    held: f.held,
    ...(f.attributed ? { attributed: f.attributed } : {}),
    ...(f.passedTheGate ? { passedTheGate: f.passedTheGate } : {}),
    ...(f.evidence ? { evidence: f.evidence } : {}),
  };
}

/** A proposed field of the object, with what the queue added to the stored record. */
function proposedFieldOf(f: StoredProposal): ProposedField {
  return {
    ...changedFieldOf(f),
    claim: f.claim,
    decidedBefore: f.decidedBefore,
  };
}

/** A held part, key by key: its `item` is the stored record's, and its fields the changeset's. */
function heldPartOf(part: StoredPart): HeldPart {
  return {
    kind: part.kind,
    item: { name: part.item.name, ref: part.item.ref },
    storedName: part.storedName,
    fields: part.fields.map(changedFieldOf),
    curatedFields: part.curatedFields,
    latitude: part.latitude,
    longitude: part.longitude,
    ordinal: part.ordinal,
    treasureId: part.treasureId,
    artists: part.artists,
    attributedArtists: part.attributedArtists,
    artistsCurated: part.artistsCurated,
    workCuratedFields: part.workCuratedFields,
    venueCount: part.venueCount,
    venues: part.venues,
    made: part.made,
    imageUrl: part.imageUrl,
    imageCredit: part.imageCredit,
    treasureType: part.treasureType,
    wikipediaUrl: part.wikipediaUrl,
  };
}

/** The group as the caller is shown it: the regions of the views a reader may see, or for an admin every view's (#2830). */
function mergeGroupOf(group: MergeGroupRow, admin: boolean): MergeGroup {
  const { places, everyCommonRegion, commonRegion, ...rest } = group;
  return {
    ...rest,
    places: places.map(({ everyRegionNames, regionNames, ...place }) => ({ ...place, regionNames: admin ? everyRegionNames : regionNames })),
    commonRegion: admin ? everyCommonRegion : commonRegion,
  };
}

function iso(value: Date | null | undefined): string | null | undefined {
  return value == null ? value : value.toISOString();
}

/**
 * A queue row as the card the caller is shown. A curator who is not an admin
 * reads the regions of the world views readers may see, and an admin every
 * view's (#2830): a view being prepared for publication is an admin's.
 */
export function queueItemOf(row: QueueRow, { admin = false }: { admin?: boolean } = {}): ReviewQueueItem {
  return {
    id: row.id,
    external_id: row.external_id,
    name: row.name,
    kind_id: row.kind_id,
    kind_name: row.kind_name,
    kind_type: row.kind_type ?? null,
    missing_since: iso(row.missing_since) ?? null,
    source_membership: row.source_membership,
    gone: row.gone,
    kind: row.kind,
    membership_id: row.membership_id,
    image_url: row.image_url,
    image_credit: row.image_credit,
    latitude: row.latitude,
    longitude: row.longitude,
    pin_from: row.pin_from,
    pin_commons: row.pin_commons ?? undefined,
    website_url: row.website_url,
    unesco_url: row.unesco_url,
    wikipedia_url: row.wikipedia_url,
    article_name: row.article_name,
    object_description: row.object_description,
    object_description_source: row.object_description_source,
    object_description_adapted: row.object_description_adapted,
    object_description_wikidata: row.object_description_wikidata,
    region_names: admin ? row.every_region_names : row.region_names,
    top_region_names: admin ? row.every_top_region_names : row.top_region_names,
    part_of: row.part_of,
    admission_whys: row.admission_whys,
    seen_in: row.seen_in,
    list_kept_outside: row.list_kept_outside,
    listing_end_offer: row.listing_end_offer,
    ...(row.heritage ? { heritage: row.heritage } : {}),
    in_danger: row.in_danger,
    danger_since: row.danger_since,
    admission_why: row.admission_why,
    answer_reason_code: row.answer_reason_code,
    answered_at: iso(row.answered_at),
    answer_note: row.answer_note,
    answer_system_note: row.answer_system_note,
    proposed: row.proposed?.map(proposedFieldOf) ?? null,
    run_completed_at: iso(row.run_completed_at),
    first_asked_run_id: row.first_asked_run_id,
    first_asked_at: iso(row.first_asked_at),
    proposed_parts: row.proposed_parts?.map(heldPartOf),
    counted_works: row.counted_works,
    counted_works_total: row.counted_works_total,
    sync_log_id: row.sync_log_id,
    pending_locations: row.pending_locations,
    pending_treasures_on_show: row.pending_treasures_on_show,
    pending_treasures: row.pending_treasures,
    pending_points: row.pending_points,
    pending_works: row.pending_works,
    curation_state: row.curation_state,
    offered_locations: row.offered_locations,
    parts_total: row.parts_total,
    withdrawn_points: row.withdrawn_points,
    answered_points: row.answered_points,
    answered_points_total: row.answered_points_total,
    refused_points: row.refused_points,
    refused_points_total: row.refused_points_total,
    refused_works: row.refused_works,
    refused_works_total: row.refused_works_total,
    takeable: row.takeable,
    object_admission: row.object_admission,
    object_curation_state: row.object_curation_state,
    source_views: row.source_views,
    quiet_fields: row.quiet_fields,
    component_items: row.component_items,
    site_points: row.site_points,
    approximate_points: row.approximate_points,
    find_proposals: row.find_proposals,
    successor_proposals: row.successor_proposals,
    merge_group: row.merge_group && mergeGroupOf(row.merge_group, admin),
    pin_question: row.pin_question && {
      ...row.pin_question,
      // The run says the answered verdict for the same reason again: a question raised by a
      // run started to ask again about the pins (#1370), not a change.
      restated: row.pin_question.askedVerdict === row.pin_question.answeredVerdict
        && sameQuestion(row.pin_question.askedWhy, row.pin_question.answeredWhy),
    },
    visit_question: row.visit_question,
    held_period: row.held_period,
    time_proposal: row.time_proposal,
    hand_placement: row.hand_placement,
    series_question: row.series_question,
    border_ask: row.border_ask,
  };
}
