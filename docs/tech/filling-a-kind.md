# Filling a kind: three tiers, and how a source is found, judged and kept

The rules by which a kind of place is filled — which sources, chosen how — so that the next
kind (regional art museums, #628; archaeology and history museums, #581; the public art a
country knows and the world's line does not reach) is filled by applying them rather than by answering the
question again. The decisions that bind are
[ADR-0048](../decisions/0048-a-kind-is-filled-in-two-tiers-each-from-its-own-kind-of-source.md)
and [ADR-0178](../decisions/0178-a-kind-is-filled-in-three-tiers-the-world-a-places-surroundings-and-its-region.md),
which splits ADR-0048's two tiers into three;
everything else here — the scorecard, the search procedure, the verdicts — is a **best effort
written before any regional source was adopted, and is expected to be revised** when the first
kinds and units are worked (§ What revises these rules). What a source *is* and what a *kind*
is are the glossary of [experiences.md](experiences.md#glossary) (ADR-0045).

Nothing here adopts a source. Adopting one is the issue of the kind it fills, applying these
rules and leaving a record in the [source register](../sources/README.md).

---

## 1. The three tiers

A kind is filled in three tiers (ADR-0178): the **world tier**, the **surroundings tier** and the
**regional tier**. The first two read the same global sources, over the whole world and among a
place's neighbours of its own density within 150 km; the third reads sources native to a region
and none of the global analysis.
The tiers differ in where their places are found,
never in how much a place matters: a place any tier brings is equally a place the kind
offers, and each tier is described and measured by its own source and signal
([ADR-0126](../decisions/0126-the-two-tiers-differ-by-source-and-weigh-the-same.md), held for
three by ADR-0178 decision 4). The world tier is built first only because one global source
covers every region at once. No grade that separates the tiers' places, such as "worth a journey" or "worth a detour", reaches a
reader; such a scale may serve an internal mechanism only.

**The world tier** is what the world knows of the kind: a global source ranks the whole world
on one signal and a line is drawn across it. World Heritage is the UNESCO list itself — the
list *is* the tier; art museums are the venues holding a work at 22 Wikipedia-language
sitelinks or more (works-first, [ADR-0023](../decisions/0023-works-first-museum-selection.md));
the seven place kinds of the place pass — Public art, Monuments & memorials, Places of worship,
Towers, Bridges & engineering marvels, Squares & streets, Skyscrapers — admit at three quantiles of each
kind's own pool, read from one register and moved only by a stated method
([ADR-0175](../decisions/0175-a-place-kind-admits-by-quantiles-of-its-own-pool.md), § 11). The
tier that admitted a place is its membership's (`source_records.tier`, world or surroundings), and
no place carries the **Iconic** badge: a work does
([ADR-0225](../decisions/0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md) decision 12, #2177). What the line leaves out is not a defect of the line: it is the other two tiers'
job.

**The surroundings tier** is what the same global sources say a place's own surroundings hold:
the world tier's analysis, applied to the places of a candidate's own density within 150 km of it
rather than to the whole world
([ADR-0171](../decisions/0171-a-global-sources-regional-tier-measures-a-place-against-what-lies-within-50-km.md),
ADR-0175 decision 3, [ADR-0181](../decisions/0181-the-surroundings-tier-measures-a-place-against-neighbours-of-its-own-density-within-150-km.md)). A church that is the best known of its valley and far under the world's
line enters here. It is read from the global source, so it needs no source adopted per region,
and it is on for the place kinds of § 11 (§ 4 has its rule). ADR-0171 and ADR-0175 call it a
global source's regional tier.

**The regional tier** is what a region holds that a traveller standing there would visit,
found through sources native to the region: a ministry's register, a museum association's
directory, a city's own list, a curator who has been there. A temple that every Indian knows
and the world does not belongs here, as much a place the kind offers as one the whole world
knows, and not worth less for being only the region's. Its **unit** is the source's own — a national register covers a country, a city list a
city — never a world-view region: the catalogue places each place into world-view regions by
coordinates afterwards, as it does today, so a country register fills every region that country
overlaps, and a region has a regional tier the moment any source covering it is adopted.

**How a reader sees them.** A region's list of a kind is its world-tier, surroundings-tier and
regional-tier places together, one list. Counts count every tier (ADR-0046 decision 8: a kind
counts memberships, a region counts places). Nothing on a card says which tier brought a
place.

**How the tiers meet.** A regional source that names a place already in the world tier names
*the same place* (ADR-0046: identity is ours; an equal Wikidata item merges without a
question, coordinates plus a name propose a merge for a curator). The place keeps its tier,
gains a second membership only if the second source fills a *different* kind, and counts once
per kind. So the Uffizi is not "in the regional tier too": it is in the art-museums kind,
and Italy's register listing it changes nothing but the provenance recorded on its
membership.

**What complete means, per tier.** ADR-0045 decision 2 asks every kind for a rule of
completeness before it is shown; this doc narrows it to *one rule per tier*. The world tier is
complete when the ranking's own rule has been applied to the whole world — every venue holding
a work above the line, every item above the line in the classes the source reads — however many
that turns out to be (ADR-0023 decision 3: no cap). The surroundings tier is complete when every
candidate of the kind's pool the world line left out has been measured against its own
neighbourhood by § 4's cut. The regional tier is complete **per unit**:
the source's enumeration of the unit has been read whole, and the cut has been applied to it.
A unit with no adopted source has no regional tier, which the product says as "we do not cover
this yet" — never as an empty list pretending to be a full one.

**Enumeration first, cut second, never a world rank.** A regional source *enumerates* — every
museum the ministry recognises, every listing in the city guide — and the tier's rule then cuts
*within the unit* to what is worth a traveller's time: by the source's own editorial judgement
where it has one (the *Musée de France* label; Poland's state register, which admits only a
museum "of high merit"; a guide's See list), or by a signal the native source carries itself (the
visitors a register records) where it has no judgement of its own, with a floor on the group's
size so that a unit with five museums does not make the fifth a 100th percentile. A cut by a
global source's signal — Wikivoyage's use, Wikipedia editions or readers against the area's best —
is the surroundings tier's (§ 4), not this tier's: the regional tier takes no global analysis
(ADR-0178 decision 1). What the regional tier never does is rank the world and cut lower: a lower
line on the world signal is the rejected alternative of ADR-0023 and the mismeasurement #759
was closed for — it reaches the museums Wikipedia writes about, not the ones a region holds.
A curator may add to and remove from the cut.

**A curator is a source.** A curator's list for a unit is a source of the regional tier — or of
the world tier, where the curator says the place belongs there — judged by the same scorecard
as any other (identity, coordinates, a Wikidata item where one exists), and it is how a unit
with no native source gets filled at all. A curator may place an object in any tier; the tier
is not a status.

---

## 2. What a world-tier source must provide

- **One signal comparable across the world.** Sitelinks are one: a count that means the same
  thing for a museum in Lima and one in Paris. Visitor numbers are not — present on the Louvre
  and on none of the six regional museums measured on 2026-09-04 — and a composite that reads
  a missing datum as zero gates on documentation, not fame (ADR-0023's rejected alternative).
- **Identity**: a stable id per place, and a Wikidata item where one exists, since the world
  tier is what a regional source will later meet.
- **Coordinates**, or a way to find them (the works-first source finds a venue's from the venue's
  own item).
- **The cut**: a threshold on the signal (22 sitelinks) or a count (the top N), stated once and
  applied to the whole world. A threshold is preferred: it is a property of the data and moves
  only when the data does; a count is a quota that pads or trims.
- **A calibration list, the kind's own.** The line is chosen, and re-checked, on the tops a
  traveller expects of *this* kind — never copied from another kind's: the 22 editions tuned
  for about a hundred art museums (ADR-0023) say nothing about towers, whose bot-written
  pagodas have 37 editions and 2,700 readers a year. The list is a committed file,
  `db/catalogue-coverage/calibration/<kind>.jsonl`: a list of the tops nobody who knows the
  kind would dispute, as many as there are, about a hundred as a soft guide (a kind that passes
  it says why in its record, `docs/tech/catalogue-coverage.md` § The files), compiled
  independently of the line — from the compiler's own list written before anything is read and
  from independent editorial selections, guides' and travel publishers' lists of the kind's
  famous places — and never drawn from what the kind's own runs read — Wikidata's classes, Wikipedia editions, a year's
  readers, an item's use by Wikivoyage — since a list taken from what the line measures cannot show
  what the line misses (`docs/tech/catalogue-coverage.md` § The files,
  #1864). The source record keeps the measurement the line was chosen on; the coverage report
  (`scripts/catalogue-coverage.sh report`), read after a run, says how many of the tops the
  kind offers and why each miss stands, so a line that moves, a rule that changes or an item
  Wikidata retypes shows an obvious top falling out instead of losing it unremarked.
- **Terms** that permit storing what is read and showing it (§ 5). Wikidata is CC0; the UNESCO
  list is read through its own API and its photographs are never shown (ADR-0043).

The two live world-tier sources answer these as ADR-0023 and #754 record (the public-art line
is the museums' own, reused); the UNESCO list is the degenerate case in which the source's own membership is the tier and the only signal is
"inscribed".

## 3. What a regional-tier source must provide

- **An enumeration of the kind for its unit** — every place of that kind the unit holds, or a
  stated subset ("state museums", "registered museums", "worth seeing") whose rule is written
  down by the source. A world ranking read for one country is not an enumeration: Wikidata's
  museums-with-22-sitelinks in Peru number 0 and in Estonia 5, measured 2026-09-06 (§ 7), and
  neither number is what those countries hold.
- **A stable identity per place** — an id the source keeps between editions — and a **Wikidata
  item** where one exists, because that is how the regional row is recognised as the world-tier
  place it may already be (ADR-0046 decision 2). A source with neither is a source whose rows a
  curator confirms one by one.
- **Coordinates**, or an address precise enough to geocode; the catalogue places by coordinates.
- **Names in the unit's languages** — a museum in Tartu has an Estonian name before an English
  one, and a reader in Estonia reads it. (#809 is where a region learns which languages its
  public reads.)
- **A signal of significance within the unit, or an editorial judgement** — a category, a label,
  a visitor count, a "state museum" flag, or the fact of being listed by a guide that lists what
  is worth seeing. Without either the cut is a curator's; a cut by a global signal is the
  surroundings tier's, not this source's (§ 4).
- **Terms** that permit reading the list, storing what it says and showing it with attribution
  (§ 5), and an **access mode** the catalogue can pay for (§ 6.2).
- **Its field family** ([ADR-0109](../decisions/0109-a-field-belongs-to-the-family-of-sources-that-brings-it.md)):
  which of the place's fields it brings that the other sources of the same place do not. Its source
  id goes into `SOURCE_FAMILY` (`services/sync/fieldFamilies.ts`) under the family whose fields it
  brings, and a source that brings fields no family lists adds them to `FAMILY_FIELDS`, under a new
  family where needed. A source in no family
  writes its whole record over a place another source shares, as the Archaeology run did over
  UNESCO's inscription facts before #1534. This family is the ownership sense of the word, not
  § 7's families of sources.
- **Its kind's own facts** ([ADR-0153](../decisions/0153-a-field-belongs-to-the-place-or-to-one-kind.md)):
  what the run concludes about a place rather than reads off it — the classes its rule read, a
  count it makes, the question it asks a curator. Each is a typed column or table beside the run's
  membership (`record_rule_reads`, `source_records.admission_code`, the World Heritage tables),
  never a key of the place's metadata, which the database refuses
  (`experiences_metadata_holds_no_kind_fact_check`).

## 4. Which kind of source each tier prefers, and why

**The world tier prefers a global source; the regional tier prefers a source native to its
unit.** The reason is the signal: a world tier needs a signal that means the same everywhere,
and only a global source has one; a regional tier needs to know what the unit *holds*, and only
something native to the unit — a ministry, an association, a guide written for the region, a
person who lives there — knows that. Wikidata knows 30 museums in Lima and 32 in Tbilisi
(2026-09-06); Peru's ministry alone administers 56; Wikipedia's own list for Tbilisi has some
90 rows. The global source is the yardstick a regional source is measured against, not the
regional source.

**A national register read through Wikidata is still native.** Where Wikidata carries a
register's own id or grade — its heritage designation (P1435), a national register's id such as
P3170 or P1770 — a run that reads it reads the register's judgement of importance, not
Wikidata's: the copy is a channel, and the source of the judgement is native to the unit.

**A global source read per area is the surroundings tier, not the regional one** (ADR-0178
decision 3). ADR-0048 decision 3 named it as the regional tier's fallback, where no native source
exists or none can be read (terms, access, a register the law establishes but nobody publishes —
Georgia, § 7); it is a tier of its own now, and a kind has a regional tier only where a native
source has been adopted. A global source read *for the area*: Wikidata by class
within the unit, cut by a within-unit signal; Wikivoyage's See listings for the unit's articles;
OpenStreetMap's `tourism=museum` objects as the enumeration. For Wikidata the unit and the cut are
[ADR-0171](../decisions/0171-a-global-sources-regional-tier-measures-a-place-against-what-lies-within-50-km.md):
- the unit is the place's own surroundings: the places within 150 km of it whose density — the
  distance to their 20th-nearest place — is within a factor of 4 of its own, so a place on a dense
  core's edge is measured against the edge ([ADR-0181](../decisions/0181-the-surroundings-tier-measures-a-place-against-neighbours-of-its-own-density-within-150-km.md));
- a place under the world line enters when it has a Wikipedia article in two languages and the
  readers' floor, the readers of the 889,568th most read item of the year (3,000 on the year to
  September 2026, [ADR-0184](../decisions/0184-a-readers-floor-is-the-readers-of-a-fixed-rank-among-the-years-items.md)), and one of three tests passes: the Wikivoyage editions that use it reach
  a quarter of the median of its 10 best neighbours by Wikivoyage's use, among 5 places or more;
  its Wikipedia editions reach the median of its 10 best neighbours by Wikipedia editions, among 25
  places or more; or its readers reach one and a half times the median of its 10 best neighbours
  by readers, among 25 places or more. Among 5 to 24 places those two lines rise rather than close,
  up to 2.2 times among 5 (ADR-0175 decision 3, ADR-0181, ADR-0266, read from the register,
  § 11);
- a kind that reads the venues around its places has a fourth test (Squares & streets alone,
  [ADR-0192](../decisions/0192-a-walked-street-is-read-from-the-cafes-restaurants-and-bars-around-it.md)):
  the OpenStreetMap layer's cafés, restaurants and bars within 200 m of its point reach half the
  median of the 10 liveliest places of its kind within 150 km, among 25 places of its kind or more,
  in a plain circle with no density ratio (`places/surroundingsVenues.ts`); a street whose lines the
  layer keeps is read in venues per 100 m along them, against the streets read so, unless fewer than
  25 streets within 150 km are read so, and an artery enters by no venue (ADR-0192 decision 1a,
  ADR-0194); where the layer in place
  was cut before it kept them (ADR-0191) the test is not read, nothing enters by it, and a place the
  tier holds by it keeps its place;
- a tunnel, a dam, a lock or a bridge enters, and stays, only while a Wikivoyage edition uses it, a
  bridge also while a heritage designation holds (#2324);
- a place the tier holds stays while it keeps two editions and 0.8 of the floor (2,400 on that year)
  and passes one test,
  the readers test read at 0.8 of its share, 1.2 times the reference (ADR-0175 decision 2), the
  editions test at 0.8 of the reference, since a pool that gains a class moves it with nothing changed
  about the place (ADR-0187), and the venue test at 0.8 of its share;
- where fewer than 10 places carry the signal, the reference is the median of those that do;
- the place pass reads it after the world tier has decided, for the place kinds of § 11, from
  the local subset (`places/surroundingsTier.ts`, `SURROUNDINGS_CUT` in `places/surroundingsCut.ts`;
  experiences.md § The surroundings tier from the gather, #2178); it is on since #2252, and a row it
  admits carries `source_records.tier = 'surroundings'` and arrives for a curator where the kind
  gates its arrivals.
- the floor counts the area's places, not the places that carry the signal.

On the 21 coverage surveys this admits 79 % of the places three sources other than Wikivoyage
name outside Europe and Oceania, against 35 % for the world line
(`docs/research/2026-10-31-a-places-surroundings-as-the-regional-tiers-unit.md`). Readers in the
country's languages, the signal measured on 2026-09-04, ranked within two points of all readers
and below Wikivoyage's use in every unit tried. A percentile of sitelinks within the country
(#761) carried Wikidata's density into the cut, 126–128 places in Berlin against 2–3 in Dakar.
A kind adopts the rule through its own issue, after measuring it on its calibration list.

A kind adopts the surroundings tier when three things hold, each measured on its calibration list
before adoption: (1) **coverage** — the list of places a person who knows an area names (its
national museum, its art museum, the house museum every guide mentions) is found, with the misses
listed; (2) **identity** — the share of rows with a Wikidata item is known and the rest go through
the gate as proposals; (3) **a floor** — the area is large enough for a cut against its best to
mean something, and where it is not, a curator cuts. The adoption is per kind, never per unit, and
it stays when a native source is adopted for a unit: that source fills the regional tier beside it,
and a place both bring is one place (ADR-0178 decisions 3 and 5).

---

## 5. Terms of use

Reading a list and showing what it says are two different permissions, and both are needed.

- **Licence to store and show.** Open licences with attribution are the rule: Licence Ouverte
  2.0 (France: free reuse including commercial, modification and redistribution; attribution
  names the grantor and the date of the last update; compatible with CC BY and ODC-BY), CC BY
  (Italy's cultural-places data, CC BY 3.0), CC0 (Poland's state register on dane.gov.pl;
  Wikidata), CC BY-SA (Wikivoyage's text, 3.0), ODbL (OpenStreetMap). A licence that forbids
  storage, combination with other data, or display outside the provider's own surface is a
  **veto** whatever the coverage: Google Places (Maps Platform Terms § 3.2.3 — no Places
  content on a non-Google map, no point-in-polygon use of its coordinates, no caching beyond the
  place id) and Tripadvisor's Content API (Master Terms § 3.4.3 caching only per its policy,
  which permits caching nothing but the location id; § 3.4.4(iv) no commingling with third-party
  content; § 3.5.2(c) no transforming; § 3.1.2 display to end users only; § 3.1.3 no model
  training) are excluded for every tier and for curator screens alike.
- **Non-commercial.** A licence that forbids commercial use (CC BY-NC, CC BY-NC-SA, GADM's
  terms) is admissible, because the product is public and not operated for revenue
  ([ADR-0078](../decisions/0078-the-product-is-public-and-non-commercial-and-gadm-is-asked-before-it-is-published.md)).
  The rest of the licence is still read and scored. That covers attribution, share-alike, and a
  ban on redistribution without permission: GADM must have granted its permission before the
  product is published, and a request still unanswered is not a grant.
- **Share-alike.** ODbL and CC BY-SA bind a *derivative database* to the same licence. Storing
  OSM's museum rows beside rows from a CC BY register makes a derivative database whose ODbL
  obligations reach the whole; ADR-0002 noted the same for boundaries. Reading OSM to *find*
  and *count* (a yardstick, § 6.1) binds nothing; adopting it as a source of rows is a decision
  that has to answer the share-alike question first. **For OpenStreetMap that question is
  answered**, by
  [ADR-0059](../decisions/0059-what-the-catalogue-takes-from-openstreetmap-it-keeps-separable-and-offers-under-odbl.md):
  every fact taken from OSM — a verdict, an extent, a coordinate, a row — is stored with the OSM
  object, the tag read and the date, so the OSM-derived part of the catalogue can be named and
  extracted and the rest is not bound by it; that part is offered under ODbL to anyone who asks,
  and "© OpenStreetMap contributors" is shown wherever it is shown. A connector is written from a
  register record that has read the ODbL text, the OSMF guidelines and the endpoint's usage
  policy, never before. **For UNESCO's World Heritage dataset (`whc001`, CC BY-SA 4.0) it is
  answered the same way**, by [ADR-0149](../decisions/0149-what-the-catalogue-takes-from-unescos-dataset-it-keeps-separable-credits-and-offers-under-cc-by-sa.md): every row the UNESCO run writes carries
  `metadata.unesco`, naming the dataset, the property, the day read, the licence and the fields
  taken, the facts apart from the text; that part is offered under CC BY-SA 4.0; and the
  description is shown with "UNESCO World Heritage Centre, CC BY-SA 4.0" beside it
  (`DescriptionText`). No other share-alike source has been answered for.
- **Database right.** In the EU a database's maker has a right of its own, apart from copyright
  (Directive 96/9/EC, article 7): extracting or re-utilising a substantial part of a database
  needs a licence even where no single entry is copyrighted. A ministry's register under an
  open licence has waived it; a tourism board's or a publisher's list has not, and scraping a
  substantial part of it — every museum it lists — is extraction. The text-and-data-mining
  exception (Directive 2019/790, article 4) covers lawfully accessible content unless the holder
  has reserved it in a machine-readable way, which is what a `robots.txt` content signal is:
  Museumsportal Berlin's reads `Content-Signal: search=yes,ai-train=no,use=reference` and
  disallows a dozen crawlers by name (2026-09-06). A reservation like that is read as "ask first".
- **Attribution** is carried per source, in the wording the licence asks for, and shown where
  the source's rows are shown — the same rule as a picture's credit (ADR-0043): the register
  record holds the attribution sentence.
- **Pictures are Commons only**, whatever the source says about its own photographs
  (ADR-0043). A source's picture URL is not stored; the picture, if any, is found on Commons
  through the place's Wikidata item.
- **An API or a dump** an operator documents for programs is used under that operator's rules
  (ADR-0148): its documentation and limits, the data's licence and the terms. The
  `User-agent: *` group of its `robots.txt` does not decide it. Wikidata's query service,
  Wikimedia's Action API, Overpass and Nominatim all close their paths to `*` and document them
  for scripts. A group naming `TrackYourRegionsBot`, a usage signal, and a TDM reservation where
  the source is read under the exception rather than a licence still bind such a call. Every bot
  client asks `assertRobotsAllow` (`backend/src/services/robots/robotsSignals.ts`) before it sends
  one: the host's file is read once a day (`CACHE_MS`, ADR-0303), so a rule it adds binds within a
  day, a group naming the token is applied to the path, and a
  usage signal refusing a model's input (`Content-Signal: ai-input=no`, or `Content-Usage:
  ai-use=n` where it is the most specific line for the path) stops a read made to be handed to a
  model, such as an article's lead read for Jev's visit question. A signal is about using content, not reaching it, so a
  catalogue read of the same host goes on: a run stores facts, and a curator's suggestion that
  offers Jev two sources' names passes facts, not the host's text. A refusal of training refuses
  nothing, since no program trains. A refusal is handled as any failure of the read it stops: a read the
  run cannot go without (the source's list, its SPARQL and OSM reads) ends the run, and its sync
  history entry records the host and the reason (the run log's `error_details`), while a read the
  run can do without is logged and skipped this time: a refused credit batch leaves its pictures
  uncredited, and a refused lead read leaves its place unasked. A file that cannot
  be read lets the call go on, logged. No run relies on the TDM exception, so a reservation is not
  checked.
  The source's record states what the host's `robots.txt` says for the path and why it does not
  decide.
- **Scraping** is the access mode of last resort (§ 6.2). A program that fetches pages is a
  crawler (ADR-0148 decision 3), so scraping needs the terms and the robots signals to permit it
  (the group naming `TrackYourRegionsBot`, or the `*` group where none does), a stable page
  shape, and a rate the site's own guidance allows. The verdicts of `docs/sources/site-access.md` are an AI agent's and
  are no leave for a program: a record's `program` field holds the program's own verdict
  (`docs/sources/README.md` § The record).

## 6. Finding and judging a source

### 6.1 The search, per (kind, unit)

Run afresh for every new kind and every unit, and every hit written into the register (§ 6.3)
whatever its outcome, so the next search for the same unit starts from records rather than from
nothing.

1. **Take the yardstick first**: how many places of the kind the unit holds according to the
   global sources — Wikidata by class within the unit (the query in § 8), OpenStreetMap's
   count, the national statistics office's figure where it publishes one (Statistics Estonia:
   160 museums in 2024). The three disagree, and the disagreement is the first thing learned:
   Estonia is 46 museum items with a Wikidata location chain to the country, 346 by `country`,
   350 objects on OSM, 160 by the statistics office.
2. **Look for a native enumerator, in this order**: the law — most countries' museum acts
   establish a register (France's Code du patrimoine, Poland's *ustawa o muzeach*, Georgia's
   law *On Museums*), and the register is the first candidate whether or not it is published;
   the ministry's open-data portal (data.gouv.fr, dane.gov.pl, dati.cultura.gov.it,
   datosabiertos.gob.pe, stat.ee); the national museum association or council's directory; the
   national or city tourism board's list; then a regional guide.
3. **For each candidate, fill a register record** (§ 6.3) with what is measured: the count for
   the unit, the fields a row carries, the terms, the access mode, and the scorecard with its
   evidence — named places, not adjectives.
4. **Stop** when a native enumerator scores as adoptable (§ 6.2), or when the candidates are
   exhausted: then the unit has no regional tier for the kind, which is recorded as searched, so
   the unit is not searched again until something changes. What the kind's surroundings tier
   holds there is unchanged by either outcome (§ 4).

### 6.2 The scorecard

Each criterion scores 0, 1 or 2 with the evidence the record has to show. The weights are
deliberately flat; the vetoes are what decides.

| Criterion | 0 | 1 | 2 | Evidence |
|---|---|---|---|---|
| **Completeness** for the unit | enumerates something else (a world rank read locally; the state's own museums only) | the kind, with known gaps | the kind whole, or a stated subset with its rule written | the unit's list of known places, found and missed by name |
| **Identity** | none stable | an id of its own | an id of its own and a Wikidata item on most rows | the id's shape; the share of rows with an item |
| **Coordinates** | none, and no geocodable address | an address | coordinates on every row | the share with coordinates |
| **Names** | none in the unit's languages | one language | the unit's languages | a row |
| **Signal** | none | an editorial cut (a label, a category, being listed) | a measured within-unit signal the source carries (the visitors a register records; for a surroundings-tier source, editions or readers against the area's best) | what the cut would be for the unit |
| **Terms** | forbids storing, combining or showing — **veto** | permits with obligations (share-alike, no derived database, ask first) | open with attribution | the licence page, quoted |
| **Access mode** | documents only, by hand | scraping, or documents read with a model | an API or a dump | the endpoint or file; the volume and rate |
| **Cadence** | unknown, or older than two years | yearly or irregular | monthly or continuous | the last update and the stated frequency |

**Vetoes**: Terms 0 excludes the source outright — the verdict is `veto`; Identity 0 excludes
it as a *source* and leaves it as a *list a curator reads* — the verdict is `curator-list`,
whatever the total. **Hold**: a source whose terms score 1 *because of share-alike* (ODbL;
CC BY-SA on what would be copied) is `hold`, whatever its total, until the catalogue has
answered what a derivative database would bind (§ 5) — which for OpenStreetMap it now has
(ADR-0059), so an OSM record is scored on its merits and each kind's issue adopts it or not, and
for UNESCO's `whc001` (ADR-0149), while every other share-alike source is still held. **Provisional**: a scorecard filled from
the publisher's own description with nothing measured is `provisional` — its unmeasured
criteria are written `unknown`, and it adopts nothing. With none of those: **adoptable** at 11
of 16 or more; **adoptable with a curator's pass over every row** at 8–10; **not adoptable**
below 8. These lines are the first guess and are revised by the first adoptions (§ 9).

**Access mode, in more detail**, because it is where the cost lives and where the gate is
involved:

- **API or dump** (Muséofile's CSV; dane.gov.pl's spreadsheet; a SPARQL endpoint): a sync
  reads it the way the live sources read theirs, cached per source (ADR-0030,
  ADR-0047); the cheapest to build and the only mode that runs unattended.
- **Scraping** (a portal listing 205 museums over nine pages): needs terms and robots signals
  that permit it, a page shape a parser can hold on to, and a rate inside the site's guidance;
  brittle, and every change of the site is a run that reads nothing. What a scraper reads
  enters through the gate as a proposal (ADR-0025) rather than a direct write.
- **Documents read with a model** (a PDF register, a scanned annual list, a guide's chapter): a
  model extracts rows — name, address, what the source says about the place — and every row is
  a **proposal a curator confirms** through the same gate; the extraction is recorded with the
  document's identity (URL or file, its date) so it can be re-run and compared. Never a direct
  write, because a model's reading of a scan is a claim about the world with no one standing
  behind it until a curator does. Effort per row is the highest of the three, and it is the mode
  that reaches sources nothing else reaches.

### 6.3 The source register

What a candidate becomes once it has been looked at — so that a search for the same unit, or
for a new kind in a unit already searched, starts from what was found. **A source is a record
before it is code** (ADR-0048 decision 7): a sync is written from the record, and the record
stays as the source's provenance.

The register lives in [`docs/sources/`](../sources/README.md) — one file per source, a YAML
front matter of fixed shape and a body of evidence, grouped by the kind it enumerates. The
shape, in short: what the source is (slug, publisher, URLs), the kinds it enumerates and the
tier, the unit (level and code), what a row carries (identity, Wikidata link, coordinates,
languages, signal), the terms (licence, database right, the attribution sentence, the `agent`
and `program` verdicts, what reaches a model), the access mode and cadence, the scorecard with its evidence and date,
a **status** — `looked-at`, `evaluated`, `adopted`, `refused`, `expired` — and the issue that
moved it. The full schema and the status vocabulary are the register's README. It is files
rather than a table because nothing reads it yet; the first sync that does brings the validator
and, if it needs one, the table.

The register **is not the list of sources**. It starts with the worked examples of § 7 so
the shape is proven, and each kind's own issue fills it for the units it works.

---

## 7. Source families, and the rules tried once on known places

A verdict per family and per tier, each grounded in a source looked at on 2026-09-06 for a
reference unit — Florence, Paris, Berlin, Kraków, Lima, Tbilisi, and Estonia (Tallinn and
Tartu), the country added because it has a strong local-language Wikipedia and no museum in
the world tier. The numbers are the day's; the queries are in § 8. This is a smoke test of the
rules — enough to show they decide something — not the evaluation that adopts a source, which
is #628's.

**The yardstick** (Wikidata, any museum class, located in the unit; OSM `tourism=museum` inside
the unit's boundary; Wikivoyage See listings of the unit's main article):

| Unit | Wikidata museums (with coordinates) | of them art museums | sitelinks ≥ 22 / ≥ 10 | OSM museums (with a Wikidata tag) | Wikivoyage See listings (with `wikidata=`) |
|---|---|---|---|---|---|
| Paris | 236 (220) | 63 | 30 / 71 | 146 (120) | 29 (1) on the city article, split into districts |
| Florence | 162 (137) | 50 | 17 / 35 | 110 (73) | 30 (30) |
| Berlin | 233 (214) | 39 | 25 / 58 | 247 (144) | 71 (63) on *Berlin/Mitte* |
| Kraków | 116 (116) | 31 | 3 / 13 | 89 (51) | 43 (0) on *Kraków/Old Town* |
| Lima | 30 (28) | 3 | 0 / 4 | 109 (35) in the metropolitan box | 99 (30) on *Lima/Central Lima* |
| Tbilisi | 32 (30) | 3 | 2 / 9 | 43 (25) | 54 (36) |
| Estonia | 346 by country (43); 46 by location chain | 1 | 5 / 22 | 350 (104) | Tallinn 36 (4), Tartu 28 (5) |
| Peru, by country | 187 (157) | 18 | 0 / 4 | — | — |
| Georgia, by country | 124 (82) | 9 | 5 / 16 | — | — |
| Poland, by country | 1,792 (1,769) | 185 | 14 / 64 | — | — |

Two things the yardstick already shows. A Wikidata *location chain* to the unit is not
guaranteed — Tallinn counts one museum through `located in the administrative territorial
entity` because Kumu (Q919611, 30 sitelinks) and its neighbours point at a second item
labelled "Tallinn" (Q4450503) that is not the city's item (Q1770) — so a country is read by
`country` (P17) and a city by coordinates inside its boundary, never by the chain alone. And the world
tier's line reaches almost nothing below Paris: 0 museums at 22 sitelinks in Lima, 2 in
Tbilisi, 3 in Kraków, 5 in all of Estonia — which is the case for the regional tier in one row.

### 7.1 National and regional registers — the regional tier's first choice

**France — *Liste des Musées de France* (Muséofile).** Ministère de la Culture; Licence
Ouverte 2.0; 1,217 rows, every one with latitude and longitude, 1,132 with a website; an id of
its own (`M0369`, musée de Montmartre), which Wikidata links as property P539 on 1,363 items;
Paris (département) holds 50 rows; the CSV is 281 kB, dated 2025-08-27, updated "punctually"
(the register itself at least yearly). The list is the *appellation* — a museum has applied
for and been granted the label under the Code du patrimoine — so the source carries its own
editorial cut. The list CSV has no theme column; the Muséofile base behind it has the thematic
domains, which is what tells an art museum from a history museum. **Scorecard**: completeness 2
(the labelled museums, with the rule written), identity 2, coordinates 2, names 1 (French),
signal 1 (the label), terms 2, access 2, cadence 1 — **13, adoptable**. On Wikidata 70 of
Paris's 236 museums carry the Muséofile id, so most rows will meet the world tier by an equal
item and the rest by coordinates and name. Verdict: world tier — no (no world signal); regional
tier — **yes**, the shape every other register is measured against.

**Poland — *Państwowy Rejestr Muzeów*.** Ministry of Culture and National Heritage, via
dane.gov.pl; CC0 1.0; a spreadsheet (xlsx, 2026-01-16) of 135 registered museums, 12 of them
since struck off; columns: name, postal code, town, street, organiser, dates of entry and
removal — no coordinates, no id but a running number, no Wikidata. Registration is a quality
mark ("a high level of merit … collections of significance for Polish culture"), so the source
*is* an editorial cut, and a narrow one: Kraków has 9 rows — the National Museum, Wawel, the
city's history museum, the archaeological, aviation, ethnographic and photography museums,
the Jagiellonian University museum, Manggha — against 116 museums on Wikidata and 89 on OSM,
of which 51 carry a Wikidata tag. **Scorecard**: completeness 2 (a stated subset with its
rule), identity 1, coordinates 1 (addresses), names 1, signal 1, terms 2, access 2, cadence 1 —
**11, adoptable**, with the identity work (matching 135 names to Wikidata items, which OSM's
tags already do for five of Kraków's nine) done once. Verdict: regional tier — **yes, as the
cut**; the wider enumeration (the ministry's second list of museums with agreed statutes, and
NIM's museum database) is the next candidate for the units the register leaves thin.

**Italy — *Luoghi della cultura* (Cultural-ON DBUnico 2.0).** Ministero della Cultura; CC BY
3.0; 6,603 visitable cultural sites — museums, libraries, archives, archaeological areas — in
eleven macro-categories, with address, province, coordinates, description and the supervising
authority, updated monthly through SPARQL endpoints at `dati.beniculturali.it` and
`dati.cultura.gov.it`. Both endpoints, and `cultura.gov.it`, refused or timed out from two
network vantage points on 2026-09-06, so Florence was not measured; the record is `looked-at`
with the counts owed. Verdict: regional tier — the strongest candidate on paper (typed,
coordinated, licensed, monthly), pending a day on which it answers.

**Peru — the ministry's museums directory and the *Registro Nacional de Museos*.** The
directory at `museos.cultura.pe` lists the 56 museums the Ministry of Culture administers —
state museums — with virtual tours and collection links but no addresses, coordinates, licence
or download; the national registry of public and private museums (2015) sits on the open-data
portal, whose host did not resolve from here on 2026-09-06. The case matters for what the
state's list cannot hold: Lima's museums a traveller goes to — the Larco Museum (18 sitelinks, the best known of
Wikidata's three art museums in Lima, tagged with its item on OSM), the Lima Art Museum (10,
untagged on OSM), Pedro de Osma — are private, and a state directory enumerates the state's
own. Verdict:
completeness 0 for the art-museums kind — **not a source of the regional tier on its own**;
the national registry is the candidate, to be measured.

**Georgia — the state register established by law, unpublished.** The law *On Museums* has the
Ministry of Culture register every museum; no public list of it was found. The Georgian
National Museum is an umbrella of the country's leading museums — the Janashia museum, the
Museum of Fine Arts, the Open Air Museum of Ethnography, the Museum of Soviet Occupation,
house museums — with one website, which is the Louvre problem of ADR-0023 one country over: an
umbrella is not the venue a traveller stands in.
Verdict: no native register readable → no regional tier for Tbilisi yet, beside what the
surroundings tier holds there (§ 7.4), and a curator's list; the record says so, so Tbilisi is not
searched again for a register until one is published.

**Estonia — statistics, a collections system, and an association.** Statistics Estonia counts
160 museums and 102 expositions in 2024 (table KU05) — the yardstick, not a list. MuIS, the
museum information system, publishes open data as RDF over persistent URIs, but of *collection
objects*, not of museums: it enumerates works, not venues. The Estonian Museums Association
keeps an alphabetical directory of museums; its terms and shape were not measured. Verdict: no
register found yet that enumerates *museums* with terms and coordinates; the association's
directory is the next candidate, then a curator's list.

**Germany — a statistical database, and a city portal.** The Institut für Museumsforschung
holds the addresses and collection areas of some 6,300 museums for the annual statistics; no
open dataset of it was found. Berlin's *Museumsportal* is § 7.3.

**National heritage registers — one connector shape (ADR-0256).** A heritage register adopted
for a kind is a source of its regional tier: its protection is the cut, a row finds its place by
the register's Wikidata property or arrives at the gate, and its movable goods and the
archaeological sites it does not say are open stay out. Adopting one is its record under
`docs/sources/heritage/` and a configuration, not a connector. The first chosen outside Europe is
Brazil's IPHAN register (`br-iphan-sicg`, 2026-12-13): 4,053 listed immovables, of which at least
1,181 are not on Wikidata as listed. The runner-up, Mexico's archaeological zones open to the public
(`mx-sic-zonas-arqueologicas`), has 195 rows.

### 7.2 Museum associations and umbrella institutions

A national committee of ICOM, a museums association (Deutscher Museumsbund, the Estonian
Museums Association), an umbrella such as the Georgian National Museum. They enumerate their
*members*, which is a bias the record has to state (a private house museum that never joined
is absent), and they rarely publish terms or coordinates. Verdict for every tier: a list a
curator reads and a way to reach a registry that is not online; a source only where the
directory is licensed and machine-readable, which none of the three looked at is.

### 7.3 Tourism boards' and city lists

*Museumsportal Berlin* lists 205 museums, memorials and collections of the city, 24 to a page,
with addresses, opening hours and an editorial description — an enumeration with the "worth
seeing" judgement built in, which is exactly the regional tier's shape. Its `robots.txt`
carries a content signal (`search=yes,ai-train=no,use=reference`) and disallows a dozen
named crawlers, and the page carries no licence: under the database right (§ 5) reading all 205 is extraction, so
the mode is *ask first*, and until asked the portal is a list a curator reads, not a source.
The same holds for a tourism board's "top museums" page anywhere: editorial cut 1, terms 0 or
1, access 1, and no identity of its own — the family lands between 6 and 10 (Berlin's portal
scores 10), and identity 0 makes the verdict `curator-list` whatever the total; it enters the
register as `looked-at` with the address to write to. Verdict: regional tier — **a cut worth having, on
permission**; world tier — no.

### 7.4 Global open data read per area — the surroundings tier, and the yardstick

**Wikidata by class within the unit.** Identity 2, coordinates 1–2 (137 of 162 in Florence,
220 of 236 in Paris, 43 of 346 in Estonia), names 2, terms 2 (CC0), access 2, cadence 2 — and
completeness 1 at best: it enumerates what
somebody wrote an item for, which in Lima is 30 museums against 109 on OSM. Its within-unit
signal is sitelinks ranked *inside the unit* (Tbilisi: Museum of Soviet Occupation 27, Art
Museum of Georgia 23, Simon Janashia Museum 20, the National Gallery 14 — the order a resident
would give), or local-language readership (2026-09-04: Kumu 1,889 Estonian views in twelve
months, the Niguliste Museum 406 with two sitelinks and no English article at all). With a floor
on the group for either signal it is the surroundings tier's source (§ 4) and scores 14 for a unit
like Tbilisi (13 until #807 measured readership as its signal). For
art museums that tier can also be cut by the *local fame* of the works a museum holds (below),
whose bar is set per language and needs no floor on the group, because it does not rank the unit's
museums against each other (ADR-0057, in draft). For places of the live kinds, the unit and the
signal were measured on 2026-10-31 over the 21 coverage surveys (ADR-0171): the unit was 50 km
around each place, and the signals are Wikivoyage's use and Wikipedia editions against the area's
best, which § 4's exception states. On 2026-11-02 the unit became the places of a place's own
density within 150 km (ADR-0181). A percentile within the country and local-language readership
both ranked below them. Verdict: world tier — the source it already is; surroundings tier —
**the source it is, read per area, with its coverage measured** (§ 4); regional tier — none, since
it is not native to a region (ADR-0178 decision 3).

Read *by class for the whole world*, rather than within a unit, Wikidata is now the world tier of
three kinds: art museums through the works they hold (ADR-0023), public art and monuments by the
sculptural and commemorative classes (#754), and places of worship through both at once — the
building's own fame and the fame of a work inside it, one source at one line (#753, ADR-0052;
[`wikidata-places-of-worship`](../sources/global/wikidata-places-of-worship.md) is the register's
first world-tier record).

**Wikivoyage See listings.** CC BY-SA 3.0; a listing carries a name, coordinates and, where an
editor added it, a `wikidata=` item — 30 of 30 in Florence, 63 of 71 in Berlin/Mitte, 36 of 54
in Tbilisi, 0 of 43 in Kraków/Old Town, 1 of 29 on the Paris city article, which is split into
twenty district articles. An editorial "worth seeing" cut by construction, in the unit's
guide, and the reason it is not the first choice: coverage depends on which editor last walked
the city, and share-alike on the text binds what is copied — the coordinates and the item are
facts, the description is not ours to store. Verdict: surroundings tier — **a cut, read per area,
where its `wikidata=` coverage is measured high** (ADR-0178 decision 3); never the description.

**OpenStreetMap through Overpass.** ODbL; the most complete *enumeration* of what stands —
350 museums in Estonia against the statistics office's 160, because a farm museum and a
school's museum room are `tourism=museum` too — with a Wikidata tag on 30 % (Estonia) to 82 %
(Paris) and pictures on almost none. Identity is the weakness (ids move on re-mapping; the tag
is the only stable one) and share-alike is the question (§ 5). Verdict: **the yardstick and the
finder** for every tier — what the unit holds that no register lists — and a source of rows
only once the ODbL question is answered for the catalogue as a whole.

**Wikipedia readership** enumerates nothing on its own. #807 measured it over September 2025 to
August 2026 on the museum import's own placement — 9,967 works at 1,005 venues — reading the
monthly pageview dumps, setting automated traffic aside against each edition's own share of
phone views, and — where the regional cut below asks who reads a work — treating a country
Wikimedia's reader-country data does not show as unobserved, never as unread
([ADR-0055](../decisions/0055-readership-is-read-from-monthly-dumps-and-an-unseen-country-is-unobserved.md)).
The world-tier door asks no country question at all. It serves art museums in two ways. Read in every language, it is a second door to the
world tier: a work below 22 sitelinks whose views reach the median of the world tier's works,
which this year adds 16 museums, from the Musée Fabre in Montpellier with Cabanel's *The Fallen
Angel* to the Norman Rockwell Museum with *The Problem We All Live With*
([ADR-0056](../decisions/0056-a-work-the-world-reads-opens-a-second-door-to-the-world-tier.md)).
Read in a country's own languages as *local fame* — a work's views over the median
views, in the same language, of the world tier's works — it is a candidate cut of the surroundings tier
above for art museums: at 1 or more it finds 171 candidate art museums, 168 of
them in 47 countries once the reader-country check has run, and Wikivoyage's See listings in
40 test cities name 40 % of them against 28 % of all candidates
([ADR-0057](../decisions/0057-a-work-famous-in-its-own-language-admits-its-museum-where-no-native-source-is-adopted.md),
in draft, and not built). Every arrival a run admits through the world-tier door waits for a
person, with its flags shown (decision 5 of ADR-0056). The door holds it itself, whatever the
source's gate (`requires_curation`), so a database built with its gates off admits through the
door what a gated one does
([ADR-0258](../decisions/0258-the-readership-door-holds-what-it-admits-whatever-the-sources-gate.md)). The bar sets itself per
edition: 48,983 views in English, 9,074 in Italian, 366 in Georgian. It reaches a museum through a famous work — the Art Museum of Georgia through the
Khakhuli triptych — and not a museum famous as an institution, such as the Frida Kahlo Museum or
the National Museum of Fine Arts in Buenos Aires. Of the 126 surveyed art museums the catalogue
missed on 2026-10-19, 119 hold no work any works-first reading can see: 58 are named by no item,
50 hold none at 10 sitelinks, and 11 hold a famous object the pool does not class as a work of
art (#870). A museum's own article, read in an official language of its country at three times
the median the world tier's art museums reach in that edition, reaches 53 of them and admits 34
museums no guide of the survey names, most of them museums of antiquities. A visitor count is
recorded for 19 of the 126, too few to be a door. The result for each museum, and the visitor
counts, are on #870. It is not adopted. A regional tier is read at more than one level: a
country and any division below it, each with sources of its own. A country can have several
languages, and nothing in the catalogue ties a region to the languages spoken in it yet (#809),
so a signal read by language waits for the catalogue to know them. Verdict: a signal — for the world tier's second door and for the surroundings tier's
cut — never a source of rows on its own.

### 7.5 Commercial catalogues and guides

Google Places is excluded by its terms for every tier and for curator screens (§ 5); the
Tripadvisor Content API forbids storing, combining and transforming what it returns, which is
everything a catalogue does; a printed guide (Michelin, Lonely Planet) is copyright and has no
data interface; a museum pass's list (the Paris Museum Pass names its venues) is a small
editorial cut whose terms are the pass's. Verdict: **no** as sources; a guide's list is what a
curator reads before writing their own.

### 7.6 What the rules choose among known places, for art museums below the world line

What the world tier holds there today (the development catalogue, 2026-09-06): Florence —
the Uffizi, the Galleria dell'Accademia, the Bargello, the Galleria Palatina; Berlin — the
Alte Nationalgalerie and the Gemäldegalerie, and nothing else; Kraków — the Czartoryski
Museum alone; Paris — the Louvre and its peers; Lima, Tbilisi, Tallinn, Tartu — nothing.

The table was drawn on 2026-09-06, when a global source read per unit was the regional tier's
fallback. Since ADR-0178 a row that chooses Wikidata or Wikivoyage read for the unit names the
surroundings tier's cut there, and the native register in the same row is the regional tier's;
the two stand side by side.

| Unit | The rules choose | The rules refuse | The known place that decides it |
|---|---|---|---|
| Paris | Muséofile's 50 Paris rows (the source scores 13), to be filtered to the art domains of the Muséofile base — the list CSV carries no theme | OSM as rows (share-alike); the city article of Wikivoyage (1 of 29 items) | musée Zadkine, M1115 — a Musée de France no world line reaches |
| Florence | Luoghi della cultura, once it answers; until then Wikivoyage's 30 fully-itemed listings as the cut over Wikidata's 50 art museums | a lower sitelinks line (17 of 162 museums at 22) | the Museo Stibbert — 11 sitelinks, on the guide's list with its item, not on the world's |
| Berlin | a register to be found (IfM's database is statistics); Museumsportal's 205 on permission; Wikidata's 39 art museums with Mitte's 63 itemed listings as the cut meanwhile | scraping the portal against its signal | the Berlinische Galerie — 21 sitelinks, one short of the line, the city's own museum of modern art |
| Kraków | Państwowy Rejestr's 9 as the cut, identity through OSM's Wikidata tags | OSM's 89 as rows | Manggha — registered by the state since 2013, 13 sitelinks, below any world line |
| Lima | the national registry (unmeasured); until then Wikidata-per-unit (30 items) plus Central Lima's 99 listings, with a curator's cut | the ministry's 56 state museums alone | the Larco Museum — private, absent from the state's list |
| Tbilisi | Wikidata-per-unit ranked by sitelinks (32 items, 30 with coordinates) plus a curator's list | waiting for a register the law names and nobody publishes | Art Museum of Georgia, 23 sitelinks; the Georgian Museum of Fine Arts, 11 |
| Estonia | the association's directory, to be measured; Wikidata by `country` (346, 43 with coordinates) ranked by Estonian readership | OSM's 350 as rows; the location chain (46) | the Niguliste Museum — 2 sitelinks, 406 Estonian readers, Notke's *Danse Macabre* |

Every row above is a decision the rules make with the numbers of one day. A native source that
scores higher, once found, fills the regional tier beside what the surroundings tier holds there,
and replaces only the native choice it outscores — which is the point.

---

## 8. The queries behind § 7

Recorded so the numbers can be re-taken. Everything above the readership line was read on
2026-09-06; the readership line records its own dates.

Wikidata, museums located in a unit (QLever's Wikidata endpoint, `https://qlever.dev/api/wikidata`;
the Query Service timed out on the same pattern that day):

```sparql
PREFIX wd: <http://www.wikidata.org/entity/>  PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX wikibase: <http://wikiba.se/ontology#>  PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
SELECT (COUNT(DISTINCT ?m) AS ?n) WHERE {
  ?m wdt:P31/wdt:P279* wd:Q33506 .      # any museum class
  ?m wdt:P131* wd:Q31487 .              # Kraków; a country reads wdt:P17 instead
  ?m wikibase:sitelinks ?sl . FILTER(xsd:integer(?sl) >= 22)   # one band at a time
}
```

The art-museum subtree is `wdt:P31/wdt:P279* wd:Q207694`; coordinates `wdt:P625`; the
Muséofile link `wdt:P539`.

OpenStreetMap (Overpass, `https://overpass-api.de/api/interpreter`, one unit per call, fifteen
seconds apart):

```
[out:json][timeout:120];
area["wikidata"="Q31487"]->.a;
nwr["tourism"="museum"](area.a);
out tags;
```

Lima's boundary relation was not found by its item, so its box was
`(-12.25,-77.20,-11.85,-76.80)`.

Wikivoyage: `https://en.wikivoyage.org/w/api.php?action=parse&prop=wikitext&format=json&page=<title>`,
listings counted as `{{see … }}` templates across lines, `wikidata=` and `lat=` read from them.

Muséofile: `https://www.data.gouv.fr/api/1/datasets/liste-des-musees-de-france/` names the CSV;
Poland: `https://api.dane.gov.pl/1.4/datasets/4345/resources` names the spreadsheet.

**Readership** (#807, read 2026-09-10 and 2026-09-11; ADR-0055). The pool and its placement came
from the museum import's own stages — `collectWorks`, the art test and `selectTier1` — run
through a bare SPARQL runner, plus every artwork of 4–9 sitelinks with a location or collection
statement, read on QLever. Compare sitelinks through `xsd:integer(?sl)`: the uncast comparison
returns zero rows and no error. Views came from the monthly user dumps,
`https://dumps.wikimedia.org/other/pageview_complete/monthly/YYYY/YYYY-MM/pageviews-YYYYMM-user.bz2`,
read as a stream (`curl | bzip2 -dc | filter`, two months at a time, under `set -o pipefail`).
Check the downloaded size against the server's `Content-Length` before reading it: Wikimedia
publishes no checksums, and the counts below are a sanity check on top, not the control.
A line is `<edition>.wikipedia <title> <page id or null> <access method> <month total> <days>`,
where each day is a letter followed by its count: `A` to `Z` for days 1–26, then `[`, `\`,
`]`, `^` and `_` for days 27–31. A title appears raw, percent-encoded and as `%uXXXX`, in three
rows that are decoded and summed. A month under 50 million lines or 80 editions is a stream that
stopped. Automated traffic is set aside per work and edition: a pair with 5,000 views a year or
more whose phone share differs from its edition's own yearly share by 2.5 or more in log-odds
does not count. Redirects came from the Action API (`prop=redirects`, fifty titles a call, sent as POST:
fifty non-Latin titles in a URL answer HTTP 414). Readers by country came from Wikimedia's
differentially private daily files under
`https://analytics.wikimedia.org/published/datasets/country_project_page/`: country, ISO code,
project, page id, title, Wikidata item and a noisy count, with the release thresholds in its
`00_README.html`. Visitors are Wikidata's `P1174`; the precision check read the `{{see}}`
listings of 40 Wikivoyage city articles and up to eight district articles each, as above.

---

## 9. What revises these rules

This document was written before any regional source was adopted, and each first adoption is
expected to rewrite part of it:

- **The first register adopted** (#628, Muséofile or Luoghi della cultura): the scorecard's
  lines (11 and 8), the cut rule for a source with its own label, and how the regional rows meet
  the world tier's in practice — § 6.2, § 1, § 7.1.
- **The first kind whose surroundings tier reaches art museums** (Tbilisi or Lima): § 4's three
  conditions and the floor, and what the curator's cut looks like on a screen — § 4, § 7.4. A
  global source read for the area is the surroundings tier since ADR-0178, which for Wikidata
  ADR-0171 built.
- **The first source read from documents with a model**: § 6.2's access modes and the shape of
  the proposal the gate receives.
- **The first curator list**: what the curator screen asks for and how a curator's tier is
  recorded.
- **The first non-museum kind** (the public art the world's line does not reach; churches with works, #753):
  whether the scorecard's criteria are the kind's or the family's. **Answered** by the
  places-of-worship adoption — the family's, with two criteria read on their world-tier sense;
  see the log row below.

Changes are logged here:

| Date | What changed | Why |
|---|---|---|
| 2026-09-06 | First version (#799) | The rules before the first adoption |
| 2026-09-08 | First non-museum kind (#753, ADR-0052): the scorecard's criteria held for a world-tier source read on the world-tier reading of Signal and Completeness; the two doors are one source | Places of worship adopted `wikidata-places-of-worship` — the criteria are the family's, not the kind's, and § 6.2's wording, which is the regional tier's, needed reading rather than rewriting: Signal 2 is a signal comparable across the world, Completeness 2 is a stated subset with its rule written. A place admitted for its own fame and one admitted for a work it holds are two admissions of one source at one line, so they are one record, not two |
| 2026-09-11 | Wikipedia readership measured for art museums (#807; ADR-0055, ADR-0056 and ADR-0057, in draft): § 7.4's readership verdict, § 8's readership line, and the by-class record's signal scored 2 | The within-unit signal § 7.4 named was measured over a year on the import's own placement: read from the monthly dumps, it opens a second world-tier door on views in every language, and as local fame it cuts the fallback of a country with no native source |
| 2026-09-13 | A kind may read a museum's **nature** as its admission signal, and may read it from a second source beside the classes of the first — English Wikipedia's categories beside Wikidata's classes; and one source row may state **two lines**, one for its places and one for the objects inside them (#581, ADR-0058) | Archaeology admits a museum for what it is about rather than for what it owns: the class tree says nothing archaeological about the British Museum, the Pergamon, the Bardo or the Museo del Oro, while the editorial category `Archaeological museums in …` sits on all four, so § 2's "one signal" is one *question* — what is this place about — that two sources may answer. And a find carries fewer Wikipedia articles than the museum showing it (56 holders at 22 sitelinks, 78 at 18 on the survey's widest reading), so a second, lower pair of numbers on the source row cuts the finds where one line would either lose the museums that enter for one of them — Delphi at 15 sitelinks for the Charioteer, Olympia at 17, Heraklion at 21 — or widen the places into their long tail |
| 2026-09-13 | An editorial **category tree** may be adopted as a world-tier door in its own right, gated by a class and by the line: § 2's "one signal" may be entered as well as tested, and a source that enumerates by shelf rather than by class gets a record of its own (#581, ADR-0058 decision 2) | English Wikipedia's `Archaeological museums by country` names the museums no class names — the Bardo, the National Museum of Iraq, the Museo del Oro, the Pergamon — and dry run 113 admitted 31 museums through it that the classes and the finds pool together could not reach, only 6 of them in an anglophone country. An editorial shelf holds the dig beside the building (27 of the 75 members at or above the place line carry no museum class at all), so a door of this family needs two guards a class door does not: a class test on what walks in, and the kind's own line deciding which refusals are worth naming |
| 2026-09-13 | Share-alike is no longer an unanswered `hold` for OpenStreetMap: § 5 and § 6.2 now name the terms on which OSM may be read (ADR-0059, #581) | OSM is the only source that says what stands on the ground — Wikidata's site tree cannot tell Athens from Pompeii — and the licence question had been open since ADR-0002. It is answered by keeping what is taken from OSM separable with its provenance, offering that part under ODbL, and showing the credit; the register's OSM record moves from `hold` to a verdict on its merits when a connector is written from it |
| 2026-10-25 | Share-alike is answered for UNESCO's `whc001` too: § 5 and § 6.2 name it beside OpenStreetMap (ADR-0149, #2010) | The UNESCO run copied every property's CC BY-SA description with no credit and predated the register; the maintainer chose to keep the text, credit it where it is shown and keep the UNESCO part separable, as ADR-0059 does for OSM |
| 2026-10-31 | § 4's exception names the unit and the cut of Wikidata read per unit: 50 km around each place, Wikivoyage's use or Wikipedia editions against the area's best, a floor on the area's places, and an article in two languages (ADR-0171, #2154) | The country percentile of #761 carried Wikidata's density into the cut, and local-language readership, the signal § 4 named, ranked below Wikivoyage's use in every unit measured |
| 2026-11-02 | § 11: the six place kinds' world tier admits at three quantiles of each kind's own pool, every parameter of both tiers lives in one register with its derivation, and a parameter moves only by the four steps of ADR-0175 decision 5 (#2177, #2251) | Each kind had carried its own picked line, sitting between the top 1.7 % and the top 5.6 % of its pool for no stated reason, and a count drifts as Wikipedia's readership falls |
| 2026-11-02 | § 1, § 4, § 7.4, § 11: three tiers — world, surroundings, regional; ADR-0171's 50 km cut is the surroundings tier, and a global source read per area is no longer a regional-tier source | ADR-0178: the cut read as a kind's regional tier while no native source was adopted for it |
| 2026-11-02 | § 1, § 4, § 7.4, § 11: the surroundings tier's unit is the places of a place's own density within 150 km, the Wikivoyage test passes at a quarter of the reference and the readers test at one and a half times it (ADR-0181, #2297) | A fixed 50 km circle measured a place on a dense core's edge against the core, or gave an emptier region too few places; the shares moved demand more than any shape did |
| 2026-11-30 | § 1, § 4, § 9, § 10, § 11: no place carries the Iconic badge; the tier that admitted a place is its membership's typed column, and a run's bars are its own, in tables of their own (#2650, ADR-0225 decisions 12 and 13) | The badge was written on memberships and shown on none; the tier and the bars were keys of JSON that no type held |

## 10. Out of scope

Adopting any source (#628, #581, the public-art regional tier); the list of sources per unit
(each kind's issue fills the register); thresholds per kind and the exact within-unit signal per
source (#628's slices; for the place kinds of Wikidata, § 11 and its register are where they
stand); the Pilgrimage badge (#808); which languages a region reads (#809); the curator screen for tier; any code for the register, which arrives with the first sync that
reads it.

## 11. The place kinds' admission frame, and how a number of it moves

Read this before moving any number the place kinds of the place pass admit by: Public art,
Monuments & memorials, Places of worship, Towers, Bridges & engineering marvels, Squares &
streets, and Skyscrapers ([ADR-0175](../decisions/0175-a-place-kind-admits-by-quantiles-of-its-own-pool.md)), and
Archaeology's sites
([ADR-0179](../decisions/0179-archaeologys-sites-admit-by-the-frame-and-its-surroundings-tier-asks-the-map-for-a-ruin.md)).
The review that derived the frame is
[2026-11-02 — One admission frame for the place kinds](../research/2026-11-02-one-admission-frame-for-the-place-kinds.md),
and Archaeology's measurement at its shared levels is
[2026-11-02 — Archaeology's sites in the admission frame](../research/2026-11-02-archaeologys-sites-in-the-admission-frame.md).
Archaeology's museums are not in the frame: they are admitted works-first, at the source's line
(ADR-0058).

### 11.1 The frame

**The pool.** A kind's pool is every item of its classes with a point and at least three
sitelinks of any Wikimedia site, whatever its Wikipedia editions, that the kind's own rule
passes. It is read from the local Wikidata subset at every run (`PlaceKind.admissionPool`,
`backend/src/services/sync/places/gather.ts`). Three sitelinks is the floor the review's extract
read the candidates at, so the bars below are the review's quantiles; without it the pool is the
surroundings tier's whole pool, most of it read in no Wikipedia, and the bars collapse
([ADR-0176](../decisions/0176-a-place-kinds-pool-starts-at-three-sitelinks.md)). A row the kind
holds counts in the pool when a class question of the kind names it at the floor; one only asked
for by id, or named only by an entrance, is decided by the bars but does not set them. A run on the live service
reads no pool: then nothing new enters and every place the last run admitted keeps its place.

**The world tier.** A candidate enters when it reaches any one of three bars, each a quantile
of the kind's own pool, recomputed from the pool at every run (`worldBars.ts`):

- the pool's 97th percentile of Wikipedia editions;
- its 98th percentile of readers a year;
- its 90th percentile of readers, when at least one Wikivoyage edition uses the item or it
  carries an Atlas Obscura place ID (`P7772`).

A quantile is read the way the review read it: the values sorted ascending, and the value at
`round(q × (n − 1))`. A place the last run admitted stays while it reaches 0.8 of any of the
three bars. The run's log names the three bars it used, as numbers, for each kind.

**Over time.** The bars are recomputed from the pool at every run, so their numbers follow the
year's readership. The quantile levels and the stay share are values of the register, and they move
only by § 11.3's method: no schedule re-derives them and no run moves them. The evidence that the
levels held as readership drifted is
[2026-11-02 — The admission frame over two readership years](../research/2026-11-02-the-admission-frame-over-two-readership-years.md).
It compares the years ending 2025-09 and 2026-09 at ADR-0175's point. Quantile bars changed 10.6 % of
the admitted set, and bars frozen as numbers changed 11.3 %. The stay at 0.8 brought it to 5.6 %.
Survey recall and calibration recall held on both years. That reading predates the neighbourhood of ADR-0181,
and it read the surroundings tier's floors as numbers. They are now the readers of a fixed rank
among the year's items ([ADR-0184](../decisions/0184-a-readers-floor-is-the-readers-of-a-fixed-rank-among-the-years-items.md)): the floor follows the level of readership. Derived on the
earlier year at 3,000, the rank reads 2,728 on the later one, the 9 % the tier's places fell at the
median, and holds the count of items over it.

**What a run cannot read** it takes as last read, never as zero (ADR-0175 decision 6,
`places/worldMemory.ts`). Three rules:

- **No readership year.** The run admits by the readers' bars of the source's last live run that
  read a year, and by each place's readers as last read; the editions bar is its own, since the
  editions are read with the pool. Every place run writes the bars it admitted by as its own, with
  the pool they were measured on (`experience_sync_pools`, with the year they were read over, and
  `experience_sync_bars`, `keepWorldBars`), and a run without a year names the run whose bars it
  kept (`readers_kept_from_sync_log_id`). Each membership's readers are the crowding step's
  (`membership_fame.readers`), which keeps a signal whose source is not in place as last measured
  (ADR-0172) and dates each reading (`readers_read_at`): the zero a membership is ranked at before
  its first reading is no reading. A place no year was ever read for is unknown: nothing new enters
  by readers, and a held one keeps its place with a note (`keptNote`); so does every held place
  while no run of the source has read a year, when the editions bar alone admits. A held place
  under every bar by what was last read falls, and its reason says *as last read*. The Atlas Obscura
  listings are asked of the places whose readers, read this year or last, could clear the third bar.
- **No Wikivoyage usage build.** Whether a guide uses a place is as last read
  (`membership_fame.guide_editions`, dated by `guides_read_at`); a place no build was read for is
  unknown, and a held one the third bar would decide keeps its place. An Atlas Obscura listing is a
  statement of the item the run reads with it, so a run that reads the item reads its listing.
  The surroundings tier reads the same memory (`surroundingsArrivals`, handed the source's
  `WorldMemory`): its Wikivoyage test cannot be read, since its reference is the neighbours' guides,
  so nothing new enters by a guide and a new tunnel, dam, lock or bridge does not enter at all, save a
  bridge whose heritage designation holds; a held place
  that passes no other test keeps its place where a guide used it when last read, or where no build
  was ever read for it, and falls by the tests it read where none did. A held tunnel, dam, lock or
  bridge (a bridge also by its heritage designation)
  stays by its guide as last read the same way: the Finse Tunnel and the Eschbach Dam, held by the
  guides alone, keep their places. The pool says the build is missing (`SurroundingsPool.unreadGuides`),
  and the tier's line says its guides were read as last read.
- **A tier the run did not read** leaves that tier's memberships as they stand: nothing is marked
  missing (the place sources are ranked, so missing detection never runs on them), the sweep spares
  the tier (`FetchResult.spareTier`), and a refusal the world rule names of a row the unread tier
  holds is dropped, so it waits for the run that reads its tier (`mergeSurroundings`). A run on the live
  service reads no pool, so nothing new enters the world tier and every held place keeps its place.

The run's line names the bars it used and says which it kept and why (`barsLine`). Arrivals of
the world and surroundings tiers are gated as each kind gates them.

**The kinds' own entries** stand beside the bars: a place of worship admitted for a work it holds
(ADR-0052), Public art's street-art places (#2035) and the digs OpenStreetMap names that no class of
Archaeology reaches (ADR-0060). They are not fame lines.

**The surroundings tier** is ADR-0171's cut with the parameters ADR-0175 decisions 2 and 3
derived and the neighbourhood and shares ADR-0181 measured, on for the place kinds of this section since #2252
(`SURROUNDINGS_CUT`, `places/surroundingsCut.ts`). A candidate the world bars left out is measured
against its neighbours: the places of the live kinds within 150 km, museums included, whose
density is within a factor of 4 of its own, a place's density being its distance to its
20th-nearest place of the pool (`places/surroundingsNeighbourhood.ts`). A monastery 95 km from the
Kremlin is measured against the Moscow region's places, not against Moscow's core. The reference of
each test is the median of the ten best neighbours. It enters with at least two Wikipedia editions
and the year's readers' floor when one test passes. The floor is the readers of the 889,568th most
read item that year, 3,000 on the year to September 2026 ([ADR-0184](../decisions/0184-a-readers-floor-is-the-readers-of-a-fixed-rank-among-the-years-items.md), read with the pool's year,
`SurroundingsPool.minReaders`):

- **Wikivoyage:** the editions that use it reach a quarter of the reference, in an area of at
  least 5 places;
- **Editions:** its Wikipedia editions reach the reference, in an area of at least 25 places;
- **Readers:** its readers reach one and a half times the reference, in an area of at least 25
  places.

**In an area of fewer than 25 places** the editions and readers tests are still read, down to 5
places, at a line raised by the square root of 25 over the area's places
([ADR-0266](../decisions/0266-a-thin-group-raises-the-surroundings-tiers-editions-and-readers-lines.md),
`thinGroupMinimum` and `thinGroupExponent`): 1.02 times the line among 24, 1.58 times among 10 and
2.24 times among 5. One neighbour more or less moves the line a little; it no longer takes a city's
cathedral from measured to not measured. Among 5 places a place must reach 2.24 times its group's
median, so the fifth church of five is still not a top, while the Basílica of Higüey, the national
shrine, enters with 10 editions against a line of 3.35. Under 5 places no test but the venue test reads
(`too-few-neighbours`). A held place stays at 0.8 of the raised line, as it does of the whole one.

A tunnel, a dam, a lock or a bridge enters only when a Wikivoyage edition uses it, a bridge also
when a heritage designation holds (the Luding Bridge, #2324). A place the tier holds
stays while it keeps two editions, reaches 0.8 of the floor (2,400 on that year) and passes one test, the readers test
read at 0.8 of its share (1.2 times the reference), the editions test at 0.8 of its reference (ADR-0187)
and the guides' whole; a tunnel, dam, lock or
bridge stays only while a guide still uses it (a bridge, or its designation). With no year of readers the tier is not read and its places keep their standing;
with no Wikivoyage usage build it is read, and the guides of the places it holds are as last read (above). Its arrivals
are gated as each kind gates arrivals.

**What a curator reads of it.** The reason a run writes keeps, for each test it read, the place's
figure, the median of the best around it, the line and the best place within the radius by that
figure, named as the run saw it (#2783, `nearbyTopKeys` in `@tyr/shared/admission`;
`docs/tech/experiences.md` § The surroundings tier from the gather). A place's card draws each
nearby test as a strip from 0 to that place, with the median and the line marked on it, so a local
line is read on a local scale: a church in Segorbe is drawn against the best known around Valencia,
not against Hagia Sophia, the kind's best in the world, which only the world strips run to.

Archaeology's sites ask two things more of the surroundings tier, and of it alone (ADR-0179,
`archaeology/surroundingsSites.ts`): **the map shows the place** — an OpenStreetMap object carrying the
item that the site rule reads as a ruin or a dig, or as the village it lifts a dig over — and **a part
of a place the kind holds is not a place of its own** — no `P361` naming a place Archaeology holds or
admits in the same run. Together they bring the noise among the additions from 10.2 % to 3.5 % and
leave calibration recall at 0.876; on the world tier they would cost Palenque and Calakmul, and Giza, Karnak
and Stonehenge.

A site the World Heritage List inscribes is read twice more ([ADR-0185](../decisions/0185-archaeology-reads-a-world-heritage-listing-as-a-mark-and-as-the-map.md)). In the world tier the
listing is a guide's mark, so the readers' bar of a marked place applies (Qaryat al-Faw, Liangzhu,
Tyre). In the surroundings tier the listing stands in for the map, unless a place the kind holds or
admits is part of it (`heldPartsOf`, `P361` or `P527` off the subset): Sabratha and the Moidams of
Charaideo enter, and Mérida's listing beside the theatre the kind holds does not. Neither door opens
for an archaeology museum, an old town or a part of a place the kind holds (`listingOpensTheDoors`).
A site the map shows neither by its item nor by a listing passes where a ruin or dig is mapped within
2 km under its name, without its item (`namedRuinsNear`,
[ADR-0188](../decisions/0188-a-ruin-mapped-near-a-site-under-its-name-shows-the-site.md)): on a
sample of the refused, it returned 16 of 38 ruins and none of 24 wrong places.
A site already held, in either tier, also stays while the object that once showed it is still mapped as a
ruin or a dig, whatever its name or item now (`keptObjectsOf`,
[ADR-0359](../decisions/0359-a-site-stays-while-the-map-object-that-showed-it-is-still-a-ruin.md)); so does
one a run refused for want of a ruin, if no curator has had their word.

### 11.2 The register

Every number of the frame lives in one module,
`backend/src/services/sync/places/admissionRegister.ts`, and nowhere else: `WORLD_REGISTER`,
`SURROUNDINGS_REGISTER` for the surroundings tier, `ARCHAEOLOGY_SURROUNDINGS_REGISTER` for
Archaeology's conditions on that tier (the map, a held place's parts, a World Heritage listing for
the map) and `ARCHAEOLOGY_WORLD_REGISTER` for its listing as a mark in the world tier. Each parameter carries its value, the one sentence that says how it was
derived, the evidence (the report and its section) and the date. The register holds the frame's
parameters and no value per kind (#2321). The runs read the values (`WORLD_FRAME`,
`SURROUNDINGS_CUT`) and write the bars each run admitted by as its own (`experience_sync_pools`,
`experience_sync_bars`). The coverage report reads a kind's editions bar from there, its
last live, closed run that read its pool (`world_editions` in `catalogueCoverage/reportQueries.ts`;
a run that read none keeps its places by the bars last read, ADR-0175 decision 6), so a new kind's
line appears with its first run and no register edit; a kind that has not run has no line, except
Archaeology, which keeps its museums' line. A survey
entry carries its editions and no readers, so a top under that bar may still enter on its readers.
The types the surroundings tier asks a guide of (`guideForTypes`) are typed by Bridges & engineering
marvels' declared vocabulary (`@tyr/shared/placeTypes`), so a type it names that the kind does not
declare fails the build. No kind module declares a
line of its own, and a kind that enters later takes the shared levels and is measured on its own
calibration list before its first run (ADR-0175 decision 4).

### 11.3 How a number moves

A parameter changes in four steps, never fewer (ADR-0175 decision 5):

1. **The frozen metrics** on the sixteen development regions, read on what the catalogue shows
   after the display rule (ADR-0172, ADR-0173): survey demand, calibration recall, judged noise, load
   and the share outside Europe, per kind and per region, never as one score.
2. **The frontier** of survey demand, calibration recall, outside Europe, load and judged noise over the
   candidate values.
3. **A point chosen by a rule the maintainer states.** The rule of 2026-11-02: calibration recall at 85 %
   or more, the judged noise at 7 % or less, and of those the fewest places.
4. **One read of a control group no tuning has read**, where the change is adopted only if it
   improves the control figure. A control group read once is spent: the next change needs its
   own.

A candidate value is tried with a dry run of its kind alone (*Preview <kind> alone* on the pass's
card, `SyncRunOptions.alone`, `docs/tech/experiences.md` § Several kinds from one gather): the gather is read
whole and only that kind works out its changes, in minutes rather than the whole pass's
three quarters of an hour. A second dry run on the same builds, admitted rows and code reads the
gather and the surroundings pool kept from the first (ADR-0196), and its closing line says so:
the dry run of the whole pass after a one-kind dry run of the same head, say. A change to a
kind's verdict, exceptions or world bars, or to a number of this register other than the pool's
floor (`poolSitelinks`), keeps the gather of places and makes the pool again; a change to what the
gather asks (a class, an entrance, an edition, the pool's floor) makes both again (ADR-0209).
Before the change merges, one dry run of the whole pass shows that no other kind moved with it.

**Adding a kind, or changing a kind's classes, moves the other kinds' surroundings lines.** The
surroundings pool is every live kind's items (ADR-0171), so a new kind's places become every other
kind's neighbours. They change who counts as a neighbour, the best ten around a place and how far its
group's size raises its line. The Skyscrapers kind merged without this check: its first runs refused 28 records of
other kinds and admitted 8. Among them were the cathedral and the main square of Santa Cruz de la Sierra,
whose group fell from 28 places to 24, under the floor that then closed the editions and readers tests
(#3095, #3094; ADR-0266 raises the line there instead). So a pull request that adds a kind, or changes the classes of one, runs the dry run of the
surroundings pool and carries the table it prints, in the section *What it did to the lists* beside the
comparison with the lists (`docs/tech/development-guide.md` § What a changed rule did to the lists):

```bash
# A new kind: this checkout's pool without the classes of the kind its source fills, against the whole pool
npm --prefix backend run surroundings:dry-run -- --without <source id>
# A kind's classes changed: save the base checkout's members, then compare the branch's against them
npm --prefix backend run surroundings:dry-run -- --save-members /tmp/members.json        # on the base
npm --prefix backend run surroundings:dry-run -- --before /tmp/members.json --changed <source id>
```

It builds the pass's pool twice with the pass's own code (`places/surroundingsDryRun.ts`): the gather of
places, the pool's members and build, and each source's cut (`PassKind.cuts`, `cutStandings`). Each
cut reads the catalogue as the next run would: the rows the world tier admits, the rows the
surroundings tier holds and what the source last read. It writes nothing. Its connection takes the
role `pg_read_all_data`, which reads every table and writes none: a read-only transaction would also
refuse the temporary table the pool is built in. It runs from a checkout whose `.env` names the
development database, never inside the stack's backend container. Both pools are whole, which took
19 minutes and 2.3 GB of memory at its peak on 2026-12-17. That is a heavy run on the development
stack, so the branch asks the dev stack's keeper for it before the pull request opens ([ADR-0223](../decisions/0223-a-queue-keeps-two-pull-requests-open-at-most-and-the-dev-stacks-keeper-holds-no-queue.md)
decision 2), and the table it prints goes into that section. It holds the copies it reads for as
long as it reads them, as the place pass does (`holdCopiesForReading`), so a newer subset or
readership year cannot land between the two pools and pass for the change's doing. Members saved
with `--save-members` name the subset dump they were read from, and `--before` refuses them on a
checkout that reads another, since the two runs are two processes the hold cannot span. A pool that was
not read, such as one with no year of readers in place, stops it with the reason. Run on 2026-12-17
with `--without 13`, the source that fills Skyscrapers, it found the same 28 records leaving and 8 entering that the kind's first runs had caused, and the
same two pool sizes.

The table has one row per place of another kind whose standing in the cut moves. Each row gives the
place and what the catalogue holds of it, whether it leaves or enters, and the cut's reason before
and after. It also gives the neighbours counted, each test's figure with its line before and after,
and the best place around by readers after. A record that moves changes at the next run. A place no record holds
is put to its kind's rule first, which may refuse it. Read the rows as a traveller would: a district
temple that one Wikivoyage edition names leaving is the cut at work, and so is a place whose line rose a
little because its group shrank, while a city's cathedral leaving is a finding for the maintainer before
the change merges.

Every place run also keeps the surroundings pool it read as its own (`experience_sync_pools`, tier
`surroundings`, `keepSurroundingsPool`), its size and its readers' year, so one run's pool can be
compared with the next.

The new value goes into the register with its new derivation, evidence and date, and the
evidence is a report under `docs/research/` that an issue or an ADR cites. The harness the review
used, and the commands that rerun it, are in the report's § How to rerun.

