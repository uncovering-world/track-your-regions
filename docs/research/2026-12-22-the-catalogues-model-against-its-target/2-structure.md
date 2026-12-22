# The structure, mechanism by mechanism: the product against the target

Product: origin/main at `f0c354fab` (2026-12-22). Target: `docs/research/2026-11-28-catalogue-target-model/`. Counts come from commands and SELECTs listed in `2-structure-evidence.md` beside this file. "Inferred" marks what I conclude rather than read. I ran no test and no build.

## 0. The picture in one table

| mechanism | rating of the product's way | what to take from the target | whole mechanism needed? |
|---|---|---|---|
| names | sound; two vocabularies side by side | one codemod, on its own merit | no dependency either way |
| 2.1 statements, versions, one shown rule | **storage sound; the way a shown value is decided is structurally wrong** | keep every source's view, derive the shown value by one rank rule, one gate for every field | no |
| 2.2 gate and queue | sound with named repairs | one table and one answer path for questions that are not values | no |
| 2.3 time | sound with named repairs | one overlap rule, one set of generated days | no (EDTF: no) |
| 2.4 settle at commit | sound with named repairs | one set of marked places, drained once per transaction | not the full settle |
| 2.5 offered | sound with named repairs | day ranges stored on the membership, one predicate for today and for a past date | one column pair |
| 2.6 identifiers | sound with named repairs | works in the registry; records hung on identifiers only if merges multiply | not now |
| 2.7 suggestions | sound; repair optional | one table and one writer | cheap whenever the area is touched |

Two facts frame everything below.

- **The target is not small.** 18,637 SQL lines, 500 functions and 144 triggers, against the product's 12,831, 231 and 135. It moves rules into the database; it does not mainly remove them.
- **The product already uses the target's central idea in three areas.** "Store each source's view, rank the views, derive what is shown" is how outlines and lines work (`shown_view()`, `08-ground.sql`, ADR-0232 d2) and how views of work periods (`experience_treasure_period_views`) and place periods (`record_periods`) are kept. Names, subtitles, pictures, coordinates, articles, makers and subject lines work the other way. So the product holds two answers to one question, and the newer one is the target's.

## 1. Names

**Product.** `experiences`, `treasures`, `experience_sync_logs`. "experience" occurs 22,146 times and "treasure" 2,818 times in the TypeScript of the three packages. New tables say `place_periods`, `place_identifiers`, `place_seasons`, so one concept has two names inside the schema. **Target.** `places`, `works`, `runs`, by one codemod.
**Left.** S4's plan leaves "the rename to `works`" on purpose. I found no recorded reason for dropping the S0 rename. ADR-0225 d5 had refused it before the fresh-database regime (29 tables, 37 foreign keys).

- *For the product:* I found no bug caused by a name; the codemod conflicts with every open branch.
- *For the target:* nothing is in production and no outside client holds the wire's names, so it will not get cheaper.

**Rating: sound.** The rename changes no behaviour and should not be counted for or against the target.

## 2.1 Statements and versions

**What the product does.** The shown value is a column on `experiences` (37 columns), or rows of a typed table. The run writes it directly, after claims, other sources, field families and the gate have each changed what it may write. What a source said is kept only for some fields: `source_records.reported_*` for name, subtitle, picture, credit, coordinate, article, makers, label and length; `record_geometries`; `record_periods`; the work-period views. No record keeps a source's description, tags, website, inscription text or subject lines.

**The same rule held several times.**

1. *Verbatim copies.* `withMakerChanges` (`makerWrites.ts`) and `withSubjectChanges` (`subjectWrites.ts`) have the same body, comment included. `withHeritageChanges` is that body with another significance rule. `withLifetimeChanges` is a fourth form. Four modules (2,053 lines) repeat most of decide, preview, write, publish and accept.
2. *Drifted decisions.* Whether "the first value of a field another source left blank passes the gate":

   | | makers | dates | subtitle | works | subject lines |
   |---|---|---|---|---|---|
   | first value passes | yes | yes | yes | yes | **no** (`decideLine`) |
   | another source's standing view is weighed | yes | since #3093 | yes | only an end | **no** |
   | an earlier refusal is looked up inside the decision | yes (`refusedBefore`) | no (question table) | elsewhere | yes (`gate.refused`) | no |

   The first row was found out field by field, from full queues: #2710 (854 held makers on 788 places), #2720 (works),
   #2733 (256 held links, the Mona Lisa's among them).
3. *`listAction` (`lifetimeWrites.ts`) and `linkAction` (`museum/linkPeriodWrites.ts`)* return the same four words, keep / fill / write / hold, for a list of periods. For another source's list the first asks or weighs it and the second keeps silently unless a seen work leaves today's list. Some of this is meant (periods before 1900 pass for works only); nothing says which part is.

**The shown value depends on the order of arrival.** `keptAsStored` (`sourceView.ts`) keeps what the place holds when sources differ. The rule is deliberate (ADR-0084). Measured on dev, with no curator claim on any place:

- 598 parts have a component name and a kind's name that differ: 573 show the component's, 20 the kind's, 5 neither.
- 190 places have two sources' coordinates that differ: 71 show the best-ranked source's, 4 another's; 115 show none because an outline or a shape of none replaced it.
- 2 places have two pictures that differ; both show the lower-ranked source's.

So at most about 30 values rest on arrival order today (some may be held changes or curator's answers), out of 900 places with more than one admitted source (of 23,430). No wrong fact follows from these by itself. The number is small because runs go in a fixed order and few places have two sources. It grows with each regional source, which is what is coming (inferred).

**Workarounds this produced:** `fieldFamilies.ts` (a table of which source family owns which field, so that one run does not erase another's); `nobodyStandsBehind` (a special removal rule); `curated_fields` word lists (178 lines in 74 files name them or their predicate); `metadata` JSON holding website, article, credit, item; 14 named gate passes.
**Wrong facts it produced:** #3093 (a second source's dates dropped without asking); #2766 (a "kept" empty coordinate written as 0°, 0°: Patan, Bhaktapur); #2759 (12 places lost their outline); #2708 (a run emptied pictures and subtitles on parts of 49 sites, because one decision stood in two places); #2865 (150 sites' held removals lost).

**What the target does.** One table of statements with versions, one gate function, one ranking (`eligible_versions`, `shown_claims`). It removes copies 1 to 3, the families, the removal rule, the claim lists, the source-view code and the kept-as-stored path. #3093, #2766, #2708 and #2865 could not happen in that form (inferred from the schema). It does **not** remove:

- the exceptions: its gate names nearly the same passes (first date, same picture credit, short move, qualifier, typography, type within words), in 507 lines of SQL;
- reading, cards, words and tests. Of the +4,360 lines of the "ruin" fact (4 PRs) and +3,250 of "not in worship" (3 PRs, the same shape), storage and gate are the small part.

What it adds: about 420,000 version rows for 25,000 places; values typed by a 62-field registry compiled into CHECKs; rules debugged in SQL. "Why is this shown?" becomes one query, which is better than today's reading of change history.

**What the slices took and why.** Four slices each refused it, each for a local reason:

| slice | reason given | judgement |
|---|---|---|
| S1 #2648 | for World Heritage alone it would make two gates | sound for a slice |
| S2 #2649 | the same; about +15,000 lines against +7,300; left to #2650 | sound for a slice |
| S3 #2650 | "no requirement asks for" it; about +20,000 against +8,600 | **weak**: S1 and S2 had deferred to this slice |
| S4 #2651 | S3 declined it | follows from S3 |

The mechanism was never judged as a whole. An audit of 2026-12-16, an unpublished working paper of #2458, found the same. ADR-0226 d2 asks a slice to say why in its pull request; that audit found no PR body that does.

**Strongest case for the product.** Typed tables with their own CHECKs and foreign keys are easy to read, query and extend. Kinds' facts (inscriptions, danger, periods) sit in good homes. The measured harm from arrival order is about 30 values. The five bugs are closed. The rewrite touches every writer, card and run at once, on a schema no application line has used.
**Strongest case for the target.** The gate has been written at least five times and disagrees with itself. Each new structured fact writes it again, and each new source meets a rule that depends on who came first. ADR-0255 has already ruled for shapes that "a place's shape follows what it holds, never the order it arrived in"; the other fields still break that rule.

**Rating: the storage is sound; the decision of a shown value is structurally wrong.** It can be put right without `claims`:

- **R1. One gate function.** `decideField(stored, reading, others, answered, gate, rules)`, where `rules` per field say how values compare, whether a first value passes, and how another source counts. Makers, subject lines, inscription facts and both period lists use it, and `with*Changes` becomes one. TypeScript only, no schema. It depends on nothing else, and each structured fact added before it writes the gate again.
- **R2. Shown = ranked view for the five `VIEW_FIELDS`.** `reported_*` and `experience_view_choices` exist. Compute the value as `shown_view()` does for outlines: a curator's value, a curator's choice, then source order; go on asking where sources differ. About 30 values change. It needs an ADR that narrows ADR-0084, which refused a source ranking, mainly because a place's kind and colour would have followed it; ADR-0232 has since taken one for outlines. Held values must stay out of the ranking, so a record needs its accepted view beside its last read one. That is the real work of R2.
- **R3. Record what each source says for the rest**: description, tags, website, subject lines. Then retire `fieldFamilies.ts` and `nobodyStandsBehind`.
- **R4. One field registry** joining `PLACE_FIELDS`, `CLAIM_FIELDS`, `VIEW_FIELDS`, R1's rules and the CHECK lists.

If R2 and R3 are both done, moving to `claims` later is a change of storage and no longer a change of rules.

## 2.2 The gate and the queue

**Product.** 18 open question kinds (`QUEUE_KINDS`). Their answers are held on 22 tables with an answer or decision column. `reviewQueueKeys.ts` (1,084 lines) is a union with an arm per kind. The union took 296 to 394 ms, so its admin keys are cached: `review_queue_admin_keys`, `review_queue_dirty` and 28 triggers (ADR-0262). There are 19 `*OpenSql` predicates and 10 answer, decision or take-back modules of 2,354 lines.

**Pairs.**
1. Take-back is written for each question: `takeBackMergeProposal`, `takeBackSeriesAnswer`, `takeBackPointItem`, `takeBackIdentifierVerdict`, `reopenListing`, `reopenConfirmed`. Misses in it: #3206 (a near pair's restored answer could not be taken back). The rule for asking again is also per question: #3213, #3125.
2. Moving a question in a merge: `moveHeldDecisions`, `moveConflictDecisions` and `moveViewChoices` are three functions for one act, moving a curator's answer with the place.
3. The gate is in SQL CASE arms (`experienceUpsert.ts`) and in TypeScript (`computeChangeSet`), held together by tests.
   #3112 (a note dropped on three cards) and #2695 (evidence missing) are the same kind of omission in the cards.

**Target.** `questions` holds 10 catalogue asks and two of the maps, with an answer that must fit its ask, asked once by a unique index; a proposal is a version's status. The queue is a view, and its first 50 rows take 4.0 ms, so no cache is needed. It is not one table: the view still reads `records`, `claim_versions`, `questions`, `item_candidates`, `part_cycles`, `region_keys`, `places`, `views_asks` and shape versions, for 16 asks. Its `questions` table carries about ten CHECKs that say which columns belong to which ask. That is the usual price of one table for unlike things.

**Slices.** S3 gave held and conflict decisions typed homes. ADR-0262 cached the keys and did not reshape the sources. Sound as a performance repair; it added 28 marks.

- *For the product:* each question has columns that mean one thing and a foreign key to what it asks about. The cached keys are proved against the plan (`reviewQueueKept.db.test.ts`). Few curator answers exist yet, so the paths are little used.
- *For the target:* the next question (an open season, a festival's date) costs a table, a predicate, an arm, a trigger, a take-back and a merge move. In the target it costs one word in a CHECK, an opener and a card.

**Rating: sound with named repairs.**
- **R5.** One `questions` table for questions a run or pass raises that are not values: visitability, pin, series, component item, border, time proposal, pair. Give them shared lock, scope, answer, take-back and merge move. Held values stay where they are. Take new questions first and move the old ones when touched. Up to six arms and most of the 10 modules shrink (inferred).
- The key cache stays until that is done; then measure whether it is still needed.

## 2.3 Time

**Product.** Eight tables carry the same block of 17 or 18 date columns (about 140 columns), under one CHECK, `period_ok()`. Days are counted by `date_first`, `date_last` and `day_index`, twins of `lifetime.ts`, held equal by `lifetimeTwin.db.test.ts`.

**Pairs, and these have drifted.**
1. *Overlap.* `danger_periods_hold()` and `relation_periods_no_overlap()` have one predicate, copied: an end with no date reaches to the period's own start. `link_periods_hold()` differs: such an end reaches for ever. `place_periods` has no guard in the database, only `followerFault()` in TypeScript. So "gone at an unknown date, then back" is accepted for a place and refused for a work: a painting stolen, and returned, with no known year of the theft cannot be stored without inventing one.
2. *A date after today* is refused by the database for a work and not for a place.
3. *Outer days.* `from_first` and `until_last` are generated on five tables and written by hand on three (`record_danger_periods`, `experience_relation_periods`, `regions`).

A stale reading a person sees: #3310 (open), a list of a past year marks a place with today's closure.

**Target.** One `valid` EDTF string with generated days on the version. It removes all eight blocks and all four overlap forms. It adds a parser of an EDTF subset in SQL, values an engineer cannot read with plain `year`/`month` columns, and the concept's own gap: no movable date (concepts § 10.7), which festivals need.

**Slices.** S1 chose typed columns; S2 refused EDTF alone because it would rewrite S1's tables a day later. The reason is schedule, but the outcome is right: columns can say what the text says, and the interface edits parts of a date.

- *For the product:* dates are plain, checked and tested; 11,281 place periods and 12,916 record periods live on them.
- *For the target:* a ninth table copies the block and picks one of three overlap rules by accident.

**Rating: sound with named repairs.**
- **R6.** One `periods_overlap(...)` SQL function used by every guard, with a guard on `place_periods`, `record_listings` and `record_periods`, and one stated rule for an unknown end. Generate the outer days on all eight. Small.
- **R7.** Give every mark a day (`closureMarks.ts` `marksOf`): #3310.
- EDTF: do not take it. A composite type or a shared column list checked by a gate is enough against copying.

## 2.4 Settle at commit

**Product.** 87 declared triggers in the domain files (31 derivations, 36 marks, 15 invariants, 4 local, 1 cascade); 133 in the whole database. A write fires them at once, row by row or per statement. Beside them, 14 TypeScript files call `refresh_*`, `recount_*` or `settle_*` by hand, 29 times. Three kinds of delay exist: the queue's marks, the pairing's marks (`experience_pairing_due`) and a daily pass over dates (`refresh_standing_due`).

**Pairs and misses.**
1. *A hand-listed set of inputs.* `mark_pairing_due()` has ten triggers that each list which column matters. The item registry was missing from the list: #3207.
2. *A hand call forgotten.* `refresh_place_named_regions()` has 12 call sites. The undo paths of a region edit and a merge do not call it: #2836 (open). Placement after a layer build can fail and leave old regions: #2807 (open). The Catalogue Check "a place whose regions no longer match" does not see it, since what it compares is stale too.
3. *Order.* ADR-0255 exists because a shape depended on which trigger came first.

**Target.** Triggers only mark; one `settle()` runs once at commit in eight ordered steps, and settling again changes nothing. It removes order dependence, hand calls and most stale-data checks. Price, by its own § 10 and § 11:

- a settling commit of one place takes about 81 ms on an empty database and 138 ms on a full one;
- "a settle bug blocks every write", and errors arrive at COMMIT, away from the statement that caused them;
- plans are forced by hand and could go quadratic after an upgrade. `mark` and `settle` files alone are 980 lines of the 3,772 in `15-*.sql`. The load on real writers was never run by an application.

**Slices.** ADR-0227 names an owner and a class for each trigger; `owners.json` is checked by a gate. That took the order and the ownership without the mechanism. S1's plan left settle "on purpose", with no reason beyond slice size.

- *For the product:* a trigger is close to its cause; a mistake affects one derivation; writes are rare; the owner file makes the set visible.
- *For the target:* three of the misses above are one error, "someone forgot to say what depends on this", and adding a derivation adds one more chance of it.

**Rating: sound with named repairs.** The full settle costs more than these faults justify.
- **R8.** One per-transaction set of changed places and one drain at commit for the *cross-table* derivations only: placement, named regions, crowding, pairing marks, queue marks. Shape, pin and standing stay immediate. The 29 hand calls and the ten pairing triggers become marks. The schema already has 17 constraint triggers, most of them deferred, doing this one by one (tile version, crowding), so it is a known form here.
- **R9.** A check that recomputes from sources and does not compare two derived tables, for #2807.

## 2.5 Offered

**Product.** The rule is named and its raw forms are refused by lint: one raw spelling of admission is left in TypeScript (`regionWriter.ts`), and seven of `source_membership = 'present'`. But "offered" is a family: 55 exported predicates in `membership.ts` and 36 in `readerPredicates.ts`.

**Pairs.**
1. *Today and a past date are two sets:* `placeShownSql` / `placeShownOnDaySql`, `noLongerSql` / `noLongerOnDaySql`, `stands_today` / `standsOnDaysSql`. The second section predicate leaves out crowded places and the first does not. The comment explains the second; I did not measure whether any place shows the difference.
2. *TypeScript and SQL:* `placeOfferedSql` / `place_offered()` (held equal by a test); `standsOnDaysSql` / `place_stood_within()`, spelled twice because the call took 245 ms against 54 ms inline (held by `pastLists.db.test.ts`).
3. *A column with a clock:* `stands_today` and `gone` need a daily pass to stay true.

**Target.** `memberships.offered_days`, a set of day ranges; every reader asks `offered_days @> d`. It removes the twins, the clock and the computation at read. It brings a derived `memberships` table, which needs a derivation step.
**Slices.** ADR-0232 and #2653 kept predicates and computed past dates at read (27 to 92 ms, #2858). Sound on the numbers.

- *For the product:* the predicates are documented, tested and fast enough; bugs here have been few.
- *For the target:* each new surface chooses among some 90 names, and must choose again for a past year. #3310 is that mistake.

**Rating: sound with named repairs.**
- **R10.** Store `stood_days` and `listed_days` (`int4multirange`) on `source_records`, written by `refresh_standing()` and the listing derivation, which already write `stands_today`, `gone` and `source_membership` there. One predicate then takes a day, today included. About ten `OnDays` predicates, `place_stood_within()` and the daily pass go. This is the best ratio of gain to size here (inferred).

## 2.6 Identifiers

**Product.** `place_identifiers` (28,407 rows) is *derived* by triggers from records, items and curators' verdicts (`refresh_place_identifiers()`). Ids are also in `source_records.external_id`, `wikidata_items`, `metadata.wikidataQid` (12 lines of code read it) and `treasures.external_id`; works are not in the registry. A merge moves ten sorts of row one function at a time (`moveEverything`, `placeMerge.ts`), records what it moved as JSON, and has a mirror for the undo (535 lines). A separation repeats part of it (`moveWhatIsItsOwn`, 343 lines).
**Drift.** #3207 (marks), and the later arguments `record.viewChoices ?? []` and `wholeRecords ?? []`: merges made before those tables existed do not carry them back. Each new table on a place needs a line in three functions; 40 tables point at `experiences`.

**Target.** Records and statements hang on an identifier by a composite key with ON UPDATE CASCADE, so a merge is an update of `identifiers`. It removes the list of moves and the undo mirror. It brings four-column keys, deferred for a merge, and guards at commit.
**Slices.** S4 left works out of the registry on purpose; I found no reason stated for keeping records off it.

- *For the product:* merges are rare and rest on a person's answer; the code is explicit and tested both ways.
- *For the target:* a second source of one kind and works from several museums will make merges and shared ids common.

**Rating: sound with named repairs.** **R11.** A test that lists every foreign key to `experiences` and demands that each is moved, follows a record, or is named as staying. **R12.** Works in the registry when a second source of works arrives. The cascade is not worth a rebuild by itself; it comes free only with `claims`.

## 2.7 Suggestions

**Product.** Six tables, each with asked, judgement or reading, confidence, probabilities, model, tokens and time; six modules, 657 lines. `recordMergeSuggestions` and `recordComponentItemSuggestions` are one insert with other keys. **Drift:** what makes a question "changed" differs: point hint and component item hold a version number, visit a hash of its wording, kind a digest of its options, merge and view nothing, so rewording those two asks nothing again. Kind and visit write one row a call; the others write a batch.
**Target.** One table with a task and nullable subjects. Same meaning, less code, weaker foreign keys per task.
**Slices.** No reason found. Rows: 10,000 visit suggestions; the other five hold 829 together.

- *For the product:* judgement words are checked per question and each row must have its subject.
- *For the target:* the next question to a model is a word and not a table.

**Rating: sound.** Repair when a seventh is needed: one table, one writer, a required question version. It depends on nothing else.

## 2.8 Does the canon side need the rest?

Only in part. Releases and points of view read bricks and day ranges, and re-place many places at once. They use 2.4's idea (a set of changed places) and 2.5's day ranges, not `claims`, `questions` or EDTF. `13-countries.sql` already holds points of view without them (inferred from both schemas).

## 3. What follows

1. The product is not a pile of workarounds, and it is not the target in other words. Five areas are sound with bounded repairs, two are sound.
2. One thing is wrong in structure: how a shown value is decided. It also costs most as sources and facts are added.
3. The reason against `claims` was sound for each slice and was never tested for the whole. Tested here, the case for the *idea* is strong and the case for the *machinery* is not: the measured harm is about 30 values and five fixed bugs, and the exceptions, readers and cards stay in either model.
4. R1, R6 and R10 are small and depend on nothing; R2 needs its ADR. The list is itself large. If the maintainer expects several sources per field soon and wants R2, R3, R4 and R5 all at once, that sum approaches the target's 2.1 and 2.2, and the choice should then be made between the two honestly, by estimate. I have made no such estimate.
5. **What would change this judgement:** a trial of two regional sources on one kind. If more than a few percent of places have differing views, or a third structured field needs a gate R1 cannot express, take `claims` for place facts.

**Not checked:** whether R1 fits every special case of `lifetimeWrites.ts` (925 lines; I read its decision functions, not all of it); effort in days; the target's speed under the product's own writers, which nobody has measured.
