# The gold standard of the reference cities

The reference cities' survey lists (`docs/tech/catalogue-coverage.md`) say what a traveller expects
in a city. The gold standard says how each of those things is laid out in the catalogue's model:
- what it is part of, and what it stands within;
- where a work is held, and over which period;
- which kinds and types it has;
- its shape;
- its periods and seasons.

The catalogue is measured against it (ADR-0270, #3175). This document covers the field table, the format,
how a file is checked, how the catalogue is compared with it, how the catalogue's quality in a city is
reviewed, and the annotation guidelines.

## The files

```text
db/catalogue-coverage/gold/
  registry.generated.json   the field table as JSON, for a reader outside the backend
  schema.generated.json     the JSON Schema of a gold file, for an editor
  gap-classes.yaml          the classes of what the model could not hold, each with its definition and its verdict
  findings.yaml             the causes of what the catalogue gets wrong over all the cities, each with its verdict
  findings.generated.json   the last reading of those causes: what each counts, city by city
  <city>/                   a city, named by its survey region's slug (regions.jsonl)
    city.yaml               whether the city is complete, the fields it has annotated, and the survey lines
                            it leaves out, each with its reason
    <slug>.yaml             one subject: a place or a work
  world/                    what no reference city holds: a serial site whose parts lie in several cities,
                            or a place outside them a subject points at (the Louvre, where Napoleon took Rome's works)
```

The coverage reader and its load never read this folder (`readCoverageFiles` reads `expectations/` and
`calibration/`). A gold file names its survey line, and the survey lines are not changed, save for three corrections:

- a line's Wikidata item, point or kind that is wrong, set right with its source in the line's `note`;
- an alias that names another thing, dropped: a firm that offers the activity, one house's dish, or a wider
  or smaller place, as Roma Norte is only the northern half of Mexico City's Roma;
- a `note` that a page proves wrong, or that is silent on the subject having shut for good: the Imperia Tower, in
  Moscow's line of observation decks, has none.

A new gold file's notes tell of the place, never of what its survey line holds or lacks, since a correction of the line
would make them false. Notes of earlier cities that name a line, as `bali/kuta` does, are true of the line as it stands
and are changed together with it.

### The field table

`backend/src/services/goldStandard/fieldTable.ts` holds one line per field of the catalogue's model
(ADR-0270 decision 2). Nothing else lists the model's fields beside it. The gold file's schema is built
from it, the comparison reads it, and `registry.generated.json` is written from it. The target model's
snapshot of 2026-11-28 seeded it. A line the snapshot does not hold, or holds otherwise, names its decision:
- `ruined`, ADR-0267;
- `founded`, #3105;
- `not_in_worship`, #3133 and ADR-0274;
- `made`, #3354 and ADR-0306;
- `within`, which takes no role only_inside, #3181;
- `maker`, which can be marked `attributed`, ADR-0320 and #3645.

Each line gives the field's shape in the model: datatype, scope, whether it holds many values and whether
it has periods, and its domain. Beside them stand the gold's columns:

| column | what it says |
| --- | --- |
| `goldClass` | strict, acceptable or machinery (§ Field classes) |
| `model` | whether the model stores the field or derives it from others: `within` from ground |
| `gold` | whether the gold writes it in the model's shape, or as an observation of what a traveller meets where the model reads the field from other facts (ADR-0270 decision 7) |
| `version` | raised when the field's meaning changes while its name and shape stay (decision 6) |
| `live` | how the live catalogue holds the field, its tables and columns; null where it does not hold it yet, with a `note` saying why, and for machinery, which nothing compares |

`RETIRED_FIELDS` beside the table names a field the table renamed or removed, with what became of it.

**A model change carries the gold along mechanically, and never with values** (decision 6):
- A rename, split, move or re-scope of a field ships, in the same pull request, a scripted migration of the
  gold files, as a schema change ships its database migration.
- A rename or a removal adds the old name to `RETIRED_FIELDS`, so a file or a declaration still naming it is
  told where it went.
- A re-scope keeps the name and the shape, so it raises the line's `version`. The migration raises a city's
  declaration only where it maps the city's values to the new meaning. Where it cannot, it withdraws the
  declaration, and the field falls back to not annotated.
- A new field ships only its line. No city declares it until the gold's annotators fill it. The author of a
  model change never writes the gold's values for that change's field: a gold written by the same hand as
  the code reads the world through the code's eyes.

### A city's declared fields

A city's `city.yaml` names the fields its gold is annotated in, each at the table's version it was annotated
at (ADR-0270 decision 3). Only the gold's annotators edit the list, save a model change's migration.

```yaml
complete: true
fields:
  name: 1
  construction: 1
  not_in_worship: 1
```

- A declared field is closed: a value the catalogue holds beyond the gold's is an error, or a review for an
  acceptable field.
- A field the city has not declared is not scored for it, and the comparison lists it as not annotated. A new
  field in the model therefore makes no right value an error.
- Rome declares every strict field, and the acceptable fields written for every subject.
- `world/` declares nothing: its subjects are compared only as the wholes and venues a city's subjects name, and as the
  places of a sight that stands in several (§ A sight that stands in several places).

### A subject's file

One file holds one subject of the model, a place or a work, and every statement the gold makes about it.
The first line names the schema, so an editor completes and checks the file as it is typed:

```yaml
# yaml-language-server: $schema=../schema.generated.json
subject: work                      # place or work
expectation: bust-of-nefertiti     # the survey line's slug, or null for a subject the survey does not list
ids: {wikidata: Q582172}           # wikidata, whc, osm (@tyr/shared/identifiers), one or a list
statements:
  name: Bust of Nefertiti
  held_at:
    - {value: neues-museum, from: "2009-10"}
    - {value: altes-museum, from: "2005", until: "2009-10"}
    - {value: egyptian-museum-charlottenburg, from: "1967", until: "2005"}
  found_at: amarna
  iconic: true
kinds:
  notable-works: {}
sources:
  - https://www.wikidata.org/wiki/Q582172
  - https://www.smb.museum/en/museums-institutions/neues-museum/home/
notes: |
  On show in the Neues Museum since it reopened in October 2009.
```

- **`statements`** holds the subject's own fields, under the registry's names. A place takes the fields
  scoped `place`, `any`, `place_or_kind` and `any_or_kind`; a work takes `work`, `any` and `any_or_kind`.
- **`kinds`** files the subject under kinds of the register (`kinds.jsonl`), live, proposed or declined. Under a
  place's kind stand the membership's fields:
  - `type`, taken only from the kind's vocabulary in `@tyr/shared/placeTypes`. A kind with no vocabulary
    takes no type.
  - `listed`, the span a list has held the subject: UNESCO's World Heritage List under `world-heritage`, and
    its lists of living heritage under `intangible-heritage`. That kind is one of activities, so a feast or a
    dish UNESCO inscribed is told in its `notes`, and so is an entry in a country's own list.
  - World Heritage's `criterion`, `area_ha`, `buffer_ha`, `buffer_outline` and `danger`, which stand under
    `world-heritage` alone.
  - the `place_or_kind` fields where they hold for one kind only.

  A work is filed under its kinds and holds no membership statement.
- **`sources`** are the pages the file was written from. A statement can name its own `source`.
  `judgement` stands for the annotator's word, and its `note` says why. The place's `website` is among the
  `sources` only if it was read. Its address is opened before it is stated: a lapsed one can belong to
  somebody else, as the old one of Mexico City's Museo del Tequila y el Mezcal does to a casino, and is then
  left out. A site that refuses programs or does not answer is not opened: its address then names as its `source`
  the page that gives it, and its `note` says so.
  A site whose terms forbid links to it is named by no address at all, neither as `website` nor among the sources:
  Angostura's in Port of Spain. What it tells is taken from another page, such as the tourism board's.
- **`unmodelled`** lists the facts about this subject that the model could not hold, each with the `class` of
  the gap (`gap-classes.yaml`) and what is `missing`. The files hold the only copy: together they are the gap
  register, and `npm run gold:gaps` reads it from them.

### A statement

A statement is written short, as its bare value, or whole, as an object. A field takes one statement or a
list of them:

| key | what it is |
| --- | --- |
| `value` | the value, of the field's datatype (below) |
| `rule` | for an acceptable field only: the rule a right value meets, in place of the value |
| `role` | one of the field's roles; a field whose roles do not include "no role" (`part_of`, `arrival_point`, `classified_as`) has no short form |
| `from`, `until` | a period, on a timed field only, in the model's EDTF subset, always quoted |
| `lang` | a text's language |
| `months` | a window of the year, on a role that takes one (a `seen_here` part, a placement) |
| `ordinal` | a stop's place in its itinerary's order, on a `member` part |
| `withdrawn` | `true`: the fact does not hold |
| `attributed` | `true`, on a `maker` alone: a source holds this person as the probable maker, not the certain one (ADR-0320) |
| `reason` | one of the field's reasons (a `stood`'s ending) |
| `source`, `note` | as above |

The value a field takes depends on its datatype:
- **Text, code, number, url, picture, region:** written as is. A picture is a Commons file name. A region
  is written as its path, for example `Germany > Berlin`.
- **Place or work:** another gold subject's slug.
  - `neues-museum` names a subject in the same city.
  - `berlin/neues-museum` names a subject in another city.
  - `world/hadrians-wall` names a whole that no one city holds.
- **Item:** a Wikidata item.
- **Point:** `{lat, lon}`.
- **Outline or line:** `{osm: way/…}` or a list of such objects; or, where OpenStreetMap draws no such ground, a
  feature of another open dataset, `{dataset: <its page>, feature: <its name or number there>, licence: <its licence>}`.
  Never a hand-drawn shape. Where the licence lets the shape be published here, it is kept as
  `<city>/shapes/<slug>.geojson`, a GeoJSON Feature of a polygon or a line, in one piece or
  several, with no properties: the statement alone says whose it is (§ Annotation guidelines has when another source is looked for).
- **Field with no value** (`stood`, `occurrence`, `construction`, `iconic`): written `true`, or as an
  object with its period.

**Dates** follow the model's EDTF subset:
- `[-]YYYY[-MM[-DD]]`, with no year zero, so 250 BC is `-0250`;
- a decade `YYYX` or a century `YYXX`;
- an optional trailing `~`, `?` or `%`;
- as an end only, `''` (it ended, when is not known) or `'..'` (open).

Always quote a date: YAML reads an unquoted `1855` as a number, and the schema refuses it.

### The side a relation is written on

A relation stands where the model stores it, and only there:
- `part_of`, with its role, on the part;
- `held_at` on the work, and on the dish, the custom, the class or the event sold, kept or given at the place;
- `within` on the inner place;
- `replica_of` and `copy_of` on the copy;
- `replaced_by` on the place replaced;
- `found_at` on the work.

A whole's list of parts is never written: the comparison derives it. Writing it on both sides would let
the two drift apart.

### Field classes

Each field has a class in the gold, which the field table states and the comparison reads:

| class | fields | how the catalogue is held to it |
| --- | --- | --- |
| strict | names, shape, location, periods (`stood`, `construction`, `occurrence`, `season`, `closure`, `ruined`, `not_in_worship`), uses, access, the relations, kinds and types, World Heritage fields, maker, `iconic` | the gold states it whole. A catalogue value beyond it or other than it is an extraction error |
| acceptable | alias, description, subtitle, picture, Wikipedia article, website, address, outline, line, length, stops, arrival points, buffer outline, what it depicts, commemorates or is dedicated to, classifications, season rule, when it was `founded`, when a work was `made` | several values are equally right. The gold states the ones it accepts or a rule. A catalogue value it says nothing of goes to review |
| machinery | admission, tier, crowding, editions, readers, guide editions, OSM tags, component reference, list ordinal, kind answer, a source's named countries | a means of the pipeline, never stated. What it leads to, whether a place is shown, is asked of the screen |

The gold is right by assumption, and every difference is adjudicated: if the gold was wrong, it is
corrected with a source (ADR-0270 decision 3). A change of a rule of the catalogue owes the comparison
(`docs/tech/development-guide.md` § What a changed rule did to the lists, ADR-0308).

## The check

```bash
npm run gold:check                                  # the gate: registry current, schema current, every file valid
npm --prefix backend run gold:check -- --write      # rewrite the registry and the schema after the table or the kinds change
npm run gold:gaps                                   # the gap register tallied by class, across the cities, in Markdown
```

`gold:check` is a `check`-tier gate (`docs/tech/gates.md`). It reads only the repository and needs no
database. `backend/src/services/goldStandard/validate.ts` reports every problem at once:
- a file off its schema: an unknown or machinery field, a role the field does not take, a type its kind
  does not have, a World Heritage field under another kind;
- a date outside the subset, a period that ends before it starts, or a `stood` that ends on a date with no reason;
- a relation naming no gold file, or a work where a place stands;
- a cycle of parts;
- a Wikidata item, World Heritage reference or OpenStreetMap object identifying two subjects, save a dish, a drink
  or a custom of shape `none` with a file in each of two cities;
- a survey line named twice or missing from its city, or a file whose Wikidata item is not its survey
  line's (the line is corrected, with its source, where the line holds the wrong item);
- a file that is no `<slug>.yaml`, or a skipped slug that is no survey line;
- a ground of another dataset with no page, feature or licence; a dataset under an open licence whose shape is
  not kept; and a kept shape that is no polygon or line, or that no file names a dataset for;
- a field of one value stated twice;
- in a city whose `city.yaml` says `complete: true`, a survey line with no file and no reason to skip it;
- a relation sourced by Wikidata alone;
- a gap whose class `gap-classes.yaml` does not define, a class defined twice, and a class no gap is in;
- a class with no `verdict`, or one `asked` of the model that names no issue;
- a complete city whose differences were not read with the other cities' (§ The review over all cities), a cause
  the last reading does not count, one it counts that is no cause any more, one written twice, one `asked`
  that names no issue, and one that names no gold subject;
- in a city's declaration, a field the table retired or does not have, a machinery field, and a field at
  another version than the table's;
- a statement, on the subject or under a kind, in a field its city has not declared.

## The comparison

```bash
npm run gold:compare -- --city rome > rome.md     # the city's report, in Markdown
```

`gold:compare` holds the live catalogue to a city's gold (ADR-0270 decision 5). It reads the gold folder,
whose files must hold to the format (it stops on the faults `gold:check` finds in them, not on a city that is
still to be read with the others), and the database in one read-only transaction that it rolls back. It
never blocks a merge: it reads a database every run changes (decision 3). On the dev stack, a run takes a
measurement slot from the stack's keeper. The code is `backend/src/services/goldStandard/compare/`, in four
steps:

1. **The catalogue in the gold's form** (`catalogue.ts`). It reads every place a traveller may be shown
   (`placeOrPartOfferedSql`) that stands in a box around the city's gold points or holds one of its
   identifiers, or one of a subject in `world/` or another city that the city's statements name, such as
   the Louvre as a statue's venue from 1798 to 1815. It also reads the places a kind admitted that wait for a curator, and marks them so. With
   them come the works a gold item names or such a place holds. Each field the table marks `live` is
   brought into statements: a period's ends become dates of the gold's EDTF subset, a relation's value names
   the catalogue subject, a picture's URL becomes its Commons file, and an outline or a line is the one a
   reader is shown (`shown_view`). An outline the gold keeps as another source's shape shares no OpenStreetMap object
   with the catalogue's, so the two are held together on the ground (`commonGround.ts`): they agree from half of the
   ground of both together (`ONE_GROUND`), and go to review below it or where the gold keeps no shape. A
   line of another dataset always goes to review: two lines have no ground to share.
2. **Alignment** (`align.ts`). A gold subject is found by an identifier its place holds or claims (a
   Wikidata item, a World Heritage reference, an OpenStreetMap object), then by a name or alias beside its
   point, within 250 m, in a kind both hold. A café named for the church beside it is not the church. A group
   with no ground of its own, as Moscow's Seven Sisters, claims no item, so it is known by the item of its own record
   in a kind (`namesPlaceSql`). A
   subject not found is held in another shape when the catalogue holds it as the other sort, only its whole
   (the Vatican Pinacoteca as the Vatican Museums) or only its parts (the Colosseum Archaeological Park as
   its monuments), or when its item leads to a catalogue place another gold subject was found as already.
   The rest are missing, each with the catalogue's places that stand within 250 m of it.
3. **Fields** (`fields.ts`, `report.ts`). Each declared field the live model holds is compared on the
   subjects found, by its class. Two statements are one when their values, roles and periods agree, each end
   of a period at the coarser of the two precisions: `1349` and `1349-05` agree. A field agrees, differs, goes
   to review (an acceptable value the gold does not name), or is only in the catalogue or only in the gold.
   - Where the live model holds less than the gold, the comparison says so rather than counting it: one name
     where the gold holds one a language, a whole with no role, a work's makers with no role, a venue with no
     loan.
   - The catalogue's one name agrees when it is one of the gold's names or aliases, folded, St read as Saint:
     the Bocca della Verità is the Mouth of Truth.
   - A work's venue agrees when the catalogue names a whole the gold's venue stands in: the School of Athens
     held at the Vatican Museums, where the gold names their Raphael Rooms. A venue's start that one side
     does not know is not compared, since the live model holds a start only where a source dates it.
   - `within` is compared as the containment a visit reaches, on both sides: every place the subject
     reaches through `within` and `part_of`, save its direct whole. A route is reached through none of its
     stops: a temple in Ubud does not stand in the drive that stops at Ubud.
   - A maker held by attribution agrees with one the catalogue marks so too, on a place
     (`experience_makers.attributed`) and on a work (`treasures.attributed_artists`). The same person marked on one side
     alone is one difference, told as "states a guess as a fact" where the catalogue is the sure one and as "states a
     fact as a guess" where the gold is. A person stated for certain in one statement and by attribution in another is
     certain (ADR-0320 decision 1), so the attributed one is not compared.
   - A withdrawn statement is not compared, and an end written `..` is as open as one not written.
   - A subject's live kinds are compared too, and each kind both hold, field by field.
4. **The report.** It gives found, held in another shape and missing, per group: places in a live kind,
   places in no live kind, and works. Then come the fields, with each difference. Last come the
   fields the city has not annotated and the declared fields the live model does not hold yet.

Every difference is adjudicated: a gold that was wrong is corrected with a source (decision 3).

## The review over all cities

```bash
npm run gold:review                   # the causes over all the complete cities, and what moved, in Markdown
npm run gold:review -- --cause X      # the differences one cause takes, for its issue
npm run gold:review -- --write        # keep the reading in findings.generated.json
```

A difference in one city's report is one record. The same one in many cities has a cause, and a cause can be given
to an issue and a priority. `gold:review` compares every complete city as `gold:compare` does, all in one read-only
transaction, and sorts the differences by the causes written in `gold/findings.yaml`:

```yaml
- cause: missing-art-museums
  finding: Art museums that hold no famous work are missing
  verdict: asked                 # or kinds, or accepted with a reason
  issues: [628]
  match:
    - {field: found, outcome: [missing], live: true, kinds: [art-museums]}
```

- **A difference goes to the first cause that takes it**, so a narrow cause stands above a wide one. A selector
  names a field and its outcomes, and may name kinds, the sort, whether the product has one of the subject's
  kinds (`live`), words on either side, or single subjects. `found` stands for a subject the catalogue lacks or
  holds in another shape. The differences are an agreement's opposite in § The comparison, step 3.
- **A verdict** says what became of the cause. `asked`: the issues named own it. `kinds`: no kind of its
  places is live. The coverage report ranks the proposed ones and counts the declined (`docs/tech/catalogue-coverage.md`).
  `accepted`: nothing is done, with the reason.
- **A group is owed a cause** when no cause takes five or more differences in one field with one outcome, and they
  come from two cities or more (`GROUP_FACTS`, `GROUP_CITIES` in `review.ts`). A smaller group is single records.
  `--write` refuses while a group is owed one.
- **The reading is committed**, so the next one says what moved: a cause that grew, one that closed, a city that is
  new. A reading that counts the same keeps its day.

`gold:check` refuses a complete city the last reading does not name, so no city closes without its differences being
read. It cannot see a count grown old, since it reads no database: the counts are those of the day `read` names. The
review is done with `/gold-review`, which also looks up the issues and proposes priorities.

## A sight that stands in several places

```bash
npm run gold:whole -- --whole moscow/seven-sisters > sisters.md   # one sight, place by place, in Markdown
```

Some sights are several places at once: Moscow's seven Stalinist towers, or a bronze cast for Calais, London and
Pasadena. `gold:compare` reads a box around one city, so it cannot say which of a bronze's casts the site lacks.
`gold:whole` (`compare/whole.ts`) takes one whole of the gold and answers that of it. The whole's places are the
subjects that are `part_of` it and the works that are `copy_of` it, in whatever folder they stand; a work stands where
its museum does. The site's are the parts a visitor is offered, and a museum's own work that is one of the casts
(ADR-0355). Two places are one by an item only these two carry, then by standing within 250 m of each other. It tells:

- the places shown where they stand, those shown more than 250 m off, and those whose spot is not checked because one side
  has no point;
- the places the site lacks, and apart from them those no longer there to see, shown or not;
- the places the site shows and no gold file is, each with the nearest place it lacks;
- for each place shown, what its card says to a signed-out visitor: its name, and the sight it belongs to; and how the map
  names its dot (`dotWords.ts`). The cards are read as `gold:view` reads them, and `GOLD_VIEW_API` names the backend.

A sight that still waits for a curator is told to be one, with the places it would show once passed.

## The traveller's view

```bash
npm run gold:view -- --city rome > rome-view.md   # what the list and the card show, in Markdown
```

`gold:view` asks the third question of decision 5: does a traveller see on the region list and the place
card what a good guide would show? `gold:compare` reads the catalogue's tables. This command reads the
screens' own public reads, as a signed-out traveller's screen makes them, so a statement the tables hold
but a screen loses is found here. It aligns the gold with the catalogue as `gold:compare` does
(`readCity`), then reads each found place's card (`GET /api/experiences/:id`), the list and the tail of each
region the card names as its own (`/by-region/:regionId`, `/by-region/:regionId/tail`), and the works on
each venue's card (`/:id/treasures`). `GOLD_VIEW_API` names the backend, the dev stack's by default. The
reads are paced under the public read limit, so Rome takes about three minutes. It never blocks a merge,
and on the dev stack it runs in a slot the keeper gives, as `gold:compare` does.

Every expectation is read from a statement the gold already holds (`backend/src/services/goldStandard/view/view.ts`,
and `cardFacts.ts` beside it for the facts the card composes itself):

| check | read from | agrees when |
| --- | --- | --- |
| on its region's list | `stood` | a place that stands is on its region's list or in its tail, and one whose every period of standing has ended is under "no longer there" |
| name on the card | `name`, `alias` | the card's name is one of them, folded |
| picture on the card | `picture` | the card shows the gold's file |
| the picture's credit | the rule of § Experience Images | a card that shows a picture carries its credit |
| its whole on the card | `part_of` | the card names the whole as the place's whole or as a place it lies within |
| a work on its venue's card | `held_at` | a work's venue today, or a whole the venue stands in, lists it on its card |
| the Iconic badge | `iconic` | the work's row on that card is marked iconic exactly when the gold says so |
| whom it commemorates | `commemorates` | the card names somebody, and nobody the gold does not, each in the same role |
| what it depicts | `depicts` | the same, on the card's line *Depicts* |
| the start on its dates line | `stood` | the first start of the building's own, "Built" or "Opened", is the start of the first period it stood |
| its arrival in the building | `use` | "In this building since" gives the start of a use of today, or of the building where it was put up for the museum |
| its founding on the dates line | `founded` | "Founded", or "Opened", gives that date |
| the danger badge | `danger` | the place's row is badged while a stay on the danger list is open, since that year, and not otherwise |
| its World Heritage listing | `listed` | the card gives the year it was listed, or its row says it is no longer listed once the gold's listing has ended |
| its type in a kind | `type` | in each kind the gold files it under and the card shows it in, the type is the gold's |

A check is counted as agree, differ or missing, and has the class of the field it reads; the credit is
strict. A check with no case in the city says so in place of its counts.

The facts the card composes itself, from *whom it commemorates* on, are not scored where the city has not declared the
field, and the report says so. They are judged by the card's own rules, through the modules it reads them from:
- **Which start the dates line gives** is `besideFounding`'s to say, and its word `startWord`'s (`@tyr/shared/lifetime`).
  Each start is held to the statement it stands for. A standing that starts on the founding is one sentence, "Founded in
  1830", so it is held to `founded`, or to `stood` where the gold states no founding. Dates agree at the coarser of their
  two precisions. The report prints a start to its year or span with the exact date beside it where that says more, and does not check how the
  card writes a day. Later starts ("Rebuilt"), and a start in one kind ("Opened as an art museum"), are not read.
- **Two cases are counted neither as right nor as wrong**, and listed apart under their check. One is a start the gold gives
  no date for, `stood: true` among them: *no statement*. The other is a place whose first stated `construction` begins
  only after it already `stood`: St. Nicholas in Hamburg stands on a church's site of 1195 in a building of 1846–1874,
  and which of the two its card should give is #3209's to decide.
- **The danger badge and the end of a listing** are read from the place's rows on its region's list, where the place page
  takes them from. Shakhrisyabz, in danger since 2016, expects a badge; Wieliczka and Bochnia, in danger from 1989 to
  1998, none. A listing is World Heritage's alone: no card says what is on UNESCO's lists of living heritage.
- **A subject line, a founding or a start the gold says nothing of** is no difference here. A badge, an inscription or a
  type it says nothing of is one, since those fields are strict.

Whether a place belongs on the first screen or in the tail is not judged here. The coverage report
asks it of each survey entry, as offered or shadowed, by the map's crowding rule (`catalogue-coverage.md`
§ What a survey demands), and a gold subject names its survey entry in `expectation`. The report counts
where the places stand, beside the check.

## Catalogue quality

```bash
npm run gold:quality -- --city rome draw --sha <sha>   # draw the review sheet, from the dev stack's screens
npm run gold:quality -- --city rome score              # score the city's latest filled sheet, in Markdown
```

`gold:quality` asks the fourth question of decision 5: how good is what a traveller is shown in a city,
place by place, the places no gold subject names included? Every place on a region's first screen is
reviewed, and a stratified random sample of the rest, with a confidence interval. The code is
`backend/src/services/goldStandard/quality/`, each part pure: the draw (`draw.ts`), the sheet's format
(`sheet.ts`) and the score (`score.ts`). It never blocks a merge: a draw reads the dev stack's screens,
which every run changes, so it runs in a measurement slot the keeper gives, as `gold:view` does, and the
reading goes into the report before a release (decision 3).

### The draw

`draw` aligns the gold with the catalogue (`readCity`) and reads the screens as `gold:view` does, through
the same paced public reads (`backend/src/services/goldStandard/publicReads.ts`): each found gold place's
card, then the list and the tail of each region those cards name as their own. The population is the
places of those lists that stand in the city's survey circle (`regions.jsonl`, ADR-0081):
- a place is taken once, in the first part of a list that shows it: the first screen, then the tail, then
  "no longer there"; one any list shows under "no longer there" is marked so;
- a whole has no point of its own, and stands where the frame of its places is anchored;
- a row with neither a point nor a frame is kept, since nothing places it outside the circle, and each
  stratum counts such places apart.

The places fall into strata:
- `head`, every place on a first screen: a census, all of it on the sheet;
- `tail:<kind>` and `noLonger:<kind>`, the rest, by the part of the list and the row's kind.

A stratum of N places is sampled so that its 95% interval is no wider than ±15 points at the widest
share: n0 = z²·p(1−p)/e², with z 1.96, p 0.5 and e 0.15; n = n0 / (1 + (n0 − 1)/N), rounded up. A stratum
no larger than its sample is drawn whole. The sample is seeded: each stratum's ids are sorted, and a
partial Fisher–Yates shuffle draws n of them with Mulberry32, seeded from the draw's seed and the
stratum's name. The same lists and seed give the same sheet. `--seed` sets the seed; by default it is read
from `--sha`, which takes the commit's whole 40 digits, so two draws at one commit are one draw.

### The sheet

`draw` writes `db/catalogue-coverage/quality/<city>/<date>.yaml`, and never over a sheet already there;
the coverage reader and the load never read the folder. A filled sheet is committed as the reading it
is, and the backend unit lane parses every committed sheet (`quality/sheets.test.ts`), so one edited by
hand that `score` would refuse fails there; the gate map files the folder with the gold.
The backend serves no commit of its own, so `--sha` names the commit of main it was serving, and the
sheet records it with the backend, the time of the read, the seed, the circle, the regions read and each
stratum's population, sample and places with no point. Each place carries what the traveller meets: its
name, region, kind, point, picture (the Commons file), what its card names as its whole, and whether it is
shown under "no longer there"; and the gold subject it was found as, if any. Each place is judged on what a
traveller meets, as `right`, `wrong` or `cant_tell`, with the source of the verdict and a note:

| check | right when | a gold place's verdict from |
| --- | --- | --- |
| `one_place` | it is one real place to visit: not a duplicate, a part listed twice or a class | `gold:compare`: found as one subject is right; one that holds two gold subjects (`Alignment.shared`) is wrong |
| `name` | its name is the place's | `gold:view`, the name on the card |
| `pin` | its pin stands at the place | `gold:compare`, `location`; a point only one side holds is left to the reviewer, since the catalogue holds no point for a place it draws by its outline |
| `picture` | its picture shows it | `gold:view`, the picture on the card |
| `kind` | its kinds are the place's | `gold:compare`, the live kinds |
| `whole` | its whole is the place's | `gold:view`, its whole on the card |
| `no_longer_there` | it is shown under "no longer there" exactly when it no longer stands | `gold:view`, on its region's list |

A report's agreement is `right`; a difference, a missing value and a value only one side holds are
`wrong`, save a pin's, as the table says; a review is `cant_tell`. A check with several cases for one
subject, a place with two wholes, takes the worst. Where a report says nothing of a check, a gold place with no picture statement, or of a place,
one the city's gold does not hold, the verdict is left null for the reviewer, a person or an agent working
from sources, who names the source of each verdict. The sheet's format refuses a verdict it does not know,
and a place added, dropped or moved between strata.

### The score

`score` reads a filled sheet, the city's latest unless `--sheet` names one, and prints per check:
- the head's right, wrong, can't tell and not judged, and its error share: a census, so no interval;
- the rest's error rate: each stratum's share with its Wilson 95% interval, combined by the strata's
  weights W = N_h / N, as Σ W·p, from Σ W·L to Σ W·U.

An error share is the wrong of the places judged right or wrong: a can't tell and a null are counted
beside it, never in it. The combined interval is wider than an interval of the combined estimate would
be, and leaves out the finite population correction, so it errs on the side of saying less. A stratum
with no place judged right or wrong counts as the whole range, and the rest has no estimate until every
stratum is judged.

A filled sheet is committed in its folder as measurement data, and the reading is posted on the epic.

## Annotation guidelines

The gold is written from the world and from independent sources. The catalogue is never opened while it is
written: a gold copied from the catalogue would agree with it and catch nothing.

A city's gold is written with `/gold-annotate <city>` (`.claude/skills/gold-annotate/SKILL.md`): the order
of its blocks and field passes, the checks before its pull request, and the rules below, which the skill
points to rather than repeats.

An item's id is taken from the survey line or from a lookup, never from memory. What Wikidata states of an
item, with each statement's qualifiers and references, is read with
`./scripts/catalogue-coverage.sh lookup statements <Qid>...`: a statement with no reference, or one only
imported from a Wikipedia, is a lead to check against an independent source, never a source itself.

- **The item is chosen by what the place is.** Take the item the sources mean by the place: the museum
  rather than its building, the work rather than one of its casts, the stelae field rather than the
  village. This is the rule of the calibration lists (`docs/tech/catalogue-coverage.md`). Another item
  for the same thing goes into `ids` as a second value.
- **A relation needs a source beyond Wikidata.**
  - This covers `part_of`, `within`, `held_at`, `replica_of`, `copy_of`, `replaced_by` and `found_at`.
    The extractors read Wikidata's part-of and location statements, so a gold taken from them repeats
    their errors.
  - Name the museum's or the site's own page, UNESCO's list of components, a guide, or `judgement` with
    the reason.
  - Wikidata may stand beside these, to identify.
- **A museum inside a museum is a part with the role `feature`:** the Vatican Pinacoteca in the Vatican
  Museums. The test is the door. The Vatican Museums have one entrance and one ticket, and the Pinacoteca,
  the Raphael Rooms and the Sistine Chapel are reached only through them, on one visit. So the Pinacoteca is
  a feature of the Vatican Museums, with its own file and kinds. How much of a place a traveller saw is a
  count beside its tick, never a tick of its own. A museum that has its own door and ticket is a place of its
  own, even when it shares an island or an inscription with others. It is `part_of` that ensemble with the
  role `component`: the Neues Museum on Museum Island.
  An inscribed property's monuments behind one gate and one ticket are features all the same: the mosque, the
  minar and the tomb of Iltutmish in Delhi's Qutb complex.

  A museum beside or under a sight, with its own door and ticket, is no component of the sight: a tick on the
  site museum of Cusco's Coricancha is no tick on the temple. It is `within` the quarter or the city, and the
  note says whose finds it shows.

  What a traveller should see of a feature (the maintainer, 2026-12-19) is the same whatever its fame:
  - search finds it, and it has a card of its own;
  - the lists and the map show it inside its whole ("Sistine Chapel, in the Vatican Museums"), never as a
    line beside the Colosseum.

  The Sistine Chapel and the Pinacoteca are shown alike. So are St Peter's dome and the Vatican Necropolis,
  the Colosseum's underground, Topkapı's Harem, the Kremlin's Armoury and cathedrals, and the Alhambra's
  Nasrid Palaces, even where a feature has a ticket of its own. A city's view checks hold this.

  Two rounds or shows of one house with two tickets are two files, though a guide names them together: the Crown Treasury
  and the Armoury of Wawel Castle.
- **A part of one whole can be a feature of another place**, and it carries both `part_of`s. Cologne's
  Praetorium is a `component` of the Lower German Limes and a `feature` of the Archaeological Zone of
  Cologne, whose underground route is the only way to it. The Zone gets a file of its own whatever the
  catalogue holds of it. The Mithraeum under San Clemente in Rome is a `feature` of the basilica in the same
  way. The model's snapshot offers a `within` of role `only_inside`, but #3181 retired it, so the gold's
  registry leaves it out and a `within` takes no role: a `feature` says the same. A plain `within` stays
  for a place that stands inside a building which is no sight to show it in, such as the London Mithraeum
  under the Bloomberg building.
- **A group of places is a whole with no ground of its own, shown by its parts**, which a traveller visits
  one by one: the Catacombs of Rome along the old roads, Moscow's Seven Sisters. Its shape is `none`, and
  its parts are `member`s. A whole with ground, an entrance or an inscribed area of its own is no group,
  however many parts it has. This covers the Vatican Museums' building and Museum Island.
- **A sculpture cast several times for several places is a whole too** (ADR-0145, ADR-0355): The Burghers of Calais.
  The work has a file of the shape `none`, in `world/` where its casts stand in several cities, which says how many casts
  there are. Each monumental cast has a file, in its city's folder where the gold has that city:
  - a cast in a square, a park, a campus or a cemetery is a place, `part_of` the work with the role `copy`;
  - a cast inside a museum, or in the garden behind its door, is a `work`, `held_at` the museum and `copy_of` the work.
    `copy_of` may name a place for this. A museum with no file gets a short one in `world/`.
  - a study, a single figure of a group, a reduction and a later imitation have no file; the work's notes name the
    important ones.
- **A work is a work while it is a thing a venue holds and could lend or move.** A painting, a statue in a
  hall, the Pergamon Altar: each is a `work`, `held_at` its venue. A thing that is the room itself is a
  place: the Sistine Chapel, a `feature` of the Vatican Museums. Its ceiling, painted on the vault, is a
  work `held_at` the chapel, because a traveller goes to see it as one work of Michelangelo's. So with any chapel
  that is a room of its own, walked into or looked into through a grille, whatever it is carved of: the Chapel
  of St Kinga in Wieliczka's salt mine, Sigismund's Chapel in the cathedral on Wawel.
- **A work is `iconic` when travellers go to its venue to see it**: it is among the few works a guide to the
  venue names first, and a visit that missed it would be missing the point. Examples are Michelangelo's
  Pietà in St Peter's, the Capitoline Wolf, and Caravaggio's St Matthew paintings in San Luigi dei
  Francesi. A work of the venue's second rank is not iconic, however fine: Bernini's tomb of Alexander VII
  in the same basilica, Caravaggio's Fortune Teller in the Capitoline picture gallery. Being in the gold is
  no reason by itself, and the count of Wikipedia languages is the catalogue's measure, never the gold's.
- **A work deposited with a museum is `held_at` the museum.** Japan's temples deposit their treasures
  (寄託) with the national museums and keep owning them: Kennin-ji's Wind God and Thunder God screens are
  held at the Kyoto National Museum. The owner is a gap of the class `owner`. A deposited work the museum
  shows only in its special exhibitions is not iconic.
- **A copy the survey names is the copy's file**, with `copy_of` the original, which has a file of its own:
  Ryōan-ji's tsukubai on the visitors' route is a replica of the basin in the closed tea garden. Where the
  survey names the original, a copy shown in its place gets no file, and the original's notes say where it
  stands: Kennin-ji's reproduction of the Wind God and Thunder God screens.
- **A place's shape is the one the model gives it** (ADR-0218 decision 1, ADR-0232, ADR-0239, ADR-0255):
  - **A building a traveller goes to is a `point`**: a church, a museum, a palace, a tomb, a theatre, a
    catacomb, the Pantheon. Its outline, where the gold names one, is a drawing on its pin.
  - **A building whose own outline covers 1 ha or more is an `area`** (ADR-0239 decision 1): the Colosseum
    (1.93 ha), St Peter's Basilica, the Vatican Museums, the Stadio Olimpico, the Louvre. The outline is the
    OpenStreetMap object the gold names, measured whole; a building OpenStreetMap maps only as a node, as the
    Galleria Borghese, is a point. Where OpenStreetMap's object of the place is its walled ground, the ground
    is what is measured: the Kyoto National Museum (5.2 ha) and Sanjūsangen-dō (2.5 ha) are areas.
  - **An `area` is also ground a traveller moves about in the open**: a square, a park, a hill, a district, a
    town, or an archaeological site of many structures such as the Roman Forum, Ostia Antica or the Baths of
    Caracalla.
  - **A `line` is a long structure a traveller goes along**: a road, a city wall such as the Aurelian Walls,
    a bridge that spans 1 km or more (ADR-0232). Ponte Sant'Angelo and the 800 m Passetto di Borgo are points
    with their lines as drawings, as Charles Bridge is.
  - **`none` is a place met only at its parts**: a group of places, and a World Heritage site of listed
    components such as the Etruscan Necropolises of Cerveteri and Tarquinia (ADR-0255 decision 1). It holds no
    `location`, and no `outline` either: each part holds its own (ADR-0242).
- **A point stands on the place, so it is set beside a second page's.** Wikidata's point of Jiankou lay 5 km from that
  stretch of the Great Wall. Maps made in China are shifted by law, some 550 m in Beijing, and points in the Chinese
  Wikipedia often come from one: the one it gives for the North Cathedral lies 500 m east of the church. The note says
  which point was off. A part of a ground takes its own point from the map, not the ground's.
- **An outline comes from OpenStreetMap where it draws the place, and from another open source where it does not**
  (#3430). The gold is not tied to what the catalogue reads.
  - A big park or range can reach beyond a city's extract of the map and be missing from it, as Bolivia's Amboró was. It is
    looked up by its item in the copy of the map in the development database (`workbench.osm_objects`) first.
  - What counts: open data of a city, region or state, a statistics office's bounds of a town or a quarter, a register
    of protected areas or heritage zones, a site's own published layer.
  - What does not: a shape drawn by hand or traced from a picture, a box or a circle round a point, a dataset made from
    OpenStreetMap, and one whose terms forbid passing it on, as Protected Planet's do. A dataset whose pages state no
    licence is named with `licence: not stated`, and one open to non-commercial use only with
    `licence: non-commercial`; the shape of neither is kept. The open licences are a closed list
    (`OPEN_LICENCES` in `fileSchema.ts`): one it lacks is added once its terms are read, and never spelled freely.
  - The feature is the place a traveller means. A district ten times the size of the quarter that gave it its name is
    another ground. A mountain with no published bounds keeps its `location` alone.
  - An outline is set beside the area a page gives before it is taken. A commune on a coast is often drawn with the sea
    before it, and a reserve can share the name of the forest round it: Dakar's Ngor is 13 km² on the map and 4.5 on land,
    and the Réserve de Bandia 11,000 hectares there and 3,500 behind its fence. Such a drawing is not the place's.
  - A place no source draws has no outline, and the city's notes say so.
- **Where a survey line is wider than one place, the file is the place its sights send a traveller to**, and its
  notes say what else the name covers. Where the line's Wikidata item is another thing's, the file takes its own:
  Bali's Jatiluwih is the rice terraces, not the village beside them. Of a district and a village of one name, the
  file is the one the line's item is: Sidemen the district. A thing of its own the line joins to it gets a file
  too, as the bridge on a drive does.
  - A quarter whose only item is its main road's is the quarter where the guides mean the quarter: Bangkok's Silom keeps
    the item of Silom Road, is an `area`, and its notes say that the item is the road.
- **A region path names each level once, a town of its province's name included**: `Thailand > Nonthaburi > Nonthaburi` is
  the town, `Thailand > Nonthaburi` the province. A thing of several provinces names each of them.
- **A whole the survey does not name is still written** when the ground makes it one, with `expectation:
  null`. Its parts name it. A World Heritage property wider than the place the survey names is such a
  whole: the inscription and its hectares are the Historic Sanctuary's, and Machu Picchu is part of it. A
  place on another of the property's grounds, one that has no file, is `part_of` the property itself:
  Coptic Cairo and the Nilometer, beside the old city of Historic Cairo. The Colosseum, the Roman Forum
  and the Palatine are `part_of` the Colosseum Archaeological Park with the role `component`, and the park
  has no survey line. The whole's own kinds are the ones a traveller would file it under. A property smaller
  than the place the survey names has a file too, `within` that place: the listed central campus within
  Mexico City's Ciudad Universitaria.
- **A place that stands inside an area of the gold carries `within` it**: the Arch of Constantine within
  Rome's historic centre, St Peter's within Vatican City. This is the containment a tick reads, so a tick on
  the Arch of Constantine also visits the historic centre. The model derives most of these from geometry
  (`lies_within`) and stores a stated `within` only where geometry cannot decide. The gold states each one,
  and the comparison reads the catalogue's `lies_within`, which holds both kinds. A part does not repeat
  its whole's `within`. The comparison expects a place to stand within every place it reaches through
  `within` and `part_of` together, save its own direct whole, which `part_of` already states and
  `refresh_lies_within()` leaves out. So the Colosseum stands within the historic centre through the park,
  the Arch of Titus within the park through the Roman Forum, and the Arch of Constantine within the World
  Heritage property 91 through the historic centre, its first component.
  A street that runs through several quarters is `within` each that a page names. A river, a bridge or a walk
  that only crosses or touches an area is not `within` it: the walk from the Spit to Manly is not in the harbour.
  A range of hills is no set of parts: the parks and temples in Beijing's Western Hills are `within` them.
- **An area is drawn as travellers know it**, where its official bounds leave out what stands inside it.
  Nara Park's official 502 ha leave out every temple and shrine precinct in it. The park is written as
  the 660 ha that travellers and the prefecture call Nara Park, with the official figures in its notes, so
  Tōdai-ji, Kōfuku-ji and Kasuga Taisha stand within it.
- **An imprecise date is written at its precision, never filled in.** "About 1345 BC" is `-1345~`, "the
  1960s" `196X`, and "in the 19th century" `18XX`. A day is written only when a source gives it.
  A start no page gives is left out, never filled with the century it must lie in: a use known only to have
  ended in 1891 is `until: "1891"` with no `from`. An end that no page dates is `''`.
- **A day of a lunisolar calendar is written as its year.** Japan counted months by the moon until 1873, so
  "the 13th day of the 2nd month of Kanbun 7" is `1667`, and the note keeps the Japanese date. A Gregorian
  day is written only where the page gives its own conversion.
- **A day of the Julian calendar is written as the page prints it, and is never converted by hand.** Where a page
  gives both days, the Gregorian one is written from 15 October 1582 on and the Julian one before it, and the note
  gives the other: Moscow's monument to Minin and Pozharsky is `1818-03-04`, 20 February by the Julian calendar, and St
  Basil's Cathedral is `1561-06-29`. A page that prints one day and names no calendar is followed as it is, and
  the notes of `city.yaml` say that such days can be of either calendar.
- **A year of another calendar is told in the note, not converted.** Ethiopia counts seven or eight years behind, so the
  Amharic article on Debre Libanos has the church's foundation stone laid in 1952 and the English one has it begun about
  1961. The date is the page's that gives a Gregorian one, and where none does it is left out.
  - Two pages a few years apart can be one year in two calendars, copied without its name: the note gives both.
  - A feast fixed in such a calendar can move by a day before a leap year. Its `season` is wide enough for both days, and
    `season_rule` says when it moves: Enkutatash is on 11 September, and on the 12th in 2027.
  - The Buddhist era of a Thai page is the one that is worked out, since its distance is fixed: 543 years, so 2569 is 2026.
    Before 1941 the Thai year began in April or at an older New Year in the spring. A year with no month may then be either
    of two, so it is written with `~`, and a day of January to March falls in the later one: Wat Ratchabophit in Bangkok
    was founded on 22 January 2412, which is `1870-01-22`, and pages that subtract alone print 1869.
- **A place built in phases states each phase as a construction period of its own.** The Quirinal Palace
  has eight, from Mascherino's wing of 1583–1585 to Fuga's end of the Manica Lunga in 1730–1732. A phase
  whose end no source gives ends `''`. A restoration that rebuilt nothing is no phase, and neither is a
  demolition. Neither is a repair: the footings put under Moscow's Bolshoi in 1894–1898 are told in its notes, and
  their engineers are no makers. What was built anew is a phase, as at the Bolshoi in 2005–2011, when three
  walls alone were kept. A year worked out from "three years later" is not written. Building that went on for centuries is never a reason to leave `construction` out: it is
  strict, so an empty one would count a right catalogue value as an error.
- **A temple's or a shrine's precinct takes the phases of its present main buildings**, one entry per dated
  rebuilding, as the page's list of the precinct's buildings dates them. Tō-ji's Kondō of 1603 and its pagoda
  of 1644 are two.
  - The main buildings are the main hall, the principal gates, the pagodas and the bell tower, and every other
    building or structure of the list that is a designated or registered cultural property: Daitoku-ji's bath
    house of 1622, Nanzen-ji's aqueduct of 1888. Buildings of one year share one entry, whose note names each.
  - Left out are an undesignated minor hall, a small subsidiary shrine that is no National Treasure or
    Important Cultural Property, a building of a sub-temple, and a building with a file of its own. A building
    dated only by a long period, such as the Kamakura, is named in the notes.
  - A ritual rebuilding cycle is no phase, and a move within the precinct does not redate a building.
  - Where a page prints an era year beside a Western year that does not match it, the era year is followed and
    the note says so: Jōjakkō-ji's bell tower, of Kan'ei 18, is `1641`, though the page prints 1642. The Hijri
    year of a Cairo mosque is followed in the same way.
  - A hall moved in from a palace, a castle or another temple ends its phase in the year it was set up here
    (Tō-ji's Nandaimon, built in 1601 for Sanjūsangen-dō and moved in 1895, is `until: "1895"`), and its own
    making is a gap of the class `reused-part`.
- **A place states the period it stood (`stood`).** A traveller's dated tick must fall inside it, and a
  place whose period has ended is listed under "no longer there" (ADR-0217).
  - It is the period of the place's ground, not of what the ground is used for. A building, a bridge, a
    wall, a fountain or a monument starts when its first construction ended, or when it opened if that came
    first: the Colosseum in 80, the Vittoriano at its inauguration in 1911, 24 years before it was
    finished. A square or a street starts when it was laid out, a garden when it was planted, a park made
    for the public or a zoo when it opened. A museum, a café, a restaurant or a shop in an older building
    stands as its building does. When it opened there is its `use`, as the Etruscan museum's use of Villa
    Giulia since 1889.
  - A building rebuilt on its own site, under its name and for its purpose, is the same place (ADR-0217), and
    starts with the first one a page dates: San Clemente with its 4th-century basilica, Berlin's Hotel Adlon
    with the house of 1907. What stood there under another name or for another purpose is another building.
    A square given its present form later starts with the square, not with the redesign. Only a destruction
    that a page dates, followed by a rebuilding, splits the period: St Paul Outside the Walls burnt on
    15 July 1823 and was reconsecrated in 1854.
    A house only damaged keeps one period, as Lisbon's castle and cathedral do after the earthquake of 1 November
    1755. Where one page has it fallen and another damaged, the owner's word is followed and the note names the other.
    A market whose hall was pulled down while the trade goes on in the streets round it still stands. The hall is told
    in the note and as a `part-state` gap: Dakar's Sandaga, whose hall went in August 2020.
  - A first church that served on the same ground until the present one is that church's beginning, however poor it
    was, where a page dates it: Quito's cathedral stands from the adobe church of 1534.
  - A thing brought from elsewhere starts when it was set up here: the Lateran obelisk in 1588.
  - It starts at the present site. A temple founded elsewhere and moved, or lapsed and founded again on
    the same ground, starts here; its own beginning is its `founded`, and its earlier house is prose.
  - The date comes from a page, at its precision. Where no page dates the completion, the end of the
    earliest construction period the file states is used. If that period has no known end, the start is
    written at the precision the period's start allows. Where no page dates the start at all,
    `stood: true` says that the place stands, and that is no gap: `first-date` is for a subject that
    states no `stood`, as a dish or a festival. It is filed where a page dates that subject's own beginning:
    the founding of the brewery says nothing of when Tanzania's lager was first brewed.
  - It ends with a reason from the model's list (`destroyed`, `demolished`, `removed`, `collapsed`,
    `closed`), dated where a page dates it. A place that stands today has an open end.
    A train or a ferry ends as `closed` when its company was wound up or its route given up, and no page shows it
    running since: the train from Quito to Cotopaxi, on 17 March 2020. One that its owner only suspended keeps an
    open end and states a `closure`, as Havana's Hershey train does.
    `gold:check` refuses a dated end with no reason: a building begun at some time between two years has a `from` alone.
  - A ruin still stands, and its `ruined` says how.
  - It is not written for what does not stand: a dish, a drink, a custom, an event, an activity, a tour
    or an itinerary, a hill, a lake, an island or a natural park, a town or a neighbourhood. Nor is it
    written for a place met only at its parts (`none`), whose parts state their own. A work states no
    `stood` either: its days are its `held_at` periods.
    An activity, an event, a dish or a drink of the shape `none` states no `visible` either, since nothing of it stands to
    be seen: a dive, a tasting, a flight.
- **An institution, a quarter or a town states when it was founded (`founded`)**, where a page dates that
  apart from the start of what stands today: a museum older than its house, a temple moved from elsewhere,
  Cairo's Heliopolis, laid out in 1905.
  - A quarter is founded when it is laid out, or first subdivided under its name: Sydney's Paddington in October
    1839.
  - A nature reserve is founded in the year the ground was protected, and states no `stood`: Delhi's Ridge in 1914.
    A park laid out for the public states its `stood` from its opening, as the Auckland Domain does from 1844. A zoo and a
    botanic garden state both.
  - It is one date with no end. A first mention, a first settlement, a land grant and a change of rank are no
    founding, and go to the notes.
  - A founding told by tradition carries `?`, and its note says so. A legend with no year is prose.
  - A house is not founded: its beginning is its `construction` and its `stood`. A shop that moved states the
    year the business began as `founded`, and the years at this address as its `use`.
  - A decree that allows a building dates neither its `construction` nor its `stood`, and the first year a house is heard of
    is no beginning: Santa Cruz's Mercado Los Pozos, allowed in 1979, and the house of El Aljibe, known in 1880. Both are
    `stood: true`, and the notes tell the year.
  - The catalogue holds a founding of an institution alone, which its curator dates on an art museum's card.
    So the field is `acceptable`, and a quarter's founding is held to nothing yet.
- **A work states when it was made (`made`)**, as its museum or another page dates it: `from` alone for one date, `from`
  and `until` for a range. The *Pietà* of 1498-1499 is `{from: "1498", until: "1499"}`. The range says neither how long
  the making took nor how sure the date is (ADR-0306). Two dates a page leaves open, 1439 or 1491, are no range: the one it
  prefers is stated, or else the first, and the `note` names the other. A work made again later states its first making,
  and the rest is prose.
  - A fossil, a person's remains and a relic of a body were not made: they state no `made`, and the notes say so.
  - The date of a work told in the file of the place that holds it, with no file of its own, is prose of the class `work-date`.
- **A place that stands only as remains states its ruin.** A ruin is a period of the place (ADR-0267):
  - `ruined` runs from the date a page gives, or from one not known, and stays open while the remains stand.
    The Colosseum is in ruins since the earthquake of 1349, and Tusculum since the Romans destroyed it on
    17 April 1191.
  - A site of many ruined buildings is in ruins too: the Roman Forum, Ostia Antica, Hadrian's Villa.
  - A site in ruins in one part and lived in in another is one place, and its `ruined` says in the note which part:
    Ollantaytambo, whose terraces and temple are remains and whose Inca streets are the town.
  - Remains built into a later building are still the ruin of what was built: the Theatre of Marcellus
    under the Orsini residence, the Temple of Hadrian in the wall of the Chamber of Commerce. A temple whose
    walls stand and serve a church that is roofed and in use is a building, not a ruin: the Temple of
    Antoninus and Faustina, as the Pantheon. The same holds of older rooms a later building was raised round:
    the Coricancha, whose Inca halls stand inside the convent of Santo Domingo, starts with the temple.
  - A building restored whole, a hill, a road still in use, a park, and a cemetery whose tombs stand are
    not in ruins: the Curia Julia, the Palatine, the Appian Way, the catacombs.
- **A place of worship states when it is not in worship, and its type is what it is today.** Being in worship
  is a condition, as a ruin is, and the model holds it the same way: a period of the place that says
  `secular` (#3133, ADR-0274 decision 1).
  - `not_in_worship` holds each span the place was not in worship, dated where a page dates it: San Francesco
    a Ripa, barracks of the Bersaglieri from 1873 to 1943.
  - A span with no end is today's. The Temple of Saturn has been out of worship since late antiquity, at a
    date no page gives, so its span has neither start nor end.
  - A place of worship with no span is in worship today.
    A former church that is a museum or a hall has its open span too: Berlin's Friedrichswerder Church. Where no
    page says since when, the span has no start: Beijing's Zhihua Temple.
  - An undated gap between two worships is not written. The Pantheon was a temple until 609 and a church
    after it, and no page says when the temple's cult stopped, so the gold would invent the gap's bounds.
    The model, too, holds a past span only where a dated class sets it or a curator dates it (ADR-0274
    decisions 3 and 4). So the field is closed on today's
    condition and on the spans a page dates, and the Pantheon and San Lorenzo in Miranda have none.
  - A mosque built to hold a madrasa, or known as a college, takes `historic-colleges` beside its worship, and
    one its pages also call a mausoleum takes `tombs-and-mausoleums`: al-Azhar, the Sultan Hassan. A mosque
    where lessons were merely given takes neither.
  - The type under `places-of-worship` is today's: the Temple of Antoninus and Faustina is a `church`, the
    church of San Lorenzo in Miranda built into it.
- **An area of many structures has no construction of its own.** The Roman Forum, Ostia Antica or an
  archaeological park holds buildings of many periods, and each building carries its own construction in
  its own file. The same holds for a museum spread over several buildings. Where the structures have no
  files of their own, what stands is the area's construction: the Suzaku Gate and the First Great Hall
  rebuilt on the Heijō Palace site are written in its file. The file's note says so, so a
  reader can tell a deliberate absence from a forgotten one. A catacomb is one structure: its digging is
  its construction.
  A quarter, a park or a planned town is no such site: a single building in it that has no file is told in the notes
  and is no phase. Kraków's Nowa Huta has the phases of the town as it was laid out, not its cinema.
- **A phase known only by its bounds is written as those bounds.** "Under Paschal I" says no more than its
  years, so the statement takes them as its `from` and `until`, and its note says what they are: the chapel
  is written `0817`–`0824`. That is what the source gives, and no gap.
  - A place's own start (`stood`) is one date, so it is never the bound's last year. Within a reign of about
    forty years or less it is a year with `~`, and within a wider span it is the decade or the century:
    Choquequirao, raised between 1438 and 1493, starts in the 15th century (`14XX`).
- **Uses, makers and access are stated whole.**
  - A place's earlier uses are written beside its current one: Palazzo Chigi's embassies and ministries
    before the government.
    A use broken off and taken up again is two uses: Lisbon's National Theatre had no house from its fire of 1964 to 1978.
  - Who was made to work at a place, held in it or driven out of it is told in its notes, in plain words with the
    law and the year, where a page tells it: the 66 slaves of Steenberg in 1735, and the 1500 people moved from Luyolo
    at Simon's Town in 1965, two years before the town was declared white. It is checked as every other claim is.
  - An event that people remember in two ways is told from both sides, and a crime by its name: the rising of 1857
    round Delhi's Mutiny Memorial, a tower of the besiegers to which India added a tablet for those they fought. What
    one quarter's file tells of such a day, the files of the other quarters it reached tell too.
  - A place whose keeper is in dispute is told by who holds its doors on the day of writing, by both sides' words with
    their dates, and by whether a visitor is let in: Hovhannavank, kept by a priest his church has defrocked. The newest
    page is looked for on the day the file is closed.
  - Hours are those of the doors a visitor goes through, not of an information desk or an office that shares the page: the
    page of Seoul's Arts Center gives those of its service desk alone.
  - A closing announced for a day still ahead stands in the note of `access`, and is a `closure` from the day it begins:
    N Seoul Tower, to be shut from January to March 2027.
    A closing whose end is only announced goes on: its `closure` has no `until` before a page written after that day tells
    of the reopening, and the note says what was announced. Havana's botanical garden was to open again on 22 December 2026.
    A closing that nobody is seen to have lifted, while a page of this year or the last shows people let in, has ended on an unknown
    day: its `until` is `''` beside an open `access`, and the note names both pages. Outings to Goa Island in Mozambique were stopped in July 2011, and
    a traveller landed there in April 2026.
  - `access` rests on a page of this year or the last that shows people let in. Where only an undated or an older page
    speaks of a house, a tour or a ride, `access` is left out, and the notes say that its state is not known and give the
    last dated word: Havana's La Guarida. A street, a beach or a village one walks into needs no such page.
  - An island whose reef takes visitors while its shore is closed is `open`, and the note says where one may not
    land: Mnemba Atoll, whose island is for the guests of its lodge.
  - `access` states what holds on the day of writing. Where an exhibition or a festival replaces the ordinary ticket for
    a time, the note gives the last day of that and the ordinary price: seven monuments of Delhi let visitors in only on
    the pass of the India Biennale until 21 March 2027.
  - A place of worship says in `access` who may enter, when and how dressed. Where no page read says whether people of
    other faiths may, the notes say so.
  - Where a government advises against travel to a place or along the road to it, `access` says whose advice it is, the
    day it was read and what it covers. It is read zone by zone and road by road: the British advice on West Shewa covers
    only the land north of the A4, and the Menagesha forest lies south of it. Where no page places a site against such a
    line, the note says so. `access` stays what holds at the gate: advice does not shut a place.
    The reason is the one the advice gives for that zone, in its own words: for Mopti the British page names
    "unpredictable security conditions", and speaks of attacks and of kidnapping in other parts of its text.
  - Where guides describe the years before a war or a closing, `access` rests on the pages of today, and what only the old
    ones tell is dated in the note or left out: of Mopti's boatyards and its Bar Bozo no page of these two years says
    whether they are at work.
  - A tour firm's price is given with what it buys and its year. It is read together with its heading, since the figure
    can be of an extra night or of another hotel.
  - A house that lets people in only by appointment or on a tour is `restricted`: Stollmeyer's Castle in Port of Spain. An
    activity that is booked is `open`, since booking is how everybody does it: the hummingbirds of Yerettê.
  - A use is one a page tells of, not one the name suggests. An Inca royal estate is a use, as historians give
    it to Machu Picchu; the purpose in a modern name is not: the Temple of the Condor states no use.
  - A church shown by ticket is a church. It has the use `museum` only where a page says it is one.
  - Every architect or builder a source credits with a phase is a maker.
  - A maker a source holds as probable is a `maker` with `attributed: true`: one person, or several who worked together, whom
    the page calls the probable, presumed or supposed maker, or to whom it attributes the thing the file is of. Apollodorus of
    Damascus has the mark on Trajan's Column. A person certain for one phase and probable for another has two statements, and
    each `note` names its phase: Galdzak at Geghard. The mark comes from the page, never from what the catalogue holds.
  - These are no probable maker, and the name goes to `unmodelled`, class `attributed-maker`, whose `missing` says which it is:
    a rival, beside another or beside a maker who is certain; a name other pages contest or leave out; a legend or a story alone; a workshop, a school or a person
    without a name; one scholar's own view; a maker held as probable of a part of which the file states no phase. In doubt the
    name stays there.
  - A maker and a phase go together, both ways. An architect named in a phase's note is a maker, and a maker's
    building is a phase: Richard Paulick and the Berlin State Opera's rebuilding of 1951–1955. The article on
    the building often names them where the article on the institution in it does not.
  - A maker has one spelling in all of a city's files, since the comparison counts two spellings as two people. Where a
    page writes the name another way, the note says so: Guilherme Rebelo de Andrade, whom a page spells Rebello,
    or the tile painter Luís Ferreira, called Ferreira das Tabuletas.
  - A statue or a monument set up in a street, a square or a garden is a phase of it, with its maker, where a page
    dates and signs it and it has no file of its own: the war monument on Lisbon's Avenida da Liberdade.
  - A house built for its use states that use too, from the day it opened: an opera house, a museum.
  - A museum in somebody's home is of the kind `historic-houses` too where its rooms are shown as they were lived in.
    Where a page says that nothing in them is of its time, it is not.
  - A museum that has shut for good keeps its file, with an open `closure` and the `access` `none`. The museum that
    follows it in the same house is another place, told in the notes: Moscow's Museum of Memory, after the Gulag
    History Museum.
    A house shut to be pulled down is written so too, with an `until` on its `use`, and its `stood` ends only where a page
    says that it is gone: Seoul's Jamsil Baseball Stadium, after its farewell game of 14 November 2026.
  - Patrons, assistants and those who only oversaw the works are not makers. An infobox's "architect" is
    often one of them, so the text decides: Hassan Bey Nur al-Din, who oversaw the building of Cairo's
    Gezirah Palace, stands in its notes.
  - A café, restaurant or shop that moved or has branches is written as the branch the survey or the guides
    mean, else the best known, and its note names it. The `use` is the business at that address: the year it
    was founded elsewhere is its `founded`.
  - A business a guide names is looked for at its address. Where another trades there today, the file is of the
    house as it trades now: today's name is its `name`, the guide's an `alias`, and each is a `use` with its
    years. The Manly Wharf Bar of Sydney's guides is Felons Manly since October 2024.
  - A company whose house of today no page settles has no `held_at` and no `address`. Its houses are `use` periods, the last
    with an `until` of `''`, and the notes say that it is not known where it plays: Bangkok's Joe Louis Puppet Theatre.
  - A business in an older house carries the house's phases, makers and `stood`, unless the house has a file of
    its own: Cafe Sydney is `within` the Customs House and states its own rooms alone. Those are a phase only
    where a page names who designed them; a refit with no designer stands in the notes.
  - What the ground was before the place began is told in the notes, never as a `use`: the abattoir
    where Sydney Olympic Park was laid out. An earlier use of the same building is a `use`.
  - A use ends by a page's word, not by the start of the next one: no page says when the tanks of Quito's Yaku
    fell dry, so the `waterworks` has no known end, though the museum opened in them in 2005.
  - A beach, a headland or an island states what was built on it as its `construction`, and what it was used for
    as its `use`, where the structure has no file of its own. The note names the structure: the rock pool of
    Bilgola Beach.
- **A dish, a drink, a festival and a route are places.** The model calls them so (`concepts.md` § 1).
  - A dish has the shape `none` and is `placed_in` its region.
    One that belongs to a single town or valley is placed there, not in its country: Sintra's queijadas, the wine of Colares.
  - A dish many countries share lists each country where a page gives it a home, a custom or a way of making. Where the survey
    names one country's own form of a wider family, as Egypt's ta'amiya beside falafel, the file is of that form: it is
    placed only where a page gives the thing that name, and it takes no item of the family.
    A page that says only where a word is used places no dish: the article on the poulet bicyclette, a breed of
    chicken, gives the name to four countries, and Bobo-Dioulasso's grilled chicken is placed in Burkina Faso alone.
    The city itself is a place of the dish only where a page gives it a way of its own, as Delhi's golgappa filled with
    potato and black chickpeas. Biryani, which Delhi sells and no page calls Delhi's, is `held_at` its houses, with a gap
    of the class `belongs-elsewhere`.
    A sight looked at from the city and standing in another country is placed there alone, and its notes say from where in the
    city it is seen: Mount Ararat, which is `placed_in` Turkey. It files no gap, since `belongs-elsewhere` is of customs,
    dishes and products.
  - An origin that two houses claim is told as each one's claim, with the state of the dispute: butter chicken, over
    which two restaurant firms went to the Delhi High Court.
  - A dish on two cities' lists has a file in each, with one Wikidata item: döner in Berlin and in Istanbul. Each file
    tells the city's own houses, hours and way of making it. The two agree on the countries, on `is_class` and on
    `season`, which the comparison holds to one row of the catalogue: months only one city's guide gives go to
    the note of `season_rule`.
    Where one file names a country and the other a region of it, both take the region: sugarcane juice is placed in
    Zanzibar in Cairo's file too. A dish known everywhere keeps its item in a city that sells that very dish, as Stone
    Town sells samosas; the pilau of Zanzibar is a form of its own and takes no item of pilaf.
  - A dish, a custom, a class or a festival is `held_at` each place with a file where a page says it is sold, kept or given
    today: a house, a market, a quarter. A square where it is sold only in the weeks of a yearly market is told in the notes:
    oscypek on Kraków's Main Market Square before Christmas. Those with no file are a gap of the class `one-of-many-places`,
    one ground as much as many: the Manukau Sports Bowl of Auckland's Lantern Festival. A market that moves from ground to
    ground in the week, and a shop with several houses, are the same gap.
    It is never `held_at` an event: taarab is heard at Sauti za Busara, and the festival stands in taarab's notes.
    A house from a guide with no date is looked for first: Şampiyon Kokoreç left its corner of Istanbul's Fish Market in
    2020, and guides of 2026 still send readers there.
    A festival names the venues of its latest edition with that edition's days, and those its pages name for some years
    with no days and a note that says so.
    An event on a fixed day of a festival that has a file of its own is `part_of` the festival, with the role `component`:
    the Panorama final and the Parade of the Bands in Port of Spain's Carnival. What goes on all season long, as its
    calypso tents and its fêtes do, is no part: it states its own `season`, and the notes name the festival.
  - A festival has the shape `none` and a `season` of `held:` wide enough for every year: the Infiorata
    of Genzano, at Corpus Domini, is `held:05/06~`. When its date moves, `occurrence` holds the latest
    edition a primary page gives, one edition and no more.
    It may still be to come. Its note then says "announced", and which edition a page shows to have been held last:
    Auckland's Lantern Festival of 18 to 21 February 2027, and before it the one of 26 February to 1 March 2026.
    The press tells of a feast days ahead as if it were held, so only a page written after it shows that it was: Santa
    Cruz's food fair of 6 September 2026 stood on pages of the 3rd and the 4th.
    The page an `occurrence` names is one that gives its days. A page with the winners alone gives none: each
    end then takes its day from the page that prints it, named in the note.
    A feast by a calendar of sun and moon keeps to a month or two, so it has its season: Diwali is `held:10/11`. One by
    a calendar of the moon alone goes round the whole year, and is a gap of the class `moving-season`: the Eid at
    Delhi's Jama Masjid.
  - A feast of a whole country on a city's list is written as that city keeps it: its grounds, its latest edition there,
    how a visitor joins. That an edition took place is taken from a page written after its day.
    An item of the feast as the whole world keeps it is not the file's, nor the survey line's: Dakar's Tabaski, Korité and
    Tamkharit name none, as Samarkand's Qurbon Hayit.
    A festival no longer held keeps its last edition as `occurrence`, with an open `closure` and the `access` `none`:
    Moscow's Circle of Light, last held in 2019.
  - A route has the shape `line`, given by OpenStreetMap, and its stops.
    A stop of a trip or a drive that has a file states its `part_of` the route, with the role `member`. What a
    walk only passes is no stop: the beaches between Bondi and Coogee are named in the walk's notes.
    Where the survey joins a route and one thing on it under one name, the thing gets a file of its own: the Sea
    Cliff Bridge has a designer and a year, and the Grand Pacific Drive that crosses it has neither.
    `length_km` says in its note what was measured: one way, or a loop. A walk shut along a stretch is
    `restricted` where one has to turn back, as the National Pass at Wentworth Falls, and `open` where most of it
    can be walked, the shut stretch a gap of the class `part-state`.
    The length is what can be walked today, where the track's keeper measures it: 1.8 km of the Te Henga Walkway, whose
    cliffs further south collapsed in 2023. Where nobody has measured the rest, it is the whole trail's as it was opened, and
    the note says so: 77 km of the Hillary Trail.
    Walking in hills with many paths and no one route is an activity of the shape `none`, `held_at` the hills: the
    Serra de Sintra.
- **A person or a book gets no file.** The model holds neither as a record: a place's statement names them
  (`concepts.md`, the row of #1676). A survey line of the form `person` or `title` is skipped in `city.yaml` with that
  reason: Nelson Mandela and his Long Walk to Freedom in Cape Town. What ties the person to a place stands in the
  place's file, as a gap of the class `person-tie` that names the event and its day: his speech from the balcony of
  the City Hall on 11 February 1990.
- **A wine estate is an `area`**, the ground a traveller moves about on, under `wineries-and-vineyards`. It is a
  historic house too only where a visitor enters the manor.
  - Its `founded` is the year of the grant, the title or the split that made a farm of this name, and `stood` starts in
    the same year. The manor, the cellar and a rebuilding after a fire are each a `construction` with a note.
    A fire that took the manor splits no `stood`, which is the estate's: Groot Constantia's of 1925.
  - A wine route or a wine valley is an `area`, and a farm on it is `within` it: Steenberg in the Constantia valley.
    The protected origin of its wine is a gap of the class `product-label`.
- **A recurrence is a season rule, not a gap.** `season_rule` is text, so it holds what months cannot: a
  day of the week, an hour of each day, a day fixed by a moveable feast. The Porta Portese market is held
  every Sunday morning, the noon cannon fires every day, and abbacchio is eaten above all at Easter.
  A closure of a few days at the New Year is a season rule too, not a `season`: it is opening hours.
  The same holds of a house shut at Christmas each year: a `closure` is a span of its own dates.
  Its `until` is the day the house opened again.
- **What the model cannot hold** goes into the file's `unmodelled`: the fact, its class, and what is
  missing, a field, a role, a sort of subject or a rule. Nothing is bent to fit.
  - Each gap names its `class` from `gap-classes.yaml`, whose definitions say what the model lacks in
    words that hold across cities. A gap's `missing` says it for this fact; its class says which recurring
    lack it is, so that one lack met in several cities, and written in other words, is counted as one.
    The two architects named for Auckland's Highwic and the Kraków altar ascribed to a workshop are both
    `attributed-maker`.
  - Each class carries a `verdict`, which the review of the first eight cities settled (#3373,
    `docs/research/2026-12-22-what-the-gold-cannot-say.md`). `asked`: the model is asked to hold it, in the
    `issues` named, and every such fact is recorded, since the count is what the model weighs. `prose`: the
    words of a card can say it, no field is asked for, and an annotator puts it in the `notes`, or into
    `unmodelled` only where a traveller who does not read it would plan the day wrong.
  - A class is added only when no definition holds the fact, with a definition a person could apply to
    the next one; a definition that plainly holds the fact and lacks its word is reworded instead. A
    class goes when its last gap does, which is when the model gains what it lacked.
  - A new class is read back into the cities already written, in the change that adds it or before the
    next city starts. Until then their zeros say only that nobody looked.
  - A part lost and built again is no gap. Kiyomizu-dera's halls, burned and rebuilt, are phases of its
    construction, and Kōdai-ji's main hall, burned and never rebuilt, is told in the notes. Nor is a part in
    ruins: the note of `ruined` says which part it is. A part shut, or shown only in some months, while the
    rest is open is a `part-state`.
  - `npm run gold:gaps` tallies the register by class: its facts, its cities, its subjects and one
    example, the classes met in most cities first. The model's changes are chosen from that table, so a
    lack is weighed by how far it recurs, not by the city that met it first.
