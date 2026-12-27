/**
 * The lint rules that hold the catalogue's reads and writes to their one
 * spelling (#791, ADR-0069): a reader predicate is composed from
 * `db/readerPredicates.ts` or `db/membership.ts`, and `experiences`,
 * a venue's works, `regions` and a place's periods are written only by
 * their writer modules, a region's period by its one writer (#2891); and what
 * hangs on a row is derived by the commit, never asked by a writer (#3351).
 *
 * Asserted against the repo's own `eslint.config.mjs`, as
 * `api/routeRegistryLint.test.ts` asserts its rule, and in both directions: the code
 * base passes both rules today, so a selector that reports nothing and one that
 * works look the same to CI. The rows worth having are the file each snippet is
 * linted *as* — the same text is a copy in a controller and the definition in
 * the module that owns it.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { ESLint } from 'eslint';

const eslint = new ESLint();

/** The rule messages one snippet draws, linted as the file named. */
async function reported(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .filter((message) => message.ruleId === 'no-restricted-syntax')
    .map((message) => message.message);
}

const PREDICATE = /reader predicate is composed/;
const STANDING_READ = /^Whether a place stands is asked of the read's days/;
const LISTING_READ = /^Whether a source lists a place is asked of the read's days/;
const WRITE = /^experiences is written by its writer modules only/;
const WORK_WRITE = /^treasures, experience_treasures and experience_treasure_placements are written by their writer modules only/;
const REGION_WRITE = /^regions is written by its writer modules only/;
const REGION_PERIOD_WRITE = /^a region's period and its closing are written by setRegionPeriod only/;
const PERIOD_WRITE = /^place_periods, record_periods and record_period_questions are written by their writer module only/;
const HERITAGE_WRITE = /^record_heritage_inscriptions and record_danger_periods are written by their writer module only/;
const SUBJECT_WRITE = /^experience_subject_lines and experience_subjects are written by their writer module only/;
const MAKER_WRITE = /^experience_makers is written by its writer module only/;
const LISTING_WRITE = /^record_listings is written by its writer module only/;
const PROPOSAL_WRITE = /^experience_time_proposals is written by its writer module only/;
const SEASON_WRITE = /^place_seasons is written by its writer module only/;
const SERIES_WRITE = /^experience_series_proposals is written by its writer module only/;
const BORDER_ANSWER_WRITE = /^experience_border_answers is written by its writer module only/;
const BORDER_LEAVES_WRITE = /^experience_border_leaves is written by placement only/;
const VIEW_WRITE = /^record_geometries is written by its writer module only/;
const ADDRESS_WRITE = /^record_addresses is written by its writer module only/;
const PORTRAIT_WRITE = /^person_portraits is written by its writer module only/;
const WEBSITE_WRITE = /^experience_websites is written by its writer module only/;
const DERIVATION_CALL = /^What hangs on a row is derived at the commit/;
const VISIT_WRITE = /^user_visits, user_visit_trips and separated_visit_questions are written by their writer module only/;

describe('the catalogue lint rules', () => {
  // The first lint in a worker loads the whole config and its plugins; pay it
  // once with a timeout of its own, so a failure below means the rule.
  beforeAll(async () => {
    await reported('export const x = 1;\n', 'src/controllers/lint-fixture.ts');
  }, 60000);

  it.each([
    ['a template in a controller', "export const q = (a: string) => `SELECT 1 FROM t WHERE ${a}.curation_state <> 'pending'`;\n", 'src/controllers/lint-fixture.ts'],
    ['a plain string in a sync service', "export const q = \"SELECT 1 FROM e WHERE curation_state <> 'pending'\";\n", 'src/services/sync/lint-fixture.ts'],
    ['a SQL comment inside a statement', "export const q = `SELECT 1 -- curation_state <> 'pending'\n  FROM e`;\n", 'src/services/lint-fixture.ts'],
  ])('refuses a spelled-out reader predicate: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => PREDICATE.test(m))).toBe(true);
  });

  it.each([
    ['a TypeScript comment naming it', "// curation_state <> 'pending' is asked by publishedContentSql\nexport const x = 1;\n", 'src/controllers/lint-fixture.ts'],
    ['the module that defines it', "export const q = (a: string) => `${a}.curation_state <> 'pending'`;\n", 'src/db/readerPredicates.ts'],
  ])('lets a reader predicate stand: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => PREDICATE.test(m))).toBe(false);
  });

  it.each([
    ['a place\'s standing in a controller (#1719)', 'export const q = `SELECT id FROM experiences e WHERE e.stands_today`;\n', 'src/controllers/lint-fixture.ts'],
    ['a membership\'s standing in a sync service', "export const q = 'SELECT 1 FROM source_records m WHERE NOT m.stands_today';\n", 'src/services/sync/lint-fixture.ts'],
    ['a membership\'s standing in the membership module', 'export const q = (a: string) => `${a}.stands_today`;\n', 'src/db/membership.ts'],
    ['a place\'s stood periods in a controller (#2584)', "export const q = `SELECT 1 FROM place_periods p WHERE p.says = 'stood' AND NOT p.ended`;\n", 'src/controllers/lint-fixture.ts'],
  ])('refuses a place\'s standing asked past the one question (#3352): %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => STANDING_READ.test(m))).toBe(true);
  });

  it.each([
    ['a listing in a controller', 'export const q = `SELECT 1 FROM record_listings l WHERE l.record_id = $1 AND NOT l.ended`;\n', 'src/controllers/experience/lint-fixture.ts'],
    ['a listing joined in a service', "export const q = 'SELECT 1 FROM source_records m JOIN public.record_listings l ON l.record_id = m.id';\n", 'src/services/lint-fixture.ts'],
    ['a listing in the membership module', 'export const q = `SELECT 1 FROM record_listings l`;\n', 'src/db/membership.ts'],
  ])('refuses whether a source lists a place asked past the one question (#3352): %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => LISTING_READ.test(m))).toBe(true);
  });

  it.each([
    ['the module of the question', "export const q = (a: string) => `${a}.stands_today OR p.says = 'stood' OR EXISTS (SELECT 1 FROM record_listings)`;\n", 'src/db/readDays.ts'],
    ['a module that reads a listing for its date', 'export const q = `SELECT l.from_year FROM record_listings l`;\n', 'src/db/inscription.ts'],
    ['the writer reading the list it writes', 'export const q = `SELECT * FROM record_listings WHERE record_id = $1`;\n', 'src/db/listingWriter.ts'],
    ['a place that is gone, by its column', 'export const q = `SELECT 1 FROM experiences e WHERE e.gone`;\n', 'src/controllers/lint-fixture.ts'],
    ['another period', "export const q = `SELECT 1 FROM place_periods p WHERE p.says = 'closed'`;\n", 'src/controllers/lint-fixture.ts'],
  ])('lets a read of a standing or a listing stand: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => STANDING_READ.test(m) || LISTING_READ.test(m))).toBe(false);
  });

  it.each([
    ['an update in a controller', 'export const q = `UPDATE experiences SET name = $2 WHERE id = $1`;\n', 'src/controllers/lint-fixture.ts'],
    ['a lower-case insert in a sync service', 'export const q = "insert into experiences (name) values ($1)";\n', 'src/services/sync/lint-fixture.ts'],
    // Missing detection marks a membership since ADR-0084; the place's flag is
    // derived from it, so a write of its own there would be a second writer.
    ['missing detection', 'export const q = `UPDATE experiences SET missing_since = NOW()`;\n', 'src/services/sync/missingDetection.ts'],
  ])('refuses a write to experiences outside its writers: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => WRITE.test(m))).toBe(true);
  });

  it.each([
    ['another table whose name starts the same', 'export const q = `UPDATE experiences_archive SET name = $2`;\n', 'src/controllers/lint-fixture.ts'],
    ['a read', 'export const q = `SELECT id FROM experiences WHERE id = $1`;\n', 'src/controllers/lint-fixture.ts'],
    ['the curator writer', 'export const q = `UPDATE experiences SET name = $2 WHERE id = $1`;\n', 'src/db/experienceWriter.ts'],
    ['the run\'s upsert', 'export const q = `INSERT INTO experiences (name) VALUES ($1)`;\n', 'src/services/sync/experienceUpsert.ts'],
    ['the picture repair', 'export const q = `UPDATE experiences SET image_url = NULL`;\n', 'src/services/sync/pictureRepair.ts'],
  ])('lets a write stand where it belongs, or a statement that is no write: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => WRITE.test(m))).toBe(false);
  });

  it.each([
    ['an update of a work in a controller', 'export const q = `UPDATE treasures SET name = $2 WHERE id = $1`;\n', 'src/controllers/experience/lint-fixture.ts'],
    ['an update of a link in a controller', 'export const q = `UPDATE experience_treasures et SET refused_at = NOW()`;\n', 'src/controllers/experience/lint-fixture.ts'],
    ['a lower-case insert of a link in a service', 'export const q = "insert into experience_treasures (experience_id) values ($1)";\n', 'src/services/lint-fixture.ts'],
    ['a placement taken away in a controller', 'export const q = `DELETE FROM experience_treasure_placements WHERE link_id = $1`;\n', 'src/controllers/experience/lint-fixture.ts'],
    ['a placement recorded in a service', 'export const q = `INSERT INTO experience_treasure_placements (link_id) VALUES ($1)`;\n', 'src/services/lint-fixture.ts'],
  ])('refuses a write to a work or its link outside their writers: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => WORK_WRITE.test(m))).toBe(true);
  });

  it.each([
    ['another table whose name ends the same', 'export const q = `INSERT INTO saved_treasures (user_id) VALUES ($1)`;\n', 'src/controllers/lint-fixture.ts'],
    ['a read', 'export const q = `SELECT id FROM treasures WHERE id = $1`;\n', 'src/controllers/lint-fixture.ts'],
    ['the curator writer', 'export const q = `UPDATE treasures SET name = $2 WHERE id = $1`;\n', 'src/controllers/experience/workWriter.ts'],
    ['the run\'s treasure writer', 'export const q = `INSERT INTO treasures (name) VALUES ($1)`;\n', 'src/services/sync/museum/treasureWriter.ts'],
    ['the run\'s link reconciliation', 'export const q = `UPDATE experience_treasures et SET missing_since = NOW()`;\n', 'src/services/sync/museum/linkWithdrawal.ts'],
    ['the run\'s placements', 'export const q = `DELETE FROM experience_treasure_placements WHERE link_id = $1`;\n', 'src/services/sync/museum/linkWithdrawal.ts'],
    ['a read of the placements', 'export const q = `SELECT link_id FROM experience_treasure_placements WHERE link_id = $1`;\n', 'src/controllers/lint-fixture.ts'],
    ['the seed', 'export const q = `INSERT INTO treasures (name) VALUES ($1)`;\n', 'src/db/seed/lint-fixture.ts'],
  ])('lets a work write stand where it belongs, or a statement that is no write: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => WORK_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['an update in a controller', 'export const q = `UPDATE regions SET name = $2 WHERE id = $1`;\n', 'src/controllers/worldView/lint-fixture.ts'],
    ['a delete in an import controller', "export const q = 'DELETE FROM regions WHERE id = $1';\n", 'src/controllers/admin/lint-fixture.ts'],
    ['a lower-case insert in a service', 'export const q = "insert into regions (name) values ($1)";\n', 'src/services/worldViewImport/lint-fixture.ts'],
    ['an aliased update', 'export const q = `UPDATE regions r SET geom = NULL FROM x WHERE r.id = x.id`;\n', 'src/controllers/lint-fixture.ts'],
  ])('refuses a write to regions outside its writers: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => REGION_WRITE.test(m))).toBe(true);
  });

  it.each([
    ['another table whose name starts the same', 'export const q = `DELETE FROM region_members WHERE region_id = $1`;\n', 'src/controllers/lint-fixture.ts'],
    ['a read', 'export const q = `SELECT id FROM regions WHERE parent_region_id = $1`;\n', 'src/controllers/lint-fixture.ts'],
    ['the writer module', 'export const q = `UPDATE regions SET name = $1 WHERE id = $2`;\n', 'src/db/regionWriter.ts'],
    ['a geometry computation', 'export const q = `UPDATE regions SET geom = $2 WHERE id = $1`;\n', 'src/controllers/worldView/geometryComputeSingle.ts'],
    ['the hull generator', 'export const q = `UPDATE regions SET hull_geom = $2 WHERE id = $1`;\n', 'src/services/hull/generator.ts'],
    ['the seed', 'export const q = `INSERT INTO regions (name) VALUES ($1)`;\n', 'src/db/seed/lint-fixture.ts'],
  ])('lets a region write stand where it belongs, or a statement that is no write: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => REGION_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['a closing in a geometry computation', 'export const q = `UPDATE regions SET geom = $2, ended = true WHERE id = $1`;\n', 'src/controllers/worldView/geometryCompute.ts'],
    ['a period in the hull generator', "export const q = 'UPDATE regions SET until_year = $2 WHERE id = $1';\n", 'src/services/hull/generator.ts'],
    ['a beginning in a controller', 'export const q = `update regions r set from_year = $2 where r.id = $1`;\n', 'src/controllers/worldView/lint-fixture.ts'],
    ['an insert of a closed region', 'export const q = `INSERT INTO regions (name, ended, until_year) VALUES ($1, true, 2024)`;\n', 'src/controllers/worldView/geometryComputeSSE.ts'],
  ])('refuses a region\'s period written outside setRegionPeriod (#2891): %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => REGION_PERIOD_WRITE.test(m))).toBe(true);
  });

  it.each([
    ['the writer module', 'export const q = `UPDATE regions SET ended = $2::int IS NOT NULL, until_year = $2 WHERE id = $1`;\n', 'src/db/regionWriter.ts'],
    ['a geometry computation that reads a closing', 'export const q = `UPDATE regions SET geom = $2 WHERE id = $1 AND NOT ended`;\n', 'src/controllers/worldView/geometryCompute.ts'],
    ['a read of the period', 'export const q = `SELECT ended, until_year FROM regions WHERE id = $1`;\n', 'src/controllers/lint-fixture.ts'],
  ])('lets a region\'s period be written by its writer, or read: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => REGION_PERIOD_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['a place\'s period set in a controller', 'export const q = `INSERT INTO place_periods (experience_id, says, ordinal) VALUES ($1, $2, $3)`;\n', 'src/controllers/experience/lint-fixture.ts'],
    ['a place\'s periods taken off in a sync service', "export const q = 'delete from place_periods where experience_id = $1';\n", 'src/services/sync/lint-fixture.ts'],
    ['a record\'s view rewritten in the run\'s upsert', 'export const q = `UPDATE record_periods SET ended = true WHERE record_id = $1`;\n', 'src/services/sync/experienceUpsert.ts'],
    ['a held list marked asked in a controller', 'export const q = `UPDATE record_period_questions SET asked_at = NULL WHERE record_id = $1`;\n', 'src/controllers/experience/heldPeriods.ts'],
  ])('refuses a write to a place\'s periods outside their writer: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => PERIOD_WRITE.test(m))).toBe(true);
  });

  it.each([
    ['a read', 'export const q = `SELECT says, ended FROM place_periods WHERE experience_id = $1`;\n', 'src/controllers/lint-fixture.ts'],
    ['the writer module', 'export const q = `INSERT INTO record_periods (record_id, says, ordinal) VALUES ($1, $2, $3)`;\n', 'src/db/placePeriodsWriter.ts'],
    ['the seed', 'export const q = `INSERT INTO place_periods (experience_id, says, ordinal) VALUES ($1, $2, $3)`;\n', 'src/db/seed/lint-fixture.ts'],
  ])('lets a period write stand where it belongs, or a statement that is no write: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => PERIOD_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['a stay written in the run\'s upsert', 'export const q = `INSERT INTO record_danger_periods (record_id, ordinal) VALUES ($1, 1)`;\n', 'src/services/sync/experienceUpsert.ts'],
    ['an inscription taken off in a sync service', "export const q = 'delete from record_heritage_inscriptions where record_id = $1';\n", 'src/services/sync/lint-fixture.ts'],
  ])('refuses a write to a site\'s inscription outside its writer (#2648): %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => HERITAGE_WRITE.test(m))).toBe(true);
  });

  it.each([
    ['a read', 'export const q = `SELECT criteria FROM record_heritage_inscriptions WHERE record_id = $1`;\n', 'src/db/inscription.ts'],
    ['the writer module', 'export const q = `UPDATE record_danger_periods SET ended = true WHERE record_id = $1`;\n', 'src/db/heritageWriter.ts'],
    ['the seed', 'export const q = `INSERT INTO record_danger_periods (record_id, ordinal) VALUES ($1, 1)`;\n', 'src/db/seed/lint-fixture.ts'],
  ])('lets a write to a site\'s inscription stand where it belongs, or a statement that is no write: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => HERITAGE_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['a line taken off in the curator\'s edit', 'export const q = `DELETE FROM experience_subject_lines WHERE experience_id = $1`;\n', 'src/controllers/experience/curationEditController.ts'],
    ['a subject written in the run\'s upsert', 'export const q = `INSERT INTO experience_subjects (experience_id, line, ordinal) VALUES ($1, $2, 0)`;\n', 'src/services/sync/experienceUpsert.ts'],
    ['a label refreshed in a sync service', "export const q = 'update experience_subjects set label = $2 where experience_id = $1';\n", 'src/services/sync/lint-fixture.ts'],
  ])('refuses a write to a place\'s subject lines outside its writer (#2650): %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => SUBJECT_WRITE.test(m))).toBe(true);
  });

  it.each([
    ['a read', 'export const q = `SELECT item, label FROM experience_subjects WHERE experience_id = $1`;\n', 'src/controllers/experience/experienceQueryController.ts'],
    ['the writer module', 'export const q = `INSERT INTO experience_subject_lines (experience_id, line, via) VALUES ($1, $2, $3)`;\n', 'src/db/subjectWriter.ts'],
    ['the seed', 'export const q = `INSERT INTO experience_subjects (experience_id, line, ordinal) VALUES ($1, $2, 0)`;\n', 'src/db/seed/lint-fixture.ts'],
  ])('lets a write to a place\'s subject lines stand where it belongs, or a statement that is no write: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => SUBJECT_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['a maker written in the run\'s upsert', 'export const q = `INSERT INTO experience_makers (experience_id, ordinal, maker_label, role) VALUES ($1, 0, $2, $3)`;\n', 'src/services/sync/experienceUpsert.ts'],
    ['a list taken off in the curator\'s edit', 'export const q = `DELETE FROM experience_makers WHERE experience_id = $1`;\n', 'src/controllers/experience/curationEditController.ts'],
    ['a role changed in a sync service', "export const q = 'update experience_makers set role = $2 where experience_id = $1';\n", 'src/services/sync/lint-fixture.ts'],
  ])('refuses a write to a place\'s makers outside its writer (#2651): %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => MAKER_WRITE.test(m))).toBe(true);
  });

  it.each([
    ['a read', 'export const q = `SELECT maker_label, role FROM experience_makers WHERE experience_id = $1`;\n', 'src/controllers/experience/experienceQueryController.ts'],
    ['the writer module', 'export const q = `DELETE FROM experience_makers WHERE experience_id = $1`;\n', 'src/db/makerWriter.ts'],
  ])('lets a write to a place\'s makers stand where it belongs, or a statement that is no write: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => MAKER_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['a listing closed in a controller', 'export const q = `UPDATE record_listings SET ended = true WHERE record_id = $1`;\n', 'src/controllers/experience/lint-fixture.ts'],
    ['a listing opened in the run\'s upsert', 'export const q = `INSERT INTO record_listings (record_id, ordinal) VALUES ($1, 1)`;\n', 'src/services/sync/experienceUpsert.ts'],
    ['a listing written in the heritage writer', 'export const q = `UPDATE record_listings SET ended = true WHERE record_id = $1`;\n', 'src/db/heritageWriter.ts'],
  ])('refuses a write to a record\'s listings outside its writer (#2649): %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => LISTING_WRITE.test(m))).toBe(true);
  });

  it.each([
    ['a read', 'export const q = `SELECT from_year FROM record_listings WHERE record_id = $1`;\n', 'src/db/inscription.ts'],
    ['the writer module', 'export const q = `UPDATE record_listings SET ended = true WHERE record_id = $1`;\n', 'src/db/listingWriter.ts'],
    ['the seed', 'export const q = `INSERT INTO record_listings (record_id, ordinal) VALUES ($1, 1)`;\n', 'src/db/seed/lint-fixture.ts'],
  ])('lets a write to a record\'s listings stand where it belongs, or a statement that is no write: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => LISTING_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['a proposal answered in a controller', 'export const q = `UPDATE experience_time_proposals SET refused_at = NOW() WHERE id = $1`;\n', 'src/controllers/experience/lint-fixture.ts', PROPOSAL_WRITE],
    ['a proposal written in a sync service', 'export const q = `INSERT INTO experience_time_proposals (experience_id) VALUES ($1)`;\n', 'src/services/sync/lint-fixture.ts', PROPOSAL_WRITE],
    ['a season written in a controller', 'export const q = `INSERT INTO place_seasons (experience_id) VALUES ($1)`;\n', 'src/controllers/experience/lint-fixture.ts', SEASON_WRITE],
    ['a season removed in the proposal writer', "export const q = 'delete from place_seasons where id = $1';\n", 'src/db/timeProposalWriter.ts', SEASON_WRITE],
  ])('refuses a write to a closure\'s or a season\'s tables outside its writer (#2649): %s', async (_, code, file, rule) => {
    expect((await reported(code, file)).some(m => rule.test(m))).toBe(true);
  });

  it.each([
    ['a read', 'export const q = `SELECT id FROM experience_time_proposals WHERE experience_id = $1`;\n', 'src/controllers/lint-fixture.ts', PROPOSAL_WRITE],
    ['the proposal writer', 'export const q = `UPDATE experience_time_proposals SET refused_at = NOW() WHERE id = $1`;\n', 'src/db/timeProposalWriter.ts', PROPOSAL_WRITE],
    ['the season writer', 'export const q = `DELETE FROM place_seasons WHERE id = $1`;\n', 'src/db/seasonWriter.ts', SEASON_WRITE],
    ['the seed', 'export const q = `INSERT INTO place_seasons (experience_id) VALUES ($1)`;\n', 'src/db/seed/lint-fixture.ts', SEASON_WRITE],
  ])('lets a write to a closure\'s or a season\'s tables stand where it belongs, or a statement that is no write: %s', async (_, code, file, rule) => {
    expect((await reported(code, file)).some(m => rule.test(m))).toBe(false);
  });

  it.each([
    ['a question answered in a controller', 'export const q = `UPDATE experience_series_proposals SET answer = $2 WHERE id = $1`;\n', 'src/controllers/experience/lint-fixture.ts', true],
    ['a question asked in a sync service', 'export const q = `INSERT INTO experience_series_proposals (experience_id) VALUES ($1)`;\n', 'src/services/sync/lint-fixture.ts', true],
    ['a read', 'export const q = `SELECT answer FROM experience_series_proposals WHERE experience_id = $1`;\n', 'src/controllers/lint-fixture.ts', false],
    ['the question writer', 'export const q = `DELETE FROM experience_series_proposals WHERE id = $1`;\n', 'src/db/seriesQuestionWriter.ts', false],
  ])('holds a write to the series check\'s questions to its writer (#2126): %s', async (_, code, file, refused) => {
    expect((await reported(code, file)).some(m => SERIES_WRITE.test(m))).toBe(refused);
  });

  it.each([
    ['an answer written in a controller', 'export const q = `INSERT INTO experience_border_answers (experience_id) VALUES ($1)`;\n', 'src/controllers/experience/lint-fixture.ts', true],
    ['an answer cleared in a sync service', 'export const q = `DELETE FROM experience_border_answers WHERE experience_id = $1`;\n', 'src/services/sync/lint-fixture.ts', true],
    ['a read', 'export const q = `SELECT answer FROM experience_border_answers WHERE experience_id = $1`;\n', 'src/controllers/lint-fixture.ts', false],
    ['the answer writer', 'export const q = `UPDATE experience_border_answers SET answer = $2 WHERE experience_id = $1`;\n', 'src/db/borderAnswerWriter.ts', false],
  ])('holds a write to the border answers to its writer (#2999): %s', async (_, code, file, refused) => {
    expect((await reported(code, file)).some(m => BORDER_ANSWER_WRITE.test(m))).toBe(refused);
  });

  it.each([
    ['the leaves written in a controller', 'export const q = `INSERT INTO experience_border_leaves (experience_id) VALUES ($1)`;\n', 'src/controllers/experience/lint-fixture.ts', true],
    ['the leaves written by the answer writer', 'export const q = `DELETE FROM experience_border_leaves WHERE experience_id = $1`;\n', 'src/db/borderAnswerWriter.ts', true],
    ['a read', 'export const q = `SELECT metres FROM experience_border_leaves WHERE experience_id = $1`;\n', 'src/db/borderAnswerWriter.ts', false],
  ])('leaves the leaves near a point to placement (#2999): %s', async (_, code, file, refused) => {
    expect((await reported(code, file)).some(m => BORDER_LEAVES_WRITE.test(m))).toBe(refused);
  });

  it.each([
    ['a line written in its reader', 'export const q = `UPDATE record_geometries SET geom = $2 WHERE id = $1`;\n', 'src/db/pathWriter.ts', VIEW_WRITE],
    ['an outline written in a sync service', 'export const q = `INSERT INTO record_geometries (record_id) VALUES ($1)`;\n', 'src/services/sync/osm/siteOutlines.ts', VIEW_WRITE],
    ['the place\'s line written by the layer build', 'export const q = `UPDATE experiences SET path = NULL`;\n', 'src/db/pathWriter.ts', WRITE],
  ])('refuses a write to a source\'s outline or line outside its writer, and to the place\'s copy (ADR-0232 decision 2): %s', async (_, code, file, rule) => {
    expect((await reported(code, file)).some(m => rule.test(m))).toBe(true);
  });

  it.each([
    ['a read', 'export const q = `SELECT geom FROM record_geometries WHERE record_id = $1`;\n', 'src/db/pathWriter.ts'],
    ['the view writer', 'export const q = `DELETE FROM record_geometries g WHERE g.id = $1`;\n', 'src/db/recordGeometryWriter.ts'],
  ])('lets a source\'s outline or line be written where it belongs, or read anywhere: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => VIEW_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['a source\'s address written by its run', 'export const q = `INSERT INTO record_addresses (record_id) VALUES ($1)`;\n', 'src/services/sync/lifeMarkers/service.ts', ADDRESS_WRITE, true],
    ['the address a place shows, written by a run', 'export const q = `UPDATE experiences SET address = $2 WHERE id = $1`;\n', 'src/services/sync/lifeMarkers/service.ts', WRITE, true],
    ['the address writer', 'export const q = `DELETE FROM record_addresses a WHERE a.record_id = $1`;\n', 'src/db/recordAddressWriter.ts', ADDRESS_WRITE, false],
    ['a read', 'export const q = `SELECT text FROM record_addresses WHERE record_id = $1`;\n', 'src/services/sync/lifeMarkers/service.ts', ADDRESS_WRITE, false],
  ])('keeps the addresses to their writer (ADR-0312): %s', async (_, code, file, rule, refused) => {
    expect((await reported(code, file)).some(m => rule.test(m))).toBe(refused);
  });

  it.each([
    ['a portrait written by a run', 'export const q = `INSERT INTO person_portraits (item) VALUES ($1)`;\n', 'src/services/sync/places/personPortraits.ts', true],
    ['the portraits\' writer', 'export const q = `DELETE FROM person_portraits WHERE item = $1`;\n', 'src/db/personPortraitWriter.ts', false],
    ['a read', 'export const q = `SELECT image_url FROM person_portraits WHERE item = $1`;\n', 'src/services/sync/places/personPortraits.ts', false],
  ])('keeps the portraits to their writer (ADR-0313): %s', async (_, code, file, refused) => {
    expect((await reported(code, file)).some(m => PORTRAIT_WRITE.test(m))).toBe(refused);
  });

  it.each([
    ['a website written by a run', 'export const q = `INSERT INTO experience_websites (url) VALUES ($1)`;\n', 'src/services/sync/websiteLanguages.ts', true],
    ['the websites\' writer', 'export const q = `DELETE FROM experience_websites`;\n', 'src/db/websiteWriter.ts', false],
    ['a read', 'export const q = `SELECT url FROM experience_websites WHERE experience_id = $1`;\n', 'src/services/sync/websiteLanguages.ts', false],
  ])('keeps the websites in several languages to their writer (#1799): %s', async (_, code, file, refused) => {
    expect((await reported(code, file)).some(m => WEBSITE_WRITE.test(m))).toBe(refused);
  });

  it.each([
    ['a tick written in a controller', 'export const q = `INSERT INTO user_visits (user_id, region_id) VALUES ($1, $2)`;\n', 'src/controllers/user/lint-fixture.ts'],
    ['a visit removed in a world view controller', "export const q = 'DELETE FROM user_visits v USING regions r WHERE r.id = v.region_id';\n", 'src/controllers/worldView/lint-fixture.ts'],
    ['a trip moved in a merge', 'export const q = `UPDATE user_visit_trips SET visit_id = $2 WHERE id = $1`;\n', 'src/controllers/experience/placeMerge.ts'],
    ['a separation\'s question raised beside it', 'export const q = `INSERT INTO separated_visit_questions (separation_id) VALUES ($1)`;\n', 'src/controllers/experience/membershipSeparation.ts'],
  ])('refuses a write to a traveller\'s visits outside their writer (#2653): %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => VISIT_WRITE.test(m))).toBe(true);
  });

  it.each([
    ['a read', 'export const q = `SELECT region_id FROM user_visits WHERE user_id = $1`;\n', 'src/controllers/user/lint-fixture.ts'],
    ['the visit writer', 'export const q = `DELETE FROM user_visit_trips t WHERE t.id = $1`;\n', 'src/db/visitWriter.ts'],
    ['the seed', 'export const q = `INSERT INTO user_visits (user_id, experience_id) VALUES ($1, $2)`;\n', 'src/db/seed/lint-fixture.ts'],
  ])('lets a traveller\'s visits be written by their writer, or read anywhere: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => VISIT_WRITE.test(m))).toBe(false);
  });

  it.each([
    ['a place placed by a controller', "export const q = 'SELECT refresh_place_regions(ARRAY[$1::int])';\n", 'src/controllers/experience/placeMerge.ts'],
    ['its ground read by a region\'s writer', 'export const q = `SELECT refresh_place_shape_regions($1::int[], $2)`;\n', 'src/db/regionWriter.ts'],
    ['its border leaves, by the answer writer', "export const q = 'SELECT refresh_place_border_leaves(ARRAY[$1::int])';\n", 'src/db/borderAnswerWriter.ts'],
    ['a pair\'s lying within, by an answer', "export const q = 'SELECT refresh_lies_within(ARRAY[$1::int])';\n", 'src/controllers/experience/mergeProposalAnswers.ts'],
    ['the parts\' leaves, across a line', 'export const q = `SELECT refresh_whole_leaves\n  ($1)`;\n', 'src/db/partWriter.ts'],
    ['what a place shows, by the seed', "export const q = 'SELECT settle_shown_values(ARRAY[$1::int])';\n", 'src/db/seed/lint-fixture.ts'],
    ['the crowding, by Region Assignment', "export const q = 'SELECT recount_crowding(1, 2)';\n", 'src/services/sync/regionAssignmentService.ts'],
    ['lying within, by Region Assignment', "export const q = 'SELECT refresh_lies_within(NULL)';\n", 'src/services/sync/regionAssignmentService.ts'],
    ['a mark for the drain, by the drain', "export const q = 'SELECT mark_pairing_due(ARRAY[1])';\n", 'src/services/sync/mergeProposalFinder.ts'],
    ['a group\'s count, by its certification', "export const q = 'SELECT refresh_whole_counted(ARRAY[$1::int])';\n", 'src/db/groupCertificationWriter.ts'],
    ['one added to the schema later', "export const q = 'SELECT refresh_something_new(NULL)';\n", 'src/db/partWriter.ts'],
    ['a placement, by the drain', "export const q = 'SELECT refresh_place_regions(NULL)';\n", 'src/services/sync/mergeProposalFinder.ts'],
  ])('refuses a derivation asked by hand (#3351): %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => DERIVATION_CALL.test(m))).toBe(true);
  });

  it.each([
    ['the commit\'s work asked early', "export const q = 'SELECT settle_place_ground()';\n", 'src/controllers/experience/borderAskAnswers.ts'],
    ['a day that came', "export const q = 'SELECT refresh_standing_due()';\n", 'src/services/standingSweep.ts'],
    ['the scores\' pass', "export const q = 'SELECT refresh_crowding() AS crowded';\n", 'src/services/sync/crowding.ts'],
    ['Region Assignment', "export const q = 'SELECT refresh_place_regions(NULL, $1)';\n", 'src/services/sync/regionAssignmentService.ts'],
    ['the drain', "export const q = 'SELECT refresh_lies_within($1::int[])';\n", 'src/services/sync/mergeProposalFinder.ts'],
    ['a comment naming one', '// refresh_place_regions() writes them\nexport const x = 1;\n', 'src/db/regionWriter.ts'],
    ['a spec of the derivation', "export const q = 'SELECT refresh_place_regions(NULL)';\n", 'src/db/lint-fixture.db.test.ts'],
  ])('lets a derivation be asked where it is one: %s', async (_, code, file) => {
    expect((await reported(code, file)).some(m => DERIVATION_CALL.test(m))).toBe(false);
  });
});
