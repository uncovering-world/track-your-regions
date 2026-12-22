# Evidence for 2-structure.md

Read 2026-12-22. Product files: `git archive origin/main` at `f0c354fab`. Dev database at migration 341, read-only session.
`T` is `docs/research/2026-11-28-catalogue-target-model`. Paths below `backend/src` unless they start with `db/`, `packages/` or `T`.
One statement I sent to the dev database was a `CREATE TEMP VIEW`; the read-only session refused it and nothing was written.

## Size

| | product | target | command |
|---|---|---|---|
| SQL lines | 12,831 | 18,637 | `cat db/init/*.sql \| wc -l`; `cat T/schema/*.sql \| wc -l` |
| tables | 148 | 133 | `grep -hcE '^CREATE (UNLOGGED )?TABLE'` summed |
| functions | 231 | 500 | `grep -hcE '^CREATE (OR REPLACE )?FUNCTION'` summed |
| triggers | 135 | 144 | `grep -hE '^CREATE .*TRIGGER' \| wc -l` |
| constraint triggers, product | 17 | | `grep -hE '^CREATE CONSTRAINT TRIGGER' db/init/*.sql \| wc -l` |
| triggers in `db/init/owners.json` | 87 | | 36 mark, 31 adr-held, 15 invariant, 4 local, 1 cascade; leaves out `01-schema.sql`'s |
| target `15-*.sql` | | 3,772 | `wc -l`; `15-marks.sql` 502, `15-settle.sql` 478 |
| target gate and shown rule | | 507 and 356 | `14-claims-gate.sql`, `14-shown-rule.sql` |
| target fields | | 62 | entries of `FIELDS` in `T/fields.ts` |

Target figures quoted from its own text, not measured by me: 420,113 versions (concepts § 10.8), 81.3 and 138 ms a settling commit
(§ 11), queue 4.0 ms (§ 2.2). They were taken on fixtures without the application.

## Does the shown value depend on arrival order?

No place holds a claim word: `count(*) FROM experiences WHERE cardinality(curated_fields) > 0` is 0.
23,430 places not merged; 900 with two or more admitted sources in a kind.

Views = admitted, not missing kind records with a non-null `reported_*`; best = lowest `display_priority`.

| field | views differ (places) | shown = best | shown = another | shown = none of them |
|---|---|---|---|---|
| name | 165 | 164 | 1 | 0 |
| coordinate | 190 | 71 | 4 | 115 (all blank) |
| picture | 2 | 0 | 2 | 0 |
| subtitle | 0 | | | |

Coordinates that do not follow the best source: Sarazm (UNESCO's is 9,334 m away), Volubilis (3,800 m), Kolomenskoye (1,313 m), Butrint (1,312 m).
In these four the other source's point is shown; which is right on the ground I did not check. Pictures: Tournai Cathedral, My Son.

Names of parts, a component record (source 10) against an admitted kind record that is not UNESCO's: 598 record pairs differ; 573 show the
component's, 20 the kind's (Afrosiab), 5 neither. The query counts pairs, so a part in two kinds counts twice. I did not separate a held change
or a curator's accepted answer from arrival order, so "about 30" is an upper figure for arrival order alone.

`passed_as` over `experience_sync_change_fields`: first-date 12,561; unseen 2,456; named-object 6; first-name 5; same-file-credit 3; own-item 2;
first-subtitle 2; type-outside-vocabulary 1; none 14,036.

## Period tables

| table | outer days | overlap rule | undated end followed by another period |
|---|---|---|---|
| place_periods | generated | `followerFault` (`packages/shared/src/lifetime.ts`), only for stood and conditions | allowed |
| record_periods, record_listings, experience_treasure_period_views | generated | none in the database | allowed |
| experience_treasure_periods | generated | `link_periods_hold` | refused |
| record_danger_periods | by hand | `danger_periods_hold`; twin `spanOf`/`overlap` in `services/sync/heritageWrites.ts` | allowed if it began earlier |
| experience_relation_periods | by hand | `relation_periods_no_overlap`, same predicate text as danger's | allowed if it began earlier |
| regions | by hand | not looked at | |

`period_meets()` is a further reading: an undated end may still cover any later day. That is deliberate for lists (ADR-0217 d6).

## Hand calls of derivations (2.4)

`grep -rnoE "(SELECT|PERFORM|FROM) +(refresh|recount|derive|recompute|settle)_[a-z_]+\("` without tests, generated files and `db/seed`: 29 in 14 files:
regionWriter 9, regionAssignmentService 5, curationRegionController 3, placeMerge 2, and one each in mergeProposalFinder, crowding, standingSweep,
groupCertificationWriter, borderAnswerWriter, mergeProposalTakeBackController, liesWithinController, manualExperienceController, handPlacements,
identifierAssertions (a check). Of them `refresh_place_named_regions` 12.

## Queue and answers (2.2)

10 modules, `wc -l` 2,354 (placeMerge 535 and membershipSeparation 343 are counted under 2.6): visitQuestionController 183,
seriesAnswers 411, mergeProposalAnswers 240, mergeProposalTakeBackController 196, componentItemAnswers 366, pinQuestionController 118,
pointItemTakeBackController 272, conflictDecisions 94, heldDecisions 410, viewChoices 64.

## Issues cited, state on 2026-12-22

Open: #2807, #2836, #3310, #3218, #3252. Closed: #3207, #3093, #2865, #2766, #2708, #2759, #2710, #2720, #2733, #3206, #3213, #3125, #3112, #2695.

## Size of adding a fact (additions, `gh api pulls/N/files`)

Ruin: #3171, #3189, #3208, #3210. Not in worship: #3270, #3279, #3287. A new kind, Skyscrapers: #3076, about +785 with 141 SQL, 157 run, 4 controller, 24 web.
World Heritage tables: #2660, #2661. The gate per field: #2687.
