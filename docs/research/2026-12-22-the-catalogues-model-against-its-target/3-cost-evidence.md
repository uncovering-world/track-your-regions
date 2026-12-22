# 3. The cost: evidence

Beside `3-cost.md`. `origin/main` at f0c354fab, 2026-12-22. PR data from `gh pr view <n> --json files,comments`.

## 1. Added / deleted lines by layer, per pull request

Layers by path: generated (`*.generated.*`); tests (`*.test.*`, fixtures); run (`backend/src/services/sync`); writer/db
(`backend/src/db`); gate/queue (backend files named review, held, answer, proposal, curat, gate, conflict, lifecycle, admin);
API (the rest of api, routes, controllers, types; a correction's controller falls here); screen (`frontend`). Rounds: distinct
head commits the review bot says it reviewed.

## notInWorship

| PR | rounds | files | + | - | schema | migration | writer/db | run | gate/queue | API | shared | screen | other-be | scripts/other | generated | tests | docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3270 | 2 | 24 | 591 | 167 | 14/7 | 0/0 | 76/50 | 12/12 | 15/14 | 10/9 | 52/21 | 0/0 | 0/0 | 0/0 | 10/6 | 235/40 | 167/8 |
| 3279 | 5 | 53 | 1950 | 670 | 2/2 | 16/0 | 13/0 | 0/0 | 0/0 | 299/204 | 30/0 | 312/241 | 0/0 | 0/0 | 913/66 | 328/139 | 37/18 |
| 3287 | 2 | 31 | 706 | 265 | 10/5 | 87/0 | 1/1 | 160/60 | 7/7 | 3/3 | 18/32 | 13/15 | 0/0 | 0/0 | 10/12 | 347/102 | 50/28 |
| 3305 | 5 | 20 | 736 | 51 | 7/0 | 0/0 | 35/10 | 205/12 | 12/4 | 3/0 | 0/0 | 137/15 | 0/0 | 0/0 | 7/0 | 297/6 | 33/4 |
| 3311 | 1 | 21 | 351 | 200 | 2/0 | 0/0 | 0/0 | 0/0 | 0/0 | 76/48 | 0/0 | 41/30 | 0/0 | 0/0 | 119/101 | 95/12 | 18/9 |
| 3313 | 2 | 18 | 187 | 22 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 65/13 | 0/0 | 0/0 | 0/0 | 116/3 | 6/6 |
| total 6 | 17 | 167 | 4521 | 1375 | 35/14 | 103/0 | 125/61 | 377/84 | 34/25 | 391/264 | 100/53 | 568/314 | 0/0 | 0/0 | 1059/185 | 1418/302 | 311/73 |


## partListings

| PR | rounds | files | + | - | schema | migration | writer/db | run | gate/queue | API | shared | screen | other-be | scripts/other | generated | tests | docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3326 | 2 | 26 | 785 | 87 | 0/0 | 0/0 | 49/2 | 295/50 | 2/2 | 27/17 | 0/0 | 16/4 | 0/0 | 67/0 | 10/3 | 278/6 | 41/3 |
| 3329 | 3 | 30 | 1462 | 40 | 0/0 | 0/0 | 18/5 | 0/0 | 4/4 | 268/9 | 12/0 | 207/8 | 0/0 | 0/0 | 635/2 | 299/6 | 19/6 |
| total 2 | 5 | 56 | 2247 | 127 | 0/0 | 0/0 | 67/7 | 295/50 | 6/6 | 295/26 | 12/0 | 223/12 | 0/0 | 67/0 | 645/5 | 577/12 | 60/9 |


## roleByChangeOfUse

| PR | rounds | files | + | - | schema | migration | writer/db | run | gate/queue | API | shared | screen | other-be | scripts/other | generated | tests | docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3220 | 5 | 32 | 1226 | 137 | 0/0 | 0/0 | 0/0 | 340/69 | 36/3 | 0/0 | 0/0 | 115/39 | 0/0 | 1/1 | 11/1 | 544/16 | 179/8 |
| 3242 | 9 | 51 | 3599 | 140 | 19/1 | 0/0 | 24/6 | 700/37 | 224/17 | 16/3 | 111/0 | 445/43 | 0/0 | 0/0 | 398/3 | 1541/19 | 121/11 |
| 3273 | 4 | 12 | 712 | 53 | 0/0 | 0/0 | 0/0 | 166/13 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 419/34 | 127/6 |
| 3289 | 4 | 31 | 1390 | 97 | 0/0 | 0/0 | 36/0 | 65/29 | 20/5 | 295/15 | 19/0 | 244/18 | 0/0 | 0/0 | 255/8 | 425/19 | 31/3 |
| 3298 | 3 | 30 | 1687 | 27 | 0/0 | 0/0 | 0/0 | 0/0 | 6/5 | 222/4 | 39/0 | 245/13 | 0/0 | 0/0 | 709/0 | 436/2 | 30/3 |
| total 5 | 25 | 156 | 8614 | 454 | 19/1 | 0/0 | 60/6 | 1271/148 | 286/30 | 533/22 | 169/0 | 1049/113 | 0/0 | 1/1 | 1373/12 | 3365/90 | 488/31 |


## worldHeritage

| PR | rounds | files | + | - | schema | migration | writer/db | run | gate/queue | API | shared | screen | other-be | scripts/other | generated | tests | docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 2660 | 5 | 104 | 5100 | 1554 | 344/220 | 31/0 | 300/31 | 1067/203 | 139/148 | 79/69 | 67/15 | 570/186 | 23/5 | 4/4 | 580/8 | 1756/579 | 140/86 |
| 2661 | 13 | 47 | 3115 | 106 | 2/2 | 17/0 | 36/6 | 99/25 | 0/0 | 506/42 | 20/0 | 805/22 | 0/0 | 0/0 | 572/1 | 983/2 | 75/6 |
| 2663 | 1 | 6 | 138 | 12 | 0/0 | 0/0 | 0/0 | 42/8 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 0/0 | 88/2 | 8/2 |
| total 3 | 19 | 157 | 8353 | 1672 | 346/222 | 48/0 | 336/37 | 1208/236 | 139/148 | 585/111 | 87/15 | 1375/208 | 23/5 | 4/4 | 1152/9 | 2827/583 | 223/94 |


## marker

| PR | rounds | files | + | - | schema | migration | writer/db | run | gate/queue | API | shared | screen | other-be | scripts/other | generated | tests | docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3321 | 4 | 69 | 1677 | 194 | 51/0 | 0/0 | 11/5 | 338/124 | 25/12 | 29/2 | 37/5 | 254/6 | 85/0 | 0/0 | 88/4 | 643/23 | 116/13 |
| 3325 | 3 | 42 | 671 | 79 | 6/5 | 0/0 | 2/2 | 0/0 | 35/7 | 37/11 | 19/8 | 215/24 | 0/0 | 0/0 | 53/3 | 282/13 | 22/6 |
| total 2 | 7 | 111 | 2348 | 273 | 57/5 | 0/0 | 13/7 | 338/124 | 60/19 | 66/13 | 56/13 | 469/30 | 85/0 | 0/0 | 141/7 | 925/36 | 138/19 |


## markerYears_beside

| PR | rounds | files | + | - | schema | migration | writer/db | run | gate/queue | API | shared | screen | other-be | scripts/other | generated | tests | docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3334 | 3 | 47 | 875 | 158 | 20/1 | 0/0 | 11/6 | 16/16 | 23/4 | 52/5 | 33/11 | 163/40 | 94/21 | 0/0 | 154/0 | 196/32 | 113/22 |
| total 1 | 3 | 47 | 875 | 158 | 20/1 | 0/0 | 11/6 | 16/16 | 23/4 | 52/5 | 33/11 | 163/40 | 94/21 | 0/0 | 154/0 | 196/32 | 113/22 |


## ruins

| PR | rounds | files | + | - | schema | migration | writer/db | run | gate/queue | API | shared | screen | other-be | scripts/other | generated | tests | docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3171 | 5 | 36 | 1360 | 154 | 15/6 | 0/0 | 103/11 | 9/25 | 47/5 | 13/38 | 125/9 | 57/30 | 39/0 | 0/0 | 291/6 | 459/10 | 202/14 |
| 3189 | 5 | 34 | 1496 | 35 | 3/3 | 18/0 | 3/2 | 0/0 | 0/0 | 218/6 | 32/0 | 234/9 | 0/0 | 0/0 | 655/6 | 313/4 | 20/5 |
| 3208 | 3 | 21 | 327 | 63 | 2/0 | 0/0 | 0/0 | 0/0 | 3/3 | 92/37 | 0/0 | 34/14 | 0/0 | 0/0 | 135/0 | 48/2 | 13/7 |
| 3210 | 2 | 35 | 1177 | 119 | 1/1 | 0/0 | 27/17 | 392/41 | 67/24 | 2/1 | 8/0 | 43/12 | 0/0 | 0/0 | 7/1 | 573/12 | 57/10 |
| total 4 | 15 | 126 | 4360 | 371 | 21/10 | 18/0 | 133/30 | 401/66 | 117/32 | 325/82 | 165/9 | 368/65 | 39/0 | 0/0 | 1088/13 | 1393/28 | 292/36 |


## founding_beside

| PR | rounds | files | + | - | schema | migration | writer/db | run | gate/queue | API | shared | screen | other-be | scripts/other | generated | tests | docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3172 | 5 | 30 | 598 | 80 | 16/4 | 0/0 | 0/0 | 108/7 | 2/1 | 41/24 | 30/11 | 50/11 | 0/0 | 0/0 | 111/5 | 201/9 | 39/8 |
| 3186 | 5 | 28 | 1191 | 59 | 1/1 | 0/0 | 66/3 | 61/4 | 38/12 | 129/7 | 3/0 | 197/23 | 0/0 | 0/0 | 181/3 | 480/2 | 35/4 |
| total 2 | 10 | 58 | 1789 | 139 | 17/5 | 0/0 | 66/3 | 169/11 | 40/13 | 170/31 | 33/11 | 247/34 | 0/0 | 0/0 | 292/8 | 681/11 | 74/12 |


## observationDeck_beside

| PR | rounds | files | + | - | schema | migration | writer/db | run | gate/queue | API | shared | screen | other-be | scripts/other | generated | tests | docs |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 3079 | 2 | 25 | 1062 | 33 | 0/0 | 0/0 | 0/0 | 409/6 | 0/0 | 0/0 | 6/2 | 6/4 | 12/0 | 1/1 | 0/0 | 396/1 | 232/19 |
| total 1 | 2 | 25 | 1062 | 33 | 0/0 | 0/0 | 0/0 | 409/6 | 0/0 | 0/0 | 6/2 | 6/4 | 12/0 | 1/1 | 0/0 | 396/1 | 232/19 |


## 2. The split into three classes, per pull request

K stays in both models; E one curator's correction, end to end; M storage, writer, gate, held answer. By file name, with the
rules below; generated lines are shared out by which endpoints the PR adds (3279, 3329, 3298, 3189: 95 % E; 3289, 3242: 90 %;
2661: 85 %; 3186: 80 %; 3325: 30 %; others 0).

| PR | K | E | M |
|---|---|---|---|
| 3270 | 280 | 12 | 299 |
| 3279 | 189 | 1667 | 94 |
| 3287 | 257 | 6 | 443 |
| 3305 | 591 | 3 | 142 |
| 3311 | 308 | 0 | 43 |
| 3313 | 187 | 0 | 0 |
| 3326 | 747 | 0 | 38 |
| 3329 | 71 | 1373 | 18 |
| 3220 | 1031 | 0 | 195 |
| 3242 | 2425 | 409 | 765 |
| 3273 | 506 | 0 | 206 |
| 3289 | 85 | 1224 | 81 |
| 3298 | 123 | 1558 | 6 |
| 2660 | 2839 | 51 | 2210 |
| 2661 | 244 | 2011 | 860 |
| 2663 | 138 | 0 | 0 |
| 3321 | 1492 | 9 | 176 |
| 3325 | 247 | 406 | 18 |
| 3171 | 877 | 6 | 477 |
| 3189 | 68 | 1298 | 130 |
| 3208 | 310 | 0 | 17 |
| 3210 | 733 | 41 | 403 |


Rules, first match wins, K when none matches:

```text
K   \.md$
K   ^db/world-heritage-extensions|^db/catalogue-coverage
M   ^db/(init|migrations)
E   conditionsController|ruinsController|partListingController|partListingDates|usesController|uses\.db\.test|kindStart|placeFounding|heritageCorrection|heritageScope|partListingCorrection|curationEditController|commemoratesBody
M   conditions\.db\.test|ruins\.db\.test|notInWorship\.db
E   conditionSchemas|ruinSchemas|partSchemas|curatorActSchemas|heritageCorrectionSchema|commemoratesSchemas
E   routes/|responses/(parts|periods|heritageCorrection)
E   frontend/src/api/(conditions|ruins|parts|uses|heritage)|queryKeys
E   ConditionRows|RuinsRows|PartListing|partListingWords|PartRow|PlaceParts|UseRows|KindStarts|HeritageCorrectionDialog|heritageForm|HeritageFactsSection|LifeMarkerFields|SubjectLinesFields|SubjectRoleGroups|CurationDialog|PlaceDatesSection
E   curationLog|LogWords|actRows|actKind
M   acceptSource|declineSource|membershipWriter|publishHeld|publishController|lifecycleController|HeritageConflict
M   lifetimeWrites|heritageWrites|changeSet|experienceUpsert|heldHistory|subjectWrites|actsStore|placeFields|catalogueWriteLint|owners\.json|tableTiers
M   (Writer|heritageWriter|placePeriodsWriter|listingWriter|subjectWriter)[^/]*\.ts$
M   heldPeriods?[^/]*\.ts$|heldPeriodAnswer|heldPeriodShape|heldGapRuins|lifetime(Ruins|NotInWorship|MembershipStart)\.db
M   standingController|kindListingController|reviewQueue|db/membership|claims
```

## 3. Counted surface of the 51 area-slice PRs

Read from each PR body's "Review surface" line. PRs without a figure: 2670, 2714, 2715, 2727, 2755, 2758, 2851, 2880 (added
58, 157, 476, 399, 626, 1,716, 329, 220).

| area | PRs |
|---|---|
| #2648 | 2660, 2661, 2663 |
| #2649 | 2665, 2667, 2668, 2669, 2670 |
| #2650 | 2672, 2674, 2679, 2680, 2684, 2685, 2687 |
| #2651 | 2705, 2713, 2714, 2715, 2722, 2727 |
| #2652 | 2731, 2737, 2744, 2755, 2758, 2779, 2773, 2799, 2801, 2806, 2802, 2808, 2810, 2821, 2822, 2825, 2827, 2828, 2841 |
| #2653 | 2852, 2851, 2858, 2867, 2857, 2876, 2875, 2883, 2880, 2881, 2895 |


75,834 / 43 = 1,764. Target surface (concepts.md § 7), thousands, low-high: S1a 3-5, S1b 67-100, S1c 10-13, S1d 10-12, S2a 11-13,
S2b 5-6.5, S3 3.3-4.5, S4 24-31 (said to be over), S5 7.9-9.9, S6a 6-9.5, S6b 2.7-4.2, S7a 2.7-3.5, S7b 5-6.5. Sum 157.6-218.6.
Divided by 1.764: 89-124 PRs.

Payback on lines: the core S1a + S1b is 70-105k. Class M is 6,621 / 6 facts = 1,103 a fact: 64-95 facts. With class E without its
generated lines added (6,217 / 6 = 1,036), if the correction is credited to the target: 33-49 facts. The target's own new lines
per fact are not subtracted.

## 4. Code that names each mechanism's tables today

Non-blank, non-comment lines, generated files left out. Whole tree: backend 981 files, 131,641 lines; its and the frontend's tests
1,330 files; frontend 669 files, 88,809 lines; `db/init` 8,186. "Whole" is the size of the files that match, "match" the
lines that do.

| mechanism | backend files | whole | match | frontend files | match | db/init match | test files | match |
|---|---|---|---|---|---|---|---|---|
| 2.1 values+versions (changeset, reported/view columns, claims, choices) | 113 | 25743 | 383 | 9 | 6 | 164 | 174 | 601 |
| 2.2 gate+queue (questions, held, conflicts, proposals, log) | 107 | 21437 | 321 | 10 | 8 | 319 | 259 | 1253 |
| 2.3 time (period tables, triple columns) | 34 | 7218 | 306 | 6 | 7 | 303 | 59 | 373 |
| 2.4 settle (derived columns/tables and their refresh) | 74 | 14841 | 190 | 1 | 0 | 251 | 86 | 333 |
| 2.5 offered (predicates) | 218 | 35075 | 417 | 2 | 0 | 9 | 89 | 167 |
| 2.6 identifiers | 142 | 27175 | 510 | 16 | 32 | 147 | 277 | 1114 |
| 2.7 suggestions | 18 | 2800 | 72 | 0 | 0 | 71 | 15 | 53 |
| names: experiences table/type | 358 | 56290 | 2092 | 226 | 2031 | 243 | 476 | 3755 |
| whole (union 2.1-2.7) | 304 | 48552 | 2151 | 40 | 53 | 1203 | 378 | 3368 |


The patterns:

```text
{
'2.1 values+versions (changeset, reported/view columns, claims, choices)': r'experience_sync_change(s|_fields)\b|\breported_[a-z_]+|experience_view_choices|curated_fields|record_rule_reads|experience_subject(s|_lines)\b|experience_makers|record_heritage_inscriptions|experience_websites',
'2.2 gate+queue (questions, held, conflicts, proposals, log)': r'experience_(held|conflict)_decisions|experience_merge_proposals|experience_time_proposals|record_period_questions|experience_series_proposals|experience_component_item_proposals|experience_point_name_asks|experience_point_hints|experience_border_(leaves|answers)|experience_visit_questions|curation_state|experience_curation_log|review_queue_(admin_keys|dirty)|curator_queue_set_aside|experience_planned_kind_answers|find_site_links',
'2.3 time (period tables, triple columns)': r'\b(place_periods|record_periods|record_listings|record_danger_periods|experience_treasure_periods?|experience_treasure_period_views|experience_relation_periods|place_seasons|experience_time_proposals)\b|\bfrom_(year|month|day|span|circa|first)\b|\buntil_(year|month|day|span|circa|last)\b|approx_date_ok|period_ok|date_first|date_last',
'2.4 settle (derived columns/tables and their refresh)': r'\b(refresh_[a-z_]+|settle_place_shapes|recount_crowding|whole_leaves|whole_counted_places|experience_regions|experience_shape_regions|experience_lies_within|membership_crowding|stands_today|link_here_today|here_today|review_queue_dirty|experience_pairing_due|mark_pairing_due)\b',
'2.5 offered (predicates)': r'\b(PLACE_SEEN|membershipOffered[A-Za-z]*|placeOffered[A-Za-z]*|offered[A-Za-z]*Sql|membershipOffersSql|placeSeenSql|place_offered|[a-z]+OfferedSql|LIVE_PLACE|readerPredicates)\b|membership\.js',
'2.6 identifiers': r'place_identifiers|place_identifier_verdicts|place_identifier_|\bexternal_id\b|wikidata_items|experience_merges|experience_separations',
'2.7 suggestions': r'experience_(view|merge|visit|kind|component_item|point_hint)_suggestions|lead_dedication_readings|life_act_readings|life_marker_readings',
'names: experiences table/type': r'\bexperiences?\b|Experience',
```

Modules by family (code files, lines; test files, lines):

- run gate: changeSet/changeRecorder/upsert/lifetimeWrites/heritageWrites/subjectWrites… | code 11 files 2682 | tests 22 4401
- answers+queue controllers | code 73 files 10525 | tests 74 15061
- suggestions controllers | code 11 files 1330 | tests 8 1321
- correction controllers | code 16 files 2266 | tests 18 3143
- db writers | code 19 files 3747 | tests 12 2120
- time writers | code 7 files 1135 | tests 9 1609
- membership+readerPredicates+placePins+sourceViews | code 6 files 908 | tests 6 1154
- sync whole | code 292 files 38603 | tests 324 50129
- curation screens | code 147 files 18314 | tests 100 16495
- shared dialogs | code 18 files 2765 | tests 14 2431
- merge/separation/identifiers | code 8 files 966 | tests 5 1266

## 5. Counts on dev, 2026-12-22 (read-only)

- `select says, count(*) from place_periods group by 1`: stood 9,685, ruined 745, used 602, founded 246, secular 13, sited 2, closed 1.
- `select count(*) from place_seasons`: 1. `experience_view_choices`: name 5, location 3.
- Places with records from two or more source rows: 2,692 (`having count(distinct source_id) > 1`). With differing `reported_name`: 570.
- Places where two records state periods of one `says` (not of a membership), and where the lists differ: stood 541 / 1,
  ruined 130 / 0, used 53 / 0, founded 13 / 0.
- `experience_curation_log`: 2,507 rows, of which merge_proposal_answered 1,222, published 532, part_added 386,
  component_items_answered 164, merged 126, admission_changed 51, held_period_answered 2, time_proposal_answered 2, edited 1, ruin_changed 1.
- Longest no-change runs (`experience_sync_logs`), minutes: Public art 29-50, Monuments 30-46, Places of worship 17, Archaeology 7.6, World
  Heritage 2.5-3.4, bridges and squares about 2, towers and skyscrapers under 1.

## 6. The gold standard's gaps, by class

`git show origin/main:db/catalogue-coverage/gold/gaps.yaml | grep -oE 'class: .*' | sort | uniq -c`; 841 facts.

bounded-date 125, uncertain 102, belongs-elsewhere 94, first-date 91, founding 81, reused-part 72, designation 69, part-state 67,
one-of-many-places 65, field-scope 45, moving-season 9, extraterritorial 5, no-kind 4, seasonal-relation 3, many-hands 3,
lost-original 3, owner 2, vocabulary 1.

`fieldTable.ts` marks 31 of 64 fields `live: null`. Eleven of them are machinery the comparison skips. The other twenty: alias, address, length_km, stop,
arrival_point, placed_in, hidden_in, held_in, claimed_by, season_rule, construction, access, visible, replaced_by, replica_of,
is_class, dedicated_to, buffer_ha, copy_of, classified_as. For some of these a column exists and nothing writes it; for `buffer_ha` and
`placed_in` the product holds a part of the fact elsewhere.

## 7. Where the target's figures come from

Snapshot `README.md` and `concepts.md` §§ 7, 10, 11; `targets.md` §§ 3, 4 (budgets, ×1.7); the perf and workload reports they name.
Product: `docs/tech/performance.md`; the review queue PRs #3114, #3119, #3124 (456 to 115 ms). `field = '…'` in the target:
`grep -nE "field = '" schema/*.sql | wc -l`, 130. Registry checks: no `founded`, `secular` or `not_in_worship` in `schema/` or `fields.ts`.
Controllers opening a transaction: `grep -rlE "query\('BEGIN'\)" backend/src/controllers/experience`, tests left out, 52.
