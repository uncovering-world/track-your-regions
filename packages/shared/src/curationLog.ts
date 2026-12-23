/**
 * What a curator can be recorded as having done to an object — the vocabulary
 * of `experience_curation_log.action`.
 *
 * Declared here in the order the schema's CHECK lists them, and pinned to that
 * CHECK by a type: `backend/src/db/curationLogActions.test.ts` asks TypeScript
 * whether this union and the generated `CheckValue<'experience_curation_log',
 * 'action'>` are the same, so an action added to the schema and not here — or
 * here and not there — fails the typecheck rather than reaching a row. The
 * drawing side types its labels by the same union (`ACTION_LABELS` in
 * `frontend/src/components/shared/curationLog.ts`), so an act with no label,
 * or a label for an act that cannot happen, is a type error too. Until #789
 * that agreement was held by a test reading both files as text.
 */
export const CURATION_LOG_ACTIONS = [
  'created',
  'rejected',
  'unrejected',
  'edited',
  'added_to_region',
  'removed_from_region',
  'marked_former',
  'marked_lost',
  'state_restored',
  'accepted_source',
  'declined_source',
  'declined_held',
  'missing_dismissed',
  'admission_confirmed',
  'admission_overridden',
  'published',
  'location_marked_former',
  'location_marked_lost',
  'location_state_restored',
  'location_missing_dismissed',
  'location_edited',
  'work_edited',
  'arrival_refused',
  'contents_refused',
  'contents_unrefused',
  'merged',
  'merge_undone',
  'views_chosen',
  'component_items_answered',
  'component_item_taken_back',
  'admission_pin_released',
  'admission_pin_kept',
  'admission_pin_handed_back',
  'merge_proposal_answered',
  'visit_question_answered',
  'identifier_settled',
  'separated',
  'kept_out',
  'merge_proposal_taken_back',
  'kind_added',
  'find_site_answered',
  'crowding_answered',
  'part_added',
  'part_taken_out',
  'part_put_back',
  'part_replaced',
  'held_period_answered',
  'time_proposal_answered',
  'closure_changed',
  'season_changed',
  'admission_changed',
  'series_question_answered',
  'series_question_taken_back',
  'border_answered',
  'past_position_changed',
  'ruin_changed',
  'worship_changed',
] as const;

/** One act of the curation log. */
export type CurationLogAction = (typeof CURATION_LOG_ACTIONS)[number];

/**
 * Who acted (`experience_curation_log.actor`, #2650): a curator, who is named,
 * or the catalogue itself, which names no one: a merge of two places on one
 * Wikidata item, an exact component candidate its rule accepts, a near pair
 * Wikidata answers "part of", or the World Heritage list or a reading Jev is
 * sure of answers "two places" (`merge_proposal_answered`, ADR-0150, ADR-0272,
 * ADR-0291), a run that refuses a membership it had
 * admitted (`admission_changed`), a run that lets in, unasked, an arrival
 * whose place no longer stands and whose end its source dates (`published`,
 * #2682), a group of places the World Heritage list answers
 * (`series_question_answered`, ADR-0260), and a kind's record taken off a part
 * it joined by an item that is another place (`separated`, ADR-0301).
 */
export const CURATION_LOG_ACTORS = ['curator', 'catalogue'] as const;

/** One actor of the curation log. */
export type CurationLogActor = (typeof CURATION_LOG_ACTORS)[number];

/** The acts the catalogue takes in its own name, and the only ones it may take. */
export const CATALOGUE_ACTIONS = [
  'merged',
  'component_items_answered',
  'merge_proposal_answered',
  'admission_changed',
  'published',
  'series_question_answered',
  'separated',
] as const satisfies readonly CurationLogAction[];

/**
 * The acts a run takes in its own name, each naming the run (`sync_log_id`):
 * a refusal of a membership it had admitted, and an arrival it let in because
 * its source dates the place's end (#2682). A curator publishes too, under
 * their own name.
 */
export const RUN_ACTIONS = [
  'admission_changed',
  'published',
] as const satisfies readonly (typeof CATALOGUE_ACTIONS)[number][];

/**
 * The curator's acts that answer a membership's refusal (ADR-0067): a
 * confirmation, a put-back, a pin released, kept or handed back, an arrival
 * refused, a place kept out. A refusal is answered while the newest of these
 * on its record is newer than the newest `admission_changed`, the act a run
 * logs when it refuses a membership it had admitted: that is a new question.
 */
export const ADMISSION_ANSWER_ACTIONS = [
  'admission_confirmed',
  'admission_overridden',
  'admission_pin_released',
  'admission_pin_kept',
  'admission_pin_handed_back',
  'arrival_refused',
  'kept_out',
] as const satisfies readonly CurationLogAction[];

/**
 * The verdicts on one point (ADR-0026), the family the `location_` prefix keeps
 * apart from the same four verdicts on the whole object. Written by different
 * endpoints, answered on different cards, and read by the review queue's
 * contents and by the history's formatter alike.
 */
export const POINT_VERDICT_ACTIONS = [
  'location_marked_former',
  'location_marked_lost',
  'location_state_restored',
  'location_missing_dismissed',
] as const satisfies readonly CurationLogAction[];

/**
 * The acts a curator takes against what the rule decided (#956): a place the
 * rule kept out put back, and a place the rule holds taken out of a kind. An
 * auditor reads a curator's trail for these first; the trail's count of them
 * and the mark on their rows read this one list.
 *
 * An arrival turned away (`arrival_refused`) is not among them: answering an
 * arrival is the gate's routine review, which the rule asked for, and the
 * trail counts it on a line of its own.
 */
export const AGAINST_THE_RULE_ACTIONS = [
  'admission_overridden',
  'kept_out',
] as const satisfies readonly CurationLogAction[];

/** The acts that change a fact by hand: the place's own fields, one of its points, one of its works. */
export const EDITED_BY_HAND_ACTIONS = [
  'edited',
  'location_edited',
  'work_edited',
] as const satisfies readonly CurationLogAction[];

/**
 * Why a curator acted (#863): the code a log entry keeps in
 * `details.reasonCode`, beside the curator's optional words in `details.note`.
 * The why is the half of a curator's act a rule is tuned from, so it is a
 * code a query can group by rather than free text; `other` keeps every
 * surface answerable.
 */
export const CURATION_REASON_CODES = [
  'not-this-kind',
  'not-worth-a-visit',
  'not-one-place',
  'wrong-place',
  'duplicate',
  'gone',
  'source-text',
  'missing-from-rule',
  'never-gone',
  'rebuilt',
  'source-page',
  'place-history',
  'own-website',
  'official-notice',
  'reopened',
  'never-closed',
  'no-longer-seasonal',
  'never-seasonal',
  'same-spot',
  'never-there',
  'never-ruined',
  'services-held',
  'other',
] as const;

/** One reason a curator may give for an act. */
export type CurationReasonCode = (typeof CURATION_REASON_CODES)[number];

/**
 * Each reason in a curator's words, as a line of the chooser offers it
 * (`useReasonList` in the web app's `reasonList.tsx`): a few words read at a
 * glance, since they also end the label of the button that records the act
 * (*Reject: wrong place*).
 */
export const CURATION_REASON_WORDS = {
  'not-this-kind': 'Not this kind of place',
  'not-worth-a-visit': 'Nothing to see',
  'not-one-place': 'Not one place',
  'wrong-place': 'Wrong place',
  'duplicate': 'Same as another',
  'gone': 'Gone or not built',
  'source-text': 'Source wording unusable as written',
  'missing-from-rule': 'The rule missed it',
  'never-gone': 'It was never gone',
  'rebuilt': 'Rebuilt since',
  'source-page': "The source's own page says otherwise",
  'place-history': "The place's history says so",
  'own-website': "The place's own website says so",
  'official-notice': 'News or a notice says so',
  'reopened': 'It has reopened',
  'never-closed': 'It was never closed',
  'no-longer-seasonal': 'It is no longer seasonal',
  'never-seasonal': 'It was never seasonal',
  'same-spot': 'It is the same spot',
  'never-there': 'It never stood there',
  'never-ruined': 'It was never a ruin',
  'services-held': 'Services are held there',
  'other': 'Other',
} as const satisfies Record<CurationReasonCode, string>;

/**
 * The reasons a refusal offers: an arrival turned away, a place kept out of
 * a kind. Each surface offers only the reasons that fit its act.
 */
export const REFUSAL_REASON_CODES = [
  'not-this-kind',
  'not-worth-a-visit',
  'not-one-place',
  'gone',
  'duplicate',
  'wrong-place',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a place rejected from a region, or taken out of one, offers.
 * A region act is about where a place stands, not what it is, so "not this
 * kind" and "not one place" are a kind's questions and are not offered here.
 */
export const REGION_REFUSAL_REASON_CODES = [
  'wrong-place',
  'not-worth-a-visit',
  'duplicate',
  'gone',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons an addition offers: a place put back into a kind, added to one
 * by hand, created by hand or placed in a region by hand.
 */
export const ADDITION_REASON_CODES = [
  'missing-from-rule',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a place recorded as gone by hand offers (ADR-0217 decision 5):
 * the rule that reads a place as gone missed it.
 */
export const GONE_REASON_CODES = [
  'missing-from-rule',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a place's *gone* taken back offers: it never went, and the
 * verdict misread it, or it was rebuilt, as Ponte Santa Trinita in Florence
 * was after 1944.
 */
export const STANDS_REASON_CODES = [
  'never-gone',
  'rebuilt',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for agreeing with what a source says of a
 * place's time (#2649): the Kakhovka Dam is gone, the Rodin Gallery closed, a
 * place under construction is open. Each card offers the ones that fit it.
 */
export const PERIOD_CONFIRM_REASON_CODES = [
  'official-notice',
  'place-history',
  'own-website',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for answering no to what a source says of a
 * place's time (#2649): the place was never gone, it was rebuilt, its own
 * website or the source's own page says otherwise, a history of the place
 * says what stood in a gap (the Odeon of Herodes Atticus, 267 to 1953).
 */
export const PERIOD_REFUSE_REASON_CODES = [
  'never-gone',
  'rebuilt',
  'own-website',
  'source-page',
  'place-history',
  'official-notice',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for agreeing that a place stood at a site it has
 * since left (#2893): the Arch of Neutrality stood in the centre of Ashgabat
 * from 1998 until 2010. Its history or a notice says so; a curator who adds
 * one by hand gives the same.
 */
export const PAST_POSITION_CONFIRM_REASON_CODES = [
  'place-history',
  'official-notice',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for answering no to a site a source says a
 * place stood at before (#2893): the old site is the same spot as today's,
 * St. Nicholas in New York rebuilt across the street, or it never stood there.
 */
export const PAST_POSITION_REFUSE_REASON_CODES = [
  'same-spot',
  'never-there',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for saying a place stood in ruins, by hand
 * (#3135, ADR-0267): the Kaiser-Wilhelm-Gedächtniskirche has been in ruins
 * since its bombing on 22 November 1943, as its history says.
 */
export const RUIN_ADD_REASON_CODES = [
  'place-history',
  'official-notice',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for dating a ruin, or ending it: its history
 * says when it fell or was rebuilt, as the Church of Our Lady in Dresden was
 * by 2005.
 */
export const RUIN_CHANGE_REASON_CODES = [
  'place-history',
  'official-notice',
  'rebuilt',
  'other',
] as const satisfies readonly CurationReasonCode[];

/** The reasons a curator gives for taking a ruin off: the place was never one. */
export const RUIN_REMOVE_REASON_CODES = [
  'never-ruined',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for saying a place of worship was not in
 * worship, or for dating or ending that (#3254, ADR-0274): the Old Synagogue
 * in Kraków has been a museum since 1958, as its history and its own website
 * say.
 */
export const WORSHIP_SET_REASON_CODES = [
  'place-history',
  'own-website',
  'official-notice',
  'other',
] as const satisfies readonly CurationReasonCode[];

/** The reasons a curator gives for taking a span not in worship off: services are held there. */
export const WORSHIP_REMOVE_REASON_CODES = [
  'services-held',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for saying when a place became what a kind
 * offers it as (#3133, ADR-0273): the Genbaku Dome a memorial since 1966, as
 * its history says. The held-period card's yes to a later start asks the same.
 */
export const KIND_START_SET_REASON_CODES = [
  'place-history',
  'own-website',
  'official-notice',
  'other',
] as const satisfies readonly CurationReasonCode[];

/** The reasons a curator gives for saying a place was that since it was built, as the card's no says it. */
export const KIND_START_REMOVE_REASON_CODES = [
  'place-history',
  'source-page',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for adding, dating or taking off one of a
 * place's uses by hand (#3133): the Mosque-Cathedral of Córdoba was a mosque
 * until 1236, as its history says.
 */
export const USE_CHANGE_REASON_CODES = [
  'place-history',
  'own-website',
  'official-notice',
  'other',
] as const satisfies readonly CurationReasonCode[];

/** The reasons a curator gives for an end date of their own, apart from the source's (#2649). */
export const PERIOD_CORRECTION_REASON_CODES = [
  'source-page',
  'place-history',
  'official-notice',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for agreeing that a place is closed, or for
 * correcting a closure (#2649, mock C6): OpenStreetMap says the Pergamon
 * Museum is closed, and its own website says until 2027.
 */
export const CLOSURE_CONFIRM_REASON_CODES = [
  'own-website',
  'official-notice',
  'other',
] as const satisfies readonly CurationReasonCode[];

/** The reasons a curator gives for agreeing that a place opens only in some months, or for correcting the months. */
export const SEASON_CONFIRM_REASON_CODES = [
  'own-website',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for answering no to a proposed closure or
 * season: the place's own website, or the source's own page, says otherwise.
 */
export const TIME_PROPOSAL_REFUSE_REASON_CODES = [
  'own-website',
  'source-page',
  'other',
] as const satisfies readonly CurationReasonCode[];

/** The reasons a confirmed closure is ended (mock C7): the place reopened, or it was never closed. */
export const CLOSURE_END_REASON_CODES = [
  'reopened',
  'never-closed',
  'other',
] as const satisfies readonly CurationReasonCode[];

/** The reasons a confirmed season is removed (mock C7). */
export const SEASON_REMOVE_REASON_CODES = [
  'no-longer-seasonal',
  'never-seasonal',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator gives for when a part of a serial site joined the World
 * Heritage List (#2662), which UNESCO's dataset never says: UNESCO's own page
 * about the site, an official notice of the decision, or a history of it.
 */
export const PART_LISTING_REASON_CODES = [
  'source-page',
  'official-notice',
  'place-history',
  'other',
] as const satisfies readonly CurationReasonCode[];

/** The reasons an answer to a source's value offers: a value declined, or rewritten. */
export const SOURCE_ANSWER_REASON_CODES = [
  'source-text',
  'wrong-place',
  'other',
] as const satisfies readonly CurationReasonCode[];

/**
 * The reasons a curator's correction of a World Heritage fact offers (#2648):
 * the List's own page about the site says otherwise (Seville's (vi), which
 * UNESCO's dataset leaves out), or the dataset's value cannot be used as it
 * stands (the Struve Geodetic Arc's area of 0).
 */
export const HERITAGE_CORRECTION_REASON_CODES = [
  'source-page',
  'source-text',
  'other',
] as const satisfies readonly CurationReasonCode[];

/** What stands for the name of whoever took an act once their account is deleted (#1176); a sentence begins it with a capital. */
export const DELETED_ACCOUNT = 'a deleted account';
