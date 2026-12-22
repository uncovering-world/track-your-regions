# The defects, one by one (evidence for 1-defects.md)

Read on 2026-12-22 from the issues and pull requests, `origin/main`, and the frozen target
(`docs/research/2026-11-28-catalogue-target-model/`). The verdicts are judgements made by reading the
SQL; nothing was executed. "TypeScript" in a row means § 3 of the target's `concepts.md` leaves that rule in
the application, so the same code would run on it.

Verdict = what the target's design would have done: PREVENTED (a named constraint, trigger or table),
PREVENTED, arguable (it holds only if the TypeScript writer also states the right thing, or only for part
of the defect), NO DIFFERENCE, LIKELIER or harder.

## Bugs kept: 80 of 132

| issue | what went wrong for a person | root cause, and what the target has | mechanism | verdict | the other arguable verdict |
|---|---|---|---|---|---|
| #3310 | The list as of 1995 marks the Pergamon Museum "closed until 2027" | `marksOf` (`closureMarks.ts`) takes no year and the closure has no stated start. In the target a NULL start is "since always" (`edtf_days()`), so 1995 falls in `closed_days`; `visit_trip_misfit()` would also refuse a 1995 sighting of a work there | 2.3 | NO DIFFERENCE | LIKELIER or harder |
| #3308 | Groups of places are suggested for refusal as "not one place" | The question text in `visitReading.ts` predates the decision to keep groups as wholes. Wording is TypeScript in both (concepts § 3) | 2.7 | NO DIFFERENCE |  |
| #3293 | A moved or new place waits a week for its outline | `outlinesFrom` runs only at a layer build. Settle reacts to a statement; here nobody had stated the outline yet | none | NO DIFFERENCE |  |
| #3255 | A church turned mosque still reads "Cathedral" | The type is read from an ended P31. In `fields.ts` the target's `type` is `timed: false`, so an ended class has nowhere to go | 2.1 | NO DIFFERENCE |  |
| #3252 | Finds stay listed at a museum the run stopped admitting | The run reconciles links only at venues it writes. Target: `held_at` is a statement on the work's own record and `work_venues` is derived. But when a source withdraws a value is TypeScript | 2.1 | PREVENTED, arguable | NO DIFFERENCE |
| #3236 | Works stay at a museum no longer admitted and are never updated | As #3252, in Art Museums | 2.1 | PREVENTED, arguable | NO DIFFERENCE |
| #3232 | A candidate is offered to the farther of two parts | Fixed radii in the pairing pass; thresholds are TypeScript | 2.2 | NO DIFFERENCE |  |
| #3219 | A virtual museum is admitted as a venue | The venue class test; admission is TypeScript | none | NO DIFFERENCE |  |
| #3218 | A work reads as having left a museum it was never in | The correction ends the link as a departure does. Target separates `retracted_at` (never so) from `valid_until` (was so), if the writer picks the right one | 2.1 | PREVENTED, arguable | NO DIFFERENCE |
| #3213 | A curator sees a reading made for an older question | Another card's hint stands in and is not asked again. Target: `suggestions.asked_key`, generated from what was sent | 2.7 | PREVENTED, arguable | NO DIFFERENCE |
| #3209 | A rebuilt place says it was built with the first building there | P571 dates the first building | 2.3 | NO DIFFERENCE |  |
| #3207 | A pair of duplicates is not proposed after an item changes | A registry write forgot `mark_pairing_due()`. Target's pairing pass is application code that reads `places.located_at` (concepts, "No pairing queue is stored"), so a changed item marks nothing there either | 2.4 | NO DIFFERENCE | LIKELIER or harder |
| #3206 | A restored answer cannot be taken back | One pair row holds one answer, overwritten. Target: the "no" is a separate `within` statement with its own versions | 2.2 | PREVENTED, arguable | NO DIFFERENCE |
| #3173 | A cancelled skyscraper is listed as standing | P793 is not read | none | NO DIFFERENCE |  |
| #3168 | One painting is on show at two museums | Loan and rotation are not told apart in the source; `held_at` would hold both rows too | 2.1 | NO DIFFERENCE |  |
| #3167 | A curator misses the evidence that a tower was never built | The publication card does not show it | 2.2 | NO DIFFERENCE |  |
| #3166 | Every tunnel is asked about as nothing to see | Question text | 2.7 | NO DIFFERENCE |  |
| #3164 | A reader sees a place named "Q96781729" | The item id is the label fallback. Target: `claim_versions_value_in_domain` refuses a `name` that matches `^Q[1-9][0-9]*$`; an unnamed place is not offered | 2.1 | PREVENTED |  |
| #3127 | A component is never tied to its item | Looked up under another property's number, in the resolver (TypeScript) | 2.6 | NO DIFFERENCE |  |
| #3125 | A warning quotes the component's old number | Stored evidence is not tied to the number it was read for. `item_candidates` has no such column either | 2.7 | NO DIFFERENCE |  |
| #3120 | A section of a site cannot hold the site's own components | A keep-apart rule was too wide (ADR-0259). Target has no such rule; `whole_walk` keeps one row a leaf | 2.4 | PREVENTED, arguable | NO DIFFERENCE |
| #3105 | A museum "built in 1830" | P571 dates the institution | 2.3 | NO DIFFERENCE |  |
| #3096 | A curator is asked to remove a picture that is right | An older copy is compared with a newer reading. The target's gate does not compare reading dates either | 2.1 | NO DIFFERENCE |  |
| #3094 | A city's first sights drop out at once | A floor of 25 in the surroundings tier | none | NO DIFFERENCE |  |
| #3093 | A second source's dates vanish without a question | `listAction()` lets the first writer own the period. Target: each source has its own version, and one that contradicts a shown date is held (`version_passes_as()`: 'first-date' only where no source's date is shown). Only for a gated source; an ungated one is settled by rank | 2.1 | PREVENTED |  |
| #3092 | The Temple of Dendur is ticked twice, as place and as work | No link between the two. Target: `place_work_ties`, from the two `identifiers` rows | 2.6 | PREVENTED |  |
| #3085 | A curator is offered to refuse a statue that was demolished | The question has no "it is gone" answer. Target has the same gap in a constraint: `questions_answer_fits_ask` lets `visitable` be answered only 'kept' or 'refused' | 2.2 | NO DIFFERENCE | LIKELIER or harder |
| #3073 | Hadrian's Wall stands apart from the Frontiers | The pairing pool skips a whole with no coordinate. Target: `part_of` is a statement and needs no pair, if the run states it | 2.1 | PREVENTED, arguable | NO DIFFERENCE |
| #3068 | A site with no point is missing | The `UnplaceableRecord` filter in the run | none | NO DIFFERENCE |  |
| #3050 | New arrivals wait although the gate is off | The readership door holds its own arrivals. Target's gate is per source (`records_gate`), so a hold for one rule needs an SQL change | 2.2 | NO DIFFERENCE | LIKELIER or harder |
| #3043 | Maman shows 4 of 7 casts | Three casts are not in the source's answer (inferred from the issue) | none | NO DIFFERENCE |  |
| #3036 | An outline is far smaller than the site | OpenStreetMap maps only a piece | 2.1 | NO DIFFERENCE |  |
| #2953 | Leaf region names are lost | One reader compares a `source_type` literal another writer changes. Target reads `place_canon` (inferred) | 2.8 | PREVENTED, arguable | NO DIFFERENCE |
| #2940 | Two unlike places are proposed as one because both are called "London" | Name matching threshold | none | NO DIFFERENCE |  |
| #2939 | A cast is named "London" | Label choice | none | NO DIFFERENCE |  |
| #2938 | Baku lies "in the Caspian Sea" | A water unit is a region without land. Target: a release leaves the unit out by name (`canon_release_editions.left_out`), if the canon lists it | 2.8 | PREVENTED |  |
| #2890 | A traveller's removed trip cannot be brought back | A trip's Undo is a new write and meets the date rule. Target puts the rule in a BEFORE INSERT trigger with no way round (`visit_trips_fit`), so a restore path needs schema work; the product fixes it in the writer | 2.3 | LIKELIER or harder |  |
| #2879 | Region names show raw HTML entities and a stray "#" | The import's parser | none | NO DIFFERENCE |  |
| #2878 | A part is listed from the wrong year | The extension's date was read as the part's. Target: `part_of` is timed and gives `leaf_days`, if the run states the right date | 2.3 | PREVENTED, arguable | NO DIFFERENCE |
| #2870 | An outdoor cast is on no card | Handed over to a museum the catalogue does not hold | none | NO DIFFERENCE |  |
| #2868 | The Burghers of Calais is there twice | The serial object only refers to its item, so a second run finds no holder. Target: settle keeps `identifies` for an object whose item a work also has, and `identifiers_identifies_place` is unique | 2.6 | PREVENTED |  |
| #2865 | Machu Picchu reads as listed for ever; 150 places affected | The source's view was rewritten before the held removal was marked. Target: the removal is a `withdrawn` version that waits; the accepted one stands | 2.1 | PREVENTED |  |
| #2863 | Nested leaves of a refused whole are never paired | The drain marks one level. `settle_scope()` widens to wholes above, not to leaves below | 2.4 | NO DIFFERENCE | LIKELIER or harder |
| #2862 | A component of a refused site is still on the region's list | The placement did not ask whether the whole is offered. The target's `within_pairs()` has the same omission (any `whole_leaves` row counts); whether its placement has it was not settled | 2.5 | NO DIFFERENCE |  |
| #2861 | Every whole is described to the model as a World Heritage site | The prompt's text | 2.7 | NO DIFFERENCE |  |
| #2860 | "1 of 1" on an old town that holds another site's part | `listedWholeSql` does not ask whose component. Target's `whole_progress()` counts every offered leaf of any whole except a cast group | 2.4 | NO DIFFERENCE | LIKELIER or harder |
| #2855 | Memorials and US monuments begin on the wrong date | A designation date in P571 | 2.3 | NO DIFFERENCE |  |
| #2850 | The Grand Canyon "from 1919" | As #2855 | 2.3 | NO DIFFERENCE |  |
| #2847 | Four edge cases of parts and "lies within" | Split: (1) a stale model key would be prevented by `asked_key`; (3) probably; (4) an outer place counts though its whole is refused, and `within_pairs()` in the frozen SQL has the same hole; (2) no difference | 2.4 | NO DIFFERENCE | PREVENTED |
| #2842 | Parts loop, a drain deadlocks | Checks made by each writer. Target: `settle_parts` and `part_cycles` run once at commit; the third leftover is only a scope on screen | 2.4 | PREVENTED, arguable | NO DIFFERENCE |
| #2839 | A misspelt component | UNESCO's own spelling | 2.1 | NO DIFFERENCE |  |
| #2838 | Chambord reads as "delisted" | The reader dropped `ending`. The target's `listed` field has no reason domain in `fields.ts`, so "absorbed by another property" cannot be stated at all | 2.3 | LIKELIER or harder |  |
| #2836 | Another view lists a hand-placed record in the wrong region after an undo | Each undo path must call `refresh_place_named_regions()`; some do not. Target: `derive_view_pairs()` at commit, no caller named | 2.8 | PREVENTED |  |
| #2833 | As #2836, when two people edit at once | Collected before the other commit. Target: settle and a view's derivation share the placement lock | 2.8 | PREVENTED |  |
| #2832 | A curator reads the wrong history beside a question | The change is found by region name. Target: `region_keys.region_change_id` | 2.8 | PREVENTED |  |
| #2807 | Places stay in the regions of their old ground | Outlines commit first, placement after, and the list is in memory. Target: one transaction | 2.4 | PREVENTED |  |
| #2790 | An admin reads "0 created" after a run that wrote parts | A counter forgot parts. Target: a run's changes are its versions | 2.1 | PREVENTED, arguable | NO DIFFERENCE |
| #2770 | A district is shown as a square | Class rule | none | NO DIFFERENCE |  |
| #2766 | Three places stand at 0°, 0° in the sea | `Number(null)` in `keptAsStored`, which reads the stored value back. Target: a run never reads it back; settle alone writes `places.location` | 2.1 | PREVENTED |  |
| #2760 | The Golden Hat's museum comes and goes | Enter and stay bars | none | NO DIFFERENCE |  |
| #2759 | A place loses its outline when one kind refuses it | The writer skips refused records. Target: geometry is a statement of the record, separate from the kind's answer | 2.1 | PREVENTED, arguable | NO DIFFERENCE |
| #2754 | The King's Gallery is folded into the palace | Hand-over rule | none | NO DIFFERENCE |  |
| #2751 | A square has no outline | Matching rule | none | NO DIFFERENCE |  |
| #2750 | A square is as large as a World Heritage zone | Matching rule | none | NO DIFFERENCE |  |
| #2746 | A house museum reads as no museum | One class rule in several readers, moved by an edit on Wikidata. Class rules are TypeScript in the target | none | NO DIFFERENCE |  |
| #2733 | The Louvre shows 31 antiquities and holds back the Mona Lisa | "First works" was read per place, not per source. Target has no class for first works at all (`claim_versions_passed_as_check`) | 2.2 | LIKELIER or harder |  |
| #2730 | An ancient exhibit stands as a place of its own | Hand-over rule | none | NO DIFFERENCE |  |
| #2724 | The Mona Lisa "about 1503" | The earliest bound of a range is read | 2.3 | NO DIFFERENCE |  |
| #2723 | 13 works are missing from their museums | The refill's read | none | NO DIFFERENCE |  |
| #2721 | A museum piece is both a place and a work | Two runs lacked the hand-over | none | NO DIFFERENCE |  |
| #2720 | A curator confirms again works that were always there | As #2733 | 2.2 | LIKELIER or harder |  |
| #2717 | A work's link opens no article | Language choice and the source's data | none | NO DIFFERENCE |  |
| #2710 | 854 questions on makers at 788 verified places | No pass for a first list. Target has none either | 2.2 | LIKELIER or harder |  |
| #2708 | 409 pictures and subtitles emptied | Two causes: a migration dropped the curator's item choice (target: `identifiers.decided_by`), and "no item found" was read as "has none" (no difference) | 2.6 | PREVENTED, arguable | NO DIFFERENCE |
| #2707 | A memorial names the wrong war | A Commons category | none | NO DIFFERENCE |  |
| #2704 | Liberty Island is in New Jersey | GADM's line. A canon release could correct it | 2.8 | NO DIFFERENCE |  |
| #2695 | A curator sees a change with no evidence | Not written on two paths. `claim_versions.evidence` is nullable | 2.1 | NO DIFFERENCE |  |
| #2692 | A withdrawn dedication still stands | Disagreement of two models is read as no answer | 2.7 | NO DIFFERENCE |  |
| #2683 | A ruin one can visit reads as gone | Reading of the end date | 2.3 | NO DIFFERENCE |  |
| #2671 | The Hanging Gardens are not admitted | Admission rule | none | NO DIFFERENCE |  |

## Fixes merged without a Bug issue of their own: 21

PR 2747 (same rule as #2746) and PR 2853 (one path of #2836) are not counted twice. PRs 2697, 2748, 2749,
3035, 3087, 3228, 3280, 3283 and 3339 bring new coverage or operations, and 3304, 3315 and 3317 fix #3293.

| PR | what went wrong for a person | root cause, and what the target has | mechanism | verdict | the other arguable verdict |
|---|---|---|---|---|---|
| #2663 | A site another property took in is among the delisted | As #2838: the target cannot state the reason | 2.3 | LIKELIER or harder |  |
| #2690 | A failed reading wipes a dedication | A failure read as "nobody" | 2.7 | NO DIFFERENCE |  |
| #2745 | Fame is one edition too high | Abstract Wikipedia counted as an edition | none | NO DIFFERENCE |  |
| #2808 | A part of a site has no outline | Matching rule in the layer build | none | NO DIFFERENCE |  |
| #2810 | A part of a site has no outline | As #2808 | none | NO DIFFERENCE |  |
| #3009 | A site has no outline | As #2808 | none | NO DIFFERENCE |  |
| #3033 | A site has no outline | The build had its own test of "serial"; `places.is_serial` is one generated column | 2.4 | NO DIFFERENCE | PREVENTED |
| #2822 | A part's pin stands off its own outline | The list's point is rough | none | NO DIFFERENCE |  |
| #2827 | A distance is measured from the wrong point | `place_reference_point()` did not ask `part_stands_at()`; target has one settled location | 2.4 | PREVENTED, arguable | NO DIFFERENCE |
| #2866 | A work's link opens a little-read article | Choice by the museum's country | none | NO DIFFERENCE |  |
| #2888 | Places of a class are missing | The closure followed every statement, not the best | none | NO DIFFERENCE |  |
| #2907 | A part can sit under itself | The chain rule was answered twice, once without depth. Target: `settle_parts` for every writer | 2.4 | PREVENTED |  |
| #2911 | A place and a World Heritage site stay two | No pair asked on a shared item. Target: a pair question with basis `item` | 2.2 | PREVENTED |  |
| #2974 | The Canal du Midi would be there twice | `place_is_whole()` ignored shape. Target: `is_serial` is generated from both | 2.6 | PREVENTED |  |
| #3030 | A place "ended" with the wrong word | Reading of the event's class | 2.3 | NO DIFFERENCE |  |
| #3060 | A curator is asked which side Glienicke Bridge is on | Its line already says. Target: `place_places_border()` asks only `point_only` ground | 2.8 | PREVENTED |  |
| #3136 | One kind's end makes a place gone in every kind | 9,648 `stood` rows named no kind. The product's `place_periods.kind_id` existed too; both leave it to the writer | 2.3 | NO DIFFERENCE | PREVENTED |
| #3197 | Two listed components are asked as duplicates | Pair signal | 2.2 | NO DIFFERENCE |  |
| #3204 | Places are asked whether they are a group | A second coordinate as a signal; the target keeps it (`second_point`) | 2.2 | NO DIFFERENCE | LIKELIER or harder |
| #3221 | 18 museums asked again whether they closed | An empty answer kept as an answer. Target: a refused answer has `judgement` NULL | 2.7 | PREVENTED, arguable | NO DIFFERENCE |
| #3306 | Two names miss a letter | The source's text | none | NO DIFFERENCE |  |

## Bugs left out: 52

| why left out | count | issues |
|---|---|---|
| deploy, operations, CI, tests | 14 | 3302 3285 3123 3097 3038 3004 2995 2993 2992 2924 2923 2909 2886 2780 |
| spending on, choice of, or prompts to paid models | 10 | 3140 3086 2955 2954 2931 2930 2929 2928 2927 2926 |
| authorization | 2 | 2997 2830 |
| screens, wording, layout, map, speed | 26 | 3301 3264 3263 3134 3117 3112 3100 3042 3041 2856 2840 2798 2794 2786 2784 2783 2782 2774 2772 2763 2735 2719 2703 2700 2696 2673 |
| all | 52 | |

#2995, #2923, #3004, #2992, #2780 and #2719 are left out as tests or speed, but each comes from the
product's background pairing work (deadlocks, flaky specs, slow answers). They are a cost of deriving
outside the writer's transaction, not a wrong fact.
