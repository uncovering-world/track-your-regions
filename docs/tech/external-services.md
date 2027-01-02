# Outside services: the register (#1308)

Every outside service the backend, the browser or a repository script calls, with the rules its
operator publishes, the code that calls it, and whether that code keeps them. Check a service here
before adding a call to it, and add its line before the call lands.

**How a call is judged.** [ADR-0148](../decisions/0148-a-documented-api-is-used-under-its-operators-rules-and-page-reading-under-robots-txt.md)
sets the rule, and #2003 adds to it:
- A documented API is used under its operator's rules: rate, parallelism, identification, caching,
  attribution, bulk use. A `User-agent: *` group in the host's `robots.txt` is addressed to
  crawlers and does not decide a documented API's use.
- A group naming `TrackYourRegionsBot`, or a usage signal (`Content-Signal`, `Content-Usage`), is
  binding. `services/robots/robotsSignals.ts` `assertRobotsAllow` reads both before a program's
  call.
- A program fetching a site's pages is a crawler, and follows the site's `robots.txt`.

Every outbound User-Agent is built in `backend/src/config/userAgent.ts` (`userAgent()`; `bot: true`
for a program, `linkCheckUserAgent()` for the website check). The exceptions are named below. The
sites a catalogue-coverage *survey* reads are a separate register: `docs/sources/site-access.md`.

**Which route.** A bulk read comes from a public dump, and a live service answers only small,
interactive or fresh questions (ADR-0101, Epic #1312). Each service below says which route the
product takes and why.

**How an answer is read** (#3389). A service's answer is data from somebody else's server.
`services/outsideAnswer.ts` is the one place the backend reads one whole. A client hands it the
response with three things:
- *The service's name.* It opens the message of every refusal.
- *The most the answer may hold.* `ANSWER_MEGABYTES` lists the sizes, each with its reason. The bytes
  are counted after decompression, as they arrive. Past the limit the rest is not read.
- *A schema of the fields it reads*, declared beside the client. Fields it does not name are dropped.
  A field the service may leave out is optional.

An answer that does not fit is an `OutsideAnswerError`: not JSON, another shape, too large, or a
refusal sent as an answer. Its message names the first path that did not fit and never the value
found there. Nothing of the answer is used, and it is not asked for again, since the service would
send the same. Two kinds of answer are asked again when they are not JSON, as an error page may
pass: the Wikidata Query Service's, and the Action API's in the children review and the coverage
`lookup`.

A run meets such an answer as it meets an outage. The step that asked fails and names the service,
or the value is read as *not read this time*. It is never read as "there is none": no place is
marked missing, no stored credit is dropped, and no map file or marker is remembered as absent.
Where the step cannot go on without the answer, the run of that one kind ends, and a pass goes on
to the next kind (`runSyncPass`). On the local copies that is Archaeology alone: the map.

Three readers stay outside it. A dump is streamed to disk (`services/dumps/`), the website check
reads no body, and the language models are asked through their own SDKs. The lint refuses a body
read anywhere else (`OUTSIDE_ANSWER_RULES` in `backend/eslint.config.mjs`), save in the clients of
this product's own services: cv-python and the product's API.

Every policy page was read on **2026-11-04** unless a line says otherwise. Rules are paraphrased;
the policy page is the authority.

## Summary

| Service | Route | Complies | Open |
|---|---|---|---|
| Wikidata Query Service | live, small; bulk from the subset | yes (#1307) | — |
| Wikimedia Action API (Wikidata, Commons, Wikipedia, Wikivoyage) | live, small; the API contract lane reads its routes once a run | yes, within one process | — |
| Commons thumbnails (`Special:FilePath`) | browser | yes | — |
| dumps.wikimedia.org | dump | yes | — |
| maps.wikimedia.org geoshapes | none since #2084 | — | — |
| Nominatim | live, interactive; the API contract lane reads two routes once a run | yes | — |
| Overpass API and its mirrors | live, fallback | yes | — |
| QLever (OSM planet) | live, small batches | yes | — |
| tiles.openfreemap.org | browser: near on the traveller's map, always on the curators' and administrators' maps | yes | — |
| tiles.maps.eox.at (EOxCloudless) | browser, on a curator's switch | yes (non-commercial, credited) | — |
| planet.openstreetmap.org | dump | yes | — |
| data.unesco.org (`whc001`) | dump: one export a week, kept as a local copy | yes | — |
| Jev (TypeSafe) | live, keyed | yes | — |
| OpenAI | live, keyed, admin and the monuments' run | unverified: the usage policies are unread | a person reads them |
| Anthropic (Claude) | live, keyed, the monuments' run | unverified: the usage policy is unread | a person reads it |
| Place websites (the review card's check) | live, per card | **gap** | #2354 |
| Have I Been Pwned (Pwned Passwords) | live, per new password | yes | — |
| Google and Apple sign-in | OAuth | yes, once a deployment names its operator | — |
| SMTP provider | per deployment | not chosen | — |
| LiteLLM price list (raw.githubusercontent.com) | one file, by an admin | yes | — |
| endoflife.date and PyPI's JSON API | live: `npm run deps:age`, by hand | yes | — |
| GADM (geodata.ucdavis.edu) | dump: one download, kept as a local copy | download yes; serving the boundaries owed before deploy | #1175 |
| ETOPO 2022 (www.ngdc.noaa.gov) and Natural Earth (naciscdn.org) | files: read by a GitHub build when the recipe of the relief or of the names changes | yes (CC0, public domain) | — |
| GitHub Releases (this repository's own) | two files, by a stack that does not hold them yet | yes | — |
| limesromania.ro (Romania's table of Dacia's components) | live: one page per pass of *Find component items* | yes | — |
| IPHAN GeoServer (geoserver.iphan.gov.br) | none yet: the adoption slice #3023 reads its listings paged, a few requests, under ADR-0101's threshold | yes, by its terms (ADR-0256) | #3023 |

**The live lane's traffic** (#1200). Once a week, and by hand, `npm run test:live` asks each question a source run asks:
- the services: the Wikidata Query Service, the Action API of Wikidata, Commons and English and Turkish Wikipedia, `data.unesco.org`, QLever and Overpass;
- the size: about a dozen requests and one export of `whc001`, the size of a run's first questions;
- the rules: through the run's own senders, under the run's User-Agent with the `bot` marker (`userAgent({ bot: true })`), its pauses, its one turn per host and its robots check.

A case waits out a busy service for two minutes at most, then reports that it could not ask (`docs/tech/gates.md` § The live questions).

## Wikimedia

**For every Wikimedia host.**
- *Identification:* the [User-Agent policy](https://foundation.wikimedia.org/wiki/Policy:Wikimedia_Foundation_User-Agent_Policy)
  asks for a client name, a version and a contact, which `userAgent()` sends, with `bot` in
  `TrackYourRegionsBot` for automated traffic. Complies.
- *`robots.txt`:* no Wikimedia host has a group naming our token or a usage signal. The `Disallow: /w/`
  of the wikis' `*` group is addressed to crawlers; the Action API is documented for scripts.
- *Compression:* the [robot policy](https://wikitech.wikimedia.org/wiki/Robot_policy) asks for
  gzip. The runtime's `fetch` sends `Accept-Encoding: gzip` by default; nothing sets it by hand.

**Wikidata Query Service** (`query-next.wikidata.org/sparql`, the QLever-backed service, #3099;
read on **2026-12-19**). The Blazegraph service at `query.wikidata.org` may degrade from February 2027
and is switched off in June 2027, and its hostname does not move over.
- *Rules* ([API § Rate limits](https://www.wikidata.org/wiki/Wikidata:SPARQL_query_service/API)),
  for an unauthenticated client, per address or User-Agent:
  - about 4 queries a second and no more than 240 a minute;
  - about 18 queries at once;
  - a 60 s deadline, and a `timeout` parameter carries its unit (`55000ms`): a bare number is a 400;
  - a 429 past those limits, which the page says may change; limits by query cost are announced for
    January 2027;
  - the User-Agent follows the [Wikimedia APIs access policy](https://www.mediawiki.org/wiki/Wikimedia_APIs/Access_policy).
- *What the engine reads differently* ([Migrate](https://www.wikidata.org/wiki/Wikidata:SPARQL_query_service/WDQS_backend_update/Migrate)):
  `hint:` lines are ignored, `SERVICE wikibase:label` works, and `wikibase:around` and
  `wikibase:isSomeValue` do not exist: a query that names the second is refused whole, with a 400.
  An unknown value is an IRI under `.well-known/genid/`, which `isIRI` tells from a date.
  A point's neighbours are found by a `geof:distance` filter, in kilometres and with no unit argument
  ([the geospatial rewrite](https://wikitech.wikimedia.org/wiki/Wikidata_Query_Service/Migration/Rewrite_of_Geospatial_Services_and_Functions)).
  A `VALUES` beside a union is joined to it after each branch has been read for the whole of Wikidata,
  so a question of many branches names its items in every one (`STANDING_BRANCHES` in `places/gone.ts`).
  A query that runs out of time comes back as a 504, which the run retries as it does any 5xx.
- *Code:* `sync/wikidataUtils.ts` `sparqlQuery` → `inTurn`, POST, bot UA, a 55 s server timeout, to
  `WIKIDATA_ENDPOINT`. Every query in the process takes one turn, and the next starts after the last
  one's duration (#1307), so the process never asks two at once. A curator's image suggestion
  (`geocodeController.ts`) asks the same endpoint through its own short client and skips the layer
  on a 429.
- *Route:* bulk questions read the local subset (ADR-0101, ADR-0119); live is the fallback.
  A source whose runs read the subset reads one Wikidata of one date (#3096): its *Fix pictures*
  reads the image from the copy too (`subsetImages` in `wikidataPictureRepair.ts`), so a picture
  Wikidata gained after the copy was built arrives with the next copy. A source on the subset
  still asks the live service three things, and the first two write no field from a newer reading
  than its runs':
  - the subjects a candidate depicts that a copy built before ADR-0105's scope does not keep
    (`publicArt/subjects.ts`, through `liveSparql`), a bounded question inside the run that only
    decides what the run itself writes, until a copy built under that scope is in place;
  - a curator's picture suggestions near a point (`geocodeController.ts`), which write nothing
    until the curator picks one, and then the curator owns the picture;
  - of the listed people (`lifeHomes/statements.ts`), a question for every 400: what they are called in
    the thirty languages of their houses' articles, since the copy keeps labels in eight; and where those
    the copy was built without were born, lived, worked and died. A run of Famous people's houses asks
    both, and a build of the articles about houses asks the second, in the dump worker's process.
- *Complies.* The hold a 429 puts on other runs is capped at three minutes
  (`SPARQL_BACKOFF_CEILING_MS`).

**Wikimedia Action API** (`www.wikidata.org`, `commons.wikimedia.org`, `<lang>.wikipedia.org`,
`en.wikivoyage.org`, `/w/api.php`).
- *Rules* ([robot policy](https://wikitech.wikimedia.org/wiki/Robot_policy),
  [rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits),
  [API:Etiquette](https://www.mediawiki.org/wiki/API:Etiquette)):
  - an unauthenticated automated client sends one request at a time, under 5 a second, and pauses
    5 s after any request that took over a second;
  - 200 requests a minute for a bot that identifies itself;
  - batches where the API offers them;
  - `maxlag` on work nobody waits on;
  - a read sent as POST carries `Promise-Non-Write-API-Action: true`;
  - wait at least 5 s after a 429 that names no `Retry-After`.
- *Code:*
  - Wikidata: `sync/componentItemQueries.ts` (`wbgetentities`, 50 ids, through `askWikipediaOnce`;
    every name of the items a World Heritage run is about to refuse, about forty at first and a few
    later, ADR-0305; one id on a part's card, a curator's typing, `controllers/experience/partItemController.ts`),
    `worldViewImport/pointMatcher.ts` `fetchWikidataP625Batch`, `geocodeController.ts`
    (`wbsearchentities`, a curator's click), `controllers/experience/commemorationSearch.ts`
    (`wbsearchentities` + `wbgetentities`, a curator's typing, for whom a place commemorates and for the
    place that shows a famous work, #1751, and for a work to add to a place, #3741;
    for that last one a full-text `list=search` too, where no name begins with the typed words),
    `controllers/experience/workItemFacts.ts` (`wbgetentities` twice, the work and the labels of its
    makers and classes, as a curator chooses it and again as they add it; and as they type, the
    statements of up to 20 found items, and the labels and the classes above of their classes) and
    `scripts/catalogueCoverageLookup.ts` `apiGet` (`wbgetentities`, 50 ids a call: `facts`, and
    `statements` with a second call for the labels of the items its statements name, #3183).
  - The query service, once at a curator's press: `controllers/experience/castMuseum.ts` asks which
    museum a cast stands at (ADR-0355), in the turn and pace every run's queries take (`sparqlQuery`),
    with no retry, and gives up after 20 s.
  - Wikipedia: `sync/wikipediaCategories.ts` `askWikipediaOnce` → `postWikipedia` (categories,
    articles, extracts), `sync/plainLeads.ts` `fetchPlainLeads` (extracts with each article's
    revision, twenty titles an ask, one ask at a time), which the check of a *Commemorates* line and
    `sync/visit/visitReading.ts` `articleLeads` call (`articleLeads` also behind a review card's first two sentences,
    `controllers/experience/reviewArticleLeads.ts`: a curator opening any review card, the articles
    not read in the last day, twenty titles an ask, waiting at most 5 s) and `articleLead`, and
    `services/wikipediaCoordinate.ts`. A run of Famous people's houses asks no Wikipedia: the articles
    come from the weekly search indexes (dumps.wikimedia.org below, ADR-0300)
  - Commons: `sync/imageCredit.ts` (`extmetadata`, 50 titles a call; a run asks through
    `sync/commonsCredits.ts`, about the pictures it has no answer for and at most 250 answers older than
    90 days, [ADR-0303](../decisions/0303-a-run-asks-an-outside-service-only-what-was-not-read-before.md); a run of Famous
    people's places asks so about its people's portraits too, ADR-0313, and a curator who chooses a portrait about that
    one file, once and briefly, where no answer is kept, ADR-0316), `sync/visit/commonsPhotos.ts`
    (one category a place, each answer kept two years, what a run's fifty requests leave out read by the next),
    `sync/museum/pictureHolders.ts` (the categories of the shared pictures of prints several museums hold, 50 titles
    a call, one call a run of Art Museums),
    `pictureClass/pictureClasses.ts`, `sync/commonsNearby.ts`, `services/commonsMap.ts`
    (a Commons `.map` file of the `Data:` namespace, whole, one a request, no redirect followed: the import's,
    60 MB at most, kept by `worldViewImport/geoshapeCache.ts`, and one a curator names for a place's outline, 20 MB at most, read once to look at and
    once to save, ADR-0354) and `services/pictureFetch.ts`. What Commons says of its files in bulk
    comes from its weekly search index (dumps.wikimedia.org below, ADR-0332)
    The size of a shown picture (`size`, #3700) comes with its credit, which no dump holds, so a new picture
    costs no request more. The 8,354 of the 22,588 shown on 2026-12-27 that our copy of that index does not hold are
    asked about once, 168 requests in all, last in a run and only while more than 25 of its requests are left: three
    runs of a kind at most. Keeping them in the copy would save none of that later, and its build reads 152.5 GB
  - Wikivoyage: `wikivoyageExtract/fetcher.ts` (the AI *suggest children* review),
    `worldViewImport/pointMatcher.ts` `fetchWikitextForPage`, `wvImportMapshapeController.ts`,
    `wvImportMatchMarkers.ts` and the coverage `lookup`. The bulk extraction reads the dump (#2089).
- *Complies.* Every caller sends through one turn for the process (`services/wikimediaApi.ts`
  `actionApiFetch`, #2352):
  - one request at a time;
  - a quarter of a second between quick answers, and 5 s after one that took over a second;
  - a 429's or 503's `Retry-After`, or 5 s where it names none, holds every caller back;
  - a POST read carries `Promise-Non-Write-API-Action: true`;
  - `maxlag` goes only where the caller reads its refusal (a 200 with an `error` of `maxlag`) and
    can wait it out: the shared MediaWiki transport when its wait budget covers the first wait a
    refusal asks for (a run, not a curator's Save or card) and the coverage `lookup`; the picture
    credits, the Commons map files and the import's point matcher do not send it yet;
  - a run sends at most 50 requests, or the larger number its source states, and is refused the next
    (`services/liveRequests.ts`, ADR-0303);
  - the turn is held until the answer's body has arrived, which the pause after a slow answer counts;
    an answer past its caller's size ends the request there;
  - a refusal arrives as an HTTP 200 whose body holds an `error`, so every client reads its answer
    through `readActionApiAnswer` (`services/actionApiAnswer.ts`), which looks for one first. A
    refusal that passes, such as `maxlag` or a busy search, is waited out like a 503 while the client
    has attempts left. Any other fails the read by the wiki's name and the code;
  - an empty map arrives as an empty list (`"extmetadata": []`), which the schemas read as an empty
    map (`wikiMap` in `services/actionApiAnswer.ts`);
  - a request's timeout starts when its turn is given, not while it waits for it (`timeoutMs`), and a
    caller's abort stops its wait for the turn;
  - the import's live reads, which have no retry of their own, ask once more after the hold
    (`retryHeld`).

  Identification, batching and the callers' own retries are as before (`sourceRetry.ts`). The turn
  is per process: the coverage `lookup` runs as a process of its own and keeps its own.
- *What reaches a model:* English Wikipedia leads read from the `extracts` API (`articleLeads`,
  1,500 characters) are sent to Jev for a visit reading (#1996) and for a kind reading (#2342). The
  same extracts, in English or on the edition a line was read from, are sent to Claude and an OpenAI
  model to check a monument's *Commemorates* line (`fetchPlainLeads`, #3365, ADR-0295), and
  the wikitext of a monument's lead (`fetchLeads`, section 0, 50 pages an ask; both kept, in `workbench.article_plain_openings` and
  `workbench.article_openings`, and asked of Wikipedia
  once, then renewed a few at a time after 90 days, `sync/places/articleOpenings.ts`) to Claude and an
  OpenAI model for its dedication (#2472, ADR-0201): its English lead, and, where that names none
  or there is none, its lead on the edition of its country's language, read from that
  `<lang>.wikipedia.org` with the item of the link both models agree on resolved there
  (`pageprops`, `editionArticleItems`, where neither the local copies nor `workbench.article_items`
  say it; #2491, ADR-0208, ADR-0303). Both go through the same transport,
  turn, User-Agent (`userAgent({ bot: true })`) and pause as the English read, at most one more
  lead a place. The text is CC BY-SA. Each read is flagged `modelInput`, so a site's
  `ai-input=no` signal would stop it, and enwiki states none; the robots check is asked of each
  edition's host it reads. Up to 1,500 characters of a house's opening, or 4,000 of its whole article,
  in the edition it is read in, are sent to Jev by a run of Famous people's houses (ADR-0293), read
  from the search indexes on dumps.wikimedia.org and not from an edition's host (ADR-0300). So are up to
  five passages of a famous person's biography that name a place, read from the monthly dumps on the same host (ADR-0336). The World
  Heritage run reads up to five articles of an extended site, whatever their editions, and one of each part of a short list, whole
  as wikitext (`fetchWholeArticles`, 20 pages an ask, kept in `workbench.article_texts` and renewed as
  the leads are), and sends the passages that tell when a part joined to Jev, at most 45,000 bytes a
  call (ADR-0322). The first run asks about 45 times,
  beside about 75 requests to Commons for the pictures' credits, so the source states a share of its own
  (`liveRequestsPerRun`, `unescoSyncService.ts`). Every run that reads its places' periods reads the English
  article of each built place whole through the same door, and sends up to 6,000 characters of it to Jev for the
  year the place was finished (ADR-0362). That is about 270 requests for some 13,400 articles, once, at most 160 in a run
  beside its share (`ARTICLE_YEAR_REQUESTS`), and then at most 100 renewals. An edition's `ai-input=no` keeps its articles out.

**Commons thumbnails** (`commons.wikimedia.org/wiki/Special:FilePath/…?width=N`, drawn by the
reader's browser, `frontend/src/utils/imageUrl.ts` `toThumbnailUrl`).
- *Rules:* [reusing content](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)
  calls hotlinking possible but not recommended, and asks for the author and the licence beside the
  picture. [Common thumbnail sizes](https://www.mediawiki.org/wiki/Common_thumbnail_sizes) lists
  the steps the cache keeps.
- *Code:* every shown picture carries its credit (`ImageCreditLine`, CLAUDE.md § Experience Images).
- *Complies.* Three widths are not cache steps (300 in `MapImagePickerDialog`, 720 in
  `HoverPreviewCard`, 800 in `GapAnalysisDialog`); `Special:FilePath` rounds them up to a step, so
  the bytes are those of the next size.

**dumps.wikimedia.org.**
- *Rules* (its front page): the User-Agent policy is enforced, downloads are rate-limited and capped
  at 3 connections per address, and a client that evades the limits can be blocked. The front page
  calls the XML dumps deprecated and names [MediaWiki Content File
  Exports](https://wikitech.wikimedia.org/wiki/MediaWiki_Content_File_Exports) their replacement.
  `robots.txt` answers 404.
- *End dates of what the catalogue reads* ([Legacy content dumps
  sunset](https://wikitech.wikimedia.org/wiki/Legacy_content_dumps_sunset), read 2026-11-07):
  - the legacy XML dumps the sunset names stop after January 2027: current pages, full history and
    the stub files. The catalogue reads none of them;
  - `pages-articles` XML is not among them, and the sunset page says any change to it will be
    announced separately. The catalogue reads its multistream form, for the articles about famous
    people (`person-articles`, ADR-0336). English Wikivoyage's articles come from
    the monthly content export (`wikivoyage-pages`);
  - the search indexes (`other/cirrus_search_index`, one run a week, four kept) are not named there.
    Their text is Wikipedia's, CC BY-SA 4.0; the catalogue shows none of it (ADR-0300). The index of
    Commons' files gives titles, categories and statements; the statements are CC0 (ADR-0332);
  - the SQL table dumps, the Wikidata JSON dumps and the pageview files have no end date; the
    sunset page says SQL, RDF and JSON dumps do not change.
- *Code:* `services/dumps/fetch.ts` (`downloadTo` with ranged parts, bot UA with the purpose
  *public dump builds*, `HOST_CONNECTIONS = 3`, no request retried), the descriptors in `dumps/catalog.ts`,
  and `dumps/newestOnHost.ts` (once a day per dump).
  A build of the articles about famous people also asks for byte ranges of the ten Wikipedias'
  `pages-articles-multistream.xml.bz2` (`readStreams` in `dumps/read.ts`): about five thousand requests, one after
  another on one connection, about 3 GB where the ten files whole are many times that. Their text is Wikipedia's, CC BY-SA 4.0, and the
  catalogue shows none of it. The host's page and
  [Download tools](https://meta.wikimedia.org/wiki/Data_dumps/Download_tools) (read 2026-12-27) say nothing of
  ranges but that a download may be resumed. The worker also starts a build by itself
  (`dumps/scheduledCopies.ts`, `copySchedule.ts`, ADR-0195): a keeping build of a copy an admin
  built before, once the host has a newer dump than the copy and the copy is older than its
  interval (7 days by default, 30 for the Wikidata subset, never for the articles about houses, some
  170 GB, the pictures of Wikimedia Commons, some 150 GB, and the articles about famous people, some 3 GB, which only an admin's press downloads). That is about one download of each
  copy's files a month, as each dump is published. Readership is also refolded whenever the
  redirects copy moves (`followsInputs`). Where the server keeps local copies (`DUMPS_DIR`), the
  refold reads the twelve monthly files it keeps on disk (`retiredCopies`) and downloads nothing
  again, except a month whose file a build from before 2026-11-11 removed, which is downloaded
  once more and then kept. A server that streams downloads all twelve again for each refold, some
  70 GB.
- *Retries:* a build the network cut (a name that did not resolve, a connection closed or reset, a
  502–504) is started again three times, about 1, 5 and 15 minutes after the attempt before
  (`RETRY_PAUSES_MS` in `dumps/buildRun.ts`, #2419), and each attempt asks only for the bytes its
  local copies lack. A 4xx, a 429 among them, is never retried, so a limit the host sets is never
  pushed against. The one exception is a part of the articles about famous people: on a 429, or a 503
  that names a wait, the build waits as long as `Retry-After` says (a minute where a 429 names no time) and asks for
  that part again, for an hour in all (`askedToWait`, `personArticles/personBuild.ts`). The [robot
  policy](https://wikitech.wikimedia.org/wiki/Robot_policy) asks a client to respect that delay.
- *Where the cap is kept:* in the dump worker, the one process that asks the host anything. Its
  builds and its daily check of the newest dumps share the one count `fetch.ts` keeps, and the
  backend reads what the worker learnt (`workbench.dump_newest_on_host`) and opens no connection
  to the host (#2353).
- *Complies.*

**maps.wikimedia.org geoshapes.** The [Maps Terms of Use](https://foundation.wikimedia.org/wiki/Policy:Maps_Terms_of_Use)
(read 2026-10-26) allow no third-party service outside the Wikimedia projects. No call remains:
#2084, #2085 and #2089 removed them, and migration 182 deleted the stored shapes.

## OpenStreetMap and the map

**Nominatim** (`nominatim.openstreetmap.org`, `/search` and `/reverse`).
- *Rules* ([usage policy](https://operations.osmfoundation.org/policies/nominatim/)):
  - at most one request a second, and 4 a minute for a script that runs long or on a schedule;
  - one thread on one machine for bulk work;
  - an identifying User-Agent;
  - results cached, since repeating a query can get a client blocked;
  - attribution, ODbL;
  - no auto-complete over the API and no systematic queries.
- *robots.txt* closes `/search` and `/reverse` to `*`, which the policy page, documenting them for
  programs, decides instead.
- *Code:* `services/nominatim.ts` is the one client (`searchNominatim`, `reverseNominatim`,
  `inTurn`): one turn for the process at 1.1 s, answers cached 24 h, no retry on a 429 or 403.
  - The location picker and the add dialog search on Enter or a button only (the decision of
    2026-10-09).
  - The import's geocode match runs per region on an admin's click.
  - An object without tags is answered `"extratags": null`, which the schema takes.
  - Wherever a result is shown it is credited "© OpenStreetMap contributors": the location
    picker's search list and the add dialog's *Found* line (`LookupOutcome`).
- *Complies.* There is no switch to turn the service off without a deploy.

**Overpass API** (`overpass-api.de`, then `maps.mail.ru`, then `overpass.private.coffee`;
`services/sync/osm/overpassOsm.ts` `OVERPASS_INSTANCES`).
- *Rules:*
  - [the commons page](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html): about
    10,000 requests and 1 GB a day, a few slots per address, `[timeout:]` and `[maxsize:]`
    declared, and heavy users run their own instance;
  - [the wiki's list of instances](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances):
    overpass-api.de divides those numbers by 100 for regular use, asks for an identifying
    User-Agent and no parallel scripts, and a 30 s pause after a 429;
  - private.coffee's own terms: few simultaneous requests, a meaningful User-Agent, notice before
    large operations, attribution.
- *Also:* `martin/names/spellings.py`, run by hand when a town has been renamed, asks how OpenStreetMap spells
  some 7,200 towns: 18 questions of 400 Wikidata items each, 10 s apart, a generic User-Agent.
- *Code:* used when `OSM_READER=overpass` or as the mirror's fallback (ADR-0134, `oneDoorPerRun.ts`),
  and by the card's *Ask OpenStreetMap by name* (`pointNamesakes.ts`):
  - one request at a time for the process, whichever asker sends it, and a 5 s pause after it
    (`overpassAsker`, its module-level turn): a curator's click during a run waits its turn, at most
    30 s, and is then answered that OpenStreetMap is busy (`turnWaitMs`, `OverpassBusyError`);
  - every query declares its `[timeout:]` and `[maxsize:]` (`OVERPASS_QUERY_TIMEOUT_S`, `OVERPASS_ENUMERATION_TIMEOUT_S` and `OVERPASS_QUERY_MAXSIZE_B` in `overpassOsm.ts`, `ASK_TIMEOUT_S` in `pointNamesakes.ts`);
  - 30 s after a 429, `Retry-After` honoured, bot UA, POST, a day's cache.
- *Complies.*

**QLever** (`qlever.dev/api/osm-planet`, `services/sync/osm/qleverOsm.ts`, the default OSM reader).
- *Rules* ([usage information](https://github.com/ad-freiburg/qlever/wiki/Usage-and-privacy-information-for-the-QLever-SPARQL-endpoints)):
  no formal limit, heavy users asked to run their own, addresses logged a week. `robots.txt` answers
  404. Its source record is `docs/sources/global/openstreetmap-qlever.md`.
- *Code:* batches of 100 with a pause, bot UA, a day's cache. The shapes of the objects the layer was
  not cut for (`services/sync/osm/liveOutlines.ts`, ADR-0278) are asked by object, only for the
  bridges, streets and squares a run admitted or a curator moved, in the same batches; they are not
  cached, since each becomes its record's view at once. One object a curator names for a place's outline
  (`askQleverOnce`, `services/outlines/readOutline.ts`, ADR-0354) is one question with no retry, asked only
  where the layer does not hold it as an area, at most 20 a minute an address.
- *Complies.*

**OpenFreeMap** (`tiles.openfreemap.org`). Two uses:
- `/planet`, `AtlasStreets` in `frontend/src/components/regionMap/AtlasLayers.tsx`: the traveller's map takes
  its streets, waters, woods, buildings and local names from it from zoom 8; the ground before that is ours
  (ADR-0315). Only the tiles are asked for: the style, the letters and the colours are our own.
- `/styles/positron`, `BASEMAP_STYLE_URL` in `frontend/src/constants/mapStyles.ts`, fetched by
  `frontend/src/utils/basemap.ts`: the default basemap of every curator's and
  administrator's map (ADR-0343). The style leads to the same tiles, and to a shaded relief
  (`/natural_earth`), a sprite and Noto Sans letters (`/fonts`) on the same host. A deployment that sets
  `BASEMAP_STYLE_URL` asks its own provider instead, and answers for that provider's rules.

What holds for both:
- *Rules* ([OpenFreeMap](https://openfreemap.org/), [terms](https://openfreemap.org/tos/) last updated
  2026-12-19, both read 2026-12-28): no key, no registration and no limit on map views or requests,
  commercial use included; no automated collecting of data; provided as it is, with no promise of
  uptime. The credit is "OpenFreeMap © OpenMapTiles Data from OpenStreetMap", and MapLibre may add
  it by itself.
- *Privacy* ([policy](https://openfreemap.org/privacy/), last updated 2026-12-17, read 2026-12-28): no
  cookies, no IP address in the access log, an error log that may hold one, logs deleted after 7 days
  (30 at most in a security incident). Served from Germany and Finland, delivered through Cloudflare.
- *Credit:* `OPENFREEMAP_ATTRIBUTION`, linked to all three and in the corner from the map's creation
  (`ATLAS_ATTRIBUTION_CONTROL`, `BASEMAP_ATTRIBUTION_CONTROL`, #2364). It is shown in full on the
  traveller's map and in the location picker, and at MapLibre's responsive default on the
  other react-map-gl maps, which folds the credit behind its ⓘ on a map 640 px wide or less after the
  first drag (#2350). `mapStyles.test.ts` holds that every map on the basemap names it and that none
  turns the control off.
- *Caching:* a tile's address carries the date of its build and is kept by the browser for years; the
  style is kept for a day.
- *When it does not answer:* the traveller's map keeps its ground, its regions and its places, without
  streets. The ground is the relief up to about zoom 10.5, where it has faded out, and the plain colour of
  land past it. Every other map is drawn on a plain pale ground with its own shapes, pins and
  labels, after five seconds at most.
- *Headless runs:* none asks it. Every one launches its Chrome with
  the host unresolvable (`frontend/tests/unservedBasemap.mjs`, #2351), so a request fails on the machine.
- *Complies.*

**tiles.maps.eox.at** (`SATELLITE_MAP_STYLE` in `frontend/src/constants/mapStyles.ts`, the point
dialog's satellite view, #2204, ADR-0186).
- *Rules* ([EOxCloudless](https://cloudless.eox.at), read 2026-11-08): the 2018 to 2025 mosaics are
  CC BY-NC-SA 4.0, free to use with the service endpoints as long as the licence's conditions are
  followed; commercial use is a paid licence. The credit names EOX IT Services GmbH and the
  modified Copernicus Sentinel data. No key, no published rate limit; `robots.txt` answers 400.
- *Credit:* `EOX_ATTRIBUTION`, on the source, shown by the map's attribution control while the
  imagery is drawn.
- *Use:* tiles up to zoom 14 (the mosaic's native resolution), asked for only after a curator
  presses *Satellite* in an open dialog; nothing is cached or stored. No headless run presses it.
- *Complies*, while the product stays non-commercial (#769).

**planet.openstreetmap.org** (`dumps/catalog.ts` `OSM_PLANET`, the weekly planet and the daily
diffs, `dumps/osm/planetCurrent.ts`).
- *Rules:* [the planet page](https://planet.openstreetmap.org/) and [the wiki](https://wiki.openstreetmap.org/wiki/Planet.osm):
  ODbL, no browser downloads, no stated limit on connections.
- *robots.txt:* allows `wget` and disallows everything else for `*`. It is addressed to crawlers;
  the page documents the files for programs.
- *Code:* bot UA, file names worked out by date, not by walking the listings, md5 checked, up to 8
  ranged connections (our own choice).
- *Complies.* The layer built from these files is read with no call of its own: the runs'
  proposal pass of closures and seasons (`services/sync/timeProposals.ts`, #2649) reads the
  `opening_hours` tag from `osm_objects` alone, and the proposal card credits "© OpenStreetMap
  contributors" under what it quotes, visible without a click (ADR-0059). So are a bridge's line,
  a street's or a promenade's line and a World Heritage site's and a square's outline
  (`db/pathWriter.ts`, `services/sync/osm/streetLines.ts`, `services/sync/osm/siteOutlines.ts`,
  ADR-0232 decision 2, ADR-0240), read after each build from `osm_objects` with no request; an
  outline is credited by `ExtentLine` on a card, and an outline or a line drawn on the map by
  `GroundCredit`; both credit an outline taken from a Commons file by that file (ADR-0354). A marker of a famous person's life, read from `osm_objects` the same way, is
  credited on its card by `PlaceMapCredit`. So is the address the build reads for it (ADR-0312),
  which a list credits once, in a line over the people's places (`ExperienceList`), and so is the
  address of a church or a tower, read off the object that names its item
  (`services/sync/mapAddresses.ts`, #1193).

## Other services

**data.unesco.org** (the World Heritage dataset `whc001`, `dumps/catalog.ts` `WHC001_EXPORT`, read
by `services/sync/unescoApi.ts`, #2075).
- *Code:* the export (`/api/explore/v2.1/catalog/datasets/whc001/exports/json`, only the fields
  the run reads, `unescoFields.ts`) is a dump of the catalog, kept as a local copy in `DUMPS_DIR`
  dated by the day it was taken. The run reads the copy in place and asks the portal nothing
  until the seventh UTC midnight after the day its name carries (`UNESCO_FRESH_DAYS`, counted
  from that day, not from the hour it was fetched); an older copy, one of an earlier day that lacks a
  field the run reads, or none, is fetched once,
  whole, over one connection, with no `HEAD`
  first, since every request counts against the daily allowance and the export names no size
  (read on 2026-12-08: a `HEAD` answers 200 with no `Content-Length`, no `Last-Modified` and no
  `Accept-Ranges`). The pipeline's door sends the dumps' bot UA
  (`userAgent({ bot: true, purpose: 'public dump builds' })`) and asks the robots check; the run
  waits out a 5xx or a cut connection with a growing pause, and a 429 for as long as its
  `Retry-After` asks, the growing pause where it names none. No picture is
  fetched and whc.unesco.org is only linked. A deployment without `DUMPS_DIR` reads the export
  from the portal on each run, as before.
- *Rules:*
  - the Explore v2 export is documented for programs, anonymous, about 10,000 calls a day;
  - the [terms of use](https://www.unesco.org/en/terms-use), updated 2026-09-15, bar automated
    bulk download, AI training and circumventing `robots.txt` (§ 7), except where a Creative Commons
    licence grants the right (§ 5); the dataset is CC BY-SA 4.0.
- *robots.txt* closes `/api/` to `*` and the exports path to Googlebot too; no group names our token.
- *Complies* under ADR-0148: the run rests on the licence, and the maintainer's decision on #2000 is
  that it continues. Its source record is `docs/sources/global/unesco-world-heritage-list.md`.
  Descriptions are credited (ADR-0149).

**IPHAN's GeoServer** (`geoserver.iphan.gov.br/geoserver/wfs`, Brazil's protected assets,
ADR-0256). No code calls it yet; #3023 adopts it for Places of worship in Brazil.
- *Planned:* the layer `SICG:Bem_Protecao`, read as GeoJSON, paged, one request at a time, under
  the run's User-Agent with the `bot` marker and the robots check.
- *Rules:*
  - the service's capabilities state no access constraint and no fee;
  - IPHAN is a federal autarquia, so Decreto 8.777/2016 makes its published open data free to reuse,
    "permissão irrestrita de reuso" (art. 3 IV), crediting the source (art. 2 III);
  - no rate is stated.
- *robots.txt* is none (404).
- *Complies:* yes, on the terms read on 2026-12-13. The source record is
  `docs/sources/heritage/br-iphan-sicg.md`.

**Jev** (`api.typesafe.ai/v1/systemone`, `services/jev/jevClient.ts`, keyed), asked as
`jev-1.16.0`, a version and not the moving alias `jev-latest` (#3142): served to at least
2028-12-16, with a year's notice before it retires.
- *Sent:* catalogue data — names, countries, kinds, each source's values, a picture's file name and
  credit, coordinates, an OSM tag — and up to 1,500 characters of an English Wikipedia lead for a
  visit reading and a kind reading, the kind reading with the catalogue's kinds and the coverage
  register's planned place kinds and their definitions. For Famous people's markers, a person's name
  and up to 900 characters of a marker's inscription as OpenStreetMap holds it; for Famous people's
  houses, a person's name, Wikidata's English description of them and up to 4,000 characters of the
  house's Wikipedia article. For a World
  Heritage site that was extended, its name, its parts' numbers and names, the years of UNESCO's
  decisions and up to 45,000 bytes of passages of its Wikipedia articles. No user's data.
- *Rules:* the [Master Customer Agreement](https://typesafe.ai/legal/mca) and the acceptable use
  policy, updated 2026-09-23:
  - the customer holds the rights to what it sends;
  - no training on customer data without consent;
  - output is evaluated independently;
  - no reselling or distilling.

  No public rate limit; one retry on a 429 or 529.
- *Pace:* a pass over the component candidates and one over the near pairs (#3138, #3370) each ask
  one card after another, at most 1,000 questions a pass (`PASS_QUESTIONS`), and only what has no
  kept answer.
- *Complies*: Wikidata is CC0, Wikipedia CC BY-SA and OpenStreetMap ODbL. A run of Famous people's
  markers admits a marker on its reading, with no curator asked (ADR-0277 decision 5). Its output was
  evaluated independently before that use: 44 of 45 random answers were right. It asks at most twelve
  inscriptions at once, about 1,130 on its first run and only new or changed ones after it. For each
  person a marker is admitted for, about 630, it makes one more call of six questions, some 1,200
  tokens, on what they did there; they were evaluated on 70 random inscriptions, 64 of them right on
  every act. A run of Famous people's houses admits a house on its reading the same way (ADR-0293
  decision 3), in one call an article that asks of everybody it names. At 0.5 the rule lets in 28 of the 42
  homes among 120 places read by hand and 11 of the other 78, three of which are homes too; 13 of the 14 left
  out are known to one or two Wikipedias and belong to nobody on the lists. Its first run is estimated at 8,400
  calls of some 950 tokens (2026-12-23, scaled from 162 places), and one more call for each person admitted; the
  first preview made 17,682 calls in all, for 0.98 US dollars at the full price (2026-12-24). A
  later run asks only of a text that changed. The second call asks too whether the article means that person or a
  namesake (ADR-0317), and a run stops asking at 0.50 US dollars (`RUN_LIMIT_USD`). The same run asks one call of
  each place a famous person's biography links (ADR-0336), 9,281 calls over two articles of each of 500 people (2027-01-02),
  about 0.80 US dollars by what such a call cost when the question was measured, spread over two or three runs by that limit, and admits a place on the answer: of 300 read by hand it took 51, 43 right, 7 on the line and 1 wrong. A World Heritage run writes the year each part of an extended
  site joined on its reading (ADR-0322), some 770,000 tokens in 74 calls on its first run and only what
  changed after it. Its output was evaluated independently before that use, on 2026-12-24 against a
  reference of 996 parts: 858 years right, 1 wrong, 75 left not known and 1 the reference is silent on, of the 935 asked about. A run writes the year a place was finished on its
  reading too (ADR-0362), in one call an article of some 1,200 tokens, and then only for an article that changed.
  It was evaluated on 2027-01-02 against the gold standard of the reference cities: of 508 answers it takes 419 were
  right or within two years, 57 another stage of the building, and 32 neither. A
  curator decides on every other reading (ADR-0087) but three kinds: the *Find component items* pass, and the same search after a World Heritage run
  and after each new Wikidata copy unless AI Settings turns those off (#3138), records a component
  candidate read as the same place at 0.9 or more (ADR-0264). Its output was evaluated independently
  before that use: a traveller's check of every such reading in the pass of 2026-12-17, of
  jev-1.14.0 on question version 5, and of every reading 1.16 adds over the line, asked anew on
  2026-12-18 (#3142), and of every reading question version 6 adds over the line, both questions
  asked on 2026-12-20 (#3179): the models and question the rule takes. The pass also refuses a
  candidate jev-1.16.0 reads as another place at 0.9 or more, standing 150 m or more from its
  component (ADR-0271). Every such reading was read by hand on #3139 (2026-12-19) before that use,
  and those of question version 6 are among them (#3179). The same pass asks a question of its own
  about the item a component holds by its World Heritage number, where it stands 150 m or more off or
  states no coordinate, and refuses one read as another place at 0.9 or more, twice, the second time
  told every name the item has (ADR-0301, ADR-0305). It was
  evaluated on 1,600 parts on 2026-12-23 before that use, every refusal and a random hundred of the
  suspicious kept ones read by hand. About 1,400 parts are asked about, at most 1,000 a pass and
  twelve a call, about forty of them a second time beside that cap, and later only those whose facts changed. And after a run the catalogue answers *two
  places* to a near pair jev-1.16.0 reads so at 0.9 or more, the two standing apart on the ground
  (ADR-0291). All 110 readings over that line were read by hand on #3370 (2026-12-22) before that use. Each
  acceptance, refusal and answer also passes the card's deterministic guards, and the history shows it
  and takes it back. The run path sends `userAgent()` without the bot marker; the API is keyed.

**OpenAI** (the `openai` SDK, `api.openai.com`; `services/ai/openaiShared.ts`,
`services/ai/chatCompletion.ts`, `openaiVisionMatch.ts`, `wvImportAIController.ts`, every route
admin only; and `services/ai/leadDedicationModels.ts`, asked by the Public art and Monuments &
memorials run, #2472).
- *Sent:* region and division names and paths, Wikivoyage wikitext, learned rules, an admin's place
  description, map images; from the run, a monument's name and the lead of its English Wikipedia
  article, or of its article in its country's language with that language named (#2491). No
  user's data.
- *Code:* every chat call goes through `chatCompletion()`, which bounds it at 120 s, the SDK's retries
  included; the world-view editor's web search (the Responses API with `web_search_preview`,
  `callResponsesAPIWithWebSearch`) is bounded the same, and its answer at 16,000 output tokens. Each
  call writes its row of the AI usage log, and each is refused before it is sent once the AI
  spending limit an admin set is reached (#2930, `docs/tech/world-view-import.md` § What the AI calls
  cost, and the spending limit).
- *Rules:*
  - [your data](https://developers.openai.com/api/docs/guides/your-data): API data is not used for
    training by default, abuse-monitoring logs are kept up to 30 days, and the Responses API stores
    state 30 days unless `store` is false;
  - the usage policies page refused our fetch on 2026-11-04 and is to be read by a person.
- *Model list:* `GET /v1/models` is read at start, when the editor's AI dialogs open, and when AI
  Settings opens and the last read is over an hour old (`readModelListIfStale`); its `shutdown_date`
  says which models are retired (#3140).
- *Unverified* until a person reads the usage policies; nothing read so far is broken. The SDK sends its own User-Agent, an exception to `userAgent.ts`; the
  web-search calls do not set `store: false`.

**Anthropic** (the `@anthropic-ai/sdk` SDK, `api.anthropic.com`, `services/ai/leadDedicationModels.ts`,
keyed by `ANTHROPIC_API_KEY`, ADR-0201).
- *Sent:* a monument's name and the lead of its English Wikipedia article, or, where that names
  none, of its article in its country's language with that language named (#2491), its links
  marked, asked which link names its dedication; catalogue data, nothing about a user.
- *Code:* the Messages API, Claude Haiku 5.5 with a JSON-schema output format, a 120 s timeout and
  the SDK's retries (four, which honour `Retry-After`); four places at a time, beside the same
  question to OpenAI, and none once the AI spending limit is reached or a model answers 404: the pass then stops asking and its run names the model (#3086). A model is asked about a lead, English or in the place's country's language,
  only where no answer of its own holds that lead's current revision on its edition
  (`workbench.lead_dedication_readings`), so only a lead edited since its last reading is asked
  again. The same two models then check each place's whole *Commemorates* line
  (`sync/places/lineCheck.ts`, #3365, ADR-0295): the place's name, the line's names and the lead in
  plain words, one question a line at four lines at a time, kept in
  `workbench.subject_line_checks` by the article's revision and stopped by the same limit, by the
  same 404, or once the run has asked `LINE_CALLS_PER_RUN` questions.
- *Rules:* the commercial terms and the usage policy govern API use; neither was read for this line.
- *Unverified* until a person reads them. The SDK sends its own User-Agent, an exception to
  `userAgent.ts`.

**Place websites** (the review card's website check, `services/websiteCheck/checkWebsite.ts`, #2165).
- *Code:*
  - HEAD, then GET when HEAD fails, headers only, up to 5 redirects within 10 s;
  - every hop's address public;
  - no cookie or Referer;
  - `linkCheckUserAgent()`, which names the project and its site;
  - at most 6 sites a card, each cached 24 h.
- ***Gap***: it reads no `robots.txt`, where ADR-0148 decision 3 treats a program fetching a site as a
  crawler, and it keeps no pace per host (#2354).

**Have I Been Pwned, Pwned Passwords** (`api.pwnedpasswords.com/range/<prefix>`,
`authService.ts` `checkBreachedPassword`).
- *Rules* ([API v3](https://haveibeenpwned.com/API/v3)): an honest User-Agent, no key and no rate
  limit for the range API, optional `Add-Padding`.
- *Code:* only the first 5 hex characters of the SHA-1 leave the server, with `Add-Padding` (a padded
  line, counted 0, is no breach), under a 3 s timeout (`BREACH_CHECK_TIMEOUT_MS`), and the check fails
  open on a timeout, a refusal, an error or an answer past its size, so it never holds a
  sign-up, a password change or a forgotten password's replacement.
- *Complies.*

**Google and Apple sign-in** (`auth/strategies/google.ts`, `apple.ts`).
- *Code:* minimal scopes (profile and email; name and email), used for login only.
- *Rules:* the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy)
  asks for a published privacy policy: the product's is `/privacy`, linked at the end of every page
  ([privacy-page.md](privacy-page.md)). A deployment that offers the sign-in gives Google that
  address, and names who runs it (`OPERATOR_NAME`, `OPERATOR_EMAIL`).

**SMTP** (`services/emailService.ts`, the letters of a sign-up, of a forgotten password
and of an account asked to be deleted). The provider is a deployment's choice, and its terms join this
register when one is chosen. With no SMTP configured, the development server prints the letters instead.

**LiteLLM's price list** (`raw.githubusercontent.com`, `services/ai/pricingService.ts`, an admin's
*Update pricing*). One file, `userAgent({ purpose: 'model pricing update' })`, a 30 s timeout. An
entry of another shape is left out alone. An answer that is no list changes no stored price.

**endoflife.date** and **PyPI's JSON API** (`endoflife.date/api/v1`, `pypi.org/pypi/<name>/json`,
`scripts/deps-age.mjs`, #3391; read on **2026-12-22**). A person runs `npm run deps:age` a few times
a year: one request for each runtime an image is built on and one for each version cv-python names.
- *Rules:* endoflife.date publishes its data under MIT, asks for no key and states no limit; its
  `robots.txt` allows everything. [PyPI's API](https://docs.pypi.org/api/) states no limit either,
  and asks for a User-Agent that identifies the client.
- *Code:* the User-Agent names the project and the command, without a contact. Installing a package
  is npm's, pip's and uv's own traffic, and no call of ours.

**ETOPO 2022 and Natural Earth** (`www.ngdc.noaa.gov`, `naciscdn.org`; `martin/ground/build.sh` and
`martin/names/build.sh`, run by `.github/workflows/ground.yml`), from which the relief under the
traveller's map is drawn and its seas, rivers and mountains are named (ADR-0315).
- *Code:* the heights in 288 files, 5 GB, and four files of Natural Earth, three at a time, fetched when
  the recipe in `martin/ground/` changes and no release holds its picture yet, and each checked against
  `sources.sha256`. The names and the water's edges take seven files of Natural Earth, some 18 MB, at each run of the workflow. Nothing is
  asked by a server or a browser of ours: a stack fetches the finished tiles from this repository's
  releases (`fetch.sh`), once per release.
- *Rules:* ETOPO 2022 is NOAA's, released under CC0. Natural Earth is in the public domain and asks
  for no credit. Both are named in the tiles' `attribution`.

**GADM** (`geodata.ucdavis.edu`, `dumps/catalog.ts` `GADM_HOST`, the 4.1 GeoPackage zip, fetched by
`npm run db:load-gadm` through `scripts/holdGadmCopy.ts`, #2075).
- *Code:* one download into `DUMPS_DIR`, kept there, by the pipeline's door: the dumps' bot UA, the
  robots check, one connection (`CONNECTIONS_OF` in `dumps/fetch.ts`: the host states no allowance),
  a cut download resumed by range. GADM publishes no checksum, so the sha256 of the first verified
  download is recorded on its ledger row, and a copy that has one is never downloaded again: no
  request is sent while it is in place. Nor is one sent where a GeoPackage of the release is already on the
  machine (`deployment/gadm_410.gpkg`, `GADM_GPKG`: `docs/tech/gadm-mapping.md` § Source Format, #2961). From this machine on 2026-12-08 the host did not answer a
  `HEAD` within 90 s, so its size and `Last-Modified` are not recorded here; a first download's
  row records the size.
- *Rules:* the [licence](https://gadm.org/license.html) allows non-commercial use and bars
  redistribution without permission. The file stays in `DUMPS_DIR`: it is never served, never
  copied out and never part of a public dump; the loader extracts it beside the zip for the load
  and removes the extraction after. Serving its boundaries from a public host needs that
  permission, owed before deployment (#1175, #769).

**limesromania.ro** (Romania's table of the components of Frontiers of the Roman Empire – Dacia,
`services/sync/componentTables/limesRomania.ts`, #3110).
- *Code:* one page (`/ro/articole/situri-arheologice/`, about 160 kB) is read once per pass of
  *Find component items*, and only when a part of Dacia is still asked about. The request asks the
  robots check first, as a read that reaches a model, and is sent under the runs' User-Agent
  (`userAgent({ bot: true })`) with a 30 s timeout. A failed read gives no hints in that pass, and
  the hints the last pass kept stand. A page no row is read from is a failed read too. The rows
  are kept only for the pass. A matched row's point becomes a hint on the curator's card.
- *Rules:* no terms page; the footer reads "Copyright © - 2026 Limes".
- *robots.txt* is none (404).
- *Complies:* yes, on the terms read on 2026-12-16. The source record is
  `docs/sources/heritage/ro-limes-romania.md`.

**Links only.** Google Maps and Apple Maps (`frontend/src/utils/mapsLink.ts`) and whc.unesco.org
pages are linked, never fetched. `cv-python` calls nothing outside; the frontend loads no font CDN
and no analytics. The hosts a visitor's browser does load from are `THIRD_PARTIES` in
`frontend/src/constants/thirdPartyHosts.ts`, which the privacy page shows and a spec holds to the
web's sources ([privacy-page.md](privacy-page.md) § The servers a browser contacts).
