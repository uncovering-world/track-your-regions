# Data export

A signed-in traveller downloads what they recorded from the **Account** page's *Your data* section
(#591): one JSON file with all of it, or one CSV file with their visits for a spreadsheet. This is
the description of both files, for the traveller who opens one and for a tool that reads one.

| File | Endpoint | Built by |
|---|---|---|
| `track-your-regions-2026-12-22.json` | `GET /api/users/me/export` | `getMyExport`, `controllers/user/myExport.ts` |
| `track-your-regions-2026-12-22.csv` | `GET /api/users/me/export/csv` | `getMyExportCsv`, and `controllers/user/exportCsv.ts` for the table |

The name carries the day it was made, in UTC, and nobody's name (`exportFileName`,
`@tyr/shared/accountExport`). The shape of the JSON is the schema `MyExport`
(`api/responses/myExport.ts`), which the answer is held to before it is sent.

## The rules of the file

- **Everything is named.** A row id of this database means nothing outside it, so none is in the
  file. A place carries its Wikidata item and its World Heritage number where it has them, by which
  another tool can match it.
- **Only the traveller's own rows.** Every read is by the caller's id from the token
  (`db/travellerExport.ts`), and the endpoints take no parameter.
- **Read as of one moment.** The statements run in one read-only transaction over one snapshot, and
  their number follows the number of world views, never the number of visits.
- **The visits are the ones the app counts** (`liveVisitSql`, `db/visits.ts`). A place that was
  merged into another is not a line of its own: the traveller's visit is on the place that stayed.

## The JSON file

| Field | What it holds |
|---|---|
| `format` | `track-your-regions-export` |
| `version` | `1`. A change that would break a reader of the file raises it; a new field does not |
| `exportedAt` | When the file was made |
| `notIncluded` | What the file leaves out, in words (§ What the file leaves out) |
| `account` | `name`, `email`, `signsInWith` (each way in, by name), `memberSince`, and `settings`: `mapsApp` (`device`, `osm`, `google`, or null for *ask each time*) and `readingLanguages` (first choice first, or null for the browser's) |
| `visits` | One entry a tick, newest tick first (below) |
| `regionsVisited` | For each world view the traveller may open and has visits in: its name, its credit, and the regions their visits paint, each with the names above it and `how`, `counted` or `somewhere` |

`regionsVisited` is read from the visits by `regionVisitStates` (`db/regionVisits.ts`), the rule the
map paints by, so the file and the map say the same. It is there for convenience: nothing in it is
the traveller's own word that `visits` does not hold.

### A visit

`on` says what the tick is on: a `place`, a `work` seen, or a `region`. Every entry has:

| Field | What it holds |
|---|---|
| `name` | The name the app shows |
| `markedAt` | When the tick was made. When the traveller was there is a trip's |
| `notes`, `rating` | The traveller's own, or null. A rating is 1 to 5 |
| `trips` | Newest first, then the trips with no date. `date` is as precise as it was given: `2015`, `2019-03`, `2022-08-14`, or null for a trip whose date they do not remember |

and what its sort needs:

| On | Field | What it holds |
|---|---|---|
| `place` | `partOf` | The site or work it is a part of, or null: Mustaviiri is a part of the Struve Geodetic Arc |
| | `kinds` | The kinds it is listed under today; empty for a part listed under its site |
| | `latitude`, `longitude` | Its pin, to six decimals; null for a site that stands only at its parts |
| | `wikidata`, `worldHeritage` | Its Wikidata item, and its World Heritage number or component number; null where it has none |
| | `credit` | `© OpenStreetMap contributors` where the coordinate is read off an OpenStreetMap outline or line; `Wikimedia Commons, Data:Ayutthaya.map, CC BY-SA 4.0` and the file's address where it is read off a Commons map file a curator named (ADR-0354); else null |
| `work` | `makers`, `wikidata` | Who made it, and its Wikidata item |
| | `makersByAttribution` | Those of `makers` who are named by attribution alone (ADR-0320): Francisco Goya for *The Colossus* |
| | `trips[].seenAt` | The place it was seen at on that trip, or null where the trip names none |
| `region` | `within`, `worldView` | The names above it from the top down, and its world view |
| | `how` | `counted`: the region is visited. `somewhere`: the region holds others and the tick does not say which. `closed`: the region no longer exists |
| | `movedFrom` | The region the tick stood on before an edit of the world view moved it, or null |
| | `credit` | Whose work the world view's names are, where its licence asks: `Adapted from Wikivoyage contributors · CC BY-SA 4.0` |

A tick on a region of a world view hidden since is the traveller's all the same: it is in `visits`
with its names, and that view is not in `regionsVisited`.

```json
{
  "on": "work",
  "name": "Mona Lisa",
  "markedAt": "2026-11-07T09:00:00.000Z",
  "notes": null,
  "rating": 4,
  "makers": ["Leonardo da Vinci"],
  "makersByAttribution": [],
  "wikidata": "Q12418",
  "trips": [{ "date": "2015", "seenAt": "Louvre Museum" }]
}
```

## The CSV file

The same `visits`, one row a tick, under the headings *On*, *Name*, *Kind or world view*, *In* (the
regions above a region, the site a place is a part of, the places a work was seen at), *Latitude*,
*Longitude*, *Wikidata item*, *Marked on*, *How it counts*, *Trips* (joined by semicolons), *Rating*,
*Notes* and *Credit*. The account, the settings and the painted regions are in the JSON only.

- Commas between cells, CRLF between rows, quotes as RFC 4180 has them, in UTF-8 with a byte-order
  mark, without which Excel misreads every letter outside ASCII.
- **A text cell that a spreadsheet would run as a formula is prefixed with an apostrophe**: one that
  begins with `=`, `+`, `-`, `@`, a tab or a line end, or the full-width forms of the four signs. A
  number the export wrote is left as it is, so latitude -33.8567 is a number.

A comma is the separator whatever the reader's locale. A spreadsheet whose locale separates by
semicolons asks for the separator at import.

## What the file leaves out

`notIncluded` says these in the file itself (`NOT_INCLUDED`, `controllers/user/myExport.ts`):

- what the traveller did as a curator or an admin, which is the catalogue's history;
- the password's hash, every token and session, and a sign-in provider's own id or address for them;
- the profile picture's address and the time they were last here;
- which places they were already shown as new;
- questions about their visits that still wait for an answer, whose visits are in the file as they
  stand;
- what only the browser keeps, such as the theme.

**A new thing a traveller owns goes into the file in the change that adds it**: a field of `MyExport`,
its column in the CSV where it is of a visit, and its row here. A point of the traveller's own (#1168)
and a journey (#606) are not recorded yet, and each brings its section with it.
