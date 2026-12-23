# Catalogue coverage

How much of what a traveller expects the catalogue holds, and which kind of experience it
lacks most. The decision is
[ADR-0081](../decisions/0081-a-kind-is-a-record-before-it-is-code-and-an-expectation-is-listed-before-the-catalogue-holds-it.md);
this document describes what exists.

It is a development tool. The maintainer and an agent read it through the commands below.
One part of it has a screen: what each live kind lacks is a check in Catalogue Checks
(`docs/tech/data-assertions.md` § What travellers expect), so an admin sees a place every
guide names go missing after a run.

Catalogue Checks (`docs/tech/data-assertions.md`) asks whether the rows the catalogue holds
mean what the product says they mean. This asks the other question: what the catalogue does
not hold.

## The files

`db/catalogue-coverage/` is the source of truth. Every file is JSON Lines, one record per
line, changed through a pull request. The two that are not are the YAML of `gold/` and `quality/`,
which the reader and the load never read, and `missing-kinds.md`, which is generated.

```
db/catalogue-coverage/
├── kinds.jsonl                  ← the register of kinds of experience, live and proposed
├── missing-kinds.md             ← the kinds the product lacks, in the order the lists ask for them; generated (§ The order of the missing kinds)
├── regions.jsonl                ← the surveyed regions
├── expectations/<region>.jsonl  ← what a traveller expects in that region
├── judgements.jsonl             ← why each gap between the lists and the catalogue stands, judged once (ADR-0116)
├── calibration-sources.jsonl    ← the reference lists a kind's tops are named by (#1864)
├── calibration/<kind>.jsonl     ← the tops a traveller expects of that kind: what its fame line is checked on
├── gold/<city>/<subject>.yaml   ← how each expectation of a reference city is laid out (§ `gold/`)
└── quality/<city>/<date>.yaml   ← a reviewed sample of what a reference city's lists show (§ `quality/`)
```

No directory is named `coverage/`: `.gitignore` ignores that name, and a file under it is
never committed.

### `kinds.jsonl`: the register

One record per kind of experience. A kind of dish, drink, festival, route or activity is a
kind like any other and has its own record.

| Field | Meaning |
|---|---|
| `slug` | The name an entry is filed under: lowercase words joined by dashes |
| `name` | The kind's name as a person reads it |
| `form` | What a member of the kind is: `place`, `work` (an object shown inside a venue), `food`, `drink`, `event`, `route`, `activity`, `title`, `person`, `species`, `object`, `sound` |
| `definition` | One sentence: what a traveller files under this kind |
| `status` | `live` when the product has the kind, `proposed` when the record is all there is, `declined` when the product will not have it ([ADR-0319](../decisions/0319-the-register-names-the-kinds-the-product-will-not-have.md)): its entries stay on the lists, and it names no issue |
| `experience_kind_id` | The `experience_kinds` row of a live kind of place; `null` otherwise |
| `issue` | The issue that owns building the kind, or `null` |
| `vision` | The heading that describes the kind in `docs/vision/PROPOSED-EXPERIENCE-CATEGORIES.md`, or `null` |
| `in_venue` | `true` when a member exists only inside a place; `false` for a kind a traveller browses a region by |
| `waits_for` | On a proposed kind: the issue that has to close before it can be built. Absent where nothing stands in the way. Where several do, the one that comes last; the kind's own issue holds them all as blockers |
| `pipeline` | On a proposed kind: the built way of filling a kind that it fits, `place-pass`, a place kind declared by Wikidata's classes (`declaredKind.ts`). Absent where it needs a new one. The museums' way fits no proposed kind: it admits a venue for a famous work it holds, and a history museum is visited for its story (#882) |
| `covered_by` | On a proposed kind: the kind of the register that holds its members, so that it is not built. Absent otherwise |

A record says what the kind is and what its place among the missing kinds is computed from
(§ The order of the missing kinds, ADR-0307). That the kind is planned is its `issue`, and
priority and milestone live in that issue (`docs/README.md` § Where things live).

`form` is why a kind of place and a kind of dish sit in one register and are still told
apart. The catalogue's records are places today, so a proposed kind whose form is `food` or
`event` asks for more than a new sync.

Works shown inside a venue are a live kind, `notable-works`, with no `experience_kinds` row:
the product holds them as treasures of the venue.

`in_venue` tells the kinds apart on another line: where a traveller meets the member. A
museum, a beach or a festival is something a region is browsed by. The Pietà and the climb of
St Peter's dome are met on the basilica's own card, and nobody browses Rome by "climbs". The
kinds of what a place holds are `notable-works` and `on-site-activities`; the product has
the first as treasures and nothing yet for the second (#1214).

### `regions.jsonl`: the surveyed regions

| Field | Meaning |
|---|---|
| `slug` | Also the name of the region's list file |
| `name`, `country` | As a person reads them |
| `country_code` | The country's ISO 3166-1 alpha-2 code, which the report holds a place's countries against: a place standing only in other countries lies outside the region's reach (#2406) |
| `lat`, `lon`, `radius_km` | The centre and the reach of the survey: the city and the day trips a guide files under it |
| `surveyed` | The date the list was compiled, and so the date of its sitelinks and coordinates |
| `role` | Absent for an ordinary region. `control` marks a region surveyed so that an admission rule can be verified on a list no tuning has read (#2232) |

**A control region** is compiled exactly as any other, by `/coverage-survey`, and loaded and reported
the same way, the loader and the report ignoring the mark; what differs is who may read its list for
tuning. The admission review (#2177) derives its
thresholds on the other regions and reads a control region once, at the end, for the candidate it
proposes and for today's catalogue, and the candidate is adopted only where it improves those figures.
That read matches an entry by its Wikidata item, as the report does; an entry with none — a street
or a promenade Wikidata has no item for — is counted apart as one no rule could have admitted or
missed, never as found or as missed; its note says what was searched.
A control region becomes an ordinary one only by a decision recorded on the issue that promotes it,
since a list once read by tuning is a control no longer. Bangkok, Lisbon and Cape Town were the
control regions from 2026-11-01. Their misses were traced to causes in #2255, and the maintainer
made them ordinary regions on 2026-11-04 (#2325). Seoul, Kraków and Quito, surveyed
by agents that had read no catalogue, were the next; #3094 read them once on 2026-12-18, so they
no longer serve as a control, and they stay marked until #3094 records whether they become
ordinary regions. That read could not see the change it tested, since a rule acting only on
places with fewer than 25 comparable neighbours moves nothing in three dense cities, so the
control regions are now the Island of Mozambique, Mopti and Sanya, small towns where that rule
acts, surveyed blind for #3094.

### `expectations/<region>.jsonl`: what a traveller expects there

One entry per thing two or more independent sources recommend in the region, whether or not
the product has a kind for it.

| Field | Meaning |
|---|---|
| `slug` | Unique within the region |
| `name`, `aliases` | For a person. Never used to match anything |
| `type` | What the thing is, in the vocabulary of `form` |
| `kinds` | The kinds of the register it is filed under. Empty when it is not sorted yet |
| `wikidata` | Its Wikidata id, or `null` |
| `same_as` | Other Wikidata items that are this same place: a building and the museum inside it |
| `unesco` | UNESCO's id of an inscribed World Heritage property, or `null` |
| `venue` | The place a work is shown in, or an activity or an event is held at, in words; `null` when it is tied to no one place, and always on a place |
| `sources` | How many sources named it. Two or more. Within a kind whose map shows a crowded city's best-known places of a type, it decides which entries are demanded (§ What a survey demands) |
| `sitelinks` | As Wikidata gave them on the region's `surveyed` date |
| `lat`, `lon` | As Wikidata gave them on that date. Where its point is missing or plainly wrong, `null`, or the point of a source the `note` names |
| `note` | Anything a later reader needs: why an entry lies outside the region's reach, which of two Wikidata items was taken |

A field with no value is `null`, except `note`, which is `""`, and the lists, which are `[]`.
`unesco` is UNESCO's number written as a string. A line, in full:

```json
{"slug": "moray", "name": "Moray", "aliases": [], "type": "place", "kinds": ["archaeology"], "wikidata": "Q1814201", "same_as": [], "unesco": null, "venue": null, "sources": 4, "sitelinks": 18, "lat": -13.32925, "lon": -72.19644, "note": ""}
```

An entry is identified by its identifiers. A match by name reports a place as missing when
the catalogue spells it differently: Sacsayhuamán is "Saqsaywaman" there (#1160).

Which source named an entry is not in the file. A guide's selection is its publisher's
(`docs/tech/filling-a-kind.md` § 5), so the committed entry carries the count and the record
of which sources stays under `docs/local/`.

### `judgements.jsonl`: the ledger

One line per gap a person has judged
([ADR-0116](../decisions/0116-a-gap-the-catalogue-carries-is-judged-once-in-a-committed-ledger-by-cause.md)):
an entry of a region's list and the live kind that does not offer it, or a catalogue row the
region offers within its reach that no entry names (#1601). A judgement on an entry says why the
gap stands; one on a row says whether the row is worth a visit, or why it should not be offered.
Either way the report and the coverage check count it by cause and stop listing it as needing a
person. An entry filed under two live kinds has a gap, and a line, per kind: the Arch of
Constantine, offered by Archaeology and absent from Monuments & memorials, is judged under
Monuments & memorials alone,
and a run that lost it would show it bare under Archaeology. A row is judged once per region,
whatever kinds offer it.

| Field | Meaning |
|---|---|
| `region` | The surveyed region's slug |
| `entry` | The slug of the entry in that region's list, or `null` when the subject is a catalogue row |
| `kind` | The live kind whose gap is judged: the entry is filed under it and it does not offer the entry; `null` when the subject is a catalogue row |
| `row` | The Wikidata id of a catalogue row the region offers and no entry names (#1601), or `null` when the subject is an entry |
| `cause` | One of the closed vocabulary below |
| `issue` | The issue that owns the cause, or `null`; a `rule-defect` and a `door-missing` always name one |
| `judged` | The date of the judgement, which is the date of the catalogue it was made against |
| `note` | Why, in a sentence a later reader can check: what the run recorded, what Wikidata says, what stands beside it |

The causes, stated in the schema's `CHECK` and read from it by the files' reader:

| Cause | Meaning |
|---|---|
| `rule-defect` | A rule the product runs today should have admitted it: the Museo Soumaya, refused as a museum network although a cast of *The Gates of Hell* over the works line names it. On a row, the opposite: the rule that admitted it should not have, by what the row's classes and sitelinks say |
| `door-missing` | No rule the product runs would admit it yet: a museum with no work over the works line waits for the regional tier of Art Museums (#628) |
| `kind-missing` | A traveller looks for it under a kind the register has and the product does not; the note names the kind, and the entry is filed under it |
| `part-of-offered` | The catalogue offers the place it is part of: the Vatican Pinacoteca inside the Vatican Museums, a gallery of the Palace Museum |
| `offered-elsewhere` | A reader finds it under the kind the product's rules give it to: the Arch of Constantine under Archaeology, not Monuments & memorials (ADR-0102) |
| `not-a-must` | A visitor misses nothing by the kind not offering it: a commercial gallery, a printmaking workshop; on a row, a stump of brick in the Forum no guide sends anyone to |
| `worth-a-visit` | On a row only: a traveller would go although no guide names it, so the gap is the guides', not the catalogue's. The row is listed no more |

What a subject may be judged follows from what it is, and the schema's
`coverage_judgements_row_causes` and `coverage_judgements_entry_causes` state it beside the
reader: an offered row waits on no door, kind, part or other kind, so a row takes
`worth-a-visit`, `not-a-must` or `rule-defect` (the rule that admitted it should not have); an
entry a kind lacks is never `worth-a-visit`.

A line, in full:

```json
{"region": "rome", "entry": "villa-farnesina", "kind": "art-museums", "row": null, "cause": "rule-defect", "issue": 1614, "judged": "2026-10-16", "note": "Held and refused as a villa since 2026-08-07 although Raphael's Galatea, over the works line, names it."}
```

A judgement is about the catalogue's rules, never about the list: where a finding is the list's
fault, an identifier that is the wrong one of two items or a filing a traveller would not make,
the list is corrected and nothing is judged. A held entry that waits for a curator is not
judged either; the review queue answers it.

### `calibration-sources.jsonl` and `calibration/<kind>.jsonl`: the tops a traveller expects of a kind

A kind's fame line is chosen, and re-checked, on the kind's own calibration list, never copied
from another kind's (`docs/tech/filling-a-kind.md` § 2, #1864). One list per kind of place
or of work, named by the kind's slug: Notable works' list holds the finds a traveller goes to a
museum to see, since a find's line decides which museum shows it (#1988). A proposed kind may
have its list before its first run, so that the dry run of its declaration is read against
it (#2254). The report reads a live kind's list alone. An entry is one of the kind's tops
nobody who knows it would dispute,
identified by its Wikidata item, and names the sources that call it a top. The register of those
sources is `calibration-sources.jsonl`, so a slug on an entry is one a person can read again.

**A list is independent of the line it checks.** It is the compiler's own list,
written before anything is read, and independent editorial selections — guides' and travel
publishers' lists of the kind's famous places, a federation's or an engineers' list where one
exists — never drawn from what the kind's own runs read — Wikidata's classes, Wikipedia editions, a year's
readers, an item's use by Wikivoyage — since a list taken from what the line measures cannot show
what the line misses. An entry enters when two independent
sources name it, the compiler's own list counting as one, and it is of the kind by the kind's
definition in `kinds.jsonl`, judged per entry. The list is as long as there are tops nobody
would dispute, about a hundred as a soft guide: a place a traveller meets only in its own region
is the surroundings or the regional tier's, and the surveys' lists hold it. A kind that spans every continent and
tradition, as Places of worship does, may pass the guide, and its source record says so and why;
the list is never cut to the guide by a rule the method does not have. Which guides named an entry is
kept under `docs/local/`, since a guide's selection is its publisher's
(`docs/tech/filling-a-kind.md` § 5); the register names the list with that note.

| Field of the register | Meaning |
|---|---|
| `slug` | The name an entry names the list by |
| `name` | The list as a person reads it: *World Federation of Great Towers, members* |
| `url` | Where the list is read, or `null` for one assembled here, such as the coverage surveys |
| `read` | The date the list was read, which is the date of the membership it states |
| `note` | What of the list was left aside and why: the federation's observation and television towers name no entry of Skyscrapers |

| Field of an entry | Meaning |
|---|---|
| `slug` | Unique within the kind's list |
| `name` | For a person. Never used to match anything |
| `wikidata` | Its Wikidata id; every entry has one |
| `sources` | The register's slugs: `calibration-list` for an entry the calibration list admitted — two independent sources named it, the compiler's own list counting as one, and which guides they were is kept under `docs/local/` — and beside it the slug of every named list the register holds that also names it (a federation's members, an engineers' wonders list). One or more; the two-source rule is checked against the local record, not read off this field |
| `sitelinks` | Its Wikipedia editions when the list was compiled, counted by the runs' own counter, `fetchWikipediaEditions` (`wikidataQueries.ts`; the subset's `subsetWikipediaEditions` where the subset keeps the item), or `null`. Recorded after the entry is chosen, never to choose it: the report reads it to tell an absent top under the kind's editions line from a candidate over it |
| `note` | Anything a later reader needs: why Wikidata's typing keeps the kind from reaching it, and, for a top no kind's classes reach, which way in it has: a class a kind should ask by, a proposed kind, or a door other than a class (#2146) |

A line, in full:

```json
{"slug": "cn-tower", "name": "CN Tower", "wikidata": "Q134883", "sources": ["calibration-list", "asce-seven-wonders-modern-world"], "sitelinks": 79, "note": ""}
```

The reading a kind's line was chosen on is in its record in `docs/sources/global/`; the calibration list
is what the line is checked against afterwards.

### `gold/`: how each expectation is laid out

The survey lines say what a traveller expects; the gold standard beside them says how each is laid out in
the catalogue's model, one YAML file per place or work (ADR-0270, #3175). The reader and the load never read
that folder. Its format, its gate and its annotation guidelines are in `docs/tech/gold-standard.md`.

### `quality/`: what a reference city's lists show, reviewed

A sheet is one review of the catalogue's quality in a reference city: every place on its region lists'
first screens and a stratified sample of the rest, each judged on what a traveller meets (ADR-0270, #3286).
`npm run gold:quality` draws and scores it; the reader and the load never read the folder. The draw, the
checks and the score are in `docs/tech/gold-standard.md` § Catalogue quality.

## What the reader refuses

`readCoverageFiles` in `backend/src/services/catalogueCoverage/files.ts` reads the directory
whole. It collects every problem and throws them together as a `CoverageFilesError`, each
naming its file and line. Its spec, `files.test.ts`, covers each refusal and reads the
committed files, so a pull request with a wrong line fails the unit lane.

A line with several problems is reported with all of them, so the files are fixed in one
pass: an entry whose slug is already used is still checked against the register, and a list
no region names is still read. A line copied whole is one problem, the repeated slug.

It refuses:

- a line that is not JSON, lacks a field, has a field the format does not have, or has a value
  of the wrong shape;
- in the register: a slug used twice; a live kind of place with no `experience_kind_id`; a
  proposed kind, or a kind that holds no place, with one; two kinds claiming the same
  `experience_kind_id`; a live kind with `waits_for`, `pipeline` or `covered_by`; a proposed kind
  of neither a place nor a work with no `waits_for`; a `covered_by` the register lacks;
- a region with no list, and a list with no region;
- in a list: a slug used twice; a Wikidata id used twice, as an entry's `wikidata` or in its
  `same_as`; a UNESCO id used twice; a kind the register does not have; the same kind twice on one entry; a kind whose
  `form` is not the entry's `type`; `lat` without `lon`; a `venue` on a place; an entry filed
  under a kind that exists only inside a place and naming no `venue`;
- an entry with a UNESCO id that is not filed under `world-heritage`, and an entry filed there
  without one. `world-heritage` is the inscribed property itself, so one entry of a list
  carries its id. A component of a serial property, such as one temple of Kyoto's, is filed
  under what it is;
- in the register of reference lists: a slug used twice; in a calibration list: a file named by a
  slug the register of kinds lacks, or by a kind that holds neither a place nor a work; a
  slug or a Wikidata id used twice in one list; an entry with no source, naming a source twice,
  or naming one `calibration-sources.jsonl` does not have; a list with no register beside it. A
  directory with no `calibration/` has calibrated nothing and may do without the register;
- in the ledger: a judgement that names both an entry and a row, or neither; an entry with no
  kind, under a kind the register lacks or only proposes, or under a kind the entry is not
  filed under; a catalogue row that names a kind; a cause outside the vocabulary; a row judged
  a cause only a gap waits on (`door-missing`, `kind-missing`, `part-of-offered`,
  `offered-elsewhere`); an entry judged `worth-a-visit`; a `rule-defect` or a `door-missing`
  with no issue; a region no list has; an entry its region's list does not hold; a gap or a row
  judged twice; an empty note. A directory with no `judgements.jsonl` has judged nothing and is
  not wrong.

Two regions may hold the same place: Nara is a day trip from more than one city.

## Changing a list or the register

- **A list is written from the traveller's chair.** An entry is added or removed because of
  what independent sources recommend. A change of the catalogue never moves it: a place the
  catalogue stops holding stays on the list, which is how the loss is seen.
- **An identifier comes from a search and is checked.** A Wikidata id is taken from a lookup,
  never from memory, and its coordinates are checked against the region's centre. Wikivoyage
  listings carry wrong ids in places. Where Wikidata has two items for one place, the entry
  takes the one the Wikipedia articles are on and names the other in `same_as`: Raqchi's
  heritage-register item has no sitelinks, and the site's own has ten.
- **An entry outside the region's reach says so.** The reach is the place and its day trips.
  A longer trip a guide still files under the region stays on the list, with the distance and
  the reason in its `note`.
- **An entry is filed only under a kind that holds what it is.** When no kind fits, the entry
  stays unsorted. A new kind is a new record in the register, added in the same pull request
  as the entries that need it, with a definition a person could apply to the next entry.
- **A definition is held to every surveyed region.** It names what a traveller files under the
  kind wherever a list was compiled, not what the first region had: `places-of-worship` names a
  dargah, a terreiro and a state altar beside a church, because Delhi, Salvador and Beijing
  have them. When a survey has to stretch a kind that plainly means the thing, the definition
  is reworded in the same change, and the entries of every list that belong under the new
  wording are refiled with it.
- **What is shown or held at one place names it.** A work, an activity or an event tied to
  one place carries that place in `venue`: the Sound and Light show names the Giza pyramids
  and stays filed under shows, the kind a traveller looks for it under. An activity that does
  not exist apart from its place, the climb of a dome or the tour of an opera house, is filed
  under `on-site-activities`. A tea ceremony or a ride in a classic car, done at many places,
  names none.
- **Sources that repeat each other are one source.** A page copied from another, or two
  language editions of one article, count once towards an entry's `sources`.
- **A kind is never renamed by editing its slug in place** without changing every entry filed
  under it in the same change; the reader refuses the leftover.
- **A calibration list is independent of the line.** An entry is added because two
  independent sources name it, and its item comes from a lookup, never from memory; nothing is
  added because Wikidata's classes, its editions, its readers or Wikivoyage's use of it say so,
  and nothing is left out for that. The kind's own rule is never applied to the list: a top the
  rule wrongly refuses must stay on it for the report to show the refusal. What a source names
  that the kind's definition excludes is left aside, the federation's skyscrapers that are not
  towers. An entry that falls out of the kind stays on the list, which is how the loss is seen.
  Two kinds may list one place; one list never lists one item twice.
- **A gap is judged once, in the ledger, and the judgement names its cause and its owner.** A
  defect gets an issue when none owns it yet, and the judgement names it; the next finding of
  the same cause names the same issue. A finding that turns out to be the list's fault corrects
  the list instead. A judgement is removed when the report calls it stale, or when the issue it
  names has closed.

## The order of the missing kinds

`missing-kinds.md` ranks every kind the product does not have by how much the surveys ask for it
(ADR-0307). `rankMissingKinds` in `backend/src/services/catalogueCoverage/missingKinds.ts` is the
one place that applies the rule, over the lists and the register alone:

1. **Demand first.** A kind's demand is the number of entries filed under it that are filed under no
   live kind. A palace filed under Archaeology too is not missing. Where two demands are equal, the
   kind more regions ask for goes first.
2. **Reuse second.** Among kinds within 10 % of each other, one with a `pipeline` goes before one
   without. Markets & shopping arcades (187 entries) stands ahead of Towns & villages (200).
   The 10 % are taken from the first kind of the group.
3. **Left off**, with the reason: a kind the product will not have, one fewer than three regions
   ask for, and one another kind covers.

A kind that waits for something keeps its place and names the issue it waits for. The sentence above
the table says which kind is the next that can be built: the first that waits for nothing.

```bash
npm run kinds:rank                            # the gate: fails where the file is stale, and names the kinds that moved
npm run kinds:rank -- --write                 # make the file again
npm run kinds:rank -- --since origin/main     # what this branch moved since it left main
node scripts/kind-issues.mjs check            # the register's issues, and those under #599, held to the order; reads GitHub
node scripts/kind-issues.mjs order            # put the issues under #599 in the order
```

The gate holds the text of the file, so a corrected coordinate or note turns nothing red. Where two
branches both changed a list, the second makes the file again.

**The issues follow.** #599 is the epic of the missing kinds. It is never closed, and it holds one
issue for each kind of the order and nothing else. `/coverage-check kinds` corrects the issues of the
kinds that moved, and a pull request in which a kind moved says what was done about them, in the
section *What it did to the lists* (`docs/tech/development-guide.md` § The description of a pull
request). The rule cannot say that one kind is really two, or two are one. That is proposed to the
maintainer with named places.

## The tables

`coverage_kinds`, `coverage_regions`, `coverage_expectations`,
`coverage_expectation_kinds`, `coverage_judgements`, `coverage_calibration_sources`,
`coverage_calibration_entries` and `coverage_calibration_entry_sources` hold a copy of the
files, so that the comparison with the catalogue is a join. They are declared in
`db/init/01-schema.sql`, which creates them and loads nothing.

- **One writer.** `replaceCoverage` in `backend/src/services/catalogueCoverage/load.ts`
  empties them all and fills them from what the reader returned, in one transaction. Nobody
  edits a row by hand: the next load would undo it.
- **Apart from `experience_kinds`.** That table is what a traveller browses by. A proposed
  kind lives only in `coverage_kinds`; a live kind's record there points at its
  `experience_kinds` row.
- **Keys are the files' slugs**, so a reload keeps every key.
- **The register is serving, the survey workbench** (ADR-0124). An arrival's card offers Jev the
  live kinds and the planned place kinds with their definitions (#2342, `kindSuggestions.ts`), and
  a table a curator route reads is serving, so `coverage_kinds` sits in `public` (migration 220)
  while the other tables stay in `workbench`, their keys into it holding while the two tiers share
  a database. A curator's answer that a place belongs to a planned kind
  (`experience_planned_kind_answers`) names the kind by its slug with no key, so a load that
  empties the register keeps it, and the kind's candidates are found by that slug once it is built.
- **A filing carries its type** in the kind's own vocabulary: a church, a mosque, a temple, a
  bridge, a square (#2246). No file states it. The load computes it at every load, from the kind's
  rule of the day, with `readFilingTypes` (`backend/src/services/catalogueCoverage/entryTypes.ts`):
  the kind's surroundings declaration's `typeOf`, the one the surroundings tier groups a place's
  neighbours by, over the item's classes and the class trees the kind's gather reads. Both are
  read from the local Wikidata subset through the subset's own door, so a load asks the query
  service nothing. `TYPE_RULES` names the kinds that have types: Public art, Places of worship,
  Monuments & memorials, Towers, Bridges & engineering marvels, Squares & streets and Skyscrapers. Under any
  other kind the type is null, and so it is for an entry with no item, an item whose classes the
  subset does not hold, or classes no type of the kind fits; with no subset built nothing is typed.
  The type is the classes' alone. Where a run reads a type from more than the classes, the filing
  and the catalogue can differ: Towers files a broadcast mast `mast` from OpenStreetMap's layer
  (`towers/masts.ts`, #2275), so the KDLT tower, whose only class is "television tower", is an
  `observation-tower` as a filing and a `mast` in the catalogue.
  The load's last line says how many filings were typed and how many were not, and why.

The load also checks what the reader cannot see: that every `experience_kinds` row has a live
record under the catalogue's own name, and that no live record names a kind the catalogue
lacks. It checks before it deletes anything, and a load that fails for any reason leaves the
tables holding what they held.

## The commands

Both run against the active database, the one `npm run db:migrate` would use.

```bash
./scripts/catalogue-coverage.sh load                       # read the files, refuse a wrong line, replace the tables
./scripts/catalogue-coverage.sh report                     # print the report over what is loaded
./scripts/catalogue-coverage.sh report --region rome       # one region; the flag repeats
./scripts/catalogue-coverage.sh report --json              # the report as data
```

The report reads the tables, never the files: after a list changes, load before reporting.

Two more keep what the catalogue holds of all the lists at a moment, the gold standard among them,
and print what two moments differ in (ADR-0308). When a branch owes them is
`docs/tech/development-guide.md` § What a changed rule did to the lists:

```bash
./scripts/catalogue-coverage.sh state before.json          # the lists, the gold's cities and every row a reader is offered; reads alone
./scripts/catalogue-coverage.sh diff before.json after.json [--whole] [--other-data]   # as Markdown; needs no database. Refused over other lists or another copy of Wikidata, unless --other-data asks for what both ask alike
```

A third subcommand is what a survey looks things up with, so that an identifier on a list is
one a search returned and a distance confirmed. It reads the web, and touches no database but
for `unesco`:

```bash
./scripts/catalogue-coverage.sh lookup wikivoyage "Yerevan" --save <dir>   # what the article names, by section, and the articles it links
./scripts/catalogue-coverage.sh lookup search "Zvartnots Cathedral"        # the Wikidata items a name could be
./scripts/catalogue-coverage.sh lookup facts 40.18 44.51 Q17054090         # label, sitelinks, distance from that centre, coordinates, classes, World Heritage id
./scripts/catalogue-coverage.sh lookup statements Q582172                 # what Wikidata states of an item that a gold file states, with qualifiers and references
./scripts/catalogue-coverage.sh lookup unesco PE 1459                       # the World Heritage properties placed in a country, or by id, with their components
```

It is `backend/src/scripts/catalogueCoverageLookup.ts`, and it names itself to Wikimedia through
`userAgent()` like every other outbound call. `unesco` reads the catalogue's own UNESCO rows
(`worldHeritageReading.ts`, #1981). The UNESCO run takes the list from the open dataset as a
program under ADR-0148, and the survey's agent may not read whc.unesco.org, whose pages answer
403 to its fetch tool, nor fetch the dataset's `/api/` paths as pages, which `data.unesco.org`'s `robots.txt` closes to every agent but Googlebot. So the lookup reads what the
run holds instead of fetching the dataset a second time. A property is a place holding a standing World Heritage membership,
and its components are the points it shows under the property's number, whatever extension
renumbered it (`1459-113` of 1459, `91quater-001` of 91), and the points a merge folded into one it
shows while the property still places that one (`worldHeritageReading.ts` holds the rule). A
property's countries are those of the leaves it is placed in under the neutral point of view
(`place_countries()`), never UNESCO's states parties (ADR-0252): `unesco ZW` names no property its
ground does not place in Zimbabwe, and a property at sea that no region holds is under no country
until a curator places it, so a survey looks such a property up by its id. It runs where the
catalogue's database answers.

## The skills

`/coverage-survey <region>` compiles a region's list: the surveyor's own list written before
anything is read, Wikivoyage, the open pages of commercial guides, one of them in a language
visitors to the region read, a source written from inside the country, UNESCO's lists, then
the merge, the identifiers, the kinds, and the file. `/coverage-check` loads the lists, reads the
report and says what each finding asks for: a defect and its issue, a place to record under
`same_as`, an entry to sort. `/coverage-check kinds` needs no database: it brings the issues of the
missing kinds into step with their order. `/lists-compare` says what a branch's rule did to the lists. What the gold standard finds beside a missing kind is
`/gold-review`'s (#3473). Both are
`SKILL.md` files under `.claude/skills/`, and the procedure is stated there and nowhere else.

## What the report says

`buildCoverageReport` in `backend/src/controllers/admin/catalogueCoverage/report.ts` decides,
from what `readCoverageFacts` (`reportQueries.ts`) read; `reportText.ts` writes it out.

### What a survey demands

A list is the union of its sources, and no guide names a whole list: each of Rome's sources
names ten to fifteen places of worship, and the list holds 39. A crowded city's map shows a
kind's ten best-known places of a type within 10 km (ADR-0172). So the report asks of the
catalogue what its map shows (#2246):

- **A kind whose map shows the best-known of a type asks for what its map would show, by the
  map's own geometry.** The kind declares the rule (`experience_kinds.crowding_limit` and
  `crowding_radius_km`, both read from the kind and never a second constant): today Public art,
  Places of worship, Monuments & memorials, Towers, Bridges & engineering marvels, and Squares &
  streets. An entry filed under such a kind is demanded unless `crowding_limit` entries of the same
  region, kind and type within `crowding_radius_km` of it rank above it. Rank is the most sources,
  then the entry's `sitelinks` as its list file records them, then slug; the distance is between
  the list file's own coordinates. Never anything the catalogue holds: the catalogue is what is
  judged. An entry with no coordinate is ranked against its whole region's entries of the kind and
  type, and an entry with one counts no entry without. An untyped entry stands with the region's
  other untyped entries of the kind.
- **The rest is the list's tail**, counted and named and never reported missing, since the map
  would not show it either.
- **Every other kind demands every entry filed under it**: Art Museums, Archaeology, World
  Heritage and every proposed kind. An entry is demanded when any kind it is filed under demands
  it, so San Clemente, in Rome's churches' tail, is still asked of Archaeology.

On the development catalogue of 2026-11-02, Places of worship's rule types Rome's 39 entries 31
churches, three chapels (Wikidata types Sant'Ignazio and the Gesù as chapels, beside the Sistine
Chapel), one cathedral (St John Lateran), a monastery, a synagogue and two it gives no type. In
the centre the kind demands ten churches: St Peter's and the Pantheon with eight sources down to
Santa Maria della Vittoria and Santa Maria in Aracoeli with four. Santa Maria sopra Minerva has
four sources too, and 35 sitelinks to Aracoeli's 36, so it is the first of the churches' tail,
beside Sant'Ivo alla Sapienza and Santa Cecilia: 19 entries in all. San Tommaso da Villanova in
Castel Gandolfo, named by two sources, is demanded, since no ten better-named churches stand
within 10 km of it in the Alban Hills. The radius is why the rule reads the map's geometry rather
than the region whole: Kyoto's list files Nara as a day trip, and Tōdai-ji, Hōryū-ji and Kōfuku-ji,
35 km from Kyoto's temples, are shown by Nara's own map, so they are demanded. Kyoto's tail is
then the 25 temples crowded in the city itself, Higashi Hongan-ji and Kennin-ji first, each with
ten better-named temples within 10 km of it.

**Where each expectation stands.** The first that applies:

| Verdict | Meaning |
|---|---|
| tail | Every kind it is filed under leaves it in its list's tail: what the catalogue holds of it is not asked |
| offered | The catalogue holds it under one of its identifiers and a reader sees it |
| shadowed | A kind admits it, a curator has passed it, and the kind crowds it out of its city: ten better-known places of its kind and type stand within 10 km (ADR-0172), or a curator keeps it in the shadow (ADR-0180), so no list, map or count holds it, and search and its card still find it. A crowded place still waiting for a curator reads `held` |
| held | The catalogue holds it and a reader does not: it waits for a curator, was refused, or no longer stands |
| unsorted | Absent, and filed under no kind yet |
| declined | Absent, and every kind it is filed under is one the product will not have (ADR-0319). It is counted, never missed, and stays out of what the region demands |
| missing, kind proposed | Absent, no kind it is filed under exists, and at least one is proposed |
| something else at its spot | Absent by identifier from a kind that exists, while an offered place stands within `SAME_SPOT_METRES` of it |
| missing, kind exists | Absent, a kind it is filed under exists, and nothing stands at its spot |

An identifier is the entry's Wikidata id, an id in its `same_as`, or its UNESCO id, looked up
among the places by every id a place is known by (`KNOWN_AS_SQL`): the place's own
`external_id`, each membership's, since a run finds a place by the id on its membership
(ADR-0084), and the Wikidata items a membership resolves a site to, so a UNESCO-first place
Archaeology knows by its item is found by either. A place is offered when a kind's count would
count it, and a work when it is passed and a museum a reader
may go to shows it: the report composes `countedMembershipSql` and `venuesShowingSql`, the
predicates the lists and counts use, and spells none of its own. A count leaves a crowded-out
membership out (`shownSql`), and a place is shadowed where a membership is admitted, of
a real kind and a place still standing, and crowded out (`membershipCrowdedSql`): Santa Maria in
Aracoeli, demanded among Rome's churches, and Nanzen-ji and Chion-in among Kyoto's temples on
2026-11-02. A shadowed place a survey demands is a cost of the display, read beside the
calibration report's `crowded`: a live kind counts it beside its missing rows (`shadowed`), never
among them, so Catalogue Checks asks nobody to answer for it. One in the tail is where the map and
the survey agree. An entry is asked only of the kinds that demand it: a Kyoto temple in Places of
worship's tail and filed under a proposed kind too reads `missing_proposed`.

"Something else at its spot" is a list for a person and is never counted as found. It turns up
three things: the same place under another Wikidata item (Palazzo Barberini is the building,
and the catalogue holds the gallery inside it); a named point of a serial World Heritage row
(Tōshōdai-ji inside the monuments of ancient Nara); and a plain neighbour. When it is the same
place, the other item's id goes into the entry's `same_as`, and the next load finds it. It is
asked only of a place a live kind should hold: a square beside a fountain the catalogue holds
is a neighbour and nothing else.

**How each live kind stands to its own calibration list** (#1864). For every live kind with a
list, how many of its tops a reader sees and how many more the kind admitted and a curator has
not read yet (the line let them through), each source's share (*World Federation of Great
Towers, members: 20 of 30*), and every miss by name, the most known first, with where it stands,
the first that applies:

| Standing | Meaning |
|---|---|
| refused | The kind refuses the item: its membership in the kind is refused with a code, read with its figures off the membership, worded as the run's changeset words it (`calibrationRow`, `whyLine`); or, for an item the kind holds no coded refusal of, the latest real, closed run of one of its active sources refused it by name (`experience_sync_changes`, `filtered`). The membership is read first because a refusal that stands writes no changeset row (#2684, #2688). Before held, because a rule change knocks out a top the catalogue already holds through that very refusal, and the reason is what the list is there to surface |
| admitted | The kind admits a place known by the item and its arrival waits in the review queue (`arrivalWaitingSql`, the queue's own fragment: unread, not marked missing). Counted beside the offered, never named as a miss, since the line holds it |
| crowded | The kind admits a place known by the item and a crowded city's tail holds it: ten better-known places of its type lie within 10 km (ADR-0172), or a curator keeps it in the shadow (ADR-0180). The display decides it, not the line; named as a miss, with no place |
| held | A catalogue place known by the item exists and this kind neither offers it nor holds it for a curator: offered by another kind alone, passed by a curator and no longer standing, or marked missing before anyone read it; the place is named |
| absent, no kind's classes reach it | Nothing holds it and no run named it, and no kind's class question names its item (`unreached`, #2146): it is a candidate nowhere, however well known, and the report names the classes the item carries. Told apart from a refusal, which a run recorded, and from a candidate under the line, which its classes reach |
| absent, outside this kind's classes | Nothing holds it and no run named it, and only another kind's classes reach its item (`other_classes`), which the report names: Balmy Alley, a street to Squares & streets and nothing Public art asks by |
| absent, under the editions line | Nothing holds it and no run named it, its kind's classes reach it or its reach cannot be read, and the list's `sitelinks` are under the kind's editions line: the surroundings or the regional tier's |
| absent, not a candidate | Nothing holds it and no run named it, its kind's classes reach it or its reach cannot be read, at or over the line or with no count: a candidate under the readers' line, which the run records nowhere |

A place is known by the same identifiers the survey lists match by (`KNOWN_AS_SQL`), and offered
by the same `countedMembershipSql`, in the kind the list belongs to. A kind's list is the whole
world's, so `--region` never narrows it.

**Which kinds' classes reach a top** (#2146) is read with the place gather's own code, never a copy
of its classes: `readClassReach` (`backend/src/services/catalogueCoverage/classReach.ts`) walks the
trees of every kind the place pass asks by class (`gatheredPlaceKinds` in `places/placePass.ts`),
takes the classes each asks its candidates by (`kindClasses` in `places/gather.ts`, each kind's
`trees` and `poolClasses`), and calls an item reached by a kind when one of its own classes is one
of them (`namedByClass`), the test the gather decides a kind's share by. Public art and Monuments &
memorials share one class question, so an item one reaches the other reaches. The trees and each
item's classes are read off the local Wikidata subset through the door a run on the subset reads,
so the report asks the query service nothing, and the walk adds a few seconds to a report. Reach is
said only where it can be: of a kind the pass asks by class, which leaves out World Heritage, Art
Museums and Notable works, whose places come in by inscription or through works; of an item whose
classes the subset holds; and with a subset built. Elsewhere an absent top is told by the line
alone, as before.

Only a class question is read. Public art's street-art and monuments-category entrances, its groups
of casts, and Archaeology's map name places no class names; a top they brought in is held or
offered before its reach is asked, and one they name that no run kept reads as reached by no
class. Its entry's `note` says which door is its. On the development catalogue of 2026-11-08,
every top its own kind did not offer and no kind's classes reached was judged in its note one of
four ways:

- **a class a kind should ask by**, added where what it lets in was measured on the subset and is
  the kind's alone: Thailand's *historical park* to Archaeology (Ayutthaya, Sukhothai;
  `SITE_POOL_CLASSES`), *descent* to Squares & streets (Andriyivskyy Descent; `DESCENT`). A class
  that would let in what is not the kind's is named in the note and left out: *road junction*
  (Piccadilly Circus) names motorway interchanges, *path* (the Philosopher's Path) long trails,
  *flood control* (the Delta Works) the Sand Motor, *grotto* (Longmen, Yungang) sea caves;
- **a kind that does not exist yet**, already in the register: Tombs & mausoleums for the Ming
  tombs, Historical sites for Choeung Ek and Auschwitz, Natural landmarks for Uluru and the Batu
  Caves, Markets for Chandni Chowk, Neighbourhoods & districts for Dōtonbori;
- **a wrong item or a wrong typing**, corrected where the subset holds the right one, else on
  Wikidata. MaestraPeace is entered as the Women's Building's non-profit, and neither the mural nor
  the building has an item the subset keeps, so it stays as it is; Wikidata types the Kuala Lumpur
  Tower, a telecommunications tower with no occupied floors, a skyscraper, which is the item's
  fault and not a kind to add;
- **a door other than a class**: the street-art entrance for the districts known for their murals,
  Wynwood, Shoreditch, Comuna 13, Cerro Alegre and the Arts District of Los Angeles (#2035);
  World Heritage's inscription for Kilwa Kisiwani, Polonnaruwa and Rapa Nui; a door naming a
  canal's works by what they are filed under for Neptune's Staircase and the Fonseranes Locks,
  which Wikidata types only *built structure*.

A top is also offered when the kind offers a place that holds it (#2151, `ENTRY_WHOLES_SQL`): the
top's item is *part of* (P361) or *located in* (P276) the place's, or the place's item *has part*
(P527) the top's, read off the copy of Wikidata (`workbench.wikidata_claims`; a database without
it counts the top's own item alone). The Getty Center is offered as the J. Paul Getty Museum, the
Temples of Baalbek as Baalbek, the Hollywood Walk of Fame as Hollywood Boulevard. The report names
such a top under both names, *offered as a place that holds it*, whenever its own item is not
offered. Only that direction counts: a place that is part of the top offers a part of it, not
the top, so the Kilwa Kisiwani ruins are not offered by Songo Mnara, nor the Zuiderzee Works by
the Afsluitdijk. Wikidata's containment is taken as it stands; the Western Wall, part of the
Al-Aqsa compound there, is offered as Masjid Al-Aqsa while its own arrival waits for a curator.
Admitted, crowded and held are said of the top's own item only.

A kind of work has no catalogue kind (#1988). A work is offered where a treasure its item names
is shown by a venue a reader may go to (`venuesShowingSql`, the fragment a survey's work is matched
by). It is held where such a treasure exists and no such venue shows it, and the treasure is
named. No run's refusal or curator's queue is read for a work. A work reaches a venue through
more than one door: an artwork at the museums' line, a find at the finds' line on its source row
(`findEnterSitelinks`). So a work is under the editions line only below the lowest of them.

**What the surveys expect of each proposed kind.** For every kind the product does not have:
how many expectations are filed under it, in how many regions, how many of them the order counts, how many a reader
already sees through another kind, the most named examples, what a member of the kind is,
whether it exists only inside a place, and its issue. They stand in the order of `missing-kinds.md`
(§ The order of the missing kinds).

**What each live kind lacks.** For every live kind: how many of the expectations filed under it
and demanded of it the kind itself offers, how many more are its lists' tails, the absent
demanded ones at or over the kind's own sitelinks line by name, and a count of the absent ones
under it, which are the surroundings or the regional tier's to hold. For a place kind the
world bars admit (ADR-0175), the line is the editions bar of its last real, closed run that
read its pool, off that run's sync log (`world_editions`, #2321): a later run that read no pool
writes no bars and keeps its places as they stand (ADR-0175 decision 6). There is none before
its first such run; Archaeology takes the lower of it and its museums' `enterSitelinks`, and keeps that line
alone before its first run. Any other kind's line
is the `enterSitelinks` its source states, or the code's line for a work.
Two kinds have none, and every absent entry of theirs is named: World Heritage, where being
inscribed is the whole rule, and Art Museums, which admits a museum through a work it holds,
so the museum's own sitelinks are not what the kind asks of it. An entry a reader
sees under another kind is still absent from this one, and the report says so.

**What a person has judged.** Each absent entry of a kind carries the ledger's line on that
gap, where there is one; a line judges one entry under one kind, and the same entry absent
from another live kind is bare there. The text names the absent entries nobody has judged and
counts the judged by cause, with the issues the judgements name: `absent and judged: 100: 90
door-missing (#628); 6 rule-defect (#1614, #1617); 4 not-a-must`. A judgement whose kind
offers the entry now, over or under the line, is stale: its gap has closed, and the report
lists it as a line to remove from `judgements.jsonl`. A judgement on a gap in a kind's tail is not
stale: the gap stands, and the tail moves with the list. Whether a judgement's issue has closed is
not the report's to know; the `/coverage-check` skill asks GitHub for the issues the ledger
names.

**What a region offers that no guide names** (#1601). The lists are the yardstick in the other
direction too. For every surveyed region, `UNNAMED_SQL` reads the offered places with an
offered, published point within the region's `radius_km` of its centre none of whose
identifiers (`KNOWN_AS_SQL`, the same ids `MATCHES_SQL` matches by) matches an identifier an
entry of the region names. A place that stands only in other countries than the region's lies outside its
reach though the circle takes it in (#2406): Seoul's 60 km take in Kaesong, 58 km away in North
Korea across the closed border, which no guide of Seoul can name. A place's countries are those
of the base-layer leaves it is placed in, under the neutral point of view (`place_countries()`,
`neutralPovSql`, ADR-0232 decision 5), compared by the registry's keys against the region's
`country_code`; no country a source names counts (ADR-0252). A place none of whose leaves has a
country stays, and so does one placed in the region's country and another. The Bridge of No
Return, whose pin lies in GADM's North Korea, is left out of Seoul's reach with Kaesong. No list of closed borders is
kept, since the catalogue holds a place's country and not whether a border is open. So the
rule leaves out a place across an open border too, a walk away from a border city such as
Geneva or Strasbourg: such a place is not dropped silently but listed apart per region (*left
out of the reach, standing only in other countries*), counted in the region's line, and
judged by nobody, its row judgement stale. A day trip abroad that guides name, as Rome's to
the Vatican, is matched by its entry and never reaches this list. Each
comes with the kinds that offer it, its own sitelinks as its source recorded them (a museum and
an inscribed property carry none), its distance from the centre, and the ledger's line on it
where a person has judged it by its Wikidata id. The text names the unjudged ones least known
first, the order that finds the junk fastest, counts the judged by cause, and lists the
findings that stand: a row judged `not-a-must` or `rule-defect` that a kind still offers, which
the kind's rule or a curator answers with a refusal or a raised line. A row judgement no
offered place within reach carries any more is stale and listed with the stale entry
judgements. A place only its source's id names, an inscribed property with no Wikidata item on
its membership, is listed apart and counted apart, since the ledger cannot key on it: it does
not wait for a person, and the count that waits reaches zero without it.

## In Catalogue Checks

`expected-and-well-known-yet-not-offered` (`dataAssertions/coverageAssertions.ts`) says
the report's *What each live kind lacks* in the panel: one row per live kind and absent entry
at or over that kind's line that nobody has judged, the most named first, then one row per stale
judgement, said as the line to remove; and one line per live kind saying how many of the
expected it offers, how many more are the lists' tails, how many it lacks under the line, and how many of what it lacks are judged
under each cause, with their issues, and how many wait for a person. It runs `coverageReport()`
and decides nothing of its own, so the command and the panel cannot disagree. With nothing
loaded it reports nothing as missing and says the lists have not been loaded.

`offered-and-named-by-no-guide` (the same file, #1601) says the report's *What a region offers
that no guide names* the same way: one row per place a person judged not worth a visit that a
kind still offers, least known first within each region, then one row per row judgement no
offered place within reach carries, said as the line to remove; and one line per region saying
how many offered places no guide names, how many are judged under each cause and how many wait
for a person. The unjudged are counted there and listed by the command, where a person reads
them in order.

## How the lists of 2026-10-02 were compiled

A list whose region carries `surveyed: 2026-10-02` was compiled, or compiled again, under the
rules the `/coverage-survey` skill now states. The first survey, a day earlier, took one place
per macro-region of the Administrative world view and counted Lonely Planet from the results
of searches of its site. An audit found that such a count was often not a reading: the name
stood in the search tool's summary, or the search had carried the name. Those lists were
rebuilt from their sources and carry the later date.

Each list is merged from:

- a model's own list, written before anything was read;
- Wikivoyage's articles for the place, its districts and its day trips;
- the guides whose sites may be read, among them one in a language visitors to the region
  read, where that is not English;
- a source written from inside the country: a tourism board or a guide written by residents;
- UNESCO's World Heritage List, as the catalogue's own UNESCO rows hold it (`lookup unesco`).

The lists of 2026-10-02 first read UNESCO from its State Party pages and its intangible-heritage
pages. From 2026-10-24 those hosts' `robots.txt` named `ClaudeBot`, and the survey then refused
any site that named an Anthropic agent, so every such count was checked again against the
catalogue's UNESCO rows (#1981): a count stands where those rows name the property or one of its
components, and every intangible-heritage count was withdrawn. The rule now refuses only what a
site refuses the survey's reading, and a refusal of training is not that (#2012), so the
intangible-heritage pages may be read again a few at a time; the withdrawn counts come back only
when a survey reads them.

In these lists every count stands on a page that was fetched and names the thing. The skill
also lets a site that may be read, but draws its pages by script, count through the titles and
URLs of a search of it, as a partial source; no list needed that in the end.

Whether a site may be read was decided once per site, from its `robots.txt` and its terms as
fetched, and applied to every list alike; the verdicts are
[`docs/sources/site-access.md`](../sources/site-access.md), and the sources the surveys read
from inside each country have their records under
[`docs/sources/sights/`](../sources/sights/). On that date Rough Guides, Routard, and Lonely
Planet's Italian and Spanish sites could be read. Lonely Planet's English and French sites,
Bradt, Time Out, Rick Steves, Moon, Marco Polo and National Geographic could not: their
`robots.txt` or their terms bar robots, mining or use by AI. Routard's terms bar automated
extraction save with the publisher's leave, and its `robots.txt` gives that leave: it allows
`ClaudeBot` and `anthropic-ai`, Anthropic's agents, by name, and the skill's rule takes an
allowance by name as the publisher's leave. A clause that lets an AI system retrieve single
pages to answer a user, as UNESCO's terms § 5 does, is the other leave the rule reads a site
under in spite of such a bar. Uzbekistan's national tourism site
bars something narrower, "automated scripts for mass copying of materials", which is kept the
way a limit on the rate of requests is: a few pages, one at a time. With the English guides
refused, a list often lacks an English guidebook and rests more on the source from inside the
country and on the own list than a reader might expect. The
weakest entry a list has is one whose two sources are the own list and one other.

Every entry of the first survey was filed under kinds twice, independently: by an agent per
region and by a structured-decision model (#929). Where the two differed the entry was read by
hand, and the kinds they both lacked were added to the register. ADR-0081 has the numbers. An
entry added since was filed by the surveying agent alone.
