# The defects: what caught us since the target was frozen, and would the target have stopped it

Read on 2026-12-22. One line per defect, with its root cause and verdict, is in
[1-defects-evidence.md](1-defects-evidence.md). Section numbers 2.1 to 2.8 are the target's mechanisms.

## 1. What the defects say

1. Of 101 catalogue defects since 28 November, the target would have prevented **15 firmly and 15 more
   arguably**. It would have made **no difference to 65**, and **6 likelier or harder to fix**.
2. The largest cause is a rule read or written too wide or too narrow (32), then an outside source that is
   wrong or means something else (14). The target leaves the rules in TypeScript and has no answer to a wrong
   source, so it prevents 3 of these 46.
3. The target's best evidence is in **derived rows that a writer must remember to refresh** (2.4, and
   placement in 2.8): 5 of its 15 firm preventions (#2807, #2836, #2833, #2832, PR 2907). #2836 and #2807 are
   still open.
4. Its second is **one version per source, and a removal that waits** (2.1): #2865 (150 places) and #3093.
5. Its third is **identity** (2.6): #3092, #2868, PR 2974. The product has since fixed all three.
6. The evidence goes **against** the target on the gate (2.2) and on time (2.3): 6 worse, 1 firm prevention.
   The frozen SQL has no pass for a museum's first works or a place's first makers, and cannot say why a listing
   ended.
7. Of the 30 preventable defects, 26 are already fixed (open: #2836, #2807, #3252, #3218). The case for the target therefore rests on the next
   ones of the same sort, not on these.

## 2. What was counted

| Population | Found | Left out | Kept |
|---|---|---|---|
| Issues of type Bug created from 2026-11-28 | 132 | 52 | 80 |
| Merged pull requests that fix a wrong, stale or doubled fact and have no Bug issue | 393 read by title, likely ones in full | the rest | 21 |

- Commands: `gh issue list --state all --search "created:>=2026-11-28 type:Bug"` and
  `gh pr list --state merged --search "merged:>=2026-11-28"`.
- The 52 left out: 14 deploy, operations, CI and tests; 10 paid models; 2 authorization; 26 screens, wording,
  map and speed.
- The 21 were chosen by title first, so a fix with a vague title may be missing. The 80 are the firmer base.
- "Firm" means a named constraint, trigger or table stops the defect whatever the writer does. "Arguable" means
  the writer must also state the right thing, or only part of the defect is stopped.

## 3. Tally by mechanism

Bugs and pull requests together. The first number in brackets is Bugs only.

| Mechanism | Prevented | Prevented, arguable | No difference | Likelier or harder | All |
|---|---|---|---|---|---|
| 2.1 statements and versions | 4 (4) | 6 (6) | 6 (6) | 0 | 16 |
| 2.2 gate and queue | 1 (0) | 1 (1) | 6 (4) | 3 (3) | 11 |
| 2.3 time | 0 | 1 (1) | 9 (7) | 3 (2) | 13 |
| 2.4 settle | 2 (1) | 3 (2) | 5 (4) | 0 | 10 |
| 2.5 offered | 0 | 0 | 1 (1) | 0 | 1 |
| 2.6 identifiers | 3 (2) | 1 (1) | 1 (1) | 0 | 5 |
| 2.7 suggestions | 0 | 2 (1) | 6 (5) | 0 | 8 |
| 2.8 regions and releases | 5 (4) | 1 (1) | 1 (1) | 0 | 7 |
| none of them | 0 | 0 | 30 (22) | 0 | 30 |
| **all** | **15 (11)** | **15 (13)** | **65 (51)** | **6 (5)** | **101 (80)** |

Seven of the "no difference" could also be called likelier (#3310, #3207, #3085, #3050, #2863, #2860, PR 3204),
and three could be called prevented (#2847 in part, PR 3033, PR 3136). At the extremes the target prevents
between 15 and 33 of 101, and worsens between 6 and 13.

## 4. Root causes that recur

Each defect has one cause. The grouping is mine.

| Root cause | Count | Prevented (firm + arguable) | No difference | Likelier |
|---|---|---|---|---|
| A reading, matching, admission or wording rule too wide or too narrow | 32 | 1 + 2 | 29 | 0 |
| An outside source is wrong, or its statement means something else | 14 | 0 | 14 | 0 |
| A forgotten recompute or mark; a stale derived value | 10 | 3 + 3 | 4 | 0 |
| One rule in two readers or writers that drifted | 10 | 2 + 2 | 6 | 0 |
| A distinction known or stored is dropped on the way | 10 | 0 + 4 | 4 | 2 |
| The gate or a rule asks, refuses or offers the wrong thing | 10 | 1 + 1 | 4 | 4 |
| Absent, failed or not found is read as a value | 6 | 2 + 2 | 2 | 0 |
| An object is not recognised, so doubled or misnamed | 5 | 4 + 0 | 1 | 0 |
| The order of writes or readings decides | 2 | 1 + 0 | 1 | 0 |
| Two writers at once, or a check each writer must make | 2 | 1 + 1 | 0 | 0 |

- **Causes a model can answer** are the stale value, the drifted rule, the absent value, the unrecognised
  object, the order of writes and the race: 35 defects. The target prevents 13 firmly and 8 arguably.
- **Causes it cannot** are the rule itself and the source: 46 defects. Each new kind and regional source brings
  more of these under either model.

## 5. Mechanism by mechanism: the strongest case for each side

**2.1 Statements and versions**
- *For the target.* The product writes a source's view over the old one. That lost the removal of 150 listings
  (#2865), put three places at 0°, 0° (#2766) and dropped a second source's dates in silence (#3093, where
  `listAction()` lets the first writer own the period). In the target each source keeps its own version, a removal
  waits as a `withdrawn` version, and a run never reads the shown value back. More sources per place are coming.
- *For the product.* Each of the three was fixed in its own writer. Six of the 16 are untouched by versions,
  among them an older copy read as newer (#3096: the target's gate compares no reading dates) and a type that has
  ended (#3255: `type` is `timed: false` in the target's `fields.ts`). `evidence` is nullable there too (#2695).
  Six more hold only if TypeScript states the withdrawal correctly.

**2.2 Gate and queue**
- *For the target.* A pair that shares an item is always asked (PR 2911), and a "no" is a statement of its own
  that can be taken back (#3206).
- *For the product.* The gate's exceptions kept changing with real data: first makers (#2710, 854 questions on
  788 places), first works (#2720), first works per source (#2733, the Mona Lisa held back at the Louvre). The
  target fixes its passes in a CHECK (`claim_versions_passed_as_check`) and has none of the three. It also lets
  `visitable` be answered only 'kept' or 'refused' (`questions_answer_fits_ask`), the gap of #3085. These are
  small SQL changes, but each is a migration instead of a code change.

**2.3 Time**
- *For the target.* A part's own listing days come with its `part_of` statement (#2878), if the run states them.
  That is the only one of the 13.
- *For the product.* No firm prevention in 13. Most are a date that means something else (#2850, #2855, #3105,
  #3209). Three are worse. `listed` has no reason, so a site absorbed by another cannot be told from a delisted
  one (#2838, PR 2663). `visit_trips_fit` refuses a trip's own Undo at insert (#2890). A missing start reads as
  "since always", which is the reading behind #3310.

**2.4 Settle**
- *For the target.* The product has about 135 `CREATE TRIGGER` lines in `db/init`, and a dozen places in
  TypeScript that must call `refresh_place_named_regions()`. A path that forgets leaves a stale row (#2836), and a
  failure between two transactions leaves places on their old ground (#2807). The target marks and derives once,
  at commit. Loops of parts are checked once for all writers (PR 2907, #2842).
- *For the product.* Settle derives only what it was told to. `settle_scope()` widens to wholes above and not to
  leaves below, the direction #2863 missed. Pairing stays application code that reads `places.located_at`, so
  #3207 could happen the same way. `whole_progress()` counts another site's parts as #2860 did. A settle bug
  blocks every write (the target's own § 10, risk 2).

**2.5 Offered**
- *For the target.* One predicate answers whether a thing is offered. The product's twin readers drifted in
  #2862 and in #2847 case 4.
- *For the product.* The target's `within_pairs()` counts any row of `whole_leaves` without asking whether the
  whole is offered. That is the hole of #2847 case 4, present in the frozen SQL. One defect is too few to judge.

**2.6 Identifiers**
- *For the target.* 3 of 5 firmly: one object as place and work (#3092, `place_work_ties`), a group found again
  by its work's item (#2868), an area with parts that keeps its item (PR 2974, generated `is_serial`). A
  curator's choice of item is a row with `decided_by`, which a migration would not have dropped with a list of
  names (#2708).
- *For the product.* It already has `place_identifiers` with the same uniqueness (`place_identifiers_identifying`)
  and fixed all of these. What is missing is only the curator's word in the same row: `place_identifier_verdicts`
  and `source_records.wikidata_items` stand beside it.

**2.7 Suggestions**
- *For the target.* `asked_key` is computed from what was sent, so a stale reading cannot pass for a fresh one
  (#3213, #2847 case 1). An answer that was refused is kept with no judgement (PR 3221).
- *For the product.* Six of 8 are the wording of a question or the reading of an answer (#3166, #3308, #2861,
  #2692). One table changes none of them. A generated key can be added to the six tables of today.

**2.8 Regions, releases, points of view**
- *For the target.* The best ratio: 5 firm of 7. Four are placements (#2836, #2833, #2832, PR 3060), one is
  the canon leaving out the Caspian Sea as a region (#2938, `canon_release_editions.left_out`).
- *For the product.* #2833 and #2832 are rare: they need two edits at once, or two regions of one name both
  deleted. Liberty Island (#2704) stays wrong until a release corrects GADM.
- *Dependence.* The placement gains need 2.4 (derive at commit) and `region_changes`. None needs 2.1, 2.2 or 2.3
  to work (inferred from the SQL these cases touch).

## 6. The defects the target was drawn to end

Sources: the Context of ADR-0225 and ADR-0226, issue #2634, and `db/init` on `origin/main`.
The use maps of #2634 are unpublished working papers and were not found; they could not be read.

| Defect before 28 November | Did the slices end it? | What stands now |
|---|---|---|
| Three point tables | ended | #2652, PR 2825 |
| `experiences.existence`, several owners of "gone" | ended | `place_periods`; PRs 2640, 2642, 2665 |
| A membership's `facts` JSON | ended | typed columns, PR 2705 |
| Iconic badge on a membership | ended | `is_iconic` is only on `treasures` |
| Three tables of visits | ended | `user_visits` and `user_visit_trips`, PR 2852 |
| Each source's outline and line (#2583) | ended | geometry per record, PR 2744 |
| "Former" on every kind at once | ended | `place_periods.kind_id`; it recurred until PR 3136 (18 December) because writers left the kind empty |
| Readership has no window | ended | `readers_from` and `readers_until` on the run's pools; `readers_read_at` per membership |
| An approximate point has no home | ended | `source_records.reported_location_rough` |
| A trip's days stored, not computed | in part | still stored, but a CHECK holds them to the date, so they cannot drift |
| Tables with no writer | in part | `experience_relations`, `experience_relation_periods` and `experience_websites` hold 0 rows on dev, and no run or screen inserts into them |
| Relations between records (#2581) | in part | part of, lies within, held at, series and cast group are built; the rest is in open issues |
| A place's regions have two owners | **left** | `experience_regions` is written by five TypeScript modules and `09-placement.sql`; #2836 is the result |
| A question has no place for its arguments | in part | each question table has its own columns; there is no common home |
| Questions and answers in many tables | **left** | about a dozen tables of proposals, questions, asks, answers and decisions |
| Suggestions in many tables | **left** | six, besides the region-match one |
| A curator's claim is a name in a list | **left** | `curated_fields` on `experiences` and `source_records` (641 records on dev); one cause of #2708 |
| The long object (#1948), the record that is not a place (#1676) | **left** | both issues are open; a line with sections can be stored already (PR 3017, per #1948) |

The slices ended the defects of **storage in the wrong shape**. What they left is of one sort: **several writers
or homes for one thing** (placements, questions, suggestions, curators' claims).

## 7. What the numbers cannot show

- **The target never ran.** Its own defects are unseen, so the comparison favours it. Its README lists red and
  hanging cases (`traveller-724`, `geometry-708` to `710`), a session run at 1,000 travellers that was cancelled,
  and 23 mutations queued to run again with no result recorded. At least one product bug is already in its SQL (`within_pairs()`).
- **The period is unusual.** These weeks were the slices' own delivery and a refill of an empty database. Some
  defects come from that change (#2708, #2710, #2720, #2723). A move to the target would bring another such period.
- **Defects are found where people look.** Curators and travellers have hardly worked yet, so the gate, the queue
  and visits are under-tested in both.
- **A count is not a weight.** #2865 touched 150 places, #2832 only a line of history.
- **Cost is not here.** Deadlocks, flaky specs and slow answers of the background pairing (#2995, #2923, #3004,
  #2992, #2780, #2719) were left out as tests or speed. They belong on the target's side of the scale, against the
  target's own cost at every commit.

## 8. What was not checked

- No SQL of the target was executed. Every verdict is from reading.
- For #2953, #3043 and the independence of 2.8, the cause or the effect is inferred.
- For #2862, whether the target's placement repeats the hole of its `within_pairs()` was not settled.
- The verdicts are one reader's. The arguable ones are marked so that a second reader can move them.
