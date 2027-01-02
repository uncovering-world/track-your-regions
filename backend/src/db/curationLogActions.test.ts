/**
 * The vocabularies both sides import are the schema's own — held by a type,
 * not by reading a file.
 *
 * `@tyr/shared/curationLog`, `@tyr/shared/auth`, `@tyr/shared/runStatuses` and
 * `@tyr/shared/identifiers` declare, once for both sides, what an
 * `experience_curation_log.action` may be, what a user's role and sign-in
 * provider may be, what a run's, an import's and a match's status may be, and
 * what a place's identifier and a curator's word on it may be. The schema is the third statement of each:
 * a CHECK list and two Postgres enums, which ADR-0064 renders into
 * `schema.generated.ts` as `CheckValue<…>` and two unions. The two
 * declarations have to be the same set, and TypeScript can say whether two
 * unions are: `expectTypeOf` here is checked by `tsc`, so an action added to
 * the schema and not to the package — or the other way round — fails
 * `typecheck:backend` before this file is ever run, and `vitest` reports the
 * same failure as a test. Until #789 this was `curationLogActionLabels.test.ts`,
 * which read the CHECK out of `01-schema.sql` and the labels out of the
 * frontend's `curationLog.ts` with regular expressions.
 *
 * The labels the drawing side gives each action are typed by the same union
 * (`ACTION_LABELS: Record<CurationLogAction, …>`), so an act with no label, or
 * a label for an act that cannot happen, is a type error on that side.
 */

import { describe, it, expect, expectTypeOf } from 'vitest';
import {
  CURATION_LOG_ACTIONS, CURATION_LOG_ACTORS, CURATION_REASON_CODES, POINT_VERDICT_ACTIONS,
  type CurationLogAction, type CurationLogActor, type CurationReasonCode,
} from '@tyr/shared/curationLog';
import { AUTH_PROVIDERS, USER_ROLES, type AuthProvider, type UserRole } from '@tyr/shared/auth';
import { MAPS_APPS, type MapsApp } from '@tyr/shared/preferences';
import { REGION_CHANGE_ACTS, type RegionChangeAct } from '@tyr/shared/regionChanges';
import { IDENTIFIER_SCHEMES, IDENTIFIER_VERDICTS, type IdentifierScheme, type IdentifierVerdict } from '@tyr/shared/identifiers';
import {
  CLOSED_SYNC_STATUSES, IMPORT_RUN_STATUSES, MATCH_STATUSES, SYNC_LOG_STATUSES, SYNC_RUN_MODES,
  type ClosedSyncStatus, type ImportRunStatus, type MatchStatus, type SyncLogStatus, type SyncRunMode,
} from '@tyr/shared/runStatuses';
import {
  ADMISSIONS, CURATION_MOVES, CURATION_STATES, SOURCE_MEMBERSHIPS,
  type Admission, type CurationState, type SourceMembership,
} from '@tyr/shared/lifecycle';
import { ADMISSION_CODES, type AdmissionCode } from '@tyr/shared/admission';
import {
  DATE_SPANS, LINK_ENDINGS, PERIOD_SAYS, PLACE_ENDINGS, type DateSpan, type LinkEnding, type PeriodSays, type PlaceEnding,
} from '@tyr/shared/lifetime';
import { CLAIM_FIELDS, type ClaimField, type ClaimTable } from '@tyr/shared/placeFields';
import { GATE_PASSES, type GatePass } from '../services/sync/changeSet.js';
import {
  ASKED_ACTS, COMMEMORATION_STEPS, CURATOR_COMMEMORATION, LIFE_ACTS, LIFE_VIAS, SUBJECT_LINES, SUBJECT_READ_FROM, WARS_NARROWED_BY_EVENT, WARS_NARROWED_BY_LEAD,
  WARS_NARROWED_TO_PERSON, type CommemorationVia, type LifeAct, type SubjectLine, type SubjectReadFrom,
} from '@tyr/shared/commemorates';
import { MAKER_ROLES, type MakerRole } from '@tyr/shared/makers';
import {
  CHECK_VALUES,
  type AuthProvider as SchemaAuthProvider,
  type CheckValue,
  type MapsApp as SchemaMapsApp,
  type UserRole as SchemaUserRole,
} from './schema.generated.js';

describe('the vocabularies both sides import', () => {
  it('name exactly the curation-log actions the schema allows', () => {
    expectTypeOf<CurationLogAction>().toEqualTypeOf<CheckValue<'experience_curation_log', 'action'>>();
    // The same claim at runtime, in the schema's order, so a reordering shows
    // up as a diff rather than as a type that still matches.
    expect([...CURATION_LOG_ACTIONS]).toEqual([...CHECK_VALUES.experience_curation_log.action]);
  });

  it('name exactly the reasons a curation-log entry may carry', () => {
    expectTypeOf<CurationReasonCode>().toEqualTypeOf<CheckValue<'experience_curation_log', 'reason_code'>>();
    expect([...CURATION_REASON_CODES]).toEqual([...CHECK_VALUES.experience_curation_log.reason_code]);
  });

  it('name exactly who may act in a curation-log entry (#2650)', () => {
    expectTypeOf<CurationLogActor>().toEqualTypeOf<CheckValue<'experience_curation_log', 'actor'>>();
    expect([...CURATION_LOG_ACTORS]).toEqual([...CHECK_VALUES.experience_curation_log.actor]);
  });

  it('name the four point verdicts as actions that can happen', () => {
    for (const action of POINT_VERDICT_ACTIONS) expect(CURATION_LOG_ACTIONS).toContain(action);
  });

  it('name exactly the statuses and modes a run, an import and a match may carry (#794)', () => {
    expectTypeOf<SyncLogStatus>().toEqualTypeOf<CheckValue<'experience_sync_logs', 'status'>>();
    expectTypeOf<SyncRunMode>().toEqualTypeOf<CheckValue<'experience_sync_logs', 'mode'>>();
    expectTypeOf<ClosedSyncStatus>().toEqualTypeOf<Exclude<SyncLogStatus, 'running'>>();
    expectTypeOf<ImportRunStatus>().toEqualTypeOf<CheckValue<'import_runs', 'status'>>();
    expectTypeOf<MatchStatus>().toEqualTypeOf<CheckValue<'region_import_state', 'match_status'>>();
    expect([...SYNC_LOG_STATUSES]).toEqual([...CHECK_VALUES.experience_sync_logs.status]);
    expect([...SYNC_RUN_MODES]).toEqual([...CHECK_VALUES.experience_sync_logs.mode]);
    expect([...CLOSED_SYNC_STATUSES]).toEqual(SYNC_LOG_STATUSES.filter((status) => status !== 'running'));
    expect([...IMPORT_RUN_STATUSES]).toEqual([...CHECK_VALUES.import_runs.status]);
    expect([...MATCH_STATUSES]).toEqual([...CHECK_VALUES.region_import_state.match_status]);
  });

  it('name exactly the lifecycle states the schema allows, on every table that carries each (#794)', () => {
    expectTypeOf<Admission>().toEqualTypeOf<CheckValue<'source_records', 'admission'>>();
    expectTypeOf<SourceMembership>().toEqualTypeOf<CheckValue<'experiences', 'source_membership'>>();
    expectTypeOf<SourceMembership>().toEqualTypeOf<CheckValue<'source_records', 'source_membership'>>();
    for (const table of Object.keys(CURATION_MOVES) as (keyof typeof CURATION_MOVES)[]) {
      expect([...CURATION_STATES]).toEqual([...CHECK_VALUES[table].curation_state]);
    }
    expectTypeOf<CurationState>().toEqualTypeOf<CheckValue<'source_records', 'curation_state'>>();
    expect([...ADMISSIONS]).toEqual([...CHECK_VALUES.source_records.admission]);
  });

  it('name exactly the codes of why the schema allows, on the verdict, the pin and the question (#2650)', () => {
    for (const column of ['admission_code', 'admission_pin_code', 'admission_question_code'] as const) {
      expect([...ADMISSION_CODES]).toEqual([...CHECK_VALUES.source_records[column]]);
    }
    expectTypeOf<AdmissionCode>().toEqualTypeOf<CheckValue<'source_records', 'admission_code'>>();
    expect([...SOURCE_MEMBERSHIPS]).toEqual([...CHECK_VALUES.experiences.source_membership]);
  });

  it('name exactly the roles and the sign-in providers the schema has', () => {
    expectTypeOf<UserRole>().toEqualTypeOf<SchemaUserRole>();
    expectTypeOf<AuthProvider>().toEqualTypeOf<SchemaAuthProvider>();
    expect(USER_ROLES).toHaveLength(3);
    expect(AUTH_PROVIDERS).toHaveLength(3);
  });

  it('name exactly the maps apps a visitor may choose', () => {
    expectTypeOf<MapsApp>().toEqualTypeOf<SchemaMapsApp>();
    expect(MAPS_APPS).toHaveLength(3);
  });

  it('name exactly the acts a region change may record (ADR-0219 decision 6)', () => {
    expectTypeOf<RegionChangeAct>().toEqualTypeOf<CheckValue<'region_changes', 'act'>>();
    expect([...REGION_CHANGE_ACTS]).toEqual([...CHECK_VALUES.region_changes.act]);
  });
});

describe('the identifier vocabularies both sides import (#1896)', () => {
  it("name exactly the schemes place_identifiers.scheme allows", () => {
    expectTypeOf<IdentifierScheme>().toEqualTypeOf<CheckValue<'place_identifiers', 'scheme'>>();
    expect([...IDENTIFIER_SCHEMES]).toEqual([...CHECK_VALUES.place_identifiers.scheme]);
  });

  it("name exactly the words place_identifier_verdicts.verdict allows", () => {
    expectTypeOf<IdentifierVerdict>().toEqualTypeOf<CheckValue<'place_identifier_verdicts', 'verdict'>>();
    expect([...IDENTIFIER_VERDICTS]).toEqual([...CHECK_VALUES.place_identifier_verdicts.verdict]);
  });
});

describe('the period vocabularies both sides import (#2578)', () => {
  it('name exactly what a period says, the spans and the endings both period tables allow', () => {
    expectTypeOf<PeriodSays>().toEqualTypeOf<CheckValue<'place_periods', 'says'>>();
    expectTypeOf<DateSpan>().toEqualTypeOf<CheckValue<'place_periods', 'from_span'>>();
    expectTypeOf<PlaceEnding>().toEqualTypeOf<CheckValue<'place_periods', 'ending'>>();
    for (const table of ['place_periods', 'record_periods'] as const) {
      expect([...PERIOD_SAYS]).toEqual([...CHECK_VALUES[table].says]);
      expect([...DATE_SPANS]).toEqual([...CHECK_VALUES[table].from_span]);
      expect([...DATE_SPANS]).toEqual([...CHECK_VALUES[table].until_span]);
      expect([...PLACE_ENDINGS]).toEqual([...CHECK_VALUES[table].ending]);
    }
    expect([...PERIOD_SAYS]).toEqual([...CHECK_VALUES.record_period_questions.says]);
  });

  it('name exactly how a work\'s time at a place may end, on the link\'s periods and on each view (#2622)', () => {
    expectTypeOf<LinkEnding>().toEqualTypeOf<CheckValue<'experience_treasure_periods', 'ending'>>();
    for (const table of ['experience_treasure_periods', 'experience_treasure_period_views'] as const) {
      expect([...LINK_ENDINGS]).toEqual([...CHECK_VALUES[table].ending]);
      expect([...DATE_SPANS]).toEqual([...CHECK_VALUES[table].from_span]);
    }
  });
});

describe('the subject vocabularies both sides import (#2650)', () => {
  it('name exactly the lines, the steps a line was named by and where a subject was read', () => {
    expectTypeOf<SubjectLine>().toEqualTypeOf<CheckValue<'experience_subject_lines', 'line'>>();
    expectTypeOf<CommemorationVia>().toEqualTypeOf<CheckValue<'experience_subject_lines', 'via'>>();
    expectTypeOf<SubjectReadFrom>().toEqualTypeOf<CheckValue<'experience_subjects', 'read_from'>>();
    expect([...SUBJECT_LINES]).toEqual([...CHECK_VALUES.experience_subject_lines.line]);
    expect([
      ...COMMEMORATION_STEPS, WARS_NARROWED_BY_EVENT, WARS_NARROWED_BY_LEAD, WARS_NARROWED_TO_PERSON, ...LIFE_VIAS, CURATOR_COMMEMORATION,
    ]).toEqual([...CHECK_VALUES.experience_subject_lines.via]);
    expect([...SUBJECT_READ_FROM]).toEqual([...CHECK_VALUES.experience_subjects.read_from]);
  });

  it('name exactly the acts a marker of a famous life may say (ADR-0277)', () => {
    expectTypeOf<LifeAct>().toEqualTypeOf<CheckValue<'experience_subjects', 'acts'>>();
    expect([...LIFE_ACTS]).toEqual([...CHECK_VALUES.experience_subjects.acts]);
    for (const table of ['life_act_readings', 'life_home_act_readings', 'life_biography_readings'] as const) {
      expect([...ASKED_ACTS]).toEqual([...CHECK_VALUES[table].acts]);
    }
  });
});

describe('the claims and the gate passes the schema holds (#2650)', () => {
  it("name exactly the words each table's curated_fields may hold", () => {
    for (const table of Object.keys(CLAIM_FIELDS) as ClaimTable[]) {
      expect([...CLAIM_FIELDS[table]]).toEqual([...CHECK_VALUES[table].curated_fields]);
    }
    expectTypeOf<ClaimField<'experiences'>>().toEqualTypeOf<CheckValue<'experiences', 'curated_fields'>>();
    expectTypeOf<ClaimField<'source_records'>>().toEqualTypeOf<CheckValue<'source_records', 'curated_fields'>>();
    expectTypeOf<ClaimField<'treasures'>>().toEqualTypeOf<CheckValue<'treasures', 'curated_fields'>>();
  });

  it('name exactly why a field written on a held place was asked of no one', () => {
    expectTypeOf<GatePass>().toEqualTypeOf<CheckValue<'experience_sync_change_fields', 'passed_as'>>();
    expect([...GATE_PASSES]).toEqual([...CHECK_VALUES.experience_sync_change_fields.passed_as]);
  });
});

describe('the maker roles both sides import (#2651)', () => {
  it('name exactly the roles a maker may hold', () => {
    expectTypeOf<MakerRole>().toEqualTypeOf<CheckValue<'experience_makers', 'role'>>();
    expect([...MAKER_ROLES]).toEqual([...CHECK_VALUES.experience_makers.role]);
  });
});
