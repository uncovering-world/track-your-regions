# The catalogue's model against its target: what the product still needs of it

**Date:** 2026-12-22. **Asked by:** the maintainer, in queue #2458. **Cited by:** ADR-0283.

## The question

The target model ([2026-11-28](../2026-11-28-catalogue-target-model/README.md)) was drawn to end recurring trouble in the
catalogue: how facts are stored, one fact kept in several places, each kind of fact handled by code of its own. Six area slices
took parts of it (ADR-0226), each building less where it saw fit, and none of them judged the model as a whole. Which of its
mechanisms does the product still need, which does it not, and what would each cost and bring?

## The method

Three separate readings of `origin/main` at f0c354fab and of the frozen model. Each had one part and one brief, which asked for the
strongest case on both sides of every mechanism and stated no expected answer.

| Part | What it read | Report |
|---|---|---|
| Defects | 101 catalogue defects found since 2026-11-28: each with its root cause, and whether the target would have prevented it | [1-defects.md](1-defects.md), [evidence](1-defects-evidence.md) |
| Structure | the eight mechanisms and the names, product against target: what is held twice, what has drifted, what works around the model | [2-structure.md](2-structure.md), [evidence](2-structure-evidence.md) |
| Cost | six facts traced through 22 pull requests; the next six facts in both models; the cost of moving | [3-cost.md](3-cost.md), [evidence](3-cost-evidence.md) |

The commands are in the evidence files. A fourth reading, of the claims the decision rests on, checked the twin functions, the
separate gates, the rule that keeps the first source's value, the open defects and the sizes of both schemas against the code.

## The result

| Mechanism of the target | The product's way | What the readings support |
|---|---|---|
| Statements and versions; one shown rule (§ 2.1) | typed tables; the gate written again for most structured fields; the value of the source that came first stays | the storage is sound; how a shown value is decided is not |
| The gate and the queue (§ 2.2) | 18 kinds of question over 22 tables | sound with repairs; the target's gate would have made 3 defects likelier |
| Time (§ 2.3) | eight tables with the same date columns | sound; one overlap rule is missing; the text format brings nothing |
| Settle (§ 2.4) | triggers, and 29 derivation calls made by hand | sound but for what is derived across tables, where forgotten calls leave stale rows |
| Offered (§ 2.5) | one named rule, with twins for a past date | sound; stored day ranges would serve today and the past alike |
| Identifiers (§ 2.6) | a registry derived by triggers | sound |
| Suggestions (§ 2.7) | six tables of one shape | sound; one table when a seventh is needed |
| Regions and releases (§ 2.8) | built for the views and countries; the canon is a separate task | needs the ideas of § 2.4 and § 2.5 only |

- **Defects.** The target would have prevented 15 of the 101 firmly and up to 33 at most, and made 6 to 13 likelier. 46 come from a
  rule drawn too wide or too narrow or from an outside source, and storage answers 3 of those.
- **What the slices ended:** storage in the wrong shape. **What they left:** several writers or homes for one thing.
- **Cost of a fact.** Of 30,443 lines, 45 % is needed in either model, 33 % is a curator's correction written again for each
  fact, which the target does not answer, and 22 % is storage, writer and gate.
- **Cost of moving.** The core is estimated at 40 to 60 pull requests, and the target's own plan says that it cannot be split
  without two gates running side by side.

## Whose coordinate stands on the place

Read on the development catalogue on 2026-12-22, to test whether one order of the sources could choose every field. The witness is
the site's outline from OpenStreetMap, the nearest where its records hold more than one. A point is on the site when it is within 50 m of the outline, and one is nearer when it is so
by more than 50 m.

| The two points are | places | World Heritage list on the site | Wikidata on the site | list nearer | Wikidata nearer |
|---|---|---|---|---|---|
| within 250 m | 446 | 401 | 425 | 7 | 29 |
| 250 m to 1 km apart | 94 | 45 | 82 | 8 | 47 |
| over 1 km apart | 68 | 24 | 58 | 8 | 43 |

The witness leans towards Wikidata, since most outlines are found through the site's Wikidata item. An item tied to the wrong
site brings both its point and its outline along: Trelleborg in Denmark carries the item of the Trelleborg in Sweden.

```sql
WITH wh AS (
  SELECT DISTINCT ON (experience_id) experience_id, reported_location AS g FROM source_records
   WHERE source_id IN (1, 10) AND reported_location IS NOT NULL AND missing_since IS NULL
   ORDER BY experience_id, source_id DESC),
wd AS (
  SELECT DISTINCT ON (r.experience_id) r.experience_id, r.reported_location AS g
    FROM source_records r JOIN experience_sources s ON s.id = r.source_id
   WHERE r.kind_id IS NOT NULL AND r.source_id NOT IN (1, 10, 11) AND r.admission = 'admitted'
     AND r.missing_since IS NULL AND r.reported_location IS NOT NULL
   ORDER BY r.experience_id, s.display_priority),
j AS (
  SELECT ST_Distance(wh.g::geography, wd.g::geography) AS apart,
         min(ST_Distance(wh.g::geography, o.geom::geography)) AS wh_off,
         min(ST_Distance(wd.g::geography, o.geom::geography)) AS wd_off
    FROM wh JOIN wd USING (experience_id)
    JOIN record_geometries o ON o.experience_id = wh.experience_id AND o.role = 'outline' AND o.missing_since IS NULL
   GROUP BY wh.experience_id, wh.g, wd.g)
SELECT width_bucket(apart, ARRAY[250, 1000]) AS band, count(*),
       count(*) FILTER (WHERE wh_off <= 50), count(*) FILTER (WHERE wd_off <= 50),
       count(*) FILTER (WHERE wh_off + 50 < wd_off), count(*) FILTER (WHERE wd_off + 50 < wh_off)
  FROM j GROUP BY 1 ORDER BY 1;
```

## What it does not show

- The target never ran under the application, so its own defects are unseen and the defect count favours it.
- The verdicts on defects are one reader's, from reading and not from running the target's SQL.
- Every number of pull requests is an estimate from the size of the six area slices.
- Few places have two sources today: at most about 30 shown values rest on the order of arrival. How often regional sources will
  disagree with Wikidata is not known.
- The three reports differ on some counts where they counted different things: curators' correction code by lines added, gates by
  function. Each states its own rule.
