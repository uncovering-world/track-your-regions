import globals from 'globals';
import tseslint from '@typescript-eslint/eslint-plugin';
import tsparser from '@typescript-eslint/parser';
import security from 'eslint-plugin-security';
import sonarjs from 'eslint-plugin-sonarjs';
import { readFileSync } from 'node:fs';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import screenText from '../packages/shared/lint/screenText.mjs';
import { SCREEN_TEXT_ALLOWANCE } from './screenTextAllowance.mjs';

/** What to do instead, said once for both spellings of the mistake below. */
const PINNED_TRANSACTION = "pool.query() does not pin a connection. Open the transaction on one client: "
  + "const client = await pool.connect(); await client.query('BEGIN'); ... client.release(unusable) "
  + "— see editExperience in controllers/experience/curationEditController.ts.";

/**
 * The verbs that only mean anything on the connection that opened them.
 *
 * Postgres' synonyms are here too — `START TRANSACTION` for BEGIN, `END` and
 * `ABORT` for COMMIT and ROLLBACK — since they open and close exactly the same
 * stray transaction. `END` is safe to name only because the template selector
 * below reads the opening quasi alone: this codebase writes plenty of
 * interpolated `CASE … ${x} … END`, whose trailing quasi would otherwise be
 * reported as a transaction.
 */
const TX_VERBS = '(BEGIN|START TRANSACTION|COMMIT|END|ROLLBACK|ABORT|SAVEPOINT|RELEASE)';

/**
 * The pinned-transaction entries of `no-restricted-syntax`, named so the block
 * that adds the response-shape entries can repeat them: a later block's
 * options replace an earlier one's, never merge with them.
 */
const TRANSACTION_RULES = [
  {
    // A transaction has to be pinned to one client. `pool.query('BEGIN')`
    // checks out an arbitrary idle client, runs BEGIN on it and releases
    // it with the transaction still open: the statements that follow may
    // land on other connections, and another request that checks out that
    // client runs its own writes inside the stray transaction — to be
    // rolled back with it. The rule is held here rather than in a comment
    // beside one call site, which four others did not follow (#532).
    selector: `CallExpression[callee.object.name='pool'][callee.property.name='query'] > Literal[value=/^\\s*${TX_VERBS}\\b/i]`,
    message: PINNED_TRANSACTION,
  },
  {
    // `:first-child` because only the opening quasi can be the start of
    // the statement. Without it every quasi is read, and an interpolated
    // `… ${x} ROLLBACK …` deep inside one string would be reported as a
    // transaction it never opened.
    selector: `CallExpression[callee.object.name='pool'][callee.property.name='query'] > TemplateLiteral > TemplateElement:first-child[value.raw=/^\\s*${TX_VERBS}\\b/i]`,
    message: PINNED_TRANSACTION,
  },
];

/**
 * A route added to a router by hand rather than declared (#793, ADR-0071).
 * A declaration is what states a route's access, cache policy, limiter and
 * schemas, and `routerOf` builds its middleware from them in one order; a
 * `router.get(…)` written beside it states none of that and is checked by
 * nothing. Keyed on the call's shape rather than the receiver's name, since a
 * router can be called anything: a route method handed a path (a string
 * starting with `/`, or a template) and something after it, or a path handed
 * to `route()`, which chains the methods on. A Map's `get` takes one key, and
 * an outbound call goes through `fetch`. `routerOf` itself adds each route
 * through a computed method, which this does not match. A path read from a
 * variable is beyond a selector, which cannot tell `router.get(PATH, handler)`
 * from any two-argument `get`; review holds that case.
 */
const OWN_ROUTE = 'Declare the route with defineRoute (src/api/route.ts) and build its router with routerOf: the declaration '
  + 'states its access, cache policy, limiter and schemas (ADR-0071, #793).';
const ROUTE_REGISTRY_RULES = [
  {
    selector: "CallExpression[callee.computed=false][callee.property.name=/^(get|post|put|patch|delete|all)$/][arguments.1]"
      + ":matches([arguments.0.value=/^\\//], [arguments.0.type='TemplateLiteral'])",
    message: OWN_ROUTE,
  },
  {
    selector: "CallExpression[callee.computed=false][callee.property.name='route']"
      + ":matches([arguments.0.value=/^\\//], [arguments.0.type='TemplateLiteral'])",
    message: OWN_ROUTE,
  },
];

/**
 * A reader predicate spelled out rather than composed (#791). Whether a row is
 * one a reader may see is asked by a named fragment — `publishedContentSql`
 * and `readableByIdSql` in `src/db/readerPredicates.ts`, `placeOfferedSql` and
 * `membershipVisibleSql` in `src/db/membership.ts` — and those two files are
 * the only ones that may spell the SQL. A copy elsewhere is the one that
 * misses the next term the question gains. Read in a string's text or a
 * template's literal parts, so a TypeScript comment naming the predicate is
 * not a copy, while a SQL comment inside the statement is, and says so.
 *
 * What a record is on the ground is asked the same way (ADR-0218 decision
 * 11): `shownByPartsSql` and `hasPinSql`, spelled in `readerPredicates.ts`
 * alone. A test of a coordinate or a pin being there or missing, or of
 * `shape` against a word, is the copy that reads "no coordinate" as "shown by
 * its parts", now that an area gives its coordinate up for its outline. The shape test is
 * refused with an alias or bare, against a quoted word. One write stands:
 * `shape` as the first assignment after `SET`. A later assignment
 * (`SET location = NULL, shape = 'none'`) reads as a test and is refused,
 * since a selector cannot tell a comma in a SET list from one in a
 * condition; a writer of the shape names it first. Read by the
 * column's name, since a selector cannot tell whose `location` a statement
 * tests: a source's view (`reported_location`) is another column, and
 * another table's `location` tested for being there is named apart or left
 * to the join that already asks it.
 */
const READER_PREDICATE = 'A reader predicate is composed, not spelled: use publishedContentSql / '
  + 'partRecordShownSql (src/db/readerPredicates.ts) or membershipVisibleSql / placeOfferedSql / placeShownSql (src/db/membership.ts) '
  + '(#791).';
const READER_PREDICATE_TEXT = "/curation_state\\s*<>\\s*'pending'/";
const RECORD_SHAPE = 'A record\'s shape is composed, not spelled: use shownByPartsSql / hasPinSql (src/db/readerPredicates.ts), '
  + 'never a test of location or pin being NULL or of shape against a word (ADR-0218).';
const RECORD_SHAPE_TEXT = "/(?<!\\w)(location|pin)\\s+IS\\s+(NOT\\s+)?NULL|(?<!\\w)(?<!\\bSET\\s+)shape\\s*(=|<>|!=|(NOT\\s+)?IN\\s*\\(|IS\\s+(NOT\\s+)?DISTINCT\\s+FROM)\\s*\\(?'/i";
const READER_PREDICATE_RULES = [
  { selector: `TemplateElement[value.raw=${READER_PREDICATE_TEXT}]`, message: READER_PREDICATE },
  { selector: `Literal[value=${READER_PREDICATE_TEXT}]`, message: READER_PREDICATE },
  { selector: `TemplateElement[value.raw=${RECORD_SHAPE_TEXT}]`, message: RECORD_SHAPE },
  { selector: `Literal[value=${RECORD_SHAPE_TEXT}]`, message: RECORD_SHAPE },
];

/**
 * Whether a place stands, and whether its source lists it, asked past the one
 * question (ADR-0283 decision 2.4, #3352). `src/db/readDays.ts` alone reads the
 * derived column, a standing period and a listing period for the answer, and
 * its functions take the days the read is of, so a screen that shows a list
 * as of a year cannot ask today's column. Two families, since a listing period
 * is also read for what it says besides: the modules of `LISTING_READERS`,
 * each with what it reads one for.
 *
 * Out of a selector's reach: a table named by a variable
 * (`heritageFactsSql`), and `source_membership`, the column a run and a
 * curator's questions read as the source's own answer.
 */
const STANDING_READ = 'Whether a place stands is asked of the read\'s days: use placeStandsSql / standsSql (src/db/readDays.ts), '
  + 'or shownSql / placeShownSql / noLongerSql (src/db/membership.ts), and the experiences.gone column for a place that is gone today '
  + '(#2584, #3352).';
const STANDING_READ_TEXT = "/\\bstands_today\\b|\\bsays\\s*=\\s*'stood'/";
const STANDING_READ_RULES = [
  { selector: `TemplateElement[value.raw=${STANDING_READ_TEXT}]`, message: STANDING_READ },
  { selector: `Literal[value=${STANDING_READ_TEXT}]`, message: STANDING_READ },
];
const LISTING_READ = 'Whether a source lists a place is asked of the read\'s days: use listedSql (src/db/readDays.ts). A read of '
  + 'record_listings for anything else is named in LISTING_READERS with its reason (#3352).';
const LISTING_READ_TEXT = '/\\b(FROM|JOIN)\\s+(public\\.)?record_listings(?!\\w)/i';
const LISTING_READ_RULES = [
  { selector: `TemplateElement[value.raw=${LISTING_READ_TEXT}]`, message: LISTING_READ },
  { selector: `Literal[value=${LISTING_READ_TEXT}]`, message: LISTING_READ },
];
const LISTING_READERS = {
  'src/controllers/experience/noLongerSection.ts': 'the date and the ending a section\'s mark names, of the period the one question picked',
  'src/db/pastPositions.ts': 'the serial sites with a part listed only after the days, read from the few listings that begin then',
  'src/db/inscription.ts': 'the year a listed site was inscribed',
  'src/db/shownReading.ts': 'whether a run listing the record again reopens a listing another entry took in',
  'src/services/sync/partYears/heldStart.ts': 'the start a part\'s record holds, which the run compares with its own',
  'src/services/goldStandard/compare/catalogue.ts': 'every listing with its dates, compared with the gold standard\'s',
};

/**
 * A write to `experiences` outside the modules that write it (ADR-0069, #791).
 * The table's writers are a closed list: the curator's writes in
 * `src/db/experienceWriter.ts`, under the object lock's token; the run's upsert
 * (`src/services/sync/experienceUpsert.ts`), whose one statement writes the
 * place and its membership together; the fields of a serial site's part, its
 * name and coordinate among them (`src/db/partFieldsWriter.ts`, ADR-0156),
 * under the site's token; a cast's place and its record in its work
 * (`src/db/castWriter.ts`, ADR-0232 decision 4), under the work's; a World
 * Heritage site's line writer, which makes a part for a new line
 * (`src/services/sync/componentLineWriter.ts`), under the site's; missing
 * detection's mark and the picture repair, each a single-purpose module of its
 * own; and the seed. Read in a
 * string's text or a template's literal parts, as the reader-predicate rule is.
 */
const EXPERIENCE_WRITE = 'experiences is written by its writer modules only (ADR-0069): add a named write to '
  + 'src/db/experienceWriter.ts, taking the LockedExperience token where the write assumes the object lock.';
const EXPERIENCE_WRITE_TEXT = '/\\b(INSERT\\s+INTO|UPDATE)\\s+experiences(?!\\w)/i';
const EXPERIENCE_WRITE_RULES = [
  { selector: `TemplateElement[value.raw=${EXPERIENCE_WRITE_TEXT}]`, message: EXPERIENCE_WRITE },
  { selector: `Literal[value=${EXPERIENCE_WRITE_TEXT}]`, message: EXPERIENCE_WRITE },
];

/**
 * A write to `treasures` or `experience_treasures` — a venue's works and their
 * links — outside the modules that write them (ADR-0069, #1072): the curator's
 * writes in `src/controllers/experience/workWriter.ts`, every one of them under
 * the venue's `LockedExperience` token; the run's treasure writer and link
 * reconciliation (`src/services/sync/museum/treasureWriter.ts`,
 * `src/services/sync/museum/linkWithdrawal.ts`), and its write of which copy of
 * a print a museum holds (`src/services/sync/museum/linkCopies.ts`); and the seed.
 */
const WORK_WRITE = 'treasures, experience_treasures and experience_treasure_placements are written by their writer '
  + 'modules only (ADR-0069): add a named write to src/controllers/experience/workWriter.ts, taking the venue\'s '
  + 'LockedExperience token.';
// A placement is deleted when a run stops placing a link (ADR-0084), so a delete
// is a write to it too.
const WORK_WRITE_TEXT = '/\\b((INSERT\\s+INTO|UPDATE)\\s+(experience_)?treasures|(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+experience_treasure_placements)(?!\\w)/i';
const WORK_WRITE_RULES = [
  { selector: `TemplateElement[value.raw=${WORK_WRITE_TEXT}]`, message: WORK_WRITE },
  { selector: `Literal[value=${WORK_WRITE_TEXT}]`, message: WORK_WRITE },
];

/**
 * A write to `regions` outside the modules that write it (ADR-0069 applied to
 * regions, #1073): the editor's and the import review's writes in
 * `src/db/regionWriter.ts`; the geometry computations, each writing the outline
 * its own pipeline made in a statement the pipeline's guards read
 * (`geometryCompute.ts`, `geometryComputeSSE.ts`, `geometryComputeSingle.ts`,
 * `computeSingleMemberFastPath.ts`); the hull generator; and the seed. A delete
 * is a write here too: it changes a parent's union and its tiles.
 */
const REGION_WRITE = 'regions is written by its writer modules only (ADR-0069): add a named write to src/db/regionWriter.ts, '
  + 'taking the caller\'s connection.';
const REGION_WRITE_TEXT = '/\\b(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+regions(?!\\w)/i';
const REGION_WRITE_RULES = [
  { selector: `TemplateElement[value.raw=${REGION_WRITE_TEXT}]`, message: REGION_WRITE },
  { selector: `Literal[value=${REGION_WRITE_TEXT}]`, message: REGION_WRITE },
];

/**
 * A region's period and whether it is closed (#2891, ADR-0219 decision 6):
 * written by `setRegionPeriod` in `src/db/regionWriter.ts` alone, since a
 * closing records its change and places again what the region held. Every
 * other writer of `regions`, the geometry computations among them, writes
 * none of these columns.
 */
const REGION_PERIOD_WRITE = 'a region\'s period and its closing are written by setRegionPeriod only (#2891): call it from '
  + 'src/db/regionWriter.ts, which records the change and places the region\'s places again.';
const REGION_PERIOD_COLUMNS = '(ended|(from|until)_(year|month|day|span|circa|property|statement))';
const REGION_PERIOD_WRITE_TEXT = `/(\\bUPDATE\\s+regions(?!\\w)[^;]*\\b${REGION_PERIOD_COLUMNS}\\s*=|`
  + `\\bINSERT\\s+INTO\\s+regions\\s*\\([^)]*\\b${REGION_PERIOD_COLUMNS}\\b)/i`;
const REGION_PERIOD_WRITE_RULES = [
  { selector: `TemplateElement[value.raw=${REGION_PERIOD_WRITE_TEXT}]`, message: REGION_PERIOD_WRITE },
  { selector: `Literal[value=${REGION_PERIOD_WRITE_TEXT}]`, message: REGION_PERIOD_WRITE },
];

/**
 * The curation gate's tables, on the same closed lists (ADR-0077 decision 4,
 * #1148): the answers a curator gives a run's proposals, the run's own record
 * of what it proposed, and the membership that says whether a place is in a
 * kind and in what state. One family per table, since each has its own
 * writers; a delete is a write on each of them, as on `regions`.
 */
const GATE_WRITE_VERBS = '(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)';

/** The two entries that refuse a statement naming `table` outright. */
function spelledWriteRules(table, message) {
  const text = `/\\b${GATE_WRITE_VERBS}\\s+${table}(?!\\w)/i`;
  return [
    { selector: `TemplateElement[value.raw=${text}]`, message },
    { selector: `Literal[value=${text}]`, message },
  ];
}

/**
 * A curator's standing refusal of a proposed value and its release: both ends
 * of the record in `src/controllers/experience/conflictDecisions.ts`.
 */
const CONFLICT_DECISION_WRITE = 'experience_conflict_decisions is written by its writer module only (ADR-0077): add a named '
  + 'write to src/controllers/experience/conflictDecisions.ts, taking the place\'s LockedExperience token.';
const CONFLICT_DECISION_WRITE_RULES = spelledWriteRules('experience_conflict_decisions', CONFLICT_DECISION_WRITE);

/**
 * A place's periods, each source's view of them and the questions a run raised
 * about a view (#2578, #2865, ADR-0217): the three tables
 * `src/db/placePeriodsWriter.ts` writes under the place's lock.
 */
const PLACE_PERIOD_WRITE = 'place_periods, record_periods and record_period_questions are written by their writer module only '
  + '(ADR-0069): add a named write to src/db/placePeriodsWriter.ts, taking the place\'s LockedExperience token.';
const PLACE_PERIOD_WRITE_RULES = [
  ...spelledWriteRules('place_periods', PLACE_PERIOD_WRITE),
  ...spelledWriteRules('record_periods', PLACE_PERIOD_WRITE),
  ...spelledWriteRules('record_period_questions', PLACE_PERIOD_WRITE),
];

/**
 * What the list says of a World Heritage Site (#2648): the two tables
 * `src/db/heritageWriter.ts` writes under the place's lock.
 */
const HERITAGE_WRITE = 'record_heritage_inscriptions and record_danger_periods are written by their writer '
  + 'module only (ADR-0069): add a named write to src/db/heritageWriter.ts, taking the place\'s LockedExperience token.';
const HERITAGE_WRITE_RULES = [
  ...spelledWriteRules('record_heritage_inscriptions', HERITAGE_WRITE),
  ...spelledWriteRules('record_danger_periods', HERITAGE_WRITE),
];

/**
 * Whom a place commemorates and what it depicts (#2650): the two tables
 * `src/db/subjectWriter.ts` writes under the place's lock.
 */
const SUBJECT_WRITE = 'experience_subject_lines and experience_subjects are written by their writer module only '
  + '(ADR-0069): add a named write to src/db/subjectWriter.ts, taking the place\'s LockedExperience token.';
const SUBJECT_WRITE_RULES = [
  ...spelledWriteRules('experience_subject_lines', SUBJECT_WRITE),
  ...spelledWriteRules('experience_subjects', SUBJECT_WRITE),
];

/**
 * When a work was at a place, and each source's view of it (#2622): the two
 * tables `src/db/linkPeriodsWriter.ts` writes under the place's lock.
 */
const LINK_PERIOD_WRITE = 'experience_treasure_periods and experience_treasure_period_views are written by their writer '
  + 'module only (ADR-0069): add a named write to src/db/linkPeriodsWriter.ts, taking the place\'s LockedExperience token.';
const LINK_PERIOD_WRITE_RULES = [
  ...spelledWriteRules('experience_treasure_periods', LINK_PERIOD_WRITE),
  ...spelledWriteRules('experience_treasure_period_views', LINK_PERIOD_WRITE),
];

/**
 * Who made a place and in what role (#2651): the table `src/db/makerWriter.ts`
 * writes under the place's lock.
 */
const MAKER_WRITE = 'experience_makers is written by its writer module only '
  + '(ADR-0069): add a named write to src/db/makerWriter.ts, taking the place\'s LockedExperience token.';
const MAKER_WRITE_RULES = spelledWriteRules('experience_makers', MAKER_WRITE);

/**
 * When a membership, or a part's record in its whole, was listed (#2649,
 * ADR-0217 decision 4): the table `src/db/listingWriter.ts` writes under the
 * place's lock, from which the schema derives `source_membership`.
 */
const LISTING_WRITE = 'record_listings is written by its writer module only (ADR-0069): add a named write to '
  + 'src/db/listingWriter.ts, taking the place\'s LockedExperience token.';
const LISTING_WRITE_RULES = [...spelledWriteRules('record_listings', LISTING_WRITE)];

/**
 * What OpenStreetMap proposes of a place's closures and seasons (#2649): the
 * proposals `src/db/timeProposalWriter.ts` writes for a run's pass and a
 * curator's answer, and the seasons `src/db/seasonWriter.ts` writes under the
 * place's lock.
 */
const TIME_PROPOSAL_WRITE = 'experience_time_proposals is written by its writer module only (ADR-0069): add a named '
  + 'write to src/db/timeProposalWriter.ts.';
const TIME_PROPOSAL_WRITE_RULES = [...spelledWriteRules('experience_time_proposals', TIME_PROPOSAL_WRITE)];
const SEASON_WRITE = 'place_seasons is written by its writer module only (ADR-0069): add a named write to '
  + 'src/db/seasonWriter.ts, taking the place\'s LockedExperience token.';
const SEASON_WRITE_RULES = [...spelledWriteRules('place_seasons', SEASON_WRITE)];

/**
 * The series check's questions and a curator's answers to them (#2126): the
 * rows `src/db/seriesQuestionWriter.ts` writes for the step after a run and,
 * under the place's lock, for an answer and its take-back.
 */
const SERIES_QUESTION_WRITE = 'experience_series_proposals is written by its writer module only (ADR-0069): add a named '
  + 'write to src/db/seriesQuestionWriter.ts.';
const SERIES_QUESTION_WRITE_RULES = [...spelledWriteRules('experience_series_proposals', SERIES_QUESTION_WRITE)];

/** What one place is to another, as *replaced by* (#3022): the rows `src/db/relationWriter.ts` writes under both places' locks. */
const RELATION_WRITE = 'experience_relations is written by its writer module only (ADR-0069): add a named write to '
  + 'src/db/relationWriter.ts, taking the places\' LockedExperience tokens.';
const RELATION_WRITE_RULES = [...spelledWriteRules('experience_relations', RELATION_WRITE)];

/** The works a run places nowhere (#1751): the rows `src/db/unplacedWorkWriter.ts` writes for the run. */
const UNPLACED_WORK_WRITE = 'unplaced_works is written by its writer module only (ADR-0069): add a named write to '
  + 'src/db/unplacedWorkWriter.ts.';
const UNPLACED_WORK_WRITE_RULES = [...spelledWriteRules('unplaced_works', UNPLACED_WORK_WRITE)];

/**
 * A curator's answers to the border ask (#2999): the rows
 * `src/db/borderAnswerWriter.ts` writes under the place's lock. The leaves
 * near a point are placement's, written by a function of the database.
 */
const BORDER_ANSWER_WRITE = 'experience_border_answers is written by its writer module only (ADR-0069): add a named '
  + 'write to src/db/borderAnswerWriter.ts.';
const BORDER_ANSWER_WRITE_RULES = [...spelledWriteRules('experience_border_answers', BORDER_ANSWER_WRITE)];
const BORDER_LEAVES_WRITE_RULES = [...spelledWriteRules('experience_border_leaves', 'experience_border_leaves is written by '
  + 'placement only: refresh_place_border_leaves(), db/init/09-placement.sql.')];

/**
 * Each source's outline and line of a place, on its record (ADR-0232 decision
 * 2): `src/db/recordGeometryWriter.ts`, which Archaeology's run and the layer
 * build's lines, site outlines and parts' outlines call. The place's copy
 * follows by trigger.
 */
const RECORD_GEOMETRY_WRITE = 'record_geometries is written by its writer module only (ADR-0069): add a named write to '
  + 'src/db/recordGeometryWriter.ts.';
const RECORD_GEOMETRY_WRITE_RULES = [...spelledWriteRules('record_geometries', RECORD_GEOMETRY_WRITE)];

/** The address each source gives of a place, on its record (ADR-0312): the place's copy follows by trigger. */
const RECORD_ADDRESS_WRITE = 'record_addresses is written by its writer module only (ADR-0069): add a named write to '
  + 'src/db/recordAddressWriter.ts.';
const RECORD_ADDRESS_WRITE_RULES = [...spelledWriteRules('record_addresses', RECORD_ADDRESS_WRITE)];

/** The portrait of each famous person a place names (ADR-0313): the person's, held once for all their places. */
const PERSON_PORTRAIT_WRITE = 'person_portraits is written by its writer module only (ADR-0069): add a named write to '
  + 'src/db/personPortraitWriter.ts.';
const PERSON_PORTRAIT_WRITE_RULES = [...spelledWriteRules('person_portraits', PERSON_PORTRAIT_WRITE)];

/** In which languages a place's website stands, at which address (#1799): replaced whole at the end of a run. */
const WEBSITE_WRITE = 'experience_websites is written by its writer module only (ADR-0069): add a named write to '
  + 'src/db/websiteWriter.ts.';
const WEBSITE_WRITE_RULES = [...spelledWriteRules('experience_websites', WEBSITE_WRITE)];

/** A curator's choice between two sources' views of a place (#1246): `viewChoices.ts`. */
const VIEW_CHOICE_WRITE = 'experience_view_choices is written by its writer module only (ADR-0077): add a named write to '
  + 'src/controllers/experience/viewChoices.ts, taking the place\'s LockedExperience token.';
const VIEW_CHOICE_WRITE_RULES = spelledWriteRules('experience_view_choices', VIEW_CHOICE_WRITE);

/**
 * A candidate Wikidata item for a World Heritage component (#1272): proposed
 * by the finder (`services/sync/componentItemFinder.ts`) or, for the item a
 * component holds by its own number, as it is refused
 * (`services/sync/heldItems.ts`, ADR-0301); answered by the curator's writer
 * (`componentItemAnswers.ts`) under the site's lock.
 */
const COMPONENT_ITEM_PROPOSAL_WRITE = 'experience_component_item_proposals is written by its writer modules only '
  + '(ADR-0077): the finder in src/services/sync/componentItemFinder.ts and src/services/sync/heldItems.ts propose, and a curator answers through '
  + 'src/controllers/experience/componentItemAnswers.ts, taking the site\'s LockedExperience token.';
const COMPONENT_ITEM_PROPOSAL_WRITE_RULES = spelledWriteRules('experience_component_item_proposals', COMPONENT_ITEM_PROPOSAL_WRITE);

/**
 * Two near places with similar names proposed as one place (#1249): proposed
 * by the pass (`services/sync/mergeProposalFinder.ts`), answered by the
 * curator's writer (`mergeProposalAnswers.ts`) under both places' locks, which
 * the catalogue's answer on Jev's reading goes through too (`sureNearPairs.ts`).
 */
const MERGE_PROPOSAL_WRITE = 'experience_merge_proposals is written by its writer modules only (ADR-0077): the pass in '
  + 'src/services/sync/mergeProposalFinder.ts proposes, and a curator answers through '
  + 'src/controllers/experience/mergeProposalAnswers.ts, taking both places\' LockedExperience tokens.';
const MERGE_PROPOSAL_WRITE_RULES = spelledWriteRules('experience_merge_proposals', MERGE_PROPOSAL_WRITE);

/** Jev's suggestion for the sources card (#1260): `viewSuggestions.ts`. */
const VIEW_SUGGESTION_WRITE = 'experience_view_suggestions is written by its writer module only (ADR-0077): add a named '
  + 'write to src/controllers/experience/viewSuggestions.ts, taking the place\'s LockedExperience token.';
const VIEW_SUGGESTION_WRITE_RULES = spelledWriteRules('experience_view_suggestions', VIEW_SUGGESTION_WRITE);

/** Jev's judgement of a candidate component item (#1272): `componentItemSuggestions.ts`. */
const COMPONENT_ITEM_SUGGESTION_WRITE = 'experience_component_item_suggestions is written by its writer module only '
  + '(ADR-0077): add a named write to src/controllers/experience/componentItemSuggestions.ts, taking the site\'s '
  + 'LockedExperience token.';
const COMPONENT_ITEM_SUGGESTION_WRITE_RULES = spelledWriteRules(
  'experience_component_item_suggestions', COMPONENT_ITEM_SUGGESTION_WRITE,
);

/** Jev's judgement of a hint of where a rough component stands (#1913): `pointHintSuggestions.ts`. */
const POINT_HINT_SUGGESTION_WRITE = 'experience_point_hint_suggestions is written by its writer module only '
  + '(ADR-0077): add a named write to src/controllers/experience/pointHintSuggestions.ts, taking the site\'s '
  + 'LockedExperience token.';
const POINT_HINT_SUGGESTION_WRITE_RULES = spelledWriteRules(
  'experience_point_hint_suggestions', POINT_HINT_SUGGESTION_WRITE,
);

/** Jev's judgement of two near places with similar names (#1249): `mergeProposalSuggestions.ts`. */
const MERGE_SUGGESTION_WRITE = 'experience_merge_suggestions is written by its writer module only (ADR-0077): add a '
  + 'named write to src/controllers/experience/mergeProposalSuggestions.ts, taking the anchor place\'s LockedExperience '
  + 'token.';
const MERGE_SUGGESTION_WRITE_RULES = spelledWriteRules('experience_merge_suggestions', MERGE_SUGGESTION_WRITE);

/** Jev's reading of what a visitor finds at a place (#1768): `visitSuggestions.ts`. */
const VISIT_SUGGESTION_WRITE = 'experience_visit_suggestions is written by its writer module only (ADR-0077): add a '
  + 'named write to src/services/sync/visit/visitSuggestions.ts, taking the place\'s LockedExperience token.';
const VISIT_SUGGESTION_WRITE_RULES = spelledWriteRules('experience_visit_suggestions', VISIT_SUGGESTION_WRITE);

/** Jev's reading of which kind an arriving place belongs to (#2342): `kindSuggestions.ts`. */
const KIND_SUGGESTION_WRITE = 'experience_kind_suggestions is written by its writer module only (ADR-0077): add a '
  + 'named write to src/controllers/experience/kindSuggestions.ts, taking the place\'s LockedExperience token.';
const KIND_SUGGESTION_WRITE_RULES = spelledWriteRules('experience_kind_suggestions', KIND_SUGGESTION_WRITE);

/** A curator's answer whether a place belongs to a planned kind (#2342): `plannedKindAnswers.ts`. */
const PLANNED_KIND_ANSWER_WRITE = 'experience_planned_kind_answers is written by its writer module only (ADR-0077): add '
  + 'a named write to src/controllers/experience/plannedKindAnswers.ts, taking the place\'s LockedExperience token.';
const PLANNED_KIND_ANSWER_WRITE_RULES = spelledWriteRules('experience_planned_kind_answers', PLANNED_KIND_ANSWER_WRITE);

/**
 * A curator's question about a place with nothing to see (#1770): the run's
 * `visitQuestions.ts`, which raises it, and the curator's answer in
 * `visitQuestionController.ts`, under the place's lock.
 */
const VISIT_QUESTION_WRITE = 'experience_visit_questions is written by its writer modules only (ADR-0077): add a '
  + 'named write to src/services/sync/visit/visitQuestions.ts, the run that raises the question, or to '
  + 'src/controllers/experience/visitQuestionController.ts, the curator who answers it.';
const VISIT_QUESTION_WRITE_RULES = spelledWriteRules('experience_visit_questions', VISIT_QUESTION_WRITE);

/**
 * A traveller's visits, their trips and the question a separation asks of a
 * visit (#2653, ADR-0219 decisions 1 and 2): `src/db/visitWriter.ts`, which
 * reads what it writes for under a lock, inside its own statement.
 */
const VISIT_WRITE = 'user_visits, user_visit_trips and separated_visit_questions are written by their writer module only '
  + '(ADR-0069): add a named write to src/db/visitWriter.ts.';
const VISIT_WRITE_RULES = [
  ...spelledWriteRules('user_visits', VISIT_WRITE),
  ...spelledWriteRules('user_visit_trips', VISIT_WRITE),
  ...spelledWriteRules('separated_visit_questions', VISIT_WRITE),
];

/** A curator's answer to one row of a held proposal: `recordHeldAnswers` in `heldDecisions.ts`. */
const HELD_DECISION_WRITE = 'experience_held_decisions is written by its writer module only (ADR-0077): record an answer '
  + 'through recordHeldAnswers in src/controllers/experience/heldDecisions.ts.';
const HELD_DECISION_WRITE_RULES = spelledWriteRules('experience_held_decisions', HELD_DECISION_WRITE);

/**
 * A find's link to the site it came from (#2242): the run's proposal in
 * `findSiteProposals.ts` and the curator's answer in `findSiteLinkWriter.ts`.
 */
const FIND_SITE_LINK_WRITE = 'find_site_links is written by its writer modules only: a run proposes through '
  + 'proposeFindSites in src/services/sync/findSiteProposals.ts, and a curator answers through answerFindSiteLink in '
  + 'src/controllers/experience/findSiteLinkWriter.ts.';
const FIND_SITE_LINK_WRITE_RULES = spelledWriteRules('find_site_links', FIND_SITE_LINK_WRITE);

/**
 * What a curator did, in the curation log (#863): `logCurationAct` and
 * `logCurationActs` in `src/db/curationLogWriter.ts`, which name the
 * membership and its kind on every act about one, so no caller can leave
 * them out.
 */
const CURATION_LOG_WRITE = 'experience_curation_log is written by its writer module only (#863): record an act through '
  + 'logCurationAct or logCurationActs in src/db/curationLogWriter.ts, naming the membership and its kind where the act '
  + 'is about one.';
const CURATION_LOG_WRITE_RULES = spelledWriteRules('experience_curation_log', CURATION_LOG_WRITE);

/**
 * A run's record of what it proposed, its change rows and their field rows,
 * written once and never rewritten (a changeset is what happened, ADR-0020):
 * `recordSyncChanges` in `src/services/sync/changeRecorder.ts`, and the specs'
 * `insertChange`, which writes a fixture the same way.
 */
const SYNC_CHANGE_WRITE = 'experience_sync_changes and experience_sync_change_fields are written by their writer module '
  + 'only (ADR-0077): a run records its changes through recordSyncChanges in src/services/sync/changeRecorder.ts, '
  + 'and nothing rewrites them.';
const SYNC_CHANGE_WRITE_RULES = [
  ...spelledWriteRules('experience_sync_changes', SYNC_CHANGE_WRITE),
  ...spelledWriteRules('experience_sync_change_fields', SYNC_CHANGE_WRITE),
];

/**
 * A place's membership in a kind: the curator's writes in
 * `src/controllers/experience/membershipWriter.ts`, under the place's
 * `LockedExperience` token; the run's upsert (`experienceUpsert.ts`, which
 * writes the place and its membership in one statement), the admission sweep
 * (`admission.ts`) and its questions about a curator's pin (`pinQuestion.ts`),
 * a serial site's part's item and the site's view of it on its record
 * (`src/db/partFieldsWriter.ts`, ADR-0156), a cast's record in its work
 * (`src/db/castWriter.ts`, ADR-0232 decision 4), a World Heritage site's
 * line records (`src/services/sync/componentLineWriter.ts`), the verified pass a new content retires
 * (`curationDecay.ts`), the held proposal's pointer (`heldProposalPointer.ts`)
 * and the records of Wikidata part-of statements (`statementPartWriter.ts`,
 * #2125); and the seed.
 *
 * The table is named through `MEMBERSHIPS` (`src/db/membership.ts`) far more
 * often than it is spelled, so the verb is read at the end of the literal part
 * before an interpolation, in a template that interpolates `MEMBERSHIPS`. A
 * selector cannot pair a literal part with the expression after it, so a
 * template that interpolates both `MEMBERSHIPS` and another table right after a
 * verb is read as a membership write too; none does. A row lock
 * (`FOR UPDATE`, `FOR NO KEY UPDATE`) and an upsert's `DO UPDATE` end the same
 * way and are not writes to the table, so the lookbehind lets them pass.
 */
const MEMBERSHIP_WRITE = 'source_records is written by its writer modules only (ADR-0077): add a named write '
  + 'to src/controllers/experience/membershipWriter.ts, taking the place\'s LockedExperience token.';
const MEMBERSHIP_WRITE_RULES = [
  ...spelledWriteRules('source_records', MEMBERSHIP_WRITE),
  {
    selector: "TemplateLiteral:has(> Identifier[name='MEMBERSHIPS']) > TemplateElement[tail=false]"
      + `[value.raw=/(?<!\\b(FOR(\\s+NO\\s+KEY)?|DO)\\s+)\\b${GATE_WRITE_VERBS}\\s*$/i]`,
    message: MEMBERSHIP_WRITE,
  },
];

/**
 * The part-of relation is derived from the records that claim it (ADR-0198
 * decision 5): `parts_follow_records()`, a trigger on `source_records`, is its
 * one writer, so no module writes it. A part is made, moved or taken out by a
 * record in its whole: the World Heritage run's `writeComponentLines`
 * (`componentLineWriter.ts`), a merge's record moves (`membershipWriter.ts`).
 */
const PART_WRITE = 'experience_parts is written by nothing but the trigger that derives it from the records (parts_follow_records, '
  + 'ADR-0198): write the record in the whole instead, through src/controllers/experience/membershipWriter.ts.';
const PART_WRITE_RULES = spelledWriteRules('experience_parts', PART_WRITE);

/** What the response-shape rule says. */
const RESPONSE_SHAPE = [
  'A success body is sent through respond(res, Schema, body) from src/api/respond.ts, with its schema in src/api/responses/,',
  'and a stream\'s event through writeEvent(res, Schema, event) (ADR-0066): the web\'s types are generated from those schemas,',
  'so a body sent around them is a shape nothing declares. An endpoint no client calls yet is exempted line by line with the',
  'issue that decides it.',
].join(' ');

/**
 * The response-shape entries: a bare `res.json(…)`, and a `.json(…)` after a
 * literal 2xx status; and the same two with `send` when its argument is an
 * object or array literal, which Express sends as JSON. An error answer
 * (`res.status(404).json(…)`, or a status held in a variable, as the curator
 * writers' refusals are) is not a success body and passes, and so is a `send`
 * of a name, a string or a Buffer — the admin images' PNG — whose type a
 * selector cannot read. Keyed on a receiver named `res`, as every handler in
 * this codebase names it, so an outbound `fetch` answer's `response.json()` is
 * not read as one.
 */
const JSON_LITERAL = '[arguments.0.type=/^(ObjectExpression|ArrayExpression)$/]';
const AFTER_2XX = "[callee.object.callee.property.name='status']"
  + '[callee.object.arguments.0.value>=200][callee.object.arguments.0.value<300]';
const RESPONSE_SHAPE_RULES = [
  {
    selector: "CallExpression[callee.object.name='res'][callee.property.name='json']",
    message: RESPONSE_SHAPE,
  },
  {
    selector: `CallExpression[callee.property.name='json']${AFTER_2XX}`,
    message: RESPONSE_SHAPE,
  },
  {
    selector: `CallExpression[callee.object.name='res'][callee.property.name='send']${JSON_LITERAL}`,
    message: RESPONSE_SHAPE,
  },
  {
    selector: `CallExpression[callee.property.name='send']${AFTER_2XX}${JSON_LITERAL}`,
    message: RESPONSE_SHAPE,
  },
];

/**
 * What services/ may import (#1130). The layers run routes → controllers →
 * services → db, so a module under services/ never reaches up into
 * controllers/: what it needs from there moves down, or the module moves up.
 * And OpenCV is loaded once, by controllers/admin/wvImportMatchJsBranch.ts,
 * onto globalThis.__cv; a value import of it below that module would load the
 * WASM build in every spec that reaches the importer, and its thenable hangs
 * vitest. A type import is erased and stays allowed. `no-restricted-imports`
 * reads static imports and re-exports only; a dynamic `import()` is beyond it.
 */
const SERVICE_LAYER_IMPORTS = {
  patterns: [{
    regex: '^(\\.\\./)+controllers/',
    message: 'services/ sits below controllers/ (#1130): move what is needed into services/, or move this module up.',
  }],
  paths: [{
    name: '@techstark/opencv-js',
    allowTypeImports: true,
    message: 'OpenCV is loaded once, by controllers/admin/wvImportMatchJsBranch.ts, onto globalThis.__cv; a value import '
      + 'here loads it in every spec that reaches this module, and its thenable hangs vitest.',
  }],
};

/**
 * Who may compute a region's geometry (#1658, ADR-0122): the world view's run
 * is imported by the dump worker's entry alone, the region pipeline it runs by
 * that run alone, and the editor's single-region recompute by its stream.
 */
const GEOMETRY_COMPUTE_IMPORTS = {
  patterns: [
    {
      regex: '(^|/)computationRun(\\.js)?$',
      message: 'A world view\'s geometry computation runs in the dump worker (ADR-0122): queue it in the ledger (computationLedger.ts); only worker.ts starts the run.',
    },
    {
      regex: '(^|/)geometryComputeSingle(\\.js)?$',
      message: 'A region\'s geometry is computed only by an explicit admin action (#1658): the worker\'s run (computationRun.ts) or the editor\'s stream (geometryComputeSSE.ts).',
    },
    {
      regex: '(^|/)geometryCompute(\\.js)?$',
      importNames: ['recomputeRegionGeometry'],
      message: 'A region\'s geometry is computed only by an explicit admin action (#1658): the worker\'s run (computationRun.ts) or the editor\'s stream (geometryComputeSSE.ts).',
    },
  ],
};

/** What the error-text rule says. */
const ERROR_TEXT = [
  'An error\'s own text does not reach a caller: a driver, an HTTP client or a model SDK puts table and column names, URLs',
  'and internals there, and a client that shows it teaches the product to show whatever a library threw (#1021, Security',
  'Rule 5). Answer a sentence written for the reader and log the error with console.error; a cause the reader can act on is',
  'named by a code of its own, the way the AI routes name quota_exceeded.',
].join(' ');

/**
 * Where an answer leaves a handler: a response body (`json`, `send`,
 * `respond`), a redirect's address, a stream's event (`sendEvent`,
 * `writeEvent`, bare or as a method), and the status a progress poll reads
 * (`status`, `statusMessage`). In each of them an error's `.message`, or the
 * error turned into a string (`String(err)`, `err.toString()`, or `${err}` in
 * a template), is the internal text this rule keeps out. The string cases read
 * the error by its name (`e`, `err`, `error`, `mapErr`, `recordError`), since
 * `String(id)` in a body is an ordinary value. A value read into a variable
 * first is out of a selector's reach; the handlers write the sentence in place,
 * and review holds the rest.
 */
const ANSWER_CONTEXTS = [
  "CallExpression[callee.property.name=/^(json|send|redirect)$/]",
  "CallExpression[callee.name=/^(respond|sendEvent|writeEvent)$/]",
  "CallExpression[callee.property.name=/^(sendEvent|writeEvent)$/]",
  "AssignmentExpression[left.property.name=/^(status|statusMessage)$/]",
];
const ERROR_TEXT_RULES = ANSWER_CONTEXTS.flatMap(context => [
  { selector: `${context} MemberExpression[property.name='message']`, message: ERROR_TEXT },
  { selector: `${context} CallExpression[callee.name='String'][arguments.0.name=/^(e|err|error|\\w+(Err|Error))$/]`, message: ERROR_TEXT },
  { selector: `${context} TemplateLiteral > Identifier[name=/^(e|err|error|\\w+(Err|Error))$/]`, message: ERROR_TEXT },
  { selector: `${context} CallExpression[callee.property.name='toString'][callee.object.name=/^(e|err|error|\\w+(Err|Error))$/]`, message: ERROR_TEXT },
]);

/** What the outside-answer rule says. */
const OUTSIDE_ANSWER = [
  'An outside service\'s answer is read by src/services/outsideAnswer.ts (#3389): readJsonAnswer with a schema of the fields',
  'the client reads, readTextAnswer or readBytesAnswer, each with the service\'s name and the most it may send. A body read',
  'here is taken in whole, whatever its size, and a cast of it checks nothing. A refusal\'s text is readRefusalText.',
].join(' ');

/**
 * A response's body read whole: `response.json()` and its siblings, which take
 * no argument, while Express's `res.json(body)` takes one. Read by the method's
 * name, so any receiver counts; `express.json()`, which parses a request, is
 * the one zero-argument call of the name that is not a body read.
 */
const OUTSIDE_ANSWER_RULES = [{
  selector: 'CallExpression[arguments.length=0]:not([callee.object.name=\'express\'])'
    + '[callee.property.name=/^(json|text|arrayBuffer|blob|bytes|formData)$/]',
  message: OUTSIDE_ANSWER,
}];

/**
 * A derivation of the catalogue asked by hand (ADR-0283 decision 2.3, #3351).
 * What hangs on a row is derived by the commit of the write that changed it:
 * the trigger on the row marks, and the commit derives once, whatever the
 * writer. A call beside the write is work done twice, and the writer that
 * forgets it is a stale row, so a statement naming one is refused. Two modules
 * are left out, each of its own family: Region Assignment
 * (`regionAssignmentService.ts`), which places a whole world view again though
 * no row of it changed, and the near-places drain (`mergeProposalFinder.ts`),
 * which derives what lies within what for all the places it paired at once.
 * Read by the call's name and its bracket, in a string or a template: a
 * comment and a message's prose may name one. A name put together from parts is
 * out of a selector's reach.
 */
function derivationCallRules(names) {
  const text = `/\\b(${names})\\s*\\(/i`;
  const message = 'What hangs on a row is derived at the commit of the write that changed it (ADR-0283, docs/tech/geometry-columns.md § A place\'s ground): '
    + 'write the row and leave the derivation to its triggers. Where the same transaction reads what a place\'s regions become, ask for the commit\'s work early with settle_place_ground().';
  return [
    { selector: `TemplateElement[value.raw=${text}]`, message },
    { selector: `Literal[value=${text}]`, message },
  ];
}
const PLACEMENT_DERIVATIONS = 'refresh_place_shape_regions|refresh_place_regions|refresh_place_named_regions|refresh_place_border_leaves';
/**
 * What no write of a row is behind, so something has to ask: the commit's own
 * work asked early, a day that came (`standingSweep.ts`) and the scores' pass,
 * which ranks every membership against all others (`crowding.ts`). And
 * `refresh_tokens`, a table, whose column list opens with the same bracket.
 */
const ASKED_DERIVATIONS = 'settle_place_ground|refresh_standing_due|refresh_crowding|refresh_tokens';
const PLACEMENT_CALL_RULES = derivationCallRules(PLACEMENT_DERIVATIONS);
const LIES_WITHIN_CALL_RULES = derivationCallRules('refresh_lies_within');
/** Every other derivation of the schema, by the verb it is named with, so one added later is refused unlisted. */
const DERIVATION_CALL_RULES = derivationCallRules(
  `(?!(${ASKED_DERIVATIONS}|${PLACEMENT_DERIVATIONS}|refresh_lies_within)\\b)(refresh|settle|recount|mark)_[a-z_]+`);

/**
 * Every family of `no-restricted-syntax` entries a source file answers to, in
 * one list. ESLint's flat config replaces a rule's options block by block and
 * never merges them, so a module exempt from one family has to restate every
 * other; `restrictedSyntaxWithout` builds that restatement from this list, and
 * a family added here reaches every block at once, exemptions included.
 */
const SOURCE_RULE_FAMILIES = [
  TRANSACTION_RULES, RESPONSE_SHAPE_RULES, ERROR_TEXT_RULES, READER_PREDICATE_RULES, STANDING_READ_RULES, LISTING_READ_RULES,
  EXPERIENCE_WRITE_RULES, WORK_WRITE_RULES, REGION_WRITE_RULES, REGION_PERIOD_WRITE_RULES,
  CONFLICT_DECISION_WRITE_RULES, HELD_DECISION_WRITE_RULES, SYNC_CHANGE_WRITE_RULES, MEMBERSHIP_WRITE_RULES,
  PART_WRITE_RULES, PLACE_PERIOD_WRITE_RULES, LINK_PERIOD_WRITE_RULES, HERITAGE_WRITE_RULES, SUBJECT_WRITE_RULES, MAKER_WRITE_RULES, LISTING_WRITE_RULES, TIME_PROPOSAL_WRITE_RULES, SEASON_WRITE_RULES, RELATION_WRITE_RULES, SERIES_QUESTION_WRITE_RULES, UNPLACED_WORK_WRITE_RULES, BORDER_ANSWER_WRITE_RULES, BORDER_LEAVES_WRITE_RULES, RECORD_GEOMETRY_WRITE_RULES, RECORD_ADDRESS_WRITE_RULES, PERSON_PORTRAIT_WRITE_RULES, WEBSITE_WRITE_RULES,
  VIEW_CHOICE_WRITE_RULES, VIEW_SUGGESTION_WRITE_RULES,
  COMPONENT_ITEM_PROPOSAL_WRITE_RULES,
  COMPONENT_ITEM_SUGGESTION_WRITE_RULES, POINT_HINT_SUGGESTION_WRITE_RULES, MERGE_PROPOSAL_WRITE_RULES,
  MERGE_SUGGESTION_WRITE_RULES,
  VISIT_SUGGESTION_WRITE_RULES, VISIT_QUESTION_WRITE_RULES, FIND_SITE_LINK_WRITE_RULES,
  KIND_SUGGESTION_WRITE_RULES, PLANNED_KIND_ANSWER_WRITE_RULES, CURATION_LOG_WRITE_RULES, VISIT_WRITE_RULES,
  ROUTE_REGISTRY_RULES, OUTSIDE_ANSWER_RULES,
  PLACEMENT_CALL_RULES, LIES_WITHIN_CALL_RULES, DERIVATION_CALL_RULES,
];

/** Every family that closes a table's list of writers, for the seed, which writes them all. */
const TABLE_WRITE_FAMILIES = [
  EXPERIENCE_WRITE_RULES, WORK_WRITE_RULES, REGION_WRITE_RULES, REGION_PERIOD_WRITE_RULES,
  CONFLICT_DECISION_WRITE_RULES, HELD_DECISION_WRITE_RULES, SYNC_CHANGE_WRITE_RULES, MEMBERSHIP_WRITE_RULES,
  PART_WRITE_RULES, PLACE_PERIOD_WRITE_RULES, LINK_PERIOD_WRITE_RULES, HERITAGE_WRITE_RULES, SUBJECT_WRITE_RULES, MAKER_WRITE_RULES, LISTING_WRITE_RULES, TIME_PROPOSAL_WRITE_RULES, SEASON_WRITE_RULES, RELATION_WRITE_RULES, SERIES_QUESTION_WRITE_RULES, UNPLACED_WORK_WRITE_RULES, BORDER_ANSWER_WRITE_RULES, BORDER_LEAVES_WRITE_RULES, RECORD_GEOMETRY_WRITE_RULES, RECORD_ADDRESS_WRITE_RULES, PERSON_PORTRAIT_WRITE_RULES, WEBSITE_WRITE_RULES,
  VIEW_CHOICE_WRITE_RULES, VIEW_SUGGESTION_WRITE_RULES,
  COMPONENT_ITEM_PROPOSAL_WRITE_RULES,
  COMPONENT_ITEM_SUGGESTION_WRITE_RULES, POINT_HINT_SUGGESTION_WRITE_RULES, MERGE_PROPOSAL_WRITE_RULES,
  MERGE_SUGGESTION_WRITE_RULES,
  VISIT_SUGGESTION_WRITE_RULES, VISIT_QUESTION_WRITE_RULES, FIND_SITE_LINK_WRITE_RULES,
  KIND_SUGGESTION_WRITE_RULES, PLANNED_KIND_ANSWER_WRITE_RULES, CURATION_LOG_WRITE_RULES, VISIT_WRITE_RULES,
];

/**
 * No reader or curator route names a workbench table (ADR-0124): a deployment
 * of the serving tables leaves the workbench behind, so a route that read one
 * would answer on nothing there. The tables are those `TABLE_TIERS`
 * (`src/db/tableTiers.ts`) gives the workbench tier, read from it rather than
 * listed here, so the registry is the one place a table's tier is said. An
 * admin route (a dump build, a sync, the catalogue checks) reads them, and so
 * do the source runs.
 * A build's `_next` copy of one is refused with it, and the match ignores
 * case, as Postgres does for an unquoted name.
 *
 * The rule is the core `no-restricted-syntax` under a name of its own, since
 * that rule's options are replaced block by block (`restrictedSyntaxWithout`)
 * and a family scoped to the route modules would be lost from or leak into
 * the writer modules' blocks.
 */
const WORKBENCH_TABLES = [...readFileSync(new URL('./src/db/tableTiers.ts', import.meta.url), 'utf8')
  .matchAll(/^ {2}(\w+): 'workbench',$/gm)].map(match => match[1]);
if (WORKBENCH_TABLES.length === 0) throw new Error('eslint.config.mjs: TABLE_TIERS gives no table the workbench tier');
const WORKBENCH_TABLE_TEXT = `/\\b(workbench\\.)?(${WORKBENCH_TABLES.join('|')})(_next)?\\b/i`;
const WORKBENCH_TABLE_MESSAGE = 'A reader or curator route names no workbench table (ADR-0124): a workbench table is read by the source runs and the admin routes. Precompute what a reader needs into a serving table, or, where a reader already reads it, give the table the serving tier.';
const WORKBENCH_TABLE_RULES = [
  { selector: `TemplateElement[value.raw=${WORKBENCH_TABLE_TEXT}]`, message: WORKBENCH_TABLE_MESSAGE },
  { selector: `Literal[value=${WORKBENCH_TABLE_TEXT}]`, message: WORKBENCH_TABLE_MESSAGE },
];
const tiers = { rules: { 'no-workbench-tables': builtinRules.get('no-restricted-syntax') } };

/**
 * The backend's text a person reads as it was written (#2433,
 * docs/tech/interface-writing.md § Text the backend sends), held to the same
 * rules as the web app's by the same lint. Two readings:
 * - **whole modules**: a dump's description and a build's messages, a run's
 *   refusal reasons, notes and status, the Catalogue Checks' titles and
 *   meanings, the answers of the error handler and the sign-in refusals. Every
 *   string that reads as prose is measured, SQL, SPARQL and logs aside.
 * - **answers alone**: the controllers and the world-view import's progress,
 *   which also hold prompts and identifiers. Only an error answer
 *   (`SCREEN_CALLS`) and a string given to a text property (`statusMessage`,
 *   `message`, `reason`…) is measured.
 * A module whose text a screen shows joins the first list. A module named in
 * the allowance carries its count of breaches until the slice of #1506 rewrites it.
 */
const SCREEN_TEXT_MODULES = [
  'src/services/dumps/**/*.ts',
  'src/worker.ts',
  'src/services/sync/**/*.ts',
  'src/controllers/admin/dataAssertions/**/*.ts',
  'src/controllers/admin/dataAssertionsController.ts',
  'src/controllers/admin/catalogueCoverage/report.ts',
  'src/middleware/errorHandler.ts',
  'src/auth/strategies/oauthRefusals.ts',
  'src/controllers/experience/tripMisfit.ts',
];
const SCREEN_ANSWER_MODULES = [
  'src/controllers/**/*.ts',
  'src/services/worldViewImport/**/*.ts',
  'src/services/wikivoyageExtract/**/*.ts',
];
const SCREEN_CALLS = ['badRequest', 'notFound', 'createError', 'failure', 'conflict', 'forbidden', 'Refusal', 'ReaderFacingError'];

/** The `no-restricted-syntax` setting of every family but the ones named. */
function restrictedSyntaxWithout(...allowed) {
  for (const family of allowed) {
    if (!SOURCE_RULE_FAMILIES.includes(family)) throw new Error('restrictedSyntaxWithout: not a family of SOURCE_RULE_FAMILIES');
  }
  return ['error', ...SOURCE_RULE_FAMILIES.filter(family => !allowed.includes(family)).flat()];
}

export default [
  {
    ignores: ['dist/', 'node_modules/'],
  },
  // Base config for all TypeScript files
  ...tseslint.configs['flat/recommended'],
  // Security rules
  security.configs.recommended,
  // Code quality rules (cognitive complexity, dead code, redundant patterns)
  sonarjs.configs.recommended,
  {
    files: ['src/**/*.ts'],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
      },
      globals: {
        ...globals.node,
      },
    },
    rules: {
      // Relax rules that conflict with common patterns
      '@typescript-eslint/no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
      }],
      // Allow explicit any sparingly (warn instead of error)
      '@typescript-eslint/no-explicit-any': 'warn',
      // Security: keep most as warnings, escalate critical ones to errors
      'security/detect-object-injection': 'off', // Too many false positives with TypeScript
      'security/detect-non-literal-fs-filename': 'warn',
      'security/detect-eval-with-expression': 'error',
      'security/detect-no-csrf-before-method-override': 'error',
      'security/detect-child-process': 'warn',
      // The "split now" line of docs/tech/development-guide.md § Keep Files
      // Small, in this rule's measure: lines of code, blank and comment lines
      // skipped, because the repo asks for dense explanatory comments and a
      // raw-line cap would tax exactly those. The guide states this number
      // and names this entry, so a change here is a change there too (#530).
      // No hand-written file is exempt: the list of files that were over it
      // when it was set is gone (#933), and a file that would need an entry
      // is a file to split first. The one relaxation is the generated schema
      // below, whose length is the schema's.
      'max-lines': ['error', { max: 800, skipBlankLines: true, skipComments: true }],
      // The pinned-transaction rule, documented at its entries in
      // TRANSACTION_RULES above; the rest join it for everything but the
      // specs, in the block below.
      'no-restricted-syntax': ['error', ...TRANSACTION_RULES],
      // SonarJS: disable genuine false positives only
      'sonarjs/pseudo-random': 'off', // Math.random is fine for non-crypto uses (e.g., jitter)
      'sonarjs/no-clear-text-protocols': 'off', // False positives on example/docs URLs
    },
  },
  // Every answer a handler sends is one a schema declares (ADR-0066, #993),
  // none carries an error's own text (#1021), and every route is declared
  // (ADR-0071).
  // The specs are left out, since a fixture app's handler is not an endpoint,
  // and so is respond.ts, which is where the body is finally written.
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/*.test.ts', 'src/api/respond.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(),
    },
  },
  // The two readers of answers that are not an outside service's (#3389):
  // cv-python is this product's own container, and the gold standard's check
  // reads this product's own API.
  {
    files: ['src/services/cv/pythonCvClient.ts', 'src/services/goldStandard/publicReads.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(OUTSIDE_ANSWER_RULES),
    },
  },
  // The two modules the reader predicates are spelled in (#791): every entry
  // above but that one, since a later block's options replace an earlier one's.
  {
    files: ['src/db/readerPredicates.ts', 'src/db/membership.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(READER_PREDICATE_RULES),
    },
  },
  // The one question about a day (#3352), and the modules that read a listing
  // for something else, each for the reason LISTING_READERS gives.
  {
    files: ['src/db/readDays.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(STANDING_READ_RULES, LISTING_READ_RULES),
    },
  },
  {
    files: Object.keys(LISTING_READERS),
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(LISTING_READ_RULES),
    },
  },
  // The modules that write `experiences` (ADR-0069): every entry above but
  // the write rule, for the same reason.
  {
    files: [
      'src/db/experienceWriter.ts',
    ],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(EXPERIENCE_WRITE_RULES),
    },
  },
  // A serial site's part's own fields and its record's item (ADR-0156), and a
  // cast's place and its record in its work (ADR-0232 decision 4), whose
  // writers name both tables.
  {
    files: ['src/db/partFieldsWriter.ts', 'src/db/castWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(EXPERIENCE_WRITE_RULES, MEMBERSHIP_WRITE_RULES),
    },
  },
  // The run's upsert, whose one statement writes the place and its membership
  // together, a World Heritage site's line writer, which writes a line's
  // record and the part it makes, and the picture repair, which writes a found
  // picture on the place and as its source's accepted one: both lists name
  // them, and a file matches one block of these.
  {
    files: [
      'src/services/sync/experienceUpsert.ts', 'src/services/sync/componentLineWriter.ts',
      'src/services/sync/pictureRepair.ts',
    ],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(EXPERIENCE_WRITE_RULES, MEMBERSHIP_WRITE_RULES),
    },
  },
  // The modules that write `treasures` and `experience_treasures` (ADR-0069,
  // #1072), the same way.
  {
    files: [
      'src/controllers/experience/workWriter.ts',
      'src/services/sync/museum/treasureWriter.ts',
      'src/services/sync/museum/linkWithdrawal.ts',
      'src/services/sync/museum/linkCopies.ts',
    ],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(WORK_WRITE_RULES),
    },
  },
  // The modules that write `regions` (ADR-0069, #1073), the same way; the
  // writer alone writes a region's period (#2891).
  {
    files: ['src/db/regionWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(REGION_WRITE_RULES, REGION_PERIOD_WRITE_RULES),
    },
  },
  {
    files: [
      'src/controllers/worldView/geometryCompute.ts',
      'src/controllers/worldView/geometryComputeSSE.ts',
      'src/controllers/worldView/geometryComputeSingle.ts',
      'src/controllers/worldView/computeSingleMemberFastPath.ts',
      'src/services/hull/generator.ts',
    ],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(REGION_WRITE_RULES),
    },
  },
  // The curation gate's writers (ADR-0077 decision 4, #1148), the same way:
  // a conflict answer, a held answer, a run's record of its changes, and a
  // place's membership in a kind.
  {
    files: ['src/controllers/experience/conflictDecisions.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(CONFLICT_DECISION_WRITE_RULES),
    },
  },
  {
    files: ['src/controllers/experience/heldDecisions.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(HELD_DECISION_WRITE_RULES),
    },
  },
  {
    files: ['src/db/placePeriodsWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(PLACE_PERIOD_WRITE_RULES),
    },
  },
  {
    files: ['src/db/heritageWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(HERITAGE_WRITE_RULES),
    },
  },
  {
    files: ['src/db/subjectWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(SUBJECT_WRITE_RULES),
    },
  },
  {
    files: ['src/db/linkPeriodsWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(LINK_PERIOD_WRITE_RULES),
    },
  },
  {
    files: ['src/db/makerWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(MAKER_WRITE_RULES),
    },
  },
  {
    files: ['src/db/listingWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(LISTING_WRITE_RULES, LISTING_READ_RULES),
    },
  },
  {
    files: ['src/db/timeProposalWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(TIME_PROPOSAL_WRITE_RULES),
    },
  },
  {
    files: ['src/db/recordGeometryWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(RECORD_GEOMETRY_WRITE_RULES),
    },
  },
  {
    files: ['src/db/recordAddressWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(RECORD_ADDRESS_WRITE_RULES),
    },
  },
  {
    files: ['src/db/personPortraitWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(PERSON_PORTRAIT_WRITE_RULES),
    },
  },
  {
    files: ['src/db/websiteWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(WEBSITE_WRITE_RULES),
    },
  },
  {
    files: ['src/db/relationWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(RELATION_WRITE_RULES),
    },
  },
  {
    files: ['src/db/seasonWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(SEASON_WRITE_RULES),
    },
  },
  {
    files: ['src/db/seriesQuestionWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(SERIES_QUESTION_WRITE_RULES),
    },
  },
  {
    files: ['src/db/unplacedWorkWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(UNPLACED_WORK_WRITE_RULES),
    },
  },
  {
    files: ['src/db/borderAnswerWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(BORDER_ANSWER_WRITE_RULES),
    },
  },
  {
    files: ['src/controllers/experience/viewChoices.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(VIEW_CHOICE_WRITE_RULES),
    },
  },
  {
    files: ['src/controllers/experience/viewSuggestions.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(VIEW_SUGGESTION_WRITE_RULES),
    },
  },
  {
    files: ['src/controllers/experience/componentItemAnswers.ts', 'src/services/sync/componentItemFinder.ts',
      'src/services/sync/heldItems.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(COMPONENT_ITEM_PROPOSAL_WRITE_RULES),
    },
  },
  {
    files: ['src/controllers/experience/mergeProposalAnswers.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(MERGE_PROPOSAL_WRITE_RULES),
    },
  },
  // The pass that proposes, and derives what lies within what for all it paired.
  {
    files: ['src/services/sync/mergeProposalFinder.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(MERGE_PROPOSAL_WRITE_RULES, LIES_WITHIN_CALL_RULES),
    },
  },
  // Region Assignment places a whole world view again, though no row of it changed.
  {
    files: ['src/services/sync/regionAssignmentService.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(PLACEMENT_CALL_RULES),
    },
  },
  {
    files: ['src/controllers/experience/componentItemSuggestions.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(COMPONENT_ITEM_SUGGESTION_WRITE_RULES),
    },
  },
  {
    files: ['src/controllers/experience/pointHintSuggestions.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(POINT_HINT_SUGGESTION_WRITE_RULES),
    },
  },
  {
    files: ['src/controllers/experience/mergeProposalSuggestions.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(MERGE_SUGGESTION_WRITE_RULES),
    },
  },
  {
    files: ['src/services/sync/visit/visitSuggestions.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(VISIT_SUGGESTION_WRITE_RULES),
    },
  },
  {
    files: ['src/controllers/experience/kindSuggestions.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(KIND_SUGGESTION_WRITE_RULES),
    },
  },
  {
    files: ['src/controllers/experience/plannedKindAnswers.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(PLANNED_KIND_ANSWER_WRITE_RULES),
    },
  },
  {
    files: ['src/services/sync/visit/visitQuestions.ts', 'src/controllers/experience/visitQuestionController.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(VISIT_QUESTION_WRITE_RULES),
    },
  },
  {
    files: ['src/db/visitWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(VISIT_WRITE_RULES),
    },
  },
  {
    files: ['src/services/sync/findSiteProposals.ts', 'src/controllers/experience/findSiteLinkWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(FIND_SITE_LINK_WRITE_RULES),
    },
  },
  {
    files: ['src/services/sync/changeRecorder.ts', 'src/testSupport/changes.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(SYNC_CHANGE_WRITE_RULES),
    },
  },
  {
    files: ['src/db/curationLogWriter.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(CURATION_LOG_WRITE_RULES),
    },
  },
  {
    files: [
      'src/controllers/experience/membershipWriter.ts',
      'src/db/acceptedReadings.ts',
      'src/services/sync/admission.ts',
      'src/services/sync/curationDecay.ts',
      'src/services/sync/heldProposalPointer.ts',
      'src/services/sync/missingDetection.ts',
      'src/services/sync/pinQuestion.ts',
      'src/services/sync/statementPartWriter.ts',
    ],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(MEMBERSHIP_WRITE_RULES),
    },
  },
  // The seed writes the catalogue's tables, as the fixture it is.
  {
    files: ['src/db/seed/**/*.ts'],
    rules: {
      'no-restricted-syntax': restrictedSyntaxWithout(...TABLE_WRITE_FAMILIES),
    },
  },
  // services/ never imports from controllers/, and loads no OpenCV of its
  // own (SERVICE_LAYER_IMPORTS above). Specs included: a spec under
  // services/ that needs a controller belongs beside that controller.
  {
    files: ['src/services/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', SERVICE_LAYER_IMPORTS],
    },
  },
  // A region's geometry is computed only by an admin's explicit action
  // (#1658, ADR-0122): a world view's computation by the dump worker, which
  // takes what the panel queued, and one region by the editor's stream. The
  // modules that compute are imported by those two and nothing else, so no
  // other code path, a read or a write, computes one as a side effect.
  // services/ is held by SERVICE_LAYER_IMPORTS already, since every one of
  // these modules is a controller.
  {
    files: ['src/**/*.ts'],
    ignores: [
      'src/services/**',
      'src/**/*.test.ts',
      'src/worker.ts',
      'src/controllers/worldView/computationRun.ts',
      'src/controllers/worldView/geometryComputeSSE.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', GEOMETRY_COMPUTE_IMPORTS],
    },
  },
  // The reader and curator routes name no workbench table (WORKBENCH_TABLE_RULES
  // above); the admin controllers and routes are left out.
  {
    files: ['src/controllers/**/*.ts', 'src/routes/**/*.ts'],
    ignores: ['src/controllers/admin/**', 'src/routes/admin*.ts', 'src/**/*.test.ts'],
    plugins: { tiers },
    rules: {
      'tiers/no-workbench-tables': ['error', ...WORKBENCH_TABLE_RULES],
    },
  },
  // The one file nobody writes: `schema.generated.ts` is the schema's
  // relations rendered by src/db/generateSchemaTypes.ts (ADR-0064), and its
  // length is the schema's, not a sign of a file to split.
  {
    files: ['src/db/schema.generated.ts'],
    rules: {
      'max-lines': 'off',
    },
  },
  // The repository's own scripts (#655): plain ESM run by Node from the root.
  // This config is where they are linted because the backend unit lane is
  // where their specs already run (vitest.config.ts includes
  // ../scripts/**/*.test.mjs). The pattern names the root's `scripts/`, so it
  // matches only when ESLint runs from the root with this file as --config,
  // which makes the root the base path: `npm run lint:scripts`. Run from
  // backend/, as `npm run lint` is, nothing here matches.
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      // The same reading as src/ above, plus the rest siblings: the scripts
      // drop variables from an environment they pass on by destructuring them
      // away (`const { GIT_DIR, ...env } = process.env`).
      '@typescript-eslint/no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        ignoreRestSiblings: true,
      }],
      // Every index is one of the script's own keys (a gate id, an input
      // class, a lane name) or a field of a report it reads; none is a
      // request's.
      'security/detect-object-injection': 'off',
      // A script's job is to read and write the repository's own files and
      // reports, at paths built from the repository's layout and its own
      // arguments; the rule would fire on every fs call with nothing to say.
      'security/detect-non-literal-fs-filename': 'off',
      // git, docker, npm and node are found on PATH by design: the scripts run
      // on a developer's machine and on CI runners, whose tool locations differ.
      'sonarjs/no-os-command-from-path': 'off',
      // Every pattern here reads the repository's own files, a tool's report or
      // a spec's fixture; none sees text from outside, so backtracking has no
      // attacker to serve.
      'sonarjs/slow-regex': 'off',
      'sonarjs/super-linear-regex': 'off',
      'security/detect-unsafe-regex': 'off',
      // The same ceiling as src/.
      'max-lines': ['error', { max: 800, skipBlankLines: true, skipComments: true }],
      // Plain JavaScript has no type checker to say a name is not in scope, so
      // a helper left behind when code moves between modules would surface
      // only as a ReferenceError on the path that calls it — often an error
      // path no spec walks.
      'no-undef': 'error',
    },
  },
  // The backend's screen text (SCREEN_TEXT_MODULES above); a spec's strings are fixtures.
  {
    files: SCREEN_ANSWER_MODULES,
    ignores: ['src/**/*.test.ts', ...SCREEN_TEXT_MODULES],
    plugins: { 'screen-text': screenText },
    rules: { 'screen-text/guideline': ['error', { prose: false, calls: SCREEN_CALLS, countRecords: true, allow: SCREEN_TEXT_ALLOWANCE }] },
  },
  {
    files: SCREEN_TEXT_MODULES,
    // The admission register's derivations are the repository's record of each bar, in no answer.
    ignores: ['src/**/*.test.ts', 'src/**/*.fixtures.ts', 'src/services/sync/places/admissionRegister.ts'],
    plugins: { 'screen-text': screenText },
    rules: { 'screen-text/guideline': ['error', { calls: SCREEN_CALLS, countRecords: true, allow: SCREEN_TEXT_ALLOWANCE }] },
  },
];
