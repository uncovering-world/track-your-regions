# Public Dumps

The shared pipeline every bulk read goes through
([ADR-0101](../decisions/0101-bulk-reads-come-from-public-dumps-and-wikidata-is-kept-as-a-wide-subset.md)):
it finds the newest complete file of a public dump, reads it line by line
into a consumer, and lets the consumer keep what it built only once the file
is verified. It holds no data of its own. A build that keeps something is a
builder plugged into it, listed in `KEEPERS` (`keepers.ts`), and each has a
section below, from the local Wikidata subset (§ The local Wikidata subset,
ADR-0105), readership (§ Readership, ADR-0055) and English Wikipedia's
structure (§ English Wikipedia's structure, ADR-0121) to the OpenStreetMap
layer. The counting consumer
keeps nothing, which is what the admin panel's *Verify newest* runs.

Code: `backend/src/services/dumps/` — `catalog.ts` (which dumps exist and how
the newest complete file of each is found), `fetch.ts` (the door to the host),
`rangedDownload.ts` (a local copy over several connections), `read.ts`
(reading and verifying), `buildQueue.ts` (the panel's side of a build),
`dumpWorker.ts` and `buildRun.ts` (the worker's), `keepers.ts` (what a build
keeps), `ledger.ts` (the `dump_builds` table), `heldCopies.ts` and
`recordedChecksums.ts` (the files a reader outside the worker takes whole,
§ GADM and UNESCO's list).

Every table a build keeps, and the ledger, lives in the `workbench` schema
([ADR-0124](../decisions/0124-the-dump-built-tables-live-in-a-workbench-schema-and-every-table-declares-its-tier.md)),
which a deployment of the serving tables leaves behind. The database's search
path is `public, workbench`, so a reader names them bare. A builder names the
schema where it creates or inspects a table: its `_next` copies, the subset's
resume record and the redirect staging tables (`inWorkbench`,
`backend/src/db/workbench.ts`), and `indexesOf`, which copies a live table's
indexes onto its copy.

## The catalog

`DUMPS` in `catalog.ts` names every dump the pipeline reads, by key
(`DUMP_KEYS`, the closed list a route accepts):

| Key | File | Verified by |
|---|---|---|
| `wikidata-entities` | `wikidatawiki/entities/<date>/wikidata-<date>-all.json.gz` | the sha1 in that directory's `wikidata-<date>-sha1sums.txt` |
| `enwiki-page`, `enwiki-page-props`, `enwiki-linktarget`, `enwiki-categorylinks` | `enwiki/<date>/enwiki-<date>-<table>.sql.gz` | the sha1 and size `dumpstatus.json` gives the file once its job is `done` |
| `pageviews-user` | `other/pageview_complete/monthly/<year>/<year-month>/pageviews-<yyyymm>-user.bz2` | the host's `Content-Length` and a clean end of the bzip2 stream — no checksum is published |
| `wikipedia-redirects` | `enwiki/<date>/enwiki-<date>-redirect.sql.gz`, and its build reads `<wiki>/<date>/<wiki>-<date>-{redirect,page}.sql.gz` of every counted edition | the sha1 and size each edition's `dumpstatus.json` gives (`wikipediaTableFile`) |
| `wikidata-redirects` | `wikidatawiki/<date>/wikidatawiki-<date>-redirect.sql.gz`, and its build reads `wikidatawiki-<date>-page.sql.gz` of the same run | the sha1 and size the run's `dumpstatus.json` gives (`wikipediaTableFile`) |
| `wikivoyage-usage` | `enwikivoyage/<date>/enwikivoyage-<date>-wbc_entity_usage.sql.gz`, and its build reads `<wiki>/<date>/<wiki>-<date>-{wbc_entity_usage,page}.sql.gz` of every Wikivoyage edition, English Wikivoyage's page table included | the sha1 and size each edition's `dumpstatus.json` gives its `wbcentityusagetable` job (`wikiRunFile`) |
| `wikivoyage-pages` | `other/mediawiki_content_current/enwikivoyage/<YYYY-MM-DD>/xml/bzip2/enwikivoyage-<YYYY-MM-DD>-p<first>p<last>.xml.bz2`, the month's MediaWiki Content File Export in one part (#2355), and its build reads `enwikivoyage/<YYYYMMDD>/enwikivoyage-<YYYYMMDD>-page_props.sql.gz` of the wiki's run of the same date | the sha256 the export's `SHA256SUMS` gives, which is written only once the whole export is, and the host's `Content-Length`; the page properties by the sha1 and size the run's `dumpstatus.json` gives its `pagepropstable` job (`wikiRunFile`) |
| `wikipedia-articles` | `other/cirrus_search_index/<yyyymmdd>/index_name=enwiki_content/enwiki_content-<yyyymmdd>-00000.json.bz2`, and its build reads every part of `index_name=<wiki>_content/` of thirty editions of the same run | the size the host's listing gives and a clean end of the bzip2 stream: no checksum is published. `_SUCCESS` beside an edition's parts says all of them are there (`searchIndexParts`) |
| `person-articles` | `enwiki/<date>/enwiki-<date>-pages-articles-multistream-index.txt.bz2`, and its build reads the index of nine more editions of the same run, and byte ranges of each edition's `<wiki>-<date>-pages-articles-multistream.xml.bz2` | an index by the sha1 and size its edition's `dumpstatus.json` gives its `articlesmultistreamdumprecombine` job (`multistreamFiles`); a range by its bytes, a clean end of its bzip2 stream and the pages it must hold (§ The articles about famous people) |
| `commons-files` | `other/cirrus_search_index/<yyyymmdd>/index_name=commonswiki_file/commonswiki_file-<yyyymmdd>-00000.json.bz2`, and its build reads every part of the same directory, 133 on 2026-12-20 | as `wikipedia-articles` |
| `osm-planet` | `planet.openstreetmap.org/pbf/planet-<yymmdd>.osm.pbf`, the weekly planet named by its Monday | the md5 in `planet-<yymmdd>.osm.pbf.md5` beside it, and the host's `Content-Length` |
| `gadm` | `geodata.ucdavis.edu/gadm/gadm4.1/gadm_410-gpkg.zip`, GADM 4.1's world GeoPackage, kept as `gadm-20220716-gadm_410-gpkg.zip` (the version's release day, then GADM's own name) | no checksum is published: the sha256 recorded on its first verified download, and the host's `Content-Length` while it downloads (§ GADM and UNESCO's list) |
| `unesco-whc001` | `data.unesco.org/api/explore/v2.1/catalog/datasets/whc001/exports/json?select=…`, UNESCO's export of the World Heritage List with the fields the run reads, kept as `unesco-<yyyymmdd>-whc001.json` by the day it was taken | no checksum and no size are published: the sha256 recorded when it is downloaded, after a check that it holds the list's array of records (§ GADM and UNESCO's list) |

Each descriptor's `resolve()` reads the host's own listing (for the planet,
the dated `.md5` files instead) and answers the newest dated file that is
**complete**, or nothing. It never reads a
`latest-` link: a `latest-` link can be repointed while a 100 GB download is
in flight, and while a new Wikidata dump is being written
`latest-all.json.gz` is a 38-byte stub. A dated directory whose checksum is
not yet published is passed over for the one before it, up to six
directories back.

The planet is found without a listing. The `robots.txt` of
`planet.openstreetmap.org` keeps every agent but `wget` off its listings
(ADR-0134), so `resolve()` asks for the `.md5` of the most recent Monday's
file and of each Monday before it, up to six weeks back, and takes the first
that the host serves (`md5Of`). A week whose planet is not out yet answers 404
for its checksum, and is passed over; any other failure (a 429, a 5xx, a
dropped connection, a checksum file that names no md5 for the file) ends the
resolve rather than take an older planet.

GADM's file and UNESCO's export are resolved without a request: the catalog
builds GADM's one file, and UNESCO's of the day, from a constant and the date
(`resolve` reads nothing of the host, § GADM and UNESCO's list).

Every URL is built here from a fixed host (`WIKIMEDIA_DUMPS`, `OSM_PLANET`,
`GADM_HOST`, `UNESCO_DATA`)
and a name the listing gave or the catalog built from a date, and every such name passes `safeFileName` — one plain path
segment — before it becomes part of a URL or a path. A request names a dump by
key and nothing else.

## Reading and verifying

`readDump(file, consumer, options)` in `read.ts`. The compressed bytes pass
through a hashing tap on their way to the decompressor, so a stream is
verified without being stored. At the end of the stream:

- the published checksum must equal the bytes read, where one is published;
- the byte count must equal the host's size, where the host gave one;
- the decompressor must have reached a clean end of its stream.

All three are needed. A stream cut short reads as a clean end of file to a
line reader (ADR-0055 measured it on the pageview files); the decompressor
fails on a truncated gzip or bzip2 stream; and the size catches a cut that
happens to fall on a block boundary. Only then is `consumer.commit()` called.
Any failure — a mismatch, a network error, a decoder error, a consumer that
throws, a cancel — destroys the source, stops the decoder (a bzip2 process is
killed rather than left to notice its closed pipes) and calls
`consumer.abort()`, so a consumer is never left to commit what it half read;
what of its work survives is its own call (the subset build keeps pass 2's
for the next build to pick up after, ADR-0107). The
read rejects with that failure: stopping the decoder breaks the text stream
the lines were read from (`streamLines.ts`), and that stream's late `error` is listened to and
dropped, since an `error` nobody listens to ends the whole process and loses
the failure that stopped the read.

A consumer that splits lines itself (`DumpConsumer.chunk`, the subset
build's two passes) is handed the decompressed text in pieces of about 8 MB
instead, each ending at a line's end and in memory of its own, so a worker
thread can be given it without a copy; `lineCount` says how many lines it has
taken. Every other consumer gets one call per line.

gzip is decoded in-process (`createGunzip`), in 1 MB pieces (`GUNZIP_CHUNK`):
at zlib's default 16 KB Node 22 decoded the entities dump at
207 MB/s, at 1 MB at 392 MB/s, both with the build's consumer attached. The decoder
does not bound a subset build's passes: alone it gives 892 MB/s in the image, against
938 to 1,039 MB/s for `pigz` on zlib-ng (#2597), so a pass is bound by what follows it
(splitting lines, hashing, handing pieces to the workers, and the workers). bzip2 runs as a child process,
`/usr/bin/bzip2 -dc` by its absolute path, whose exit code is what says the
stream ended cleanly: Node has no bzip2 of its own, and the worker's image
installs `bzip2` only, no parallel decoder (no `lbzip2` or `pbzip2`), so a gzip file is preferred
wherever the host offers both.

**A binary file is held, never read by lines.** A file whose `compression` is
`none` (the planet's PBF) is read whole by a tool rather than line by line.
`readDump` refuses it. `holdVerifiedCopy(file, options)` brings its local copy
to full size, reads it once from disk through the checksum, verifies the
checksum and the size, removes the older copy, and answers the copy's path. A
copy that does not verify is deleted, as `readDump` deletes one. It needs
`DUMPS_DIR`, since a tool cannot read the host's stream. A verify build of
such a dump holds the copy and reports it as kept, with no line count.

**A part of a file is read from the host alone.** `readStreams(file, from, to)` reads the whole bzip2
streams that stand between two bytes of a file and answers their text. It keeps no local copy. The
file's checksum says nothing of a part, so it checks what it can: the host answered `206`, every byte
asked for came, and the decoder reached a clean end. The caller checks that the text holds what it
looked for (§ The articles about famous people).

## Stream or local copy

`DUMPS_DIR` (environment; `.env.example` has the note) decides:

- **Empty** — every file is read straight from the host as a stream and
  nothing is kept on disk. A cut stream starts the file again on the build's
  next attempt (§ A build the network cut).
- **A directory** (a container path under `/app/data`, e.g. `/app/data/dumps`)
  — the file is first brought to the host's full size in that directory
  (`downloadTo` in `fetch.ts`), then read from disk. Where the host names the
  file's size, what is left is split into one range per connection the host
  allows (`downloadRanges` in `rangedDownload.ts`; ranges under 64 MB are not
  split off) and each range is written at its own offset in `<file>.part`,
  with where every range has got to saved in `<file>.part.json`. A cut
  download resumes each range where it stopped, and the file takes its own
  name only once every range is written. `dumps.wikimedia.org` serves about
  5 MB/s per connection, so three connections bring the 156 GB entities dump
  in under 3 hours instead of about 8 (measured 2026-10-14). A copy from
  before, written in order from byte 0, is continued from its end. Where the
  host names no size, the rest is fetched in order over one connection with a
  `Range` request from what is already on disk. A host that does not
  answer the range with `206` fails the build rather than appending a whole
  file to a partial one, except a `416` to a copy already at full size from a
  host that named no size: the copy is whole as far as the host can say, and
  the checksum decides. A copy at full size is never downloaded again, so
  one that fails verification — a checksum or size mismatch, or a stream the
  decoder refuses — is deleted, and the next build downloads it afresh; a
  failure of the network, the consumer or a cancel keeps it. `data/dumps/` is
  gitignored.
- **Every file a build reads whole** goes through the local copy, not only the
  dump's own: every counted edition's redirect and page tables (the
  redirects), Wikidata's page table (the item redirects), every Wikivoyage
  edition's usage and page tables (the items Wikivoyage uses), English
  Wikivoyage's page properties (its articles). A build cut halfway through
  every counted edition's tables reads the ones already whole from disk when
  it is started again, and resumes the one it was reading (#2419). The catalog names
  those files per dump (`readsAlso`), so their older copies are retired as the
  dump's own file is (below).

The full Wikidata dump is well over 100 GB, so a local copy needs a disk with
room for it; a machine without one streams.

**One copy per dump** (`localCopies.ts`, #1456). Every file the catalog names
carries its date as the second part of its name
(`wikidata-20261005-all.json.gz`, `enwiki-20261001-page.sql.gz`,
`pageviews-202609-user.bz2`), save a content export's part, whose date is
dashed and followed by the page range it holds, which moves from month to month
(`enwikivoyage-2026-10-01-p1p221280.xml.bz2`, read as the dump
`enwikivoyage-*-p*.xml.bz2` of `20261001`). `copyOf` reads a name's dump and
date, with its leftovers: a ranged download's `.part` and state, a subset build's terms
spool and first-pass result. A dump dated by day keeps one copy: once a copy
is verified, `readDump` removes the older copies of the same file
(`olderCopies`, matched by the catalog's `isFileName` and `readsAlso`, so
German Wikipedia's newer page table retires only its older page table); before a download, it removes them
first when the disk cannot hold what is left of the new one beside them
(`makeRoom`, `freeBytes`, with what a resumed ranged download already holds
read from its saved ranges, `bytesHeld`). The monthly pageview files are
twelve different months, which readership reads together (ADR-0055), so none
of them is an older copy of another and this rule removes none; readership's
build keeps the current year's twelve and removes only a month past them, or an
earlier year's month once kept (§ Readership). Either is said in the build's message (`onNote`), as is a
copy that could not be removed: the verified read stands. One build per dump
runs at a time in any process (§ A build), so no build of that dump is reading
an older copy then.

**A build from the local copy.** A build reads the newest file the host lists,
or, asked `from: 'local'`, the file of the dump's newest local copy
(`newestLocalCopy`, by the catalog's `isFileName`): its resolver walks the same
dated directories and keeps to that file name (`only`), so the copy is still
verified against the host's checksum and size. A copy downloaded for hours is
built from even after the host has published a newer dump. A copy whose
directory the host no longer lists among its recent ones cannot be verified,
and the build says so. A keep of the OpenStreetMap layer from the local copy
with no weekly planet on disk reads the current planet as it stands instead
(`readsAsKept` in `buildQueue.ts`, § The OpenStreetMap layer).

## The host's rules

`dumps.wikimedia.org` caps a client at three connections, rate-limits, and
enforces the Wikimedia User-Agent policy; it publishes no `robots.txt`.
`fetch.ts` holds at most `HOST_CONNECTIONS` (3) open per host from this
process (eight to `planet.openstreetmap.org`, whose S3 bucket the OSM wiki
calls unlimited, `CONNECTIONS_OF`). The dump worker is the one process that
asks a dump host anything: its builds and its daily check of the newest
dumps (`newestOnHost.ts`) share that one count, and the backend opens no
connection to a Wikimedia or OpenStreetMap dump host at all (#2353). The two
files a reader outside the worker takes whole are the exception, on hosts of
their own: the loader fetches GADM's and the World Heritage run UNESCO's
(§ GADM and UNESCO's list). `fetch.ts` sends the bot `userAgent()` with the purpose `public dump builds` on
every request, follows redirects, and never retries a request: a failed one
fails the read, and the build tries again only as § A build the network cut
says. A read opens one connection and a
download into the local copy up to the host's cap. The worker runs one build at a
time, so a second build waits as a queued row (§ A build), not on a
connection.

`planet.openstreetmap.org` redirects every file to the OpenStreetMap
Foundation's S3 bucket, whose bandwidth the OSM wiki calls unlimited. It
asks for HTTPS and no downloads through a web browser, and its `robots.txt`
keeps every agent but `wget` off the listings, which the catalog never reads
(§ The catalog). Its cap is eight connections (ADR-0136 decision 3); the
User-Agent and retry rules apply as to any host, and the cap is counted
against the host the URL names.

What the files may be used for is the dump's own licence, and a table built
from one carries it (ADR-0101): Wikidata's entities and the pageview counts
are CC0; a table derived from the Wikipedia dumps is CC BY-SA and attributed;
the planet and anything cut from it are ODbL (ADR-0059, ADR-0134 decision 7);
UNESCO's list is CC BY-SA 4.0, its descriptions credited (ADR-0149); GADM's
file is free for non-commercial use and may not be redistributed, so it never
leaves `DUMPS_DIR` (§ GADM and UNESCO's list).

`geodata.ucdavis.edu` (GADM) states no allowance, and `fetch.ts` holds it to
one connection; a cut download still resumes by range. `data.unesco.org`
counts every request against a daily allowance of 10 000, so its export is
never asked for its size first. `docs/tech/external-services.md` has both
hosts' terms.

## GADM and UNESCO's list

Two inputs of a build from scratch are one file each, with no listing and no
published checksum (#2075): GADM 4.1's world GeoPackage, which
`npm run db:load-gadm` loads into `administrative_divisions`, and UNESCO's
`whc001` export, the World Heritage List the World Heritage run reads. Both
are entries of the catalog (`gadm`, `unesco-whc001`) marked
`checksumRecorded`, and both are kept in `DUMPS_DIR` like every other copy.

**A sha256 recorded on the first fetch.** Neither host publishes a checksum,
so the first verified download of a file has the sha256 of its bytes taken
(`holdVerifiedCopy`) and recorded on its ledger row (`checksum_actual` of a
`success` row of `dump_builds`); the ledger is the record, and no table of its
own holds them. Every later read of the same file is held to the first sha256
recorded for its name (`withRecordedChecksum`, `recordedChecksums.ts`): a copy
that changed on disk, or a second download whose bytes differ, is refused as a
damaged file and deleted, as any copy that fails verification is. A copy that
has a recorded sha256 is read in place and **never fetched again**: neither its
size nor anything else is asked of the host while it is there
(`hasRecordedCopy` in `read.ts`). The record is in the ledger of the database
the reader writes to, so a new database holds none for a copy the directory
still has. GADM's copy is then recorded again on its first read, which a
download from a host that names the size does not repeat (`downloadTo` stops
at a copy already at full size, and the row says it was found in place).
UNESCO's is not taken again under its own day: `holdCopy` fetches today's
file instead, so no row names a day the list was not taken on, and the older
copy goes once the new one is verified.

**GADM's file** is GADM's own `gadm_410-gpkg.zip`, kept under
`gadm-20220716-gadm_410-gpkg.zip`, the day of version 4.1 (16 July 2022) before
GADM's name, so its date reads off its name as every copy's does. It is one
version, so it never goes stale and the worker never asks for a newer one
(`newestOnHost.ts` passes over a `checksumRecorded` dump). It is downloaded
by ranges over the host's one connection where the host names its size, and
in order with a `Range` from what is on disk where it names none; either way a
cut download resumes. **The file is never redistributed**: GADM's terms bar it,
so it stays in `DUMPS_DIR`, is never served (nothing serves that directory),
never copied out and never part of a public dump. Where no GeoPackage of the
release is already on the machine (`docs/tech/gadm-mapping.md` § Source Format), `npm run db:load-gadm`
(`cmd_load_gadm` in `scripts/db-cli.sh`) runs `backend/src/scripts/holdGadmCopy.ts`
in a one-off backend container, with or without a terminal: it takes the copy
in place, or fetches it through the pipeline's code where it is missing
(`holdCopy`, below), and prints its path. The loader's container mounts the
data directory, extracts the GeoPackage into a directory of its own inside
`DUMPS_DIR`, loads it, and removes the extraction when the load ends. With
`DUMPS_DIR` empty the loader uses `/app/data/dumps`, the directory
`.env.example` suggests; a `DUMPS_DIR` outside `/app/data`, or with a `.` or
`..` segment, is refused, since the loader's container sees only that mount,
and a trailing or doubled `/` is dropped, as the backend's `path.join` drops
it from the path it prints (`gadm_dumps_dir`). The directory must be writable
by the backend's user (`node`, uid 1000 on Linux), as it already is for the
dump worker, which runs as the same user and writes the same directory. The GeoPackage the loader once
looked for in `deployment/` or `~/` is no longer read.

**UNESCO's export** is one file a day it is taken,
`unesco-<yyyymmdd>-whc001.json`. The portal makes it afresh on each request
and answers a `HEAD` with no size, no date and no range support (read
2026-12-08), so it is fetched whole from its first byte into `<file>.part`,
which takes the file's name once the stream ended (`downloadWhole` in
`fetch.ts`, `resumes: false`): a range of a second answer is no part of the
first, and a cut fetch starts again. Before its sha256 is recorded, the copy
is checked to hold the list's array of records (`wrongWith`), so an error the
portal answered with a 200 is never recorded as the list. GADM's first
download is checked the same way to be a zip that lists a GeoPackage, read
from the zip's directory at its end (`zipEntries.ts`): a sha256 recorded of an
error page would refuse every true download after it, for good. A copy stands for a
week (`UNESCO_FRESH_DAYS` in `services/sync/unescoApi.ts`, the other copies'
weekly interval): the run reads one younger in place, held to its recorded
sha256, and takes a new one when it is older, missing or taken before the run
read one of its fields (`fieldsLacking`), which removes the older copy once
verified (`olderCopies`). A copy taken the same day is read all the same. The run's records and writes are
the ones it made from the portal's answer before: the copy holds the same
export. A deployment with no `DUMPS_DIR` reads the export from the portal on
each run, keeping nothing, as every dump is read there (`readFromHost`).

**Fetched by the reader.** `holdCopy` in `heldCopies.ts` is what both readers
call: it finds the newest local copy (by the catalog's `isFileName`), takes
it where it stands (`freshForDays`) and has a recorded sha256, and otherwise
fetches the file under a ledger row of its own (`openFetch`): a running
`verify` row with the reader as its runner (`script:load-gadm`,
`sync:unesco`), which beats every five seconds, follows a cancel from the
panel, and closes with the sha256 and what was done. The row holds the one
active build a dump may have, so the reader and a worker's build never
download the same copy at once; the second is refused. Once the row is held,
the recorded sha256 is asked again: a build that verified the same file while
the reader waited has recorded it, and its copy is read in place rather than
downloaded over. A fetch that a request's timeout stopped closes `failed`;
only a cancel from the panel or of the reader's run closes it `cancelled`. The reader fetches
rather than queue a build, since the worker runs one build at a time and that
one may be the Wikidata subset's day. The World Heritage run waits out a
failed fetch (a 5xx, a cut, a damaged copy) with a growing pause, and a 429
for as long as its `Retry-After` asks, as it waited on the portal before; so
it does a copy a newer one retired between its verification and its read. The
pipeline itself still retries nothing.

**On a run's row.** `copiesInPlace` names beside the kept copies the newest
verified copy of each (`newestRecordedCopies`): GADM by its version's day,
UNESCO's list by the day it was taken, in the same `key: date` form. The World
Heritage run then names the list it actually read (`recordCopyRead`), which is
the copy it took itself where the one in place had gone stale. A copy no
verified fetch has recorded is left out.

**On the panel.** Neither has a card, since nothing is built from either: both
are rows of the developers' table under their source (GADM, UNESCO), with
their builds and *Verify newest*, which fetches the copy where it is missing
and records its sha256, or checks the copy in place against the one recorded.

## A build

A build runs in the dump worker, a process of its own
([ADR-0106](../decisions/0106-public-dump-builds-run-in-a-worker-process-queued-through-the-ledger.md)),
so an edit, a `git pull` or a restart of the backend does not stop it. The
backend and the worker talk only through the build's `dump_builds` row:

1. **Queued.** `startBuild` in `buildQueue.ts` checks the request — a keeping
   build needs a builder (`keeperOf` in `keepers.ts`), a re-derive a builder
   that can derive again and a build of it in place, a build from the local
   copy needs one — and queues a row (`enqueueBuild`) holding what was asked
   for (`request`: the kind, and the local copy's file to keep to).
2. **Taken.** The worker (`workLoop` in `dumpWorker.ts`, entry
   `backend/src/worker.ts`, run as the `dump-worker` compose service with
   `npm run worker` and no file watcher; the service builds the backend's
   Dockerfile on its Debian base, `BASE=node-osm`, which adds `osmium-tool`
   and `osm2pgsql` for the OpenStreetMap layer, ADR-0134) takes the oldest queued row
   (`claimNextBuild`, `FOR UPDATE SKIP LOCKED`) and runs it (`runBuild` in
   `buildRun.ts`): it resolves the file and records it (`recordFile`), reads it
   through the counting consumer for a `verify` build or the dump's builder for
   a `keep` build — a `rederive` finds and reads no file, and runs the
   builder's derivation alone (`Keeper.rederive`) — and closes the row (`closeBuild`) as `success`, `failed` or
   `cancelled`, with what it did on the way (an older copy removed) in the
   message either way.
3. **Followed.** Every `BEAT_EVERY_MS` (five seconds) the build writes its
   progress — phase, message, bytes downloaded and read, what the read is
   measured against (`total`), lines, when the step running now started
   (`stepStartedAt`), and the time the step has left at its pace so far
   (`PassClock`: none in a step's first minute, a new clock for each step,
   none in a step that reads no file) — and its heartbeat to the row (`beat`),
   and the panel reads them back (`buildProgress`), whatever process runs the
   build, showing the time left as "about 1 h 10 min left in this step". A step is
   named by its message before a colon (`stepName`); a new step resets what
   is measured, starts its clock and counts one more (`step`, the ordinal),
   while a message of the same step only says more. The panel's answer also
   carries the build in the shape every long admin operation reports
   (`operation`, #1356): step by ordinal and message, with no step count since a
   build names its steps as it goes, measured as `read` against `total`, and
   `BuildProgressDetails` draws it with `OperationProgressView`, sizes for
   counts, beside the ETA and the heartbeat.
4. **Stopped.** *Cancel* (`requestCancel`) closes a queued row at once and
   marks a running one (`cancel_requested_at`); the build reads the mark with
   its next heartbeat and ends as `cancelled`. A worker that stops (SIGTERM)
   ends its build as `failed`, saying to start it again. A worker ended by an
   error nothing caught first closes the builds it runs as `failed` with that
   error's message (`failBuildsOf`, `backend/src/worker.ts`; the stack goes to
   the log only), then exits with 1; compose starts it again
   (`restart: on-failure:5`) to take the next queued build, and never the
   failed one, which the admin starts again. Docker keeps that count while the
   container exists: after five crashes the worker stays down, and queued
   builds wait until `docker compose up -d dump-worker` recreates it.

One build per dump is queued or running at a time, whatever process runs it
(#1463): a unique index admits one such row per dump, and a second request is
refused with 409 (`BuildAlreadyRunning`) — a second download of the 156 GB
entities dump beside the first would fill the disk under both. Each row names
what runs it (`runner`): the worker's builds are `worker:<hostname>`
(`WORKER_RUNNER`), and compose fixes the worker's host name so it stays the
same across a restart and a recreated container; anything else that takes a
build names itself. A `running` row is closed as `failed`
(`closeOrphanedBuilds`) when it stopped beating for five minutes, and a worker
that starts also closes at once the rows of its own runner, which its previous
run left; the backend's startup and the panel's list close the stopped ones
too. A queued row waits for a worker: a stack without one shows it waiting.

The worker runs the code it started with: a change to the build reaches it on
`docker compose restart dump-worker`, which stops the build it is running. A
builder merged after the worker started is unknown to it, and the panel, which
runs the new code, cannot tell. So the worker asks again: a `keep`, a
`rederive` or a `trial` of a dump it has no builder for fails before it reads
anything, saying to restart it (#1670). Dump build 14 on 2026-10-18, the first `keep` of `enwiki-page`,
read the file as a verify, reported success and kept nothing.

The worker also runs a world view's geometry computation
([ADR-0122](../decisions/0122-a-world-views-geometry-computation-runs-in-the-dump-worker-beside-its-builds.md),
#1658), queued from the panel in a ledger of its own (`geometry_computations`,
`controllers/worldView/computationLedger.ts`) and taken by a second loop
(`computationLoop` in `controllers/worldView/computationRun.ts`) beside the
builds' loop, each loop one piece of work at a time. A computation does not wait
behind a build, nor a build behind a computation, unless the one holds the host's
memory under the other's floor (§ A heavy job never runs beside a sync run). Its row is followed, stopped
and closed after a crash the way a build's is, and a restart of the worker, or
an admin's cancel, cancels the statement in flight in the database (ADR-0123). `docs/tech/world-views.md` § Geometry
Computation has the rest.

`dump_builds` (migrations `095-a-dump-build-is-recorded.sql`, `100-…`,
`101-a-dump-build-is-queued-for-the-worker.sql` and
`109-a-dump-build-says-what-it-did.sql`) records each build: the dump,
what was asked for, the file and its date once resolved (none for a build that
ended before it found one), the mode (`stream` or `local`), the bytes and lines
read, the published and the computed checksum, the status (`queued`,
`running`, `success`, `failed`, `cancelled`) and the error, who started it,
what runs it, its progress and when it last beat, a cancel asked for, and when
it finished. A build that ended well says what it did in `outcome` (#1527):
what it verified and kept, how long each step took (`StepTimes` in
`stepTimes.ts`, read off the phase messages the build reports; a step under a
second is left out), and what it
did on the way, such as an older copy removed. It is what says which dump a consumer's tables were built from.

### A build the network cut

A build cut by the network tries again by itself (`retrying` in `buildRun.ts`,
#2419). On 2026-11-10 the development stack's name resolution went, and then
dumps.wikimedia.org closed long downloads after 75 MB, 480 MB, 1 GB and
2.2 GB. Five of six refreshes failed twice each, and each was started again
by hand.

- **What counts as the network's** (`networkFailure` in `fetch.ts`): a name
  that did not resolve, a connection refused, closed or reset (undici's
  `terminated`), a range the host ended early, and a host's 502, 503 or 504.
  A damaged file (a checksum or size mismatch, a stream the decoder refuses),
  a host's refusal (any other 4xx, a 429 among them), a cancel and the worker
  stopping are never retried, save the wait the host asks of a build of the articles about
  famous people (§ The articles about famous people). Nor is the planet (`retriesACut: false` in the
  catalog): a failed update of the OpenStreetMap layer waits for the next one
  (ADR-0134 decision 1, ADR-0136 decision 3). Only a failure of a request
  to the host counts (`hostFailure`): a database connection a build's own
  writes lost carries the same codes, and is neither retried nor read as
  the host's cut.
- **How often**: three more attempts, about 1, 5 and 15 minutes after the one
  before failed (`RETRY_PAUSES_MS`). Each attempt starts the build again with
  the same row and resolves the file again; its local copies resume from
  their saved ranges, and the files already whole are read from disk. The
  host's three connections and its User-Agent policy hold as for any read.
  The attempts are counted from the build's last progress, not from its start
  (`movedOn`, #2440). A cut in a file not cut before, or with
  more of that file on disk than any earlier cut left, starts the count again. A read with no local
  copy keeps nothing of a file, so more bytes streamed count as no progress. So a build fails only
  when the network cuts it four times with nothing gained between. Readership
  reads twelve files of about 5 GB, and counted from its start it ran out of
  attempts in its third month on a host that cut every few hundred megabytes.
- **While it waits** the row says so (`progress.retry`: when, which attempt
  of how many, and what cut the last one), and its message says the copy in
  place stands. The panel shows a retry, not a failure: *Waiting to try
  again: attempt 2 of 4 at 18:05* (`retryLine` in `DumpBuildProgress.tsx`).
  A cancel or a stopping worker ends the wait at once, even one that came while
  the row was being written.
- **A read the network cut** ends with a `CutDownload` (`read.ts`), whose
  message says what happened in words: *The connection to dumps.wikimedia.org
  was closed after 2.2 GB of 3.6 GB of wikidatawiki-20261101-page.sql.gz*,
  the bytes of a local copy read from its saved ranges.
- **A build that fails anyway** says, after its reason, what the next build
  does: it resumes from the 2.2 GB of the file on disk, or from what is on
  disk where a listing or a status file was what failed, or reads its files
  from their start where no local copy is kept. A keeping build also says
  that the copy in place, with the date of the dump it was built from, is
  unchanged and still read, since a build is swapped in only whole; any
  failed keeping build says it. Readership keeps each month as it is read
  (`keepsAsItGoes` on its keeper), so its failed build says that the months
  it kept stay kept and the rest of the year in place is unchanged.

### Every copy updates itself

Every copy built from a dump brings itself forward on a schedule (ADR-0195), as the
OpenStreetMap layer has since ADR-0134 decision 6. Between builds, at most every ten minutes
(`SCHEDULE_EVERY_MS` in `dumpWorker.ts`), the worker looks at each copy (`queueDueCopies` in
`scheduledCopies.ts`). A copy's keeping build is due (`copyDue` in `copySchedule.ts`) when all of
these hold:

- its schedule is on;
- a copy is in place: a first build stays an admin's;
- the host has a newer dump than the copy was built from, as the worker last learnt it
  (`dump_newest_on_host`, § The admin panel);
- nothing of the dump is queued or running;
- the copy is older than its interval, counted from its swap;
- no self-queued build of it that failed or was cancelled started within the interval.

While a copy of the whole database stands for trying a changed rule (`copiesStanding` in
`databaseCopies.ts`, ADR-0308), nothing is queued and a scheduled row already queued is not taken.
A keeping or rederiving build an admin asks for is refused then, since the copy would hold the
replaced blocks on the disk.

A copy built with another copy as input is also due when it needs a rebuild: that copy moved,
or a part of it is missing (`followsInputs` on its keeper, `followerStale` in `copyDue`). It then needs no newer dump of its own and no wait for
its interval. Readership folds each month with the edition redirects in place. Once the
redirects copy is swapped, the year is no longer whole (`yearStanding`). Its build refolds the
months whose redirects are older (`keptAlready`). The schedule that moved the redirects
therefore also queues readership's refold, rather than waiting for an admin, unless
readership's own schedule is off, or a self-queued refold failed or was cancelled within its
interval. Then the refold waits for an admin's build, or, after a failed try, until the interval
has passed. The same schedule also resumes a year a build left short, a month of the twelve
missing, since that copy needs a rebuild too (`followerStale`). Meanwhile the runs
go on reading the months as they were folded (`readershipYear` reads a year whose twelve are
held, whatever redirects folded them). The refold is queued and then runs for hours, and a few
articles renamed in a month are the whole difference.

The layer keeps its own trigger, the daily diffs past it (§ The OpenStreetMap layer, *The
schedule*). A due build is queued from the newest dump, in the mode the machine keeps
(`queueScheduledBuild`), as a row `{kind: 'keep', scheduled: true, notBefore}` that the worker
takes 30 minutes later (`QUEUED_LEAD_MS`), so whoever pulls the machine's checkout can cancel it.
Such a build never brings a copy back. A host's status file it could not read is passed over, so
the newest file it resolves can be older than the copy in place, and then the build refuses it
before recording it (`refuseOlderScheduled` in `buildRun.ts`). *Update* on the card asks the host
again at once. The schedule asks again only after its interval, since `copyDue` counts it from the
refused build. The same date is allowed, since a follower's refold rebuilds the dump it was built from.
Nor does a scheduled build run once its copy's schedule is off: the worker reads the schedule
again as it takes the build, the layer's update included, and fails it with no file read
(`refuseScheduleTurnedOff` in `buildRun.ts`, #2129), since the look that queued it read the
schedule before it queued, and a schedule turned off between the two would leave it to download.

Each copy's interval defaults to 7 days, and the Wikidata subset's to 30 (`scheduled` in
`keepers.ts`). The subset's dump is weekly and its build takes the worker most of a day, while
the others' dumps are published monthly. The articles about houses, the articles
about famous people and the pictures of Wikimedia Commons take no interval (§ The articles about
houses, § The articles about famous people, § The pictures of Wikimedia Commons). An admin sets 1 to 30 days, or off, on the copy's row
(`PUT /api/admin/dumps/:dump/schedule`, a row of `dump_schedules`; no row means the default).
The card words it as what it is, "Updates itself within 7 days of a newer dump"
(`DumpScheduleLine`, #2716): a copy built from a dump alone is never built again before a
newer dump is out, so "every 7 days" read as a promise of a weekly copy beside a monthly dump.
A copy that follows another (`followsInputs`) is also rebuilt at once when that copy moves, so
readership's line adds "and at once when a copy it reads is updated". The layer's line still
reads "every 7 days", since it takes the daily changes past it.
The build then swaps in only once no run reads the copy (below).

### A copy is never swapped in under a run

A kept copy is swapped in only while no sync run or dry run is alive
(`swapGuard.ts`, #2415). A run reads the copies as they stood when it started.
A swap under it would leave its two halves on two dumps, and two runs compared
main against a branch would not stand on the same inputs.

- **Where.** Each builder swaps through `swapWhenNoRunReads`: the subset build and
  its re-derive, English Wikipedia's structure, both redirects, the items
  Wikivoyage uses and the OpenStreetMap layer's build and update. Readership
  keeps each month in its own step, so each month waits in the same way. English
  Wikivoyage's articles are read by the world-view extraction, not by a run, and
  their swap waits for nothing.
- **One lock, `SWAP_LOCK`**, a session advisory lock that four parties take:
  - **A swap** takes it alone (`pg_try_advisory_lock`) and swaps only where no run is
    alive besides. Otherwise it lets the lock go and asks again every 30 seconds.
  - **A pass** holds it shared for as long as it runs (`holdCopiesForReading` in
    `syncPass.ts`), so no swap lands between one kind's run and the next's.
  - **A run's start** holds it shared while it writes its log row (`createSyncLog`,
    `openRunLog` in `runInputs.ts`), so no run starts in the middle of a swap.
  - **A heavy job's start** takes it alone, as a swap does (§ A heavy job never runs beside a
    sync run, below).

  A client that cannot let the lock go is closed rather than handed back to the pool
  holding it. A crashed pass's lock goes with its connection.
- **A run alive** outside a pass is a log row `running` whose progress was written in the
  last five minutes. `syncProgressWriter.ts` writes it every 15 seconds at least, so a row
  a crashed process left `running` stops holding swaps back after five minutes.
- **While it waits**, the build's row carries the runs it waits for (`progress.waitsFor`), and
  its message names them, for example *Waiting to swap in until the run of Public art (a dry run)
  ends*, or *until the sync work reading the copies ends* between two of a pass's kinds, during a run's after-steps or during the component search. The run's card
  on the sync panel names the copies waiting for it (`waitingBuilds` on the run's status,
  `buildsWaitingFor`), so a long pass and the build behind it read as what they are. A cancel
  ends the wait with its own reason.
- **Each run's log row names the copies it read** (`copies_read`, migration 226): the dump
  date of every copy in place when it started, written under the same lock
  (`copiesInPlace`). English Wikivoyage's articles are left out, since no run reads them (`readByRuns: false` on their keeper). Readership's dump date stays the same through a refold,
  so its entry also carries which redirects builds folded its twelve months, after a `#`
  (`Kept.revision`, `59@2026-10-01×8,64@2026-11-01×4` halfway through a refold), answered as
  `revision`. The run history shows them on each row, readership with the dates of the redirects
  it was folded with (*folded with the redirects of 1 Oct (8 months) and 1 Nov (4)*), so a
  comparison across a swap or a refold shows as one.

### A heavy job never runs beside a sync run

A dump build or a world view's geometry computation does not start while a sync run, a dry run
or a pass is alive. A run does not start while one of them works (`heavyJobs.ts`,
[ADR-0276](../decisions/0276-a-heavy-job-and-a-sync-run-never-run-together-and-a-heavy-job-waits-for-memory.md),
#3285). On 21 December 2026 a places pass and the OpenStreetMap layer's update ran together, and
the host thrashed for nine hours. A verify is no heavy job: it reads and checksums the file and loads
nothing into the database, so it starts at once, holds no work lock and waits for no memory.

- **Whoever holds first goes on.** The worker takes the build or the computation (its row is
  `running`) and then waits (`startWhenHostIsFree`). It takes `SWAP_LOCK` alone and, where no run
  is alive, takes a work lock of its own: `pg_advisory_lock(BUILD_AT_WORK, <build id>)` or
  `COMPUTATION_AT_WORK` with the computation's id, on a client it keeps until it ends. Then it lets
  `SWAP_LOCK` go. While a run is alive or a pass holds the copies, it asks again every 30 seconds.
- **A run's start** reads the work locks held in the database (`jobsAtWork`, from `pg_locks`) under
  `SWAP_LOCK` shared, and writes no log row while one is held: `openRunLog` refuses with `HostBusy`.
  The run asks again every 15 seconds (`openWhenHostIsFree`, `services/sync/runStartWait.ts`). Each
  kind of a pass starts that way, and a pass holds `SWAP_LOCK` shared from its start, so no heavy
  job starts between two of its kinds.
- **A build lets its work lock go while its swap waits for a run** (`waitForRuns` in
  `buildRun.ts`). A pass that waits for the build would otherwise hold that swap back for good. It
  takes the lock again when the swap comes, holding `SWAP_LOCK` alone with no run alive, so
  readership's build goes on to its next month without a run beside it.
- **Memory.** Before `SWAP_LOCK`, the job reads `MemAvailable` from `/proc/meminfo`, which the
  worker's container shares with the host, and waits while it is below the job's floor
  (`MEMORY_FLOORS` in `hostMemory.ts`). The floors sit under what the idle development host had
  available, 16.8 GB on 21 December 2026, so none waits for good:

  | Job | Floor |
  |---|---|
  | A cut of the OpenStreetMap layer: a keep, a sample, a trial | 12 GB |
  | A build of the Wikidata copy: a keep, a sample, a trial | 12 GB |
  | Any other build | 6 GB |
  | A geometry computation | 4 GB |
  | The OpenStreetMap layer's outlines read again (*Read the outlines again*) | 4 GB |

  The outlines read again cuts nothing: its statements run in the database over the layer's
  areas, one at a time, with no index built, no file read and nothing held in the worker. That is
  a geometry computation's shape, so it asks a computation's floor.

  A system with no `/proc/meminfo` waits for no memory.
- **What the wait says.** The build's row: *Waiting to start until the run of Monuments & memorials
  ends*, *until the sync work under way ends* while a pass holds the copies, or *until the host has
  12.0 GB of memory available. It has 7.9 GB now*. A computation's status, which anyone may read,
  names no run and no figure: *until the host has enough memory available*. The run's card:
  *Waiting to start until the dump worker finishes: OpenStreetMap layer (a build)*. Each log says
  so when what is waited for changes: the worker's under `[Heavy jobs]`, with the memory figures,
  and the backend's under the run's source prefix.
- **A cancel ends the wait.** A build's or a computation's cancel reaches it through its heartbeat,
  and the row closes as cancelled. A run's cancel ends its wait within a second, and the run leaves
  no log row. A worker restarted during a wait closes the row as failed, as it closes any build it
  ran.
- **A crashed worker holds nothing.** A work lock goes with its client's connection.
- **Every service of `docker-compose.yml` has a memory limit** (#3285), so a runaway process is
  killed inside its own container rather than freezing the host. The lock keeps two heavy jobs
  apart; the limits stop one that outgrows what it was given. They add up past the host's RAM on
  purpose, and a limit above a machine's RAM limits nothing, as on a CI runner.

  | Service | Limit | With swap |
  |---|---|---|
  | db | 20 GB | 22 GB |
  | dump-worker | 16 GB | 18 GB |
  | backend | 10 GB | 12 GB |
  | frontend | 4 GB | none |
  | cv-python | 4 GB | none |
  | martin | 2 GB | none |
  | db-loader | 4 GB | none |

  The database's limit is sized for the dev stand, whose local `docker-compose.override.yml` gives it
  6 GB of shared buffers and 2 GB of `/dev/shm`, with a Wikidata copy's index phase on top: four
  statements at a time, each with 1 GB of `maintenance_work_mem` for the statement as a whole
  (`INDEX_SESSION`, `INDEX_LANES`), about 13 GB in all. Wikidata build 13 took the container to
  16.6 GB (ADR-0276), a figure not yet split into the server's own memory and page cache, which a
  limit reclaims; 20 GB keeps room above it until the keeper measures one. It is also the last the kernel's
  OOM killer picks (`oom_score_adj: -500`): a crash of Postgres empties every UNLOGGED copy. For the
  same reason a stop or a recreate gives it two minutes to finish its shutdown checkpoint
  (`stop_grace_period`, #3302): with Docker's default of ten seconds, the recreate that took these
  limits on 2026-12-21 killed it mid-checkpoint and emptied every copy. The
  dump worker carries its own limit, not the backend's it extends, for an `osmium` cut or a geometry
  computation. The GADM loader (`db-loader`, the tools profile) runs only when a load asks for it. A
  limit changes only when the container is recreated (`npm run dev`), not on a restart.

## The local Wikidata subset

Code: `backend/src/services/dumps/wikidata/` —
[ADR-0101](../decisions/0101-bulk-reads-come-from-public-dumps-and-wikidata-is-kept-as-a-wide-subset.md)
decision 2 as narrowed by
[ADR-0105](../decisions/0105-the-wikidata-subset-follows-containment-chains-and-is-kept-compact-and-swapped-in-whole.md).
A `keep` build of `wikidata-entities` runs `buildSubset` (`subsetBuild.ts`),
which reads the file twice through `readDump`, each pass verified:

1. **Scope** (`scope.ts`). `ScopeCollector` scans every line without parsing
   it (`entityLine.ts`: the entity's id, whether a main snak has a value for a
   property, the items the main snaks name) and keeps ids and edges only, in
   bit sets and typed arrays (`idSets.ts`). It keeps the seeds (a coordinate,
   P625, or a class, P279), a seed's P31 classes and its place, part and
   collection values and what it is based on (P131, P276, P361, P527, P195, P189, P144), what a seed
   depicts or commemorates (P180, P547, `SUBJECT_PROPERTIES`, one hop and one
   way: Sardar Vallabhbhai Patel, whom the Statue of Unity depicts, has no
   coordinate, #1832; measured on 2026-10-23 at about 38 300 items and
   2.5 GB, 1.35% of the kept bytes), the people a seed names as its creator
   or architect (P170, P84, `MAKER_PROPERTIES`, the same way: the card links
   Bernini, Saint Peter's Square's architect, to his English article, #2712;
   kept apart from `SUBJECT_PROPERTIES`, which `keepsSubjects` reads), the events a seed
   names as significant (P793, `EVENT_PROPERTIES`, the same way: the St. Francis Dam names the
   St. Francis Dam disaster, which has no coordinate and whose class, a dam failure, dates the
   dam's end, #2691), the group of casts a seed names as the work it is an edition of or the
   series it is in (P629, P179, `CAST_PROPERTIES`, the same way: the Buenos Aires cast names
   *The Thinker* by P629 alone, #2869), every item that
   names a seed through one of those place properties, every item whose chain of P276, P361 and
   P195 reaches a coordinate within `CHAIN_DEPTH` steps with every item on the
   way, and every property. A cast with a coordinate keeps the group it is based on through
   P144 even where the group has no point of its own; `CLAIM_PROPERTIES` also derives that
   link for the cast reader (#880). Copies made before that scope need a rebuild from the
   held dump, since a re-derive cannot recover a group the old scope left out.
   `finish()` answers the kept set and its counts,
   the bytes of the kept lines among them. With a local copy, the result is
   kept beside the dump as `<file>.scope` (`scopeFile.ts`, #1468): the
   kept and property id sets, a bit per id, under a header naming the file,
   its checksum and the rules it was made under: the scope's constants
   written whole (`SCOPE_RULES`), so a change to one makes it stale by
   itself, and `SCOPE_VERSION`, raised by hand when the code that applies
   them (`entityLine.ts`, `ScopeCollector`) keeps something else. A build of
   the same file reads it back
   instead of scanning the dump again, about four hours on the entities dump;
   one for another file, checksum or rules is removed, not read. The second
   pass still verifies the file.

   **Items asked about** (`askedItems.ts`, ADR-0300 decision 5) are kept besides, though no rule reaches
   them: everybody on the lists of famous people, the works a curator placed by hand, and the items the
   articles about houses link and name
   (`house_article_links`, [below](#the-articles-about-houses)). A run of Famous people's houses asks this copy
   whether such an item is a person, and where the listed people were born, lived, worked and died. They are added after the first pass and are no part of its kept
   result, so a new build of the articles costs the next Wikidata build no scan. A build cut in its second
   pass is picked up only where the same items are asked about. The build's summary says how many there were.
   Where no articles are kept, as after a crash of the database, which empties both copies, the build notes it:
   the articles are then built after this copy, and this copy once more after them.
2. **Write** (`subsetWriter.ts`). `SubsetWriter` parses each kept line,
   writes its compact form (`compactEntity.ts`) to `wikidata_entities_next` in
   batches, and gathers the items the kept ones name (the labels ring). Every
   other item's labels and descriptions in `SUBSET_LANGUAGES` go to a gzip
   spool beside the dump (`labelsRing.ts`, `TermsSpool`), read without
   parsing the line.

Between the two passes the build checks the disk (`diskRoom.ts`, #1466): the
tables are unlogged, so a database that runs out of disk mid-build would come
back with them empty. The write is estimated from the first pass's counts: the
tables as `TABLES_SHARE` of what the kept lines weigh (`keptBytes`), the terms
spool as `SPOOL_SHARE` of what the other lines weigh (`bytes - keptBytes`),
whose labels it holds. On the first 4 GB of the 2026-10-05 dump's JSON, built
into Postgres with every index, the tables took 0.37 of the kept bytes and the
spool 0.0034 of the rest; the shares are set above that, at 0.45 and 0.005.
The sample under-counts two tables, which fill in only over the whole dump:
the labels ring (the labels of entities the kept items name, spooled only from
the lines inside the sample) and the class closure (cut at the first parent
past it). The first full build's table sizes are what checks the 0.45. Each is checked on its own disk — the spool on its
directory's, the tables on the database's, named by `DB_DISK_DIR` (compose
mounts the database's volume read-only at `/app/db-disk` for that, since
`DATA_DIR` may point at another disk) — and on one disk where the two share
it; the build is refused, with the figures, unless each disk holds its share
and `HEADROOM` besides. Without `DB_DISK_DIR` (a managed database) only the
spool's disk is checked, and the build's message says the database's was not. A disk that
reads short is read again every 5 s for a minute before the build is refused
(`FREE_SPACE_SETTLE`, #2909). Pass 1's read removes the older copies of the dump
only seconds before the check, and on btrfs the space of a removed file shows in
`statfs` only once the filesystem commits, by default within 30 s. Build 95 on
2026-12-09 was refused with 77 GB read free, 5 s after its 147 GB older copy
went, on a disk that then held 224 GB.

Both passes run in worker threads (`linePool.ts`, #1479): the main thread
decompresses, hashes and hands pieces of text to a pool of workers, every core
but one by default (`DUMP_WORKERS` sets it; `0` runs the same code on the main
thread). A worker splits the piece into lines (`textLines.ts`) and runs the
pass's pure function on them — `scopeFactsOf` (`scope.ts`) or `writeFactsOf`
(`lineWork.ts`) — and answers in typed arrays and strings; pass 2's scope sets
are read in shared memory (`IdSet.toShared`). The main thread only merges. Pass
1's answers are absorbed in the order of the dump (`ScopeReader`), since the
chain walk follows its edges in the order they arrived; pass 2's in any order.
How many pieces are in flight is bounded, waiting on the database included, so
a slow insert slows the read instead of filling memory. A worker under tsx is
given tsx's loader in `execArgv`, which reaches a worker from Node 24 on.

On 4 GB of the 2026-10-05 dump's JSON, on this repository's development
machine (two cores, four threads), with no database: from its start, pass 1
went from 165 to 358 MB/s and pass 2 from 81 to 214 MB/s; from 60 GB in, from
206 to 443 and from 196 to 475 MB/s, the decoder by then the limit. The scope,
rows, spooled terms and ring are the same either way (`parallelPasses.test.ts`).

Into a real Postgres the database's share shows: on the dump's first 4 GB,
where nearly two thirds of the items are kept, pass 2 with its inserts ran at
118 MB/s. Two changes took it to 143 MB/s: a worker quotes each entity as an
element of the insert's array literal (`arrayItemOf`, `EntityRow.arrayItem`),
so the main thread does not escape every quote of every entity, and six
inserts are in flight instead of three (now six piece transactions,
`PIECES_IN_FLIGHT`). Beyond that the
machine's cores are all busy. The derivations after the pass run as disjoint
statements at once, one per core and at most four, since each holds a client
of the pool the API shares (`deriveFromEntities`'s parts: the entities whose
id hashes to each; a part that fails cancels the rest): on the same sample the claims, labels and sitelinks
took 11 s instead of 22, which is about half an hour saved on a full build.
Which claimed properties take an item is read once before the parts start and
handed to each as a list, rather than joined from the entities table: that
table has no index yet, and the join had each part hash all of it (#1523).

Every string kept is one Postgres can store (`storableText`,
`storableJson` in `compactEntity.ts`): `text` and `jsonb` hold no NUL, and
`jsonb` no surrogate without its partner, and the dump holds both — an
Arabic label ending in a NUL stopped the first full build of the 2026-10-05
dump in its second pass. A NUL is dropped and a lone surrogate becomes
U+FFFD. A row Postgres still refuses for its data (SQLSTATE class 22) is
left out rather than ending a build of hours (`refusals.ts`): a refused
batch of entities or ring labels is written again row by row, the rows still
refused are counted (`counts.refused`) and the first ten named in the
build's notes, and more than `MAX_REFUSED` of them, or any other failure,
stops the build as before.

Then the ring's terms are read back from the spool into `wikidata_labels_next`,
and `subsetTables.ts` derives the rest from the entities in SQL
(`deriveFromEntities`, `deriveClassClosure`), gives each `_next` copy the live
table's indexes (`indexNextTables`, read from the catalog, so `01-schema.sql`
is their one statement), and swaps the copies in with one transaction
(`swapIn`), recording the build in `wikidata_subset_builds`. A cancel
(honoured between the steps and inside each long statement) drops the copies
and the spool, and so does a read of a file that is not the host's
(`isDamagedRead`), whose rows no build may reuse.

**The indexes are built `INDEX_LANES` (four) at a time** (#1520), each on a
client of its own: built one after another, a full build's indexes took
12 minutes on build 7 (2026-10-15) and 14 minutes on the re-derive of build 10
(2026-10-16), on four cores. A table's key constraint
is built before its other indexes, since adding a constraint locks the table
against every other statement on it, while two plain index builds on one
table do not wait for each other. Each statement's session runs with
`INDEX_SESSION`: 1 GB of `maintenance_work_mem` and two parallel maintenance
workers, which four lanes keep within the eight worker processes a default
server allows. Both are put back before the client returns to the pool, and a
client whose settings cannot be put back is closed (`cancellable`). An index
that fails cancels the others and starts no more.

**Every copy is analyzed once its indexes stand** (#1520), in the same lanes.
A copy holds no statistics until it is, so the class tree walk that reads the
claims copy, and every reader after the swap, would plan blind until
autovacuum came round to it. Measured on a fresh copy of the subset's 9 million
`P31` and `P279` claims (2026-10-27), the walk took 2 min 2 s unanalyzed
against 26 s analyzed.

**The derived tables can be made again without the dump** (#1526). A change
to how the claims, labels, sitelinks or class closure are derived from the
entities needs the derivation, not the two passes over the file: a
`rederive` build (`rederiveSubset` in `subsetBuild.ts`) makes empty `_next`
copies of the four derived tables alone (`createDerivedNextTables`), carries
the ring's labels over from the live table (`carryRingLabels`: the labels of
ids that are not kept entities, which a build reads from the dump's terms),
derives the rest from the live `wikidata_entities` (`deriveFromEntities`
given that table), indexes the copies and swaps the four in alone (`swapIn`'s
`only`), recording the build under the dump date and counts of the one whose
entities it read (`latestSubsetCounts`). It first asks the database's disk
for what the live derived tables take (`derivedTablesSize`,
`assertRoomFor`). A failure or a cancel drops its copies alone
(`dropDerivedNextTables`): the entities copy, the record and the spool a cut
keeping build left stay, and the next build of that file still picks up
after it. A re-derive is enough for a change to the SQL that derives, and
for a property added to `CLAIM_PROPERTIES`, since a compact entity keeps
every claim it had. A change to what pass 2 writes from a line
(`WRITE_VERSION`), to the scope or to `SUBSET_LANGUAGES` still needs a build
from the dump: the entities, and the ring's labels, are what it would change.

**A build cut after pass 2 began picks up where it stopped** (#1493). The
read cuts its pieces on a fixed grid — each ends at the first line end at or
past the next multiple of `PIECE_BYTES` (8 MB) of text — so every read of a
file numbers the same pieces alike. Pass 2 writes a piece whole or not at all:
a worker compresses the piece's terms into one gzip member, which is appended
to the spool, and then the piece's rows and its record (its lines, rows
written, terms spooled, where the spool ended, the items it named for the
labels ring, the rows refused) go in one transaction (`commitPiece`, into the
unlogged `wikidata_build_pieces_next` beside the copies), no more than
`PIECES_IN_FLIGHT` of them open at once, since each holds a client of the
pool the API shares. Any other failure — a refused statement, a worker that
ended — keeps the copies, the record and the spool (ADR-0107, narrowing
ADR-0105 decision 4). The next build of the same file finds them when
`wikidata_build_resume_next` holds its key: the file's name and checksum,
the scope's counts, which items asked about were added, `PIECE_BYTES` and `WRITE_VERSION` (`lineWork.ts`,
raised by hand with any change to what pass 2 writes from a line), so rows
of two versions never meet — and when the spool is still there at least as
long as the records say; a spool in a temporary directory goes with a
recreated container, and then the build starts afresh, removing an earlier
build's spool kept elsewhere. Picking up, it empties the derived copies,
drops any index the entities copy got, cuts the spool back to where the last
recorded piece ended, restores the counts, ring and refusals from the
records, asks the disk only for what is left to write (`assertRoomToWrite`'s
`written`), and reads the file whole — which verifies it — handing on only
the pieces not recorded. A piece that spooled its terms twice is labelled
once. A crash of the database empties the unlogged record with the copies,
and the build starts afresh.

| Table | Holds |
|---|---|
| `wikidata_entities` | Each kept entity's compact JSON (`lz4`, `toast_tuple_target = 128`) and its sitelink count |
| `wikidata_claims` | A row per statement of `CLAIM_PROPERTIES`: rank (1, 0, −1), `value_item` for an item value (told by the property's datatype), `value` otherwise, qualifiers. A World Heritage Site's time on the lists is read here at the start of the UNESCO run (`heritageStatements.ts`, #2648): its stays on the Danger List from the significant events (`P793` = `Q222384`) and the end of its designation (`P1435` = `Q9259`), on the items that name its reference (`P757`). A World Heritage component is found by its `P757` row here too, and its areas (`P2046`) are read off its entity (`componentAreas.ts`, #2811). `P793` joined the list with `DERIVE_VERSION` 4, so a re-derive is enough for a copy made before it |
| `wikidata_labels` | Labels and descriptions in `SUBSET_LANGUAGES`, of the kept entities (derived from their compact form) and of the ring (from the spool) |
| `wikidata_sitelinks` | Every sitelink of a kept entity |
| `wikidata_class_closure` | Each class a kept item is an instance of, with itself and every class above it through each class's best P279 statements, as `wdt:P279*` (§ The class closure follows the best statements) |
| `wikidata_subset_builds` | The builds swapped in: the `dump_builds` row, the dump date, the counts |

### The class closure follows the best statements

A class's place in the tree is read through its best subclass statements, as
the live service's `wdt:P279*` reads it: its preferred ones where it has any,
its normal ones otherwise, never a deprecated one, an unknown or no value
ranked with the rest, so a class whose preferred parent is unknown climbs no
further (`deriveClassClosure`, #2854). Every reader of the closure answers as a live twin does
(`subsetRootsOfClasses`, `subsetItemsOfClasses`, the class-tree reads of
`componentItems.ts` and `commemorates.ts`), and `subsetClassTree` walks the
same statements down, so one rule serves all of them, rather than each reader
re-reading the ranks it needs. The rule is part of `DERIVE_VERSION`, so a copy
derived before it reads as owing a *Recompute*.

The measurement that decided it, read-only on the development database's
subset of 2026-11-23 (`wikidata_class_closure` against a best-rank walk from
the same classes, one statement, 88 s): the closure through every standing
statement held 6,230,729 rows, and a best-rank walk 6,136,977; the 93,752 extra
pairs put 15,441 classes under ancestors `wdt:P279*` does not reach, and none
was missing. 269 of those classes, carried by an item's best `P31`, reached a
root the code names: 95 under *built structure* (*cultural center*, under it
through a normal-rank *building* beside a preferred *cultural facility*), 61
under *group of humans*, 45 under *archaeological artefact*, 43 under
*memorial*, 18 under *war*, 11 under *work of art*, and fewer under the rest.
Under the settlement rule of the component items only *Kotapraja* changes,
which is no longer filed under *human settlement* through a normal-rank
*township*.

The five derived tables are `UNLOGGED`: rebuilt from the dump, they skip the
write-ahead log, and a crash of the database empties them until the next
build. Which dump a reader reads is the newest `wikidata_subset_builds` row.

### What each step reports

The steps after the two passes run for minutes to hours on the whole dump,
and each says what it is doing while it does it (#1519):

- **Labelling the entities the kept items name** reads the terms spool and
  reports its compressed bytes read of its size (`onMeasure`), with the time
  left, as a pass reports the dump.
- **Deriving the claims, labels and sitelinks** says which of its three
  statements runs and how many of its parts have ended (`deriveFromEntities`:
  "claims, 2 of 4 parts done"); the parts run at once.
- **Indexing** says how many of its indexes are built and which are building,
  with each one's own phase and share from `pg_stat_progress_create_index`
  every five seconds ("2 of 6 indexes built; building
  idx_wikidata_claims_subject (building index: scanning table, 45 %),
  wikidata_labels_pkey (building index: loading tuples in tree, 12 %)",
  `indexNextTables`), then that it is analyzing the copies. The class tree's
  indexes are reported the same way under *Walking the class tree*.
- **Walking the class tree** is one statement, with no measure of its own. It reads the subclass edges once, into a materialized CTE, and walks those (`deriveClassClosure`, #1520): joined to the claims table directly, every level of the recursion hashed a fresh scan of all of it. Its session runs with `CLASS_WALK_SESSION`, 512 MB of `work_mem`, so the edges' hash (about 320 MB for the 5.2 million edges of the 2026-10-19 subset) fits in one batch and is built once: under the server's default 4 MB it was cut into 64 batches and built again at each of the walk's 26 levels. On full build 31 (2026-10-26) the step took 7 min 8 s, the longest after the passes; measured on the live tables, the walk alone took 8 s with the setting against 26 s without, and on a fresh, unanalyzed copy of its claims 20 s against 2 min 2 s.

Every step shows when it started, so a step with no measure still reads as
alive. The worker beats every five seconds whatever step it is in: the panel
says a build whose last beat is more than a minute old may have stopped,
rather than showing it as slow.

## Readership

Code: `backend/src/services/dumps/readership/` (#1436). A `keep` build of
`pageviews-user` (`buildReadership`, `readershipBuild.ts`) keeps readership
over the last twelve complete months, as ADR-0055 decision 1 reads it: the
newest month the host has finished and the eleven before it. Each month that is
not kept already from the same file is read, oldest first, through `readDump`
like any dump, so it is verified by its size and the bzip2 stream's clean end
and kept only once it is (`readership_month_files` names the file each month
came from). A month that fails leaves the months before it kept, and the next
build reads from there; a yearly build reads only the month it lacks. Months
before the twelve are dropped once the twelve are in place. A month's local
copy (about 6 GB) stays while its month is in the twelve. Only a copy of a
month older than the twelve is removed (`retiredCopies`), and the build's
message says which. The twelve copies hold some 70 GB beside the entities dump.
They are kept because readership folds each month with the redirects in place,
and every month is folded again once the redirects copy moves (§ Every copy
updates itself). The copies on disk make that refold a read of the disk rather
than a second download of all twelve (#2415). An earlier year's build, read
once for a comparison, still removes its months' copies once kept. A copy of a
month not kept yet stays too, so a cut download resumes from it. Readership's tables are unlogged, the
record of the months kept among them: a crash that empties the months empties
that record too, and the next build reads the year again rather than skipping
months it no longer holds. A year folded with no redirects at all counts as
missing for a run (`yearStanding`, ADR-0334). Until there are redirects its card asks for nothing, since
nothing could be folded again: the redirects' own card says there is no copy. Once they are built, the year's
card says that the copy is not whole. The panel's
*Build newest* runs it, and always ends the year at the newest month the host
has finished: there is no *Build \<date\> copy* (`Keeper.fromCopy`), since the
local copies are the current twelve, which *Build newest* reads anyway, and a
year ending on an older one would be the wrong year. There is no sample or
trial either, since a month is kept only from its whole file (`Keeper.samples`).

**An earlier year beside the current one** (#2230). The admission review
(#2177) has to show that a bar derived on one year admits the same catalogue
on the next, which takes the same derivation run on two years of readership. A
keeping build may name the month its year ends on (`windowEnd`, `YYYY-MM`, in
the `keep` route's body, `dumpBuildBodySchema`; on the panel, a month field
beside *Build the year ending …* on the readership row, `DumpArchiveLine`).
The queue (`startBuild`, `buildQueue.ts`) takes it only for a keeping build of
a dump dated by month read from the host, and hands the worker that month's
file as the one to find (`pageviewsFileName`, `catalog.ts`; a month asked for
by name is looked for in its own directory, whatever year the host still lists,
`pageviewsNamed`); the build keeps the twelve months ending there, each
recorded with that window (`readership_month_files.window_end`), and its
summary says *kept the year ending 2025-09 beside the current one*. Such a
month stays through every later build: `dropMonthsBefore` drops only months
with no window. No run reads it: the year in place is the newest month kept
with no window, and only such months make it whole (`latestReadership`), so an
earlier year built before any current one is not taken for it, and the counted
editions (`countedEditions`, `wikipedia/redirectBuild.ts`) are summed over the
current year's months alone, since two years' views would carry an edition
over the line; `readershipYear()` and every read over it (`readWorks`,
`readAtLeast`, and `readersAtRank`, the readers of the item at a rank, which a
readers' floor is stated as, ADR-0184) are unchanged, and
`workReadership.db.test.ts` holds them to it.
A month holds one window, so two years never share one: the queue refuses a
year whose twelve overlap the year in place, the year to come — the twelve
ending on the newest month the host lists, which the next current build reads
and which may stand a year or more past the one in place — or an earlier year
kept already, naming the months they share, and refuses one it cannot judge
while the host's newest month is not known yet (right after a start, until
the host has been asked once): any year when none is in place, and a year
ending after the year in place, which the next current build may reach — a
year ending before the year in place begins needs no word from the host
(`refuseOverlappingYear`, `yearCollision`); asking again for a year kept
already, whole or cut short, resumes it. Every later current build ends on a
newer host month still, so a year clear of both, or clear of the year in
place and ending before it, stays clear, and the cleanup never meets a month
of two years.
The row lists the earlier years kept, each by the month it ends on
(`keeps.archives` in the dumps list). The first use is 2024-10 to 2025-09
beside 2025-10 to 2026-09: about 14 GB more, read in five to eight hours on the
development machine. How many earlier years to keep is a product call not
taken yet.

**A month, line by line** (`monthSummer.ts`, `pageviewLine.ts`). A line is an
edition, a title, a page id, an access method, the month's total and the daily
counts (a letter per day from `A`, then the count). Only Wikipedia editions are
read, and a line is read from its end, since Wikimedia's readme says a row with
no page id has one column fewer. The file is sorted by edition and title, so a
title's access methods are adjacent lines and are summed as they pass, with no
table of every title in memory: the views, the views on a phone (mobile web and
app, for the automated-traffic check of ADR-0055 decision 3), and, where the
month reaches 400 views (5,000 a year), the daily series, for the burst flag of
decision 4. A title under 10 views in the month is not staged, unless it is a
redirect readership folds or the article one points to (below).

**Three spellings, and the trap in the third** (`decodeTitle`). The dump
writes a title raw, as `%XX` bytes of UTF-8, and as `%uXXXX` code units of old
JavaScript `escape()`, each in its own row with its own count (ADR-0055). The
encoded rows sort apart from the plain one, so each is staged under the decoded
title whatever its count, and the month's SQL sums them. `%uXXXX` writes UTF-16,
so a character outside the Basic Multilingual Plane arrives as two surrogates
(`%uD83D%uDE00`) and is one character; September 2026's file also carries lone
surrogates, which are unreadable and become U+FFFD rather than failing the read. A control
character, which `%00` and its kind decode to and which no title can hold,
becomes U+FFFD too: PostgreSQL refuses a NUL in text, and November 2025's file
carries one.

**Kept per item and edition.** The staged rows go to `readership_staging` in
batches, and once the file is verified `foldMonth` (`readershipMonth.ts`) sums
them per title and joins them to items through the local subset's sitelinks
(`wikidata_sitelinks`, on site and title) into the month's rows (month, item,
site, views, mobile, daily). Every edition is kept, which adds 2.7 % to the
rows of the editions ADR-0055 counts (36.9M titles over 10 views against 35.9M in September
2026): an edition near the counted line crosses it from month to month, so which
editions count is not decided by one month. Every Wikipedia edition's total that
month is kept beside it (`readership_month_files.editions`), the denominator a
door divides by. A month under 50 million lines or 80 Wikipedia editions in all
(`MIN_EDITIONS`; the file names 371) is refused as a stream that stopped
(ADR-0055 decision 1), on top of the read's own checks. An item's daily series
is the day-by-day sum of the series its rows carry, its redirects' included
(#1650): a renamed article is read mostly under a redirect, and the series the
burst flag reads has to cover the views it is read against.

**A month is a table of its own** (`monthTables.ts`, ADR-0284).
`readership_months` is partitioned by month, and each month kept is one
partition, `readership_months_2026_09`. A build never writes to one:
- **The fold** writes the month into `readership_months_2026_09_next`, a table
  no reader sees, in order of item and edition. It then builds the key and runs
  `VACUUM (FREEZE, ANALYZE)` (`finishNextMonth`). The key carries `views` and
  `mobile`, so a read that sums them never goes to the rows, as long as the
  pages are marked visible, which is what the `VACUUM` does. Only the burst
  flag reads the rows, for `daily`.
- **The swap** (`swapMonthIn`) drops the month's old partition, attaches the new
  one and records the file it came from, in one transaction of milliseconds: a
  reader sees the old month whole or the new one. A check on the `_next` table
  says which month it holds, so attaching it reads no row.
- **The swap waits for readers without holding others up** (`changeYear`,
  `readershipBuild.ts`). It waits for the runs as every swap does (§ Every copy
  updates itself). Dropping a partition also needs the whole table to itself,
  so a query that reads the year outside the runs is waited for too. The swap
  gives its lock up after `LOCK_TIMEOUT`, so later readers do not queue behind
  it, says on the row what it waits for, and tries again.
- **A fold that fails or is cancelled** drops its `_next` table. A killed worker
  leaves it, and the next month folded drops it, whichever month it was for
  (`dropNextMonths`).
- **A month that leaves the twelve** is dropped with its partition
  (`dropMonthsBefore`).

No row is ever deleted, so a month takes as long to fold as the one before it
and the table keeps its size. The build ends by vacuuming and analyzing the
whole table (`settleYear`): autovacuum analyzes each partition and never the
table they make up, and a month folded while an older transaction was open has
its pages marked only then. The partitions are unlogged; the table they make up
holds no row, and PostgreSQL 18 refuses `UNLOGGED` on it.

A door reads readership by item: `readership_months` for the item's sitelinks,
summed over the current year's twelve months `readership_month_files` lists, in the editions
ADR-0055 counts — those whose twelve `editions` totals add up to more than 15
million views — which the door picks from those totals; summing every edition
would count the small ones the ADR leaves out. A works run and a place run also
read the year's views of an item's article per counted edition (`editionViews`,
through `articleChoice.ts`), to link the one read most where the item has no
English article (#2717, #2736, #1964).

**A redirect's views count under the article it points to** (ADR-0055
decision 2, #1650). A month's staged title that is a redirect in
`wikipedia_redirects` is joined to items by its target's title (`foldMonth`,
`readershipMonth.ts`), so the 388,094 English views a year of *Wanderer Above
the Sea of Fog* under its redirect *Wanderer above the Sea of Fog*, one
capital letter apart, are its own.
The 10-view floor applies to the article once its redirects are summed into
it, not to each title alone (#1702): *A Virgin with a Unicorn* reads 461
English views in October 2025 under its own title and 518 with its 17
redirects of 1–9 views each. Before a month is read, the build reads every
redirect in place and the article it points to as a set of 32-bit hashes of
site and title (`foldTitles` in `readershipMonth.ts`, the set `FoldTitles`
in `foldTitles.ts`; 26.2M redirects to 9.5M articles, some 140 MB once read,
on the development database), and a title in it is
staged whatever its count. A hash that collides stages a title for nothing,
since `foldMonth` joins on the title; a title in the set is never missed. A
title that is neither is still not staged under 10, and the month keeps an
item's edition only where the sum reaches 10.
The month records the build of the redirects it was folded with and its dump
date (`readership_month_files.redirects_build_id`, `redirects_dump_date`). A
month kept before any redirects were in place records none and counts its
titles alone. A month keeps no row per title, so redirects built later reach it
only when it is read again: a readership build reads again every month folded
with another build of the redirects than the one in place, a build of the same
dump date over a changed subset included (`buildReadership`), and until it has, the panel offers the
year as one to rebuild (`latestReadership`). An edition is named by the code
its sitelinks use, which is its domain's but for `be-tarask.wikipedia`, created
as `be_x_oldwiki` (`siteOf`). A redirects build is swapped in only whole:
where a counted edition's two tables of the date are not finished yet, as in
the first days of a run, the build fails, names the editions and leaves the
redirects in place.

The redirects are a build of their own (`wikipedia-redirects`,
`wikipedia/redirectBuild.ts`). It reads two tables of each edition the year
counts, at one dump date, the date of English Wikipedia's newest finished
redirect table:
- the `redirect` table: a redirect page's id and the namespace-0 title it
  points to, an interwiki redirect left out;
- the `page` table: each namespace-0 redirect page's id and title.

The counted editions are those over 15 million views a year in the months
kept (`countedEditions`, `COUNTED_EDITION_VIEWS`): 83 of 378 on 2026-10-18,
99.3 % of the year's views. While readership keeps no month, as in a new
database or after a crash, the build reads the editions counted on 2026-12-27
(`EDITIONS_WITHOUT_A_YEAR`), so the redirects are built first and the year is
folded once (ADR-0334). Their 2026-10-01 tables weigh 8.7 GB (page) and
0.67 GB (redirect), English 2.43 GB and 188 MB.

How the build runs:
- Both tables are staged per edition and joined in the database.
  `keepEdition` keeps a redirect whose target is a sitelink of the local
  subset, since a redirect to an article no item names counts for nothing,
  and leaves out a redirect that is itself an item's sitelink (an
  intentional sitelink to a redirect), which counts under that item.
- English Wikipedia's redirect file is the build's own. Every file is kept in
  the local copy (§ Stream or local copy) and verified by the sha1 and size
  its edition's `dumpstatus.json` gives (`wikipediaTableFile`, `catalog.ts`).
- Both builds of Wikipedia's tables read through one reader, `readTable` in
  `wikipedia/tableRead.ts`.
- The table is swapped in whole (`redirectTables.ts`). A failed file or a
  cancel leaves the redirects in place.

On September 2026 (`pageviews-202609-user.bz2`, 5.9 GB, 561.8M lines, measured
2026-10-17 on #1436), 80 editions are counted. They have 181.9M titles, 35.9M
of them with 10 views or more. 9.6M of those are sitelinks of 3.6M subset items,
0.74 GB a month as a heap, with 1.0M at 400 views or more.

## Wikidata's item redirects

When two items are merged on Wikidata, one becomes a redirect to the other, and the JSON dump the subset is cut from carries no trace of it. A place registered under the old item and a run reading the new one would then not meet, and the resolver would create a second place (ADR-0143 decision 3, #1895). The `wikidata-redirects` keeper (`services/dumps/wikidata/redirectBuild.ts`) reads two tables of one run of `wikidatawiki`: `redirect`, the build's own file (each redirect page's id and the item it points to, an interwiki one left out), and `page`, kept in the local copy (each main-namespace redirect page's id and the item it is titled). Both are staged and joined in the database (`redirectTables.ts`), every item redirected to another is kept in a `_next` copy of `workbench.wikidata_redirects`, and the copy is swapped in whole with the record of the build (`workbench.wikidata_redirect_builds`), so a reader never sees half a build; a run that has not finished its page table fails the build and leaves the redirects in place. Nothing samples it and nothing starts it from a copy, as for the Wikipedia redirects.

What reads it: `withRedirects` (`db/experienceWriter.ts`) widens a lookup of a place by its items to the items redirected to or from them, so `lockIdentifiedPlace` finds a place registered under an item Wikidata has since merged away; `lockSourcedExperience` finds a Wikidata source's membership keyed by the old item when its run reads the new one, and the upsert moves the key to the item the run reads, filing the move on the run's changeset as the field `external_id`; the catalogue check `identifiers-redirected` lists what stays registered under an old item, a site's items or a component point's, for a curator. Measured on the development catalogue on 2026-10-23, before the first build: 0 of 8,187 registered items were redirects, read live with `wbgetentities`; the keeper is the guard for the next merge on Wikidata, not a backlog.

## English Wikipedia's structure

Code: `backend/src/services/dumps/wikipedia/` —
[ADR-0121](../decisions/0121-english-wikipedias-structure-is-kept-as-articles-categories-and-their-links.md).
A keeping build of `enwiki-page` (`buildStructure`, `structureBuild.ts`)
reads that file and the three of the same dated directory
(`STRUCTURE_FILES`, each resolved by name, `siblingName`), each verified by
the sha1 and size `dumpstatus.json` gives it before the next is read:

1. `page`: the articles (namespace 0) and categories (14) that are no
   redirect go to `enwiki_pages`, and their ids to two bit sets (`IdSet`);
2. `page_props`: a kept page's `wikibase_item` goes to `enwiki_page_items`,
   and a category page's `hiddencat` marks it hidden;
3. `linktarget`: every namespace-14 target that is not a hidden category's
   title goes to `enwiki_categories` under its link target id, the id a
   category link names its category by;
4. `categorylinks`: a `page` link from a kept article or a `subcat` link from
   a kept category, into a kept category, goes to `enwiki_category_links`; a
   file's, another namespace's, or one into a hidden category is left out.

A statement is read by `InsertReader` (`sqlInsert.ts`): the dumps write a
table's `INSERT` with one row a line after the line that names the table,
each row ended by a comma and the last by the semicolon, and a row's strings
carry mysqldump's backslash escapes. A line is decoded as UTF-8, which turns a
binary sort key into replacement characters and leaves every quote and
backslash where it was; the sort keys are not kept. On the first 30 MB of the
2026-10-01 `categorylinks` file (320 MB of SQL, 3.33M rows) it read 82–88 MB/s
on this repository's development machine at a load average of about 4.6,
which puts the whole file, some 27 GB of SQL, at about five minutes of
parsing.

The rows go to `_next` copies of the four tables, made without their indexes
(`createNextTables`); once the four files are verified the copies are given
the live tables' indexes and key constraints, read from the catalog as the
subset's are (`indexNextTables`, `indexesOf`), and swapped in with the
build's row in `enwiki_structure_builds` in one transaction (`swapIn`). A file
that fails its check, or a cancel, drops the copies; the structure in place
stays. So does a file whose `CREATE TABLE` does not name, at the positions the
build reads, the columns it reads there (`STRUCTURE_FILES`' `columns`, held by
`InsertReader` before the first row), and a build that kept no row of one of
the tables (`refuseEmpty`): a change to a table's columns is refused rather
than read into the wrong values. The build's row records the page file's own
size, lines and checksum; the other three files' reads are measured as steps
against their own sizes, and the summary gives the four files' totals. Every table is `UNLOGGED`, the record too, so a crash of the database
empties both and the panel asks for a build (`latestStructure` answers none).
There is no trial build: a table is kept from its whole file.

| Table | Holds |
|---|---|
| `enwiki_pages` | An article or category that is no redirect: page id, namespace, title with underscores |
| `enwiki_page_items` | The Wikidata item of a kept page |
| `enwiki_categories` | A category a link may name that is not hidden: its link target id and title |
| `enwiki_category_links` | A kept page filed under a kept category, and whether the page is itself a category |
| `enwiki_structure_builds` | The builds swapped in: the `dump_builds` row, the dump date, the counts |

English Wikipedia's `langlinks` table is not in the catalog: Wikidata's sitelinks say the same
(ADR-0121 decision 3), and no build read it. Neither is Wikidata's lexemes dump, the small file
the pipeline was first tried on, whose job a trial on a sample of the entities dump does (§ Trying
a change on a sample). Migration 227 took their builds and newest-file rows away with them.

## The items Wikivoyage uses

Code: `backend/src/services/dumps/wikivoyage/`. A keeping build of
`wikivoyage-usage` (`buildUsage`, `usageBuild.ts`) reads English
Wikivoyage's `wbc_entity_usage` table, the dump's own file, the same date's
usage table of every other edition, and every edition's page table
(`WIKIVOYAGE_EDITIONS`). That is the 28 editions of Wikimedia's site matrix
on 2026-10-20, less Malayalam Wikivoyage, which has no dumps yet. Each file is
verified by the sha1 and size its edition's `dumpstatus.json` gives. Every
file is kept in the local copy (§ Stream or local copy); the 27 editions'
tables together are about 58 MB. An edition whose run has not
finished its tables fails the build and names it, and the usage in place
stays.

A Wikibase client wiki records, for each page, the Wikidata entities it uses.
A Wikivoyage article uses the item of every place it lists, since a listing's
`wikidata=` pulls the place's coordinates and picture. Each edition's two
tables are read by `InsertReader` (`sqlInsert.ts`): first its `page` table,
for the ids and titles of its guide articles (`guideArticles`), then its usage
table. Every item (`Q…`) a guide article uses is kept once per edition in
`wikivoyage_usage`; a property or a lexeme is left out. What is a guide article
and which usage row counts is decided in one module (`guideTitle` and
`EditionUsage`, `editionUsage.ts`), apart from the files it is read from.

Beside the usage, the build keeps each guide article that uses an item
(#2520): the item, the edition, the article's page id and its title as a reader
reads it, once per (item, edition, page), in `wikivoyage_articles`. An article
that uses an item for its coordinates and again for its picture is one row; two
articles that use it are two. Mantineia (Q1160195) stands in German and Italian
Wikivoyage, one article each. The articles are a table of their own, not
columns on the usage, so the usage stays one row per item and edition: the
travel-guide witness (`usedByAGuide`) and the edition count fame reads
(`guideEditions`, ADR-0177) read `wikivoyage_usage` alone and do not change,
however many articles of one edition use an item. A curator opens the articles
behind a guide's yes (`GET /api/experiences/review/guide-articles/:membershipId`,
`docs/tech/experiences.md`), so the table is serving and lives in `public`
(ADR-0124), though the build writes it.

A guide article is in namespace 0 and is no redirect: a user's draft or a
project page names items without sending a visitor to any of them. Nor is it
one of a heritage register's lists (`REGISTER_ROOTS`, by the start of the
title). Russian Wikivoyage keeps the heritage registers of Belarus and Russia
and the natural-monument lists of Russia and Central Asia as articles. On
2026-10-01, 8,437 of the 26,357 items Russian Wikivoyage used were used by those
lists alone, and a register lists every protected object, not the ones a guide
sends a visitor to. With these left out, the 27 editions used 503,657 items
(English Wikivoyage 134,320); all their pages together used 551,491.

This is the travel-guide witness of whether a place is one a visitor goes to
(`usedByAGuide`, #1768). On the 150 judged places of #1718 and #1756 it gives
exactly what a parse of every listing's `wikidata=` in the articles' text gives.

The rows go to `_next` copies of both tables, given the live tables' keys once
every file is read (`indexesOf` with the schema each lives in), and swapped in
together with the build's row in `wikivoyage_usage_builds` in one transaction
(`swapIn`, `usageTables.ts`), as the redirects are. A file that fails its
check, or a cancel, drops both copies, and the usage and its articles in place
stay. The three tables are `UNLOGGED`, so a crash empties them and the panel
asks for a build (`latestUsage` answers none). There is no trial build.

**A copy built before the articles were kept** holds none in
`wikivoyage_articles`: migration 248 creates the table empty, and a build that
keeps no item fails rather than swaps in, so an empty table is that copy and no
other. `latestUsage` then answers that it needs a rebuild, and the *Wikivoyage
item usage* card on the Public Dumps page says "The app was updated, and the
copy needs a full update" with *Update*. That Update, or the next scheduled
build once a newer dump is out, reads the same page tables and keeps the
titles; a build of a date whose files are already whole on disk reads them
from there (§ Stream or local copy). Until then the curator's list says the
articles are not listed yet, never that no guide uses the place. Migration 248
goes in before the build runs, since the build makes its `_next` copy like the
live table.

## English Wikivoyage's articles

Code: `backend/src/services/dumps/wikivoyage/`. A keeping build of
`wikivoyage-pages` (`buildPages`, `pageBuild.ts`) keeps every page of English
Wikivoyage's namespace 0 in `wikivoyage_pages`: an article with its wikitext,
a redirect with the title it points to, and the Wikidata item its page
properties name. The world-view extraction reads English Wikivoyage from it
and from nothing else (#2089), so two extractions of one copy build the same
tree, where two runs a few days apart against the live Action API built
different ones (`docs/tech/world-view-import.md` § The copy the extraction
reads).

The build first finds the `page_props` table of the wiki's run of the
export's date (the export of 2026-10-01 goes with the run `20261001`),
verified by the sha1 and size its `pagepropstable` job gives, and reads it
through the local copy, about 1.6 MB on 2026-10-01: each page's
`wikibase_item`, kept only where it is an item id (`Q…`). A run that has not
finished it fails the build and the pages in place stay. Then it reads the
build's own file, the month's MediaWiki Content File Export of the wiki's
current revisions, about 193 MB of bzip2 on 2026-10-01, a line at a time
(`PageReader`, `xmlPages.ts`). The export is a monthly snapshot of every
namespace as of 00:00 UTC on the 1st, published about a week later in the
legacy dumps' own `export-0.11` schema. `resolve()` refuses an export the host
splits into more than one part rather than read one of them. Compared on
2026-10-01 with the run's `pages-articles` XML, which dumps.wikimedia.org calls
deprecated, the export named the same 68 711 pages of namespace 0 as of its
cutoff. The 17 pages only the legacy file held, its one renamed
title and its 147 newer texts were all edits made after 00:00 UTC, while that
run was being written. No page differed where both files held a revision
from before the cutoff. The reader works the same on either file:

- a page is `<page>` … `</page>`, and its id is the first `<id>`, before its
  revision's and its contributor's;
- a redirect's target is its `<redirect title="…"/>`, without the section it
  points into (`Alger` → `Algiers`);
- a text runs over as many lines as the wikitext has, and is kept unescaped;
  the dump escapes every `<` inside it, so no line of a text opens or closes
  an element;
- a page of another namespace, a template or a project page, is passed over,
  and so is its text.

A file that ends inside a text is a damaged file. The pages go to a `_next`
copy, 500 to a write, given the live table's key once the file is read, and
swapped in with the build's row in `wikivoyage_pages_builds` (the dump date
and how many articles, redirects and items it kept) in one transaction
(`swapIn`, `pageTables.ts`), as the item usage is. A file that fails its check,
a build that kept no article, or a cancel, drops the copy. Both tables are
`UNLOGGED`, so a crash empties them and the panel asks for a build
(`latestPages` answers none). The build always reads the newest run, since an
older run's page properties may be gone from the host; there is no trial
build.

## The articles about houses

Code: `backend/src/services/dumps/houseArticles/`, over what every search index's build shares
(`searchIndex/`: the lines, the files read three at a time, the record of them). A keeping build of
`wikipedia-articles` (`buildArticles`, `articleBuild.ts`,
[ADR-0300](../decisions/0300-an-article-about-a-house-is-read-from-wikimedias-weekly-search-index.md))
cuts the articles of the places that may have been a famous person's home from the search
indexes Wikimedia publishes each week. An index holds two lines a page: which page it is, and the
page as JSON, with its opening and its whole text as plain text, its revision, the titles it
links, its redirects and its Wikidata item (`articleOfLine`, `indexLine.ts`).

- **The places** are found as the run that reads them finds them (`candidateHomes`,
  `services/sync/lifeHomes/pool.ts`): from the local subset, and from Wikidata's live service for the
  listed people the subset was built without. Each is looked for by its item in one edition, the first of
  `HOUSE_EDITIONS` that has an article.
- **Kept of a place** (`house_articles`): the opening and the first of the text, as much of each as
  Jev is sent, and the titles the article links and names there. `house_article_links` gives the
  item of each such title. The Schlass vu La Celle Saint-Cloud, near Paris, keeps the link to
  Jean-Pierre Pescatore, who owned it.
- **How a link's item is found.** Every title of the edition, a redirect's included, is staged with
  its article's item while the files are read (`house_title_staging`), since the person may stand in any
  file. With the last file the titles the articles name are looked up, and the staging is emptied.

The thirty editions are about 170 GB in files of up to 700 MB. A build reads three files of an
edition at once (`FILES_AT_ONCE`, `inLanes`), over the host's three connections together. One file at a time
left the connections idle while bzip2 unpacked it: on the mini-PC a core unpacks some 10 MB of a file a second,
about as much as the three connections bring. A file's local copy is deleted once the file is read, so
three lie on the disk at most. The staging tables take up to 4 GB of the database's disk (`STAGING_BYTES`),
by estimate, with the titles of English Wikipedia. A build does not start where a disk lacks what it writes there
and the headroom of 20 GB (`checkRoom`): the tables on the database's, the copies on that of `DUMPS_DIR`, both on
one where the two share it. The build reads the newest run that has finished every edition it needs. One the
network cut goes on from the files it was at (`house_article_parts`), with the run it began with, though a
newer one is out by then (`runsToTry`). An edition is swapped in as it is finished, and is not read
again for four weeks (`SAME_BUILD_DAYS`), unless more than a tenth of its places were not looked for in it
then (`editionStands`): Wikidata gains such houses daily, and a few wait for a later build. Until then the
card says that a newer dump is out and the copy is recent enough (`servesUntil`), and a build finds nothing
to read. An edition whose files lack more than a tenth of its places fails the build and
leaves what was kept (`refuseThinEdition`). The copy counts as whole once every edition is there
(`latestArticles`), and its date is its oldest edition's. The editions kept outlive a crash of the database: their
tables are logged, unlike those of the other copies. A crash empties the staging tables with the record of the files
read into them, so the edition being read is read again. After a build that was stopped the card says that
part of the copy is missing (`partMissing`).

**What it took,** from the start to the last edition, on the mini-PC on 2026-12-24 (build 38, the run of 2026-12-20):

| | |
|---|---|
| Read | 171.3 GB, 270 files, 158.6 million lines |
| Time | 6 h 49 min, about 7 MB a second |
| Of it, the longest editions | English 1 h 17 min, Russian 32 min, German and French 26 min each, Japanese 22 min |
| Memory of the worker's container | 385 MiB at most, looked at every 30 seconds; the database's was not measured |
| Disk while it ran | not measured; what it may take is the estimate above |
| Kept | 11,679 of the 11,757 places looked for: `house_articles` 42 MB, `house_article_links` 23 MB |

No schedule starts this build, and it takes none: an admin starts it from the panel. A run of
Famous people's houses reads the copy and does not start without a whole one (`latestArticles`,
[experiences.md](experiences.md#famous-peoples-houses-lifehomests)).

## The articles about famous people

Code: `backend/src/services/dumps/personArticles/`. A keeping build of `person-articles`
(`buildPersonArticles`, `personBuild.ts`,
[ADR-0336](../decisions/0336-where-a-famous-person-lived-and-worked-is-read-in-their-biographies.md))
keeps the wikitext of the two longest articles about each of the 500 people of the world list. A run
of Famous people's houses reads in them where each person lived and worked, and goes on without them where there is no copy
([experiences.md](experiences.md#famous-peoples-houses-lifehomests)).

- **Whose articles** (`articlesLookedFor`, `lookedFor.ts`): the people of `db/famous-people/people.jsonl`
  on the `world` list, by the title the local Wikidata copy gives each one's article in an edition.
  Where it gives none in one of the ten editions (`PERSON_EDITIONS`), as when that copy is missing or
  emptied, the build stops before it asks for a file. On 2026-12-27 every one of the 500 had an article in each.
- **Where an article stands** (`BlockFinder`, `multistream.ts`). Wikimedia writes a wiki's articles as one
  file of many bzip2 streams end to end, a hundred pages in each, and an index of it. A line of the
  index is `<byte>:<page id>:<title>`: where the page's stream starts. The stream ends where the next one starts, and the
  last one where the file ends. The index is read whole through `readDump`, verified by its sha1.
- **What is fetched of the articles**: only the streams that hold somebody, one after another over one
  connection. That is about five thousand requests of some hundreds of kilobytes, about 3 GB by ADR-0336's estimate.
  English Wikipedia's file alone is 27.1 GB (2026-12-01).
  Where the host answers that it is asked too much (429), or that it cannot serve for now and until when (503
  with `Retry-After`), the build waits as long as it says and asks for the same part again, for an hour in all
  (`askedToWait`). A 503 that asks for longer is a cut, and the build is started again (§ A build the network cut).
- **How a stream is verified.** The file's published sha1 is of the whole file, so it cannot be checked
  from ranges of it. A stream counts as read once every byte asked for came, bzip2 reached a clean end,
  and it held every page id the index puts there (`readStreams`, `pagesOfBlock`). A host that answers a
  range with the whole file (200, not 206) fails the build.
- **Kept of a person** (`person_articles`, `db/init/25-person-articles.sql`): the two longest articles of the ten
  (`longestOfEach`, `length.ts`), each with its title, page id, revision, the time of the revision, and its wikitext.
  Length is counted in letters, `\p{L}`, of the text without references, templates, tables and comments
  (`lettersOf`). Bytes would favour Russian and Ukrainian, whose letters take two each. A title that
  leads to another article, or that the index does not name, is counted in the build's closing line and
  not followed.

Every edition is of the run of the build's own file, the newest one English Wikipedia has finished.
Where another edition has not finished its articles in that run, the build stops before it reads
anything and names it. The files are those of the job `articlesmultistreamdumprecombine`, which joins the
parts that `articlesmultistreamdump` writes.

Every article found waits in a staging table (`person_article_staging`), and an edition read whole is
recorded (`person_article_parts`). A build that goes on after a cut does not read it again, as long as it
is of the same run and the same articles are looked for in it. The edition it was at is read again from
its first stream. With the last edition the new copy replaces the old one in one transaction, once no run is alive.
The copy in place stays where an edition gave no article, or where fewer than nine in ten of the people
have one (`refuseThinCopy`).

The copy is logged and its staging is not, as with the pictures of Commons: only an admin starts the build, so a copy a
crash had emptied would stay empty. A build asks for 2 GB on the database's disk (`TABLE_BYTES`) and
for room for the indexes where local copies are kept; both are estimates. What a whole build takes is not measured.

## The pictures of Wikimedia Commons

Code: `backend/src/services/dumps/commonsFiles/`, over `searchIndex/`. A keeping build of
`commons-files` (`buildFiles`, `fileBuild.ts`,
[ADR-0332](../decisions/0332-wikimedia-commons-is-read-whole-from-its-weekly-search-index.md))
keeps what Commons says of the pictures that may show a place of the catalogue or a plaque, from the
weekly search index of its files. No picture is copied. The index names a file's author
only in the free text of its page, so the credit of a picture is asked of Commons live.

The runs of Famous people's markers and of Famous people's houses read it (`photosBeside`,
`lifeMarkers/photoStore.ts`): what the photos beside a marker without words say, and the photo of a place whose
source names none (`docs/tech/experiences.md` § Famous people's places). They read the pictures kept as `near`,
by a point, through an index over those alone (`idx_commons_files_near`). Neither run starts without a whole copy (`needCommonsCopy`, ADR-0334).

- **What it looks for** (`whatIsSought`, `sought.ts`): the Wikidata items of the places some kind
  admits, the Commons categories the local Wikidata copy links to those items, and points: the pin of
  each such place without a picture or with one a run took from this copy (`record_rule_reads.photo`),
  and each marker of a famous person the map gives no words of. A
  part of a World Heritage site in no kind of its own is not among them. Without the Wikidata copy or
  the OpenStreetMap layer the build stops before it reads anything.
- **What it keeps** (`keeperOfFiles`, `keeping.ts`): a picture file for one or more of four reasons,
  named in `kept_for`. `category`: it is filed in the category of a place. `depicts`: it says it
  depicts a place. `near`: it was taken within 60 m of one of the points. `plaque`: its title or a
  category says "plaque" in one of the languages of `PLAQUE`, and it has a point. A reason is no word
  on whether the picture is good: France files its street signs as plaques.
- **Of each picture** (`commons_files`, `db/init/24-commons-files.sql`): the title, the categories, the
  point, the items it depicts, the type, the width, height and size, the items of its licences and
  of its copyright status. A file whose licence stands only in its page's text has none here.

What is looked for is written down as the build begins (`commons_sought_staging`) and is one list for
all the files, so a place added meanwhile waits for the next build. It is kept beside the copy
(`commons_files_sought`): a marker with no row there was not looked for, which is never "no
photo". A build the network cut goes on after the files it had read (`commons_files_parts`), for the
places it began with and with the run it began with, as long as the host lists it. The new copy
replaces the old one in one transaction with the last file. An index of which one of the four reasons
kept nothing at all has changed its form, and the copy in place stands (`keptWords`).

The panel says which file of the run a build is at, "file 4 of 133". No schedule starts the build. A
copy serves for ninety days (`COPY_SERVES_DAYS`), and until then the card says that it is still recent
enough: a build every three months is what ADR-0332 proposes.

**What it took,** on the mini-PC on 2026-12-27 (build 55, the run of 2026-12-20):

| | |
|---|---|
| Read | 152.5 GB, 133 files, 309.9 million lines |
| Time | 3 h 59 min, about 11 MB a second; the list of what to look for took 1 min of it and the swap 16 s |
| Memory of the worker's container | not measured |
| Disk while it ran | not measured. Before the swap the staging, the new copy and its write-ahead log stand together: the 4 GB a build asks of the database's disk for them (`TABLE_BYTES`) is an estimate from one file of the 133 |
| Kept | 1,954,121 pictures, some of them for more than one reason: `commons_files` 1.2 GB with its indexes |
| In the category of a place | 1,016,308 |
| Depicting a place | 894,064 |
| Taken near a point | 38,172 |
| A plaque with a point | 293,010 |

## The OpenStreetMap layer

Code: `backend/src/services/dumps/osm/`. A keeping build of `osm-planet`
(`buildLayer`, `layerBuild.ts`) cuts the objects of the planet the
catalogue asks about into `osm_objects`, with every tag, the full geometry
of what `keep()` in `layer.lua` keeps whole (a street's line or area, and
whatever `whole()` admits: what a kind draws, the objects that carry an
item `drawnItems` lists, the areas carrying a serial site's part's item and
a site relation's area members) and a point for everything else (ADR-0134,
ADR-0136, ADR-0157, ADR-0194, ADR-0212, ADR-0233, ADR-0242), refills the store of region shapes from it,
and reads from it the line of each bridge, tunnel and dam and of each street and promenade that
places it, and the outline of each World Heritage site and square. It runs in the dump worker, whose image carries osmium
and osm2pgsql (`tools.ts`: each runs as a child process with its arguments as
a list, by its absolute path, killed on a cancel). The database password
reaches osm2pgsql through libpq's environment (`databaseEnv`), never its
command line.

1. **The planet, brought current** (`planetCurrent.ts`). The layer is cut
   from `planet-current.osm.pbf` under `DUMPS_DIR`, the planet brought forward
   with the planet's daily replication diffs (`replication/day/`, each ending
   at midnight UTC). Beside it, `planet-current.state.json` names the diff it
   was brought to, the instant that diff ends, and the weekly planet it
   started from; the state lives with the file, so a file that is gone is
   never taken for one that is there.
   - **Bringing it forward** (`updateLayer`). Where a current planet is kept,
     a keeping build from the newest takes the keeper's `update` path
     (`Keeper.update`, offered where `canUpdate`, here `hasCurrentPlanet`,
     says so): the worker resolves and records no file of the host's, since
     it reads none, marks the row as an update (`recordUpdate`, `update` in
     its request), and the build brings the current planet forward with
     every diff since its state, in one `osmium apply-changes` pass, renaming
     the result in with its new state. Its row closes as *brought forward and
     swapped in*; the panel calls it *Built* rather than *Verified*, with no
     check; the API answers `broughtForward` true and `verified` false.
   - **Starting it again** (`buildLayer`). A first build, and *Build \<date\>
     copy* from a weekly planet on disk (which is also how a current planet
     that cannot be brought forward is replaced), holds the weekly planet as a
     verified local copy (`holdVerifiedCopy`, § Reading and verifying), reads
     the instant it is current to from its header
     (`osmosis_replication_timestamp`, `2026-10-12T00:00:02Z` for the planet of
     Monday 2026-10-12), and starts from the first diff that ends after it
     (`firstDiffAfter`: estimated from the days between it and the newest
     diff, then checked against that diff's state and the one before; 5144
     for that planet). The current planet kept before is dropped only then,
     once the disk is known to hold the next (below); whether it holds the
     weekly planet and the one written from it is asked before the download
     (`makeRoomFromWeekly`). The weekly file is removed once the current planet
     replaces it.
   - **Cutting it as it stands** (`asKept`, #2129). A keeping build from the
     local copy where no weekly planet is on disk and a current planet is
     kept (`readsAsKept` in `buildQueue.ts`, `asKept` in its request) takes
     the update path with nothing to bring forward: it asks the host for no
     daily diff, nor for the newest diff's state, and cuts the current planet
     as it stands, so the layer is current to the day the planet was brought
     to. Its row closes as *built from what is kept, brought forward by
     nothing, and swapped in*, an update like the one above. Where the
     current planet is gone by the time the worker takes the build, it fails
     and downloads nothing (`refuseUnaskedDownload` in `buildRun.ts`). This
     is how a build from the copies on disk keeps the layer
     (`BUILD_DUMPS_FROM=local`, `docs/tech/first-run-setup.md` § Building the
     project in one command); the panel offers *Build \<date\> copy* only for
     a weekly planet, which it still starts again from.
   - The diffs publish no checksum: each is downloaded to the host's size
     (`downloadTo`), and osmium refuses a gzip stream cut short. A change the
     planet already holds is applied again harmlessly.
   - The build needs `DUMPS_DIR`, and holds about two planets of disk while
     it applies the diffs (the current one and the next). It asks the disk
     first (`assertRoomOnceSettled` in `diskRoom.ts`, #3873): the size of the
     planet it starts from (a weekly one times `OVER_WEEKLY`, since ours is
     written with lz4), `DAILY_DIFF_ROOM` for each diff, and the
     `HEADROOM` of 20 GB every build keeps free, since the database may stand
     on the same disk. Where that is not free, the build fails before it
     downloads a diff, its row says how much it would write and how much is
     free, and the current planet and the layer stay in use. Started again
     from a weekly planet, it asks before it drops the current planet, and
     counts what that takes as free.
     Before the cut it asks once more, for the cut's files and the tables of
     the load (`assertRoomForLayer`: 0.2 and 0.6 of the planet's size, set
     above the 0.19 and 0.57 that build 62 took on 2026-12-31). That is what
     a planet cut as it stands, or a database on a disk of its own, is held to.
2. **The selection** is `LAYER_SELECTION` (`layerSelection.ts`), written as an
   `osmium tags-filter` expression file: an object with `wikidata`,
   `wikipedia`, `historic`, `heritage`, `archaeological_site`, `ruins`,
   `tourism`, `man_made` or `place`, `amenity=place_of_worship`, a
   food-and-drink venue (`amenity` among `VENUE_AMENITIES`: a café, a
   restaurant, a bar, a pub, fast food, ice cream or a beer garden, kept as a
   point so a street's liveliness is read from the venues near it, ADR-0191),
   a protected `boundary` (`protected_area`, `national_park`), or a World
   Heritage site's number (`ref:whc`, whose areas step 9 reads). One entry
   per key, since the flex style reads one set of values for each, and the
   build records it (`osm_layer_builds.selection`), so a reader of a tag can
   tell a build cut without it. An address selects
   nothing on its own; a kept object keeps its `addr:*` tags. `osmium
   tags-filter` also passes the nodes a kept way is drawn from and the members
   of a kept relation.
3. **The objects the catalogue names** are kept whatever their tags
   (`pinnedObjects`): the `object` and `extentFrom` of every place's
   `metadata.osm`, and the object of a famous person's marker
   (`metadata.markerObject`), cut from the planet with `osmium getid -r` (with what they
   are drawn from) and merged into the cut. A cached OSM answer names nothing
   beyond the selection, since it was asked by a `wikidata` tag or by the dig
   tags. A named object may since have been deleted from OSM or redrawn under
   another id: `osmium getid --verbose-ids` exits 1 and says so, and the build
   goes on, counting them in its record (`pinned_gone`) and naming up to 20 of
   them in its notes (`goneObjects`). An exit 1 that does not say an object is
   gone fails the build.
   - **The site relations' members** (`layerSites.ts`, #2742, ADR-0233
     decision 2). A `type=site` relation carrying a World Heritage number
     groups the site's objects and draws nothing itself: Bremen's Town Hall
     and Roland carries `ref:whc=1087` only on relation 16138006, whose
     members are the Roland (way 111389011) and the Town Hall (relation
     2190791, a building multipolygon). `osmium tags-filter` passes a kept
     relation's members but not a member relation's own members, so the
     Town Hall would come without the ways it is drawn from. The site
     relations the layer in place holds (`heldSiteRelations`, 312 on the
     development layer on 2026-12-13) are therefore cut with the named
     objects through the same `osmium getid -r`, at every level, and one
     the planet no longer holds is noted apart from the catalogue's (it is
     not counted in `pinned_gone`). A site relation new in this planet is cut
     one level deep until the next build. Once the cuts are merged, one pass
     over the cut (`osmium tags-filter -R r/ref:whc -f opl`,
     `SITE_RELATIONS_FILTER`, `listSiteMembers`) lists the members of every
     such relation (`siteMembersOf`), written as `site-members.txt` for the
     style; the summary says how many relations were cut whole and how many
     members were listed.
4. **The street lines** (`layerStreets.ts`, ADR-0194). The build reads
   Squares & streets' candidates from the local Wikidata subset
   (`streetItems`). These are the candidates its surroundings tier judges:
   the items of the kind's classes (`kindClasses`) with a point and at least
   the tier's floor of Wikipedia editions (`SURROUNDINGS_CUT.minLanguages`,
   counted by `subsetWikipediaEditions`; ADR-0192 decision 1a). Each also carries every name
   the subset holds for it (`subsetNamesOf`): its labels in every kept
   language, and the titles of its Wikipedia articles, which give the local
   name no kept label may hold. None are read while no subset is built.
   - **The cut.** Beside the two cuts above, one `osmium extract -s smart`
     reads the planet through a polygon of 0.01° cells within `STREET_REACH_M` (1 km)
     of the points, each row's cells joined into one rectangle
     (`streetArea`). An `osmium tags-filter w/highway w/place r/highway r/place`
     of that small cut is merged into the load, a relation with its members. Its ways come whole: one matched by name that
     runs past the cells keeps its line beyond them, and so does every ring of a multipolygon one of
     whose members lies in them, which `complete_ways` would leave out and osm2pgsql would then
     build a part of the square from (checked with osmium and osm2pgsql 2.1.1, #2751). On 2026-11-10 a
     single-pass extract (`-s simple`) read the 124 GB planet in 11 minutes for
     8,577 points; `smart` reads it three times. The same extract takes the ground around the markers of famous
     people (step 10), so the planet is not read again for them: where there are markers, the polygon is the cells of
     both, and the streets' cells are cut out of what it wrote (`nearCut`), so a marker adds no way to the street
     lines. The names are never written as
     `tags-filter` expressions: tags-filter tries every expression on every
     way, and 33,208 names read 80 GB in 40 minutes before it was stopped.
   - **The match.** The flex style reads the items once (`streetsFile`,
     `streets.txt`). A way of a street's `highway` type (`STREET_HIGHWAYS`:
     the roads, paths and steps, never a stop's platform named after its
     street) or of a `place`, and a multipolygon relation of either (a square
     mapped as one, Leipzig's Naschmarkt, relation 1067725, #2751), is an
     item's line or area in two cases:
     its `wikidata` tag is the item, or one of its `name`/`name:*` values is
     one of the item's names; and either way, its box lies within the reach
     of the item's point. The tag is tried first. Such a row keeps its whole
     line or area, and names the item in `street_item`. A closed way keeps its area
     only where it is a place or is tagged `area=yes`; a roundabout or a
     looped path stays a line. Every other way and relation of that cut is
     dropped.
   - **The record.** The build records how many items it looked for and how
     many it kept a line for (`osm_layer_builds.streets`, `streets_lined`).
     NULL there is a layer cut before ADR-0194. A street with no line is read
     at its point.
5. **The load** runs osm2pgsql in slim mode with its node store in the
   workbench schema (`osm_layer_middle_*`), dropped after the load and by a
   failed one too, through the flex style
   `layer.lua`. The style reads the same expression file and the same list of
   named objects, so a row is written for a selected or named object, or a street item's
   line, or a member of a World Heritage site's site relation, and never for
   a node or member that only draws one: the cut and the rows cannot
   disagree. **The full geometry** is kept only for an object a kind's
   keep rule draws (`LAYER_DRAWN`, written as `drawn.txt`; today
   Archaeology's: a ruin, a dig, a protected area; and any object carrying
   `ref:whc`, a World Heritage site's outline), and for an object whose
   `wikidata` tag is an item `drawnItems` lists (the items the world-view
   imports name, which `region_import_state` holds regions under, and the other items each
   `{{mapshape|wikidata=…}}` on those regions' Wikivoyage pages lists, read
   with the mapshape match's own parser from the kept copy of English
   Wikivoyage, none while no copy is kept; and the items of the places
   Bridges & engineering marvels admits, whose line step 8 reads, `lined`,
   ADR-0212; and the items of the squares Squares & streets admits, whose
   area step 9 reads, `surfaced`, ADR-0232; and the items of the streets and
   promenades it admits, whose ways, relations and pedestrian areas step 8
   reads as their line wherever they run, `streetLined`, ADR-0240; an arrival
   still waiting for a curator is among those three, so a waiting square's
   review card shows its surface and a waiting bridge or street holds its
   line for its placement, and a refused record is not (`membershipAdmittedInKindSql`, ADR-0235);
   all written as `drawn-items.txt`,
   ADR-0157, ADR-0158), for an area carrying an item of a serial World
   Heritage site's part, which step 9 reads as the part's outline by its
   item (`parts`, `PART_ITEMS_SQL` in `services/sync/osm/partOutlines.ts`,
   ADR-0242 decision 2: the parts of the sites the list admits that stand
   on a pin), or an item of a place whose kind reads no outline of its own,
   which step 9 reads where the area lies off the place's point (`placed`,
   `PLACE_ITEMS_SQL` in `services/sync/osm/namedOutlines.ts`, ADR-0357; the
   two written together as `area-items.txt`), unless it is an administrative or
   cadastral boundary (`ADMINISTRATIVE_TAGS`, written as
   `administrative.txt`, the tags tier 4 refuses an area by: Pingyao's
   county carries Pingyao's item and stays a point), and only an area: a
   closed way's polygon or an area relation's multipolygon, never a part's
   route, open way or closed way tagged `area=no`, which no tier reads; for
   an area that is a member of a World Heritage site's site relation (step
   3), a closed way's area or a multipolygon, which names the relations it
   is a member of in `site_relations` (`relation/16138006`, migration 321),
   NULL on every other row, and which step 9 reads as the site's outline,
   a member that is a line or a point keeping its point; and for a way that is a street
   item's line (step 4, ADR-0194): a point for a node; a
   closed way's area, or its line where the area is not valid; an open way's
   line; an area relation's multipolygon; any other relation's collection of
   members. **Every other object keeps one point** (ADR-0136): a node its own;
   an area, or a relation with areas, the pole of inaccessibility of its
   largest polygon, which lies inside it; a line, or a relation of lines, its
   centroid, which may lie off it. The point locates an object and places
   nothing. The layer's door answers no shape for such an object
   (`geometryType` null). A read whose keep rule asks for outlines the layer
   in place was cut without (`layerDraws` against the build's recorded
   `drawn`) is not answered from the layer at all: it goes live whole until a
   layer cut with the wider rule is swapped in, so a kind that needs more
   outlines widens `LAYER_DRAWN` and waits one update. On the first
   build the drawn objects held 60.6 million of the layer's 1,020 million
   points. osm2pgsql writes
   no editor field (`user`, `uid`, `changeset`), and its record of the import
   (`osm2pgsql_properties`) is dropped.
6. **The swap.** The `_next` copy is given the live table's key and indexes
   (by `wikidata`, by `wikipedia`, by `street_item`, a GIN index on
   `site_relations`, and a GiST index on the geometry) and
   swapped in with its row in `osm_layer_builds` in one transaction
   (`swapIn`, `layerTables.ts`). The row records the weekly planet the
   current one started from, the objects kept, how many objects the catalogue
   named, the drawn rule its full geometries were kept by (`drawn`, null for
   a layer cut before ADR-0136), the digest of what the code cut and loaded
   it by (`rules`, § The admin panel), and the instant the planet was current to
   (the newest diff's end),
   which every answer read from the layer carries. Its `dump_date` is that
   instant's day, so a newer weekly planet is not offered as newer than a
   layer already brought past it. A failed tool, a cut that kept nothing, or a cancel
   drops the copy and leaves the layer in place.
7. **The region shapes** (`refillRegionShapes`, `layerShapes.ts`, ADR-0157).
   Once the layer is swapped in, the store a world-view match reads its
   regions' outlines from (`workbench.wikidata_geoshapes`,
   `docs/tech/world-view-import.md` § Geoshape Match) is refilled from it in
   one statement: an item's shape is the largest area among the relations
   and ways that carry it, a relation before a way, simplified to about
   100 m (0.001°) and made valid, kept under its QID with the licence
   `ODbL-1.0`. A shape under a QID that no object draws any more goes; the
   store's Commons map shapes (`commons:<file>`) are left. In the same
   transaction, a region whose item then holds no shape, and every one of
   whose child regions holds one from the layer, is given their union
   (`composite_of`, ADR-0159). The passes repeat on the last pass's
   composites, up to `COMPOSITE_PASSES`, so a region of composites gets one
   too, and a region with a child that holds none gets none. The build's
   summary says how many of the items the imports name have a shape, apart
   from them how many of the other items the mapshapes list, how many more
   have a composite, and how many with child regions have none. A refill that
   fails leaves the layer and the last build's shapes in place and is a note
   on the build, not a failure. An item an import names or a page lists for the first time
   has its shape from the next build.
8. **The lines** (`writeLines`, `db/pathWriter.ts`, ADR-0212). Then one
   statement writes the line of each place Bridges & engineering marvels
   admits, passed by a curator or waiting for one (ADR-0235), on its record (`record_geometries`, role `line`, through
   `db/recordGeometryWriter.ts`, ADR-0232 decision 2), from the objects
   carrying its item within 5 km of its point (`LINE_REACH_M`) that draw the
   structure itself: a way that is a highway, a railway, a dam or a bridge, an
   area relation that is one of those, and a route or tunnel relation. A
   bridge relation is left out, since its members include the river under the
   bridge; so are a site relation, a reservoir and a pipeline on a bridge. An
   area gives its outer ring, and the pieces are joined (`ST_UnaryUnion`,
   `ST_LineMerge`). The view names the objects (`way/4815559`) for the ODbL
   credit (ADR-0059), and its `read_at` is the instant the layer is current
   to. The place's `path` is a copy of the line it shows, the first source in
   display order or a curator's choice (`place_ground_views()`). A place
   whose objects are gone, or that the kind refuses, loses its line,
   unless the place shows it under a curator's claim, which keeps it marked
   missing (ADR-0146 decision 4). A refused record whose place another kind
   admits is left out of the statement and keeps the line last read
   (`refusedKeepsGroundSql`, ADR-0236). The commit
   that writes the lines places every place whose line changed in every world
   view with geometry (`settle_place_ground()`, `geometry-columns.md` § A
   place's ground), so a line and the regions it gives are written together or
   not at all, and a build that stopped leaves nothing to place. The summary
   says how many hold a line and how many lines changed; a failure to read the
   lines or to place them is a note, the lines of the last build stay, and so
   does the layer. Measured on build 74's objects on 2026-11-15: 194 of the 233
   offered places take a line, from 687 objects of about 30 thousand points,
   0.5 MB of geometry over a 12 GB layer. With the arrivals waiting for a
   curator (ADR-0235), on build 82's objects on 2026-12-03, the kind's items
   kept whole grow from 233 to 1,343 and the objects carrying them from 761
   to 3,327; the statement hands the items to the layer's item index as one
   array, which keeps it at about 60 ms.
   **A street's line** is read next, in the same step (`writeStreetLines`,
   `services/sync/osm/streetLines.ts`, ADR-0240), for each street and
   promenade Squares & streets admits, passed or waiting, onto its record
   through the same writer: its ways of a street's `highway` type carrying
   its item by tag or drawn as its line by name (step 4), never a
   `footway=sidewalk|crossing|traffic_island`, and a footway or path matched
   by name only where no carriageway of the street is; the open members of
   its `route`, `street` or `associatedStreet` relation, never a house (a
   closed member) or an address (a node); and the outer ring of a pedestrian
   area carrying it. The pieces within about 1 km of each other, east–west
   as north–south (the longitudes scaled by the cosine of the latitude), that reach
   within 1 km of its point are the street (`STREET_GAP_DEG`,
   `STREET_REACH_M`), so a long avenue stays whole and a namesake elsewhere
   is left out, merged into one `MultiLineString`. A refused street another
   kind admits keeps the line last read (ADR-0236). The summary says how many
   streets and promenades hold a line and how many changed, and they are
   placed as the bridges are. On build 84 (2026-12-03) the
   statement takes 0.6 s and lines 733 of the 883 streets and promenades
   outside #2770's districts from the objects that layer kept whole; the
   relations, the pedestrian-area relations and the tagged ways past the
   street cut are whole from the first build whose digest holds
   `STREET_LINED_ITEMS_SQL`.
9. **The outlines** (`writeSiteOutlines`, `services/sync/osm/siteOutlines.ts`,
   ADR-0232 decision 2). One statement writes the outline of each World
   Heritage site and each square its kind admits, passed by a curator or
   waiting for one (ADR-0235), on its record, through the same writer: a
   site's from the areas tagged with its number (`ref:whc=233`, or `233rev`),
   a square's from the areas carrying its item, or drawn as its line, within
   1 km of its point, that are its own ground and not a zone, a district or
   a building around it (`squareGroundSql`, ADR-0237). The reader is not in
   the layer's digest, which holds what the layer keeps whole: a change to
   it applies at the next build's read and asks for no update. A refused
   square another kind admits is not read (ADR-0236) and keeps the outline
   last read until it is admitted again. Only area geometry is an outline, never a hull
   (ADR-0233): a closed way, as Museum Island's way 330840129, or a
   multipolygon or boundary relation. A relation the layer holds without a
   shape, its ring broken by an edit, takes no outline away: the place keeps
   the one read before, and the build's notes name it at every build until
   the ring is whole (#3875). A site with no area tagged with its
   number takes the union of the areas among its site relation's members
   (step 5, #2742): Bremen's Town Hall and Roland, whose number only its site
   relation carries, is outlined by the Town Hall's multipolygon and the
   Roland's way, credited to those objects and `type=site ref:whc=1087`.
   Its own area wins where it has one, since a relation also groups what
   stands inside the site. A relation whose members are only lines and
   points outlines nothing, and the site stays a pin. A serial site's parts
   read the same members as their fifth tier (ADR-0243). A record the
   kind refuses holds none, unless another kind admits its place: then it is
   left out of the statement and keeps the outline last read (ADR-0236). A
   serial site holds none: its areas are its parts'. A second statement
   writes each part's outline onto its record in its site
   (`readPartOutlines`, `services/sync/osm/partOutlines.ts`, ADR-0242), by
   the order of trust `docs/tech/experiences.md` § A serial site's parts'
   outlines gives, moves a part an area names by two ids (its reference or its
   site's number, and its item) onto that area (`followTheirRecords`, each site
   under its lock), and reads the parts again while a read changes one, up to `PART_READ_PASSES`, so a
   part freed by its neighbour's own outline is outlined in the same build;
   on build 85 one read takes about 5 s. The fourth tier, a part's own
   item, reads the areas kept whole for `parts`: Sint-Romboutskathedraal in
   Mechelen (way 28809723) and the Big Wild Goose Pagoda in Xi'an (way
   92223044) were points in the layers cut before them. On build 85's
   objects, with the geometry of the 586 ways and relations carrying a
   part's item that the layer kept as points read from QLever's OpenStreetMap
   (2026-12-06), 370 of them are areas (253 ways, 117 relations, 172
   thousand vertices, about 2.7 MB, on a layer of 34.7 million objects), and
   tier 4 outlines an estimated 562 parts rather than 272: 285 parts gain an
   outline, 127 of them of a hectare or more, and 5 take their item's area
   where tier 3 gave them a polygon of the site now over twice that area or
   under a quarter of it (Ħaġar Qim). The
   commit that writes the outlines places every place whose shown outline
   changed, one whose outline passed to another source's among them. The parts
   whose points follow their outlines come after it, each site's in a commit of
   its own, which places them. Last come the outlines of the places
   OpenStreetMap maps away from their source's point (`writeNamedOutlines`,
   `services/sync/osm/namedOutlines.ts`, ADR-0357). The summary says how
   many sites and squares hold an outline, how many parts of serial sites and
   how many of those other places do, and how many of each changed; a failure is a note, and the layer stays.

   **Between builds** (#3293), a run reads the same statements from the
   layer in place for the places it created or moved
   (`SyncProgress.moved`), and for the parts its search's
   answers gave an item (`AcceptanceRun.onConfirmed`), as one of the steps after the run
   (`readPlacesOutlines`, `services/sync/osm/placesOutlines.ts`, called from
   `controllers/admin/afterRun.ts`): the outline of each site and square
   among them (`placesScopeSql`, `db/recordGeometryWriter.ts`), and of every part of each serial site one
   of them is or is a part of (`sitesOfPlacesSql`), the parts following the
   outlines they stand on as in a build; the outline of each place mapped
   away from its point (`writeNamedOutlines`); the line of each bridge, tunnel
   and dam among them (`writeLines`) and of each street and promenade
   (`writeStreetLines`), by step 8's rules and the street rules the layer is
   cut by (`STREET_HIGHWAYS`, `STREET_REACH_M`). Each write places the places it
   changed at its commit. Both the statements and
   the records whose outline or line they decide are kept to those places, so a
   record outside them keeps what the last build read, and nothing
   is read over the whole world, which takes minutes on a busy host.

   The layer draws only what it was cut for, kept whole (`lined`,
   `streetLined`, `surfaced`, `layerSelection.ts`). A bridge, a street or a
   square admitted after the cut stands in it as a way or a relation with a
   point, and its shape is read live (ADR-0278, `readLiveOutlines`,
   `services/sync/osm/liveOutlines.ts`): the objects of those places that the
   reader's own rule would draw and that are points (`pointOnlyObjects`,
   `db/liveShapes.ts`) are asked of the QLever mirror by their own address
   (`osmShapesQuery`), up to a hundred at a time, a second apart. The shapes
   stand in for the points in the same statements, and the view names its door,
   `qlever`. A place is written only where all its objects were answered. The
   others wait for the next build, as does everything left when the mirror
   stops answering, and the closing line counts them. A read of the layer, the
   build's own or *Read the outlines again*, leaves a view read live as it
   stands while the layer still holds one of its objects as a point and the
   kind still admits the place (`liveViewStandsSql`). The build that cuts the item takes it over. A part of
   a serial site is not read live and waits for the build. On the development
   stack on 2026-12-22 three places were read this way: the Million Dollar
   Bridge, the Benjamin Sheares Bridge and the South East Busway, three shapes
   in 0.3 s.

   A run
   on a machine with no layer swapped in, or one holding no object, reads
   nothing and says so on its closing line. Every source's run asks, since
   a kind's run moves a part it offers: for a run that moved none of these
   places the statements find nothing to read. The read kept to the Berlin Modernism Housing
   Estates (site 1239) on the development stack's layer takes 3.5 s.

   A curator's answer reads the same way, after it commits and off its
   request (`readOutlinesAfterCommit`, `services/sync/osm/outlinesAfterCommit.ts`):
   a component's item confirmed on the card or the review row
   (`answerComponentItemsUnderLock`, the parts given an item), a part's item
   named or handed back on its own card (`setPartItem`, `releasePartItem`)
   or taken back from the history (`takeBackPointItem`), and a point moved:
   corrected (`correctPlace`), moved off a border (`answerBorderAsk`), put
   back on the source's coordinate (`acceptSourceUnderLock`) or published
   from a run's held proposal (`placeWhatMoved`). A bridge's or a street's
   line is read with its moved point. The answer responds at
   once, and the read starts on the next turn of the event loop, one at a
   time, with the places answered meanwhile read together after it; a
   failure is logged and never reaches the curator. A turned-down candidate,
   a refused answer and a point left where it lies read nothing, and the
   scope check stays before the write, so a curator reaches the read only
   through a write the scope allowed. The read holds the swap lock shared, as
   the steps after a run do (`holdCopiesForReading`), so no layer is swapped
   in under it (#3290): a swap under way is waited for, since a swap holds the
   lock alone only while it renames the new layer in and never queues for it,
   and the read then takes the new layer's outlines, where skipping would
   leave the answer without its outline until the build after. The
   catalogue's own answers, `acceptExactCandidates` and `answerSureReadings`,
   tell the search the parts they gave an item (`AcceptanceRun.onConfirmed`):
   a run's step reads them with its moved places, and the card's own *Find
   component items* reads them once it ends (`readOutlinesAfterCommit`). A
   part joined with another kind's place is told as the place that kept its
   id. A search that fails has the parts of its committed answers read all the
   same; one cancelled after its answers committed reads none of them: they
   wait for the next build or *Read the outlines again*. A record admitted or
   refused without moving reads nothing.

   **Read the outlines again** (#3293), on the layer's row under *Public
   Dumps*, reads step 9 again over the whole layer in place, cutting
   nothing (`readOutlinesAgain` in `layerBuild.ts`): for a change to how an
   outline is read, in the minutes the read takes rather than a cut's hours.
   It is the layer's `rederive` build (`Keeper.rederive`, which says what it
   makes, `outlines`, beside the subset's `subset`), so it runs in the dump
   worker under the heavy-job rules (§ A heavy job never runs beside a sync
   run), with its progress, its *Cancel* and its closing line on the row as
   any build's; no layer build or swap runs beside it, since a dump has one
   build at a time. It is refused where no layer is in place, and reads
   nothing over a layer holding no object, as a crash of the database
   leaves it, which would take every outline away. A cancel stops it between
   two of its steps; a statement under way runs to its end, and what a step
   wrote stands.

10. **The addresses of famous people's markers** (`layerMarkers.ts`, [ADR-0309](../decisions/0309-a-markers-address-is-read-by-the-layers-build-from-the-house-it-hangs-on.md)).
   The build reads the address of each marker that names a listed person into
   `workbench.life_marker_addresses`: the plaque that says Pushkin lived there hangs at 53 Галерная улица. The run of
   Famous people's places gives each to its place (ADR-0312).
   - **The markers** are those `readLifeMarkers` finds in the layer in place before the cut, so a marker new in
     this build has its address from the next one. With no layer, or no such marker, the step does nothing.
     Where no street or square is looked for, there is no extract to share, and the planet is not read for the
     markers alone: the build says so in a note.
   - **The cut.** What lies within 150 m of a marker (`CUT_REACH_M`) is cut out of the extract of step 4, since an
     extract takes a street by its nodes and a straight one has none for a hundred metres. Once the new layer is
     in, `osmium export` writes the cut as one GeoJSON feature a line, and the build keeps in memory the buildings,
     the points with a house number and the named streets within 75 m of a marker (`MARKER_REACH_M`). None of them
     enters `osm_objects`, and the cut goes with the build's directory.
   - **The rule** (`services/sync/lifeMarkers/address.ts`) is in
     [experiences.md](experiences.md#famous-peoples-places-lifemarkersts), **The address of a marker**.
   - **The write** replaces the table whole in one transaction. A marker the map gives no address of has a row of
     NULLs. A failure in any of this is a note on the build: the layer stays, and so do the addresses held. A cut
     that holds nothing near any marker is such a failure.
   - **The summary** says how many markers got a number, the name of their house, a street alone, and nothing.
   - The rule and the reach are not in the layer's digest, as the outlines' reader is not: a change to them applies
     at the next build and asks for no update.

**The schedule** (`layerSchedule.ts`, ADR-0134 decision 6). The dump worker
brings the layer forward by itself. Between builds, at most every ten minutes
(`SCHEDULE_EVERY_MS` in `dumpWorker.ts`), it asks whether an update is due
(`updateDue`), and an update is due only when all of these hold:
- the schedule is on;
- a layer and a current planet are kept, so an admin's first build has run;
  a first build and any download of the weekly planet stay an admin's;
- nothing of the planet is queued or running;
- the layer is older than the interval;
- no self-queued update that failed or was cancelled started within the
  interval, so such a one waits for the next interval rather than being tried
  again at once. A successful one is not counted, so the layer's age alone
  decides and the updates do not drift later each cycle;
- the host publishes a daily diff that ends after the layer. It is asked only
  when everything above holds, since an update with nothing newer would cut
  the planet again for an hour and leave the layer as old.

A scheduled update only brings the kept planet forward. Where that can no
longer be done by the time the worker takes it, the build fails and downloads
nothing (`readTheDump` in `buildRun.ts`); the weekly planet is downloaded only
by a build an admin starts.

The interval defaults to 7 days in code (`DEFAULT_EVERY_DAYS`, the planet's
weekly release). An admin sets 1 to 30 days, or off, under the *Planet* row
(`PUT /api/admin/dumps/:dump/schedule`, its row in `dump_schedules`, which
every copy's schedule shares; no row means the default). The freshness bound a reader holds a miss to stays 8
days whatever the interval (`LAYER_FRESH_FOR_DAYS`), so a longer interval
only sends more misses live.

A self-queued update is a queued `dump_builds` row whose request reads
`{kind: 'keep', scheduled: true, notBefore}`, with `notBefore` 30 minutes
after it was queued (`QUEUED_LEAD_MS`). The worker does not take a queued row
before its `notBefore` (`claimNextBuild`), and the panel says when it will
(*Queued by the schedule: the dump worker takes it from …*), and a build in the history says whether it was *Queued by the schedule* or *Started by an admin* (`queuedBy`). Whoever pulls the
machine's checkout therefore sees a self-queued update coming at least 30
minutes ahead, with `SELECT id, request FROM dump_builds WHERE status IN
('queued', 'running')`, and can cancel it from the panel. A pull in the middle
of a build stops the worker's passes.

**What the build spends its time on**, and how it is kept short. The first build (2026-10-22)
took about 78 minutes to download and verify the planet, 21.5 to apply three daily diffs, 10.8
and 6 to cut the selection and the named objects, and then loaded a cut of 612 million nodes,
26.6 million ways and 1.4 million relations. Since then:
- the current planet and the cuts osmium reads again are written as PBF compressed with lz4
  (`OSMIUM_OUTPUT`), which writes and reads several times faster than zlib, while the cut
  osm2pgsql loads is written uncompressed (`OSM2PGSQL_INPUT`): the Debian build of osm2pgsql
  2.1.1 refuses lz4;
- the cuts read the planet side by side (`cutLayer`): the selection, the named objects and,
  since ADR-0194, the ways near the street items;
- the flex style leaves the table unclustered (`cluster = 'no'`), since nothing reads the layer
  by nearness, and clustering copies the whole loaded table into a sorted one;
- the indexes are built side by side after the key (`indexNextTable`);
- the planet's host is held to eight connections rather than three (`CONNECTIONS_OF` in
  `fetch.ts`, ADR-0136 decision 3: the wiki caps none, and the planet is served from S3), which
  matters for a first build and for one started again from a weekly copy;
- an object no kind draws is loaded as one point (ADR-0136), which on the first build would have
  left out about 94 % of the geometry's points.

The cut's files live in a directory of their own beside the planet,
`osm-layer-cut`. A build empties it when it starts, before the planet is
held, so the cut of a build that the worker's restart stopped never takes the
disk a new planet's download needs; it removes the directory when it ends,
whatever the end. The tables
are logged: a rebuild re-reads the whole planet. There is no trial build.
The Archaeology run and its visit witnesses read the layer while a fresh one
is in place (`docs/tech/experiences.md` § Archaeology, **The layer as a
door**).

### A miss the layer keeps no tag for

The layer selects by tag (`LAYER_SELECTION`), and a namesake mapped only under another tag is a
miss it cannot vouch for (ADR-0134 decision 4). The rough points' namesakes are one such question.
On 2026-11-02, 60 random points of the 462 rough points with no hint were asked of the full
OpenStreetMap. One true namesake came back, the Cemetery of Congregation (`landuse=cemetery`), and
three objects were the stream or hill a component is named after (`waterway=stream`, `natural=peak`).
Adding `landuse=cemetery` would have found one point in sixty at the cost of every cemetery mapped
on the planet, so the selection is unchanged. The miss is asked live from the card instead, one
point at a time (`experiences.md` § Review Queue, `pointNamesakes.ts`, #2243).

## A builder read on a cut of its real dump

A builder's own specs feed it lines written to look like the dump's. A builder
is also read on a cut of the dump itself (#2077): the file as the host wrote
it, with only the rows of a few named places kept, committed under
`backend/src/services/dumps/cuts/` with the rows the build must write
(`<builder>.expected.json`) and the source and licence of each cut
(`cuts/README.md`). The real reader reads the cut, its compression and checksum included,
from a copy in a temporary directory (`held` in `ReadOptions`), since a read
that fails deletes its copy; only what the host would be asked, such as an
edition's run status, is stood in. The check runs in the database lane with
every other spec, and takes seconds.

A cut keeps the dump's own lines (`cutDump.ts`): every line that is no row (the
header, the `CREATE TABLE`, the comments), and the rows the cut keeps. Each kept
row is ended again by where it now stands, and a statement that keeps no row is
left out. Wikimedia's SQL dumps write one row a line since 2026, which is what
lets a line be a row. What each cut keeps is the manifest beside the cuts
(`cuts/cuts.json`): the rows that start with one of its `starts` (a page's id)
or hold one of its `holds` (an item or a title between its commas), plain text
and never a pattern. Wikidata's entities dump is one JSON array, an entity a
line, and a cut of it names its `items`: it keeps the array's brackets and the
lines of those entities, the last of them without its comma, as the dump's own
last line is written. A month of page views has no statements: every line is a
row, and a cut keeps those that start with an edition and a title it names
(`en.wikipedia Cologne_Cathedral` and the space after it, so a longer title is not kept). A cut is compressed as its dump is, gzip
or bzip2 through `/usr/bin/bzip2`, as the reader reads it. The same copy always cuts the same bytes, and a cut changes
only when the manifest changes and `cutDump.ts` is run again on the copies in
`DUMPS_DIR`.

The OpenStreetMap layer's cut is the one `cutDump.ts` does not make: a planet is
PBF, which has no lines, so it is cut with `osmium getid -r` on the current
planet, which keeps the objects named and every node and member they are drawn
from. Its spec runs the real osmium and osm2pgsql through the flex style, which
the test stack's backend carries because it is built on the dump worker's base
(`BASE=node-osm` in `docker-compose.test.yml`), and asks the host nothing, since
the planet is taken as it is kept (`asKept`).

| Builder | Cut | Named places |
|---|---|---|
| The items Wikivoyage uses (`buildUsage`) | English and German Wikivoyage's `wbc_entity_usage` and `page` of 2026-12-01; Spanish Wikivoyage's two tables, with no row, for every other edition | the Roman Baths, used by English and German Wikivoyage's Bath, and the Arles Amphitheatre, used by English Wikivoyage's Arles and by no German article |
| The local Wikidata subset (`buildSubset`) | Wikidata's entities dump of 2026-12-07: four places, the classes they are an instance of, and the five properties whose datatypes the build reads | the Ancient City of Aleppo, Cologne Cathedral, the Roman Baths and the Arles Amphitheatre: their coordinates, World Heritage ids (Cologne's 292 and its 292bis extension), countries, labels and articles; every entity of the cut is kept, so no term is spooled |
| Wikipedia's redirects (`buildRedirects`) | English and German Wikipedia's `redirect` and `page` of 2026-12-01, the editions a year of readership counts | Wanderer above the Sea of Fog, with nine English redirects (*Wanderer above the Sea of Fog*, one capital apart, among them) and two German |
| Readership (`buildReadership`) | Wikimedia's user page views of November 2026: the lines of the English and German articles of the Wikidata cut's four places, and of six redirects to them; the eleven months before stand recorded as kept | Cologne Cathedral, 46,614 English views that month, 51 of them through *Kölner Dom* and 58 through *Cologne cathedral*; the German articles of Arles and Aleppo, under the daily floor, keep their month and no daily series |
| Wikidata's item redirects (`buildWikidataRedirects`) | Wikidata's `redirect` and `page` of 2026-12-01: the redirects to the four places of the Wikidata cut, and their pages | five items merged into the four: two into the Roman Baths, one each into Cologne Cathedral, the Ancient City of Aleppo and the Arles Amphitheatre, each kept with the item it now points to |
| The articles about houses (`buildArticles`) | Luxembourgish Wikipedia's search index of 2026-12-20: two castles, a person each links, and a redirect; an empty file for every other edition | the castle of La Celle Saint-Cloud with Jean-Pierre Pescatore, and that of Kockelscheuer with Bonaventure Dutreux-Boch |
| The pictures of Wikimedia Commons (`buildFiles`) | The first file of the search index of Commons' files of 2026-12-20: eight pages, a redirect and a map in PDF among them | the cathedral of Larnaca by its category, the New Synagogue in Berlin by what the picture depicts, the Grand Mosque of Mecca near the Station of Ibrahim, and as plaques Ernst Moro's in Heidelberg and a street sign in Nantes; a house in Maastricht is not kept |
| The OpenStreetMap layer (`updateLayer`, kept as it stands) | The current planet as kept on 2026-12-13, cut with `osmium getid -r` to five objects and every node and member they are drawn from | the four places named by the catalogue's links: Cologne Cathedral a polygon of 7,969 m², with the nodes on its outline the selection keeps: its two portals, a plaque and three unnamed nodes, the Arles Amphitheatre a polygon, the Roman Baths a point and the King's and Queen's Baths a polygon, and the Ancient City of Aleppo a point |

A cut checks the builder's code on the format as it was cut. Whether a source
has changed its format since is not what a cut can tell: the check at intake
below does.

## A source that changed its format, caught at intake

Two builders read a dump through code that leans on how the source writes it.
The subset's first pass scans a line's text instead of parsing it
(`entityLine.ts`): an entity's `type` and `id` first, a statement's main snak
written whole, with no `hash`. Readership reads a page views line from its end
(`pageviewColumns` in `pageviewLine.ts`). A source that changed that layout
would not fail either read. The subset would scan no entity and keep nothing,
and a month would read as no Wikipedia line. The build would then end as if
the world had changed: without the check, the subset's spec of a dump that
writes the id before the type builds with no error.

So each of the two builds first judges the file's first `SAMPLE_RECORDS`
(5,000) records against the shape its reader relies on (#2077). The shape is
declared beside the builder:
- `ENTITY_SHAPE` (`wikidata/entityShape.ts`) compares the first pass's scan
  with the parse of the same line, for the entity's type and id, each statement
  with a value and each item value. It also reads where the compact form takes
  them: a statement's id, rank and main snak, a label's or a description's
  `value`, and a sitelink's `title`.
- `PAGEVIEW_SHAPE` (`readership/pageviewShape.ts`) reads every project's line
  for the access method, the month's total and the daily counts, from its
  end. The file is sorted by project, so its first lines are mostly other
  projects', which have the same columns.

`shapeChecked` (`shapeCheck.ts`) wraps the build's consumer. A rule that fails
on more than `SHAPE_TOLERANCE` (one in a hundred) of the records it applies to
stops the build with `ShapeChanged`. The error names the dump, its date and
every rule that failed, as "wikidata-entities 2026-12-07: the first pass's scan
does not read the entity's type and id first in 4,999 of 4,999 records". A
format change fails nearly every record, and the tolerance lets an odd record
through rather than stop a build of hours. A file shorter than the sample is
judged on all of it before its commit.

Nothing is written before the verdict:
- Readership stages its rows as it reads (`writesAsItReads`), so its first
  lines are held back until they are judged. They are some 300 kB.
- The subset's first pass writes nothing before its end, so its records are
  handed on as they come. The 2026-12-07 dump's first 5,000 entities weigh
  271 MB, more than is worth holding back for nothing.
- The second pass reads the same file, so it is not judged again. A first
  pass read back from beside the copy was judged when it was made.

The 2026-12-07 entities dump, read on the development box, passed in 4.5 s, as
did the first 5,000 lines of the November and December 2026 page views files.

The SQL dumps need no such check: `InsertReader` (`wikipedia/sqlInsert.ts`)
already refuses a table whose `CREATE TABLE` changed the columns a build reads,
before the first row. Wikivoyage's pages are read from XML, and their build
refuses a file that ends inside a page or keeps no article.

## Trying a change on a sample

A build of the subset reads the whole entities dump twice, about ten hours on
the 2026-10-05 dump. A change to the build — the scope rules, the compact form,
the derivations, the worker — is tried on a sample first (#1527):

1. **Cut a sample.** A `sample` build (`cutFrom` in `buildRun.ts`,
   `cutSample` in `samples.ts`) copies the first `SAMPLE_JSON_BYTES` (16 GB) of
   the local copy's entities into a file of its own beside it, closed as a
   valid JSON array (`CutAt`: the line the limit falls in is finished, its
   trailing comma dropped, and a `]` line follows) and gzipped. It reads the
   copy only as far as the cut, and writes under a temporary name it renames
   once whole. The sample is named `sample-16gb-<copy's name>`: the catalog's
   test for the dump's files refuses that name, so nothing that replaces or
   removes older copies of the dump touches it, and a build of the dump never
   reads it. While it cuts, its bar measures the entities taken against the
   sample's size, and its row keeps the copy's bytes read. A new cut removes the dump's earlier samples once it is whole,
   with what builds of them left beside them, so the directory holds one
   sample of a dump as it holds one copy.
2. **Try the build.** A `trial` build (`tryOnSample`) runs the dump's builder
   on the newest sample with `trial` set (`buildSubset`): both passes, the
   labels ring, the derivations and the indexes run into the `_next` copies
   as a real build's do, and the copies are then dropped instead of swapped
   in. The subset the runs read is never touched, so a trial can run on the
   deployment whose catalogue reads that subset. A trial always runs every
   step whole: it neither reads back a first pass kept beside the sample nor
   picks up after an earlier trial's copies, since the code of each step is
   what it tries and each step's time what it reports. The sample is read from disk
   only (`held` in `ReadOptions`): it has no host to download from and no
   published checksum, so its size and a clean end of the gzip stream are
   what the read checks.
3. **Read the result.** The trial's row says what it kept, the size of its
   tables against the kept lines' bytes the disk check estimates from
   (`TABLES_SHARE`), and how long each step took — which is how a change that
   makes a step slower shows before a full build pays for it.

The sample's size is set so a trial takes about ten minutes. On the
2026-10-05 dump, on this repository's development machine, a 4 GB sample was
cut in 1 min 36 s and its trial took 2 min 35 s (pass 1 40 s, pass 2 1 min
21 s, deriving 24 s, indexing 9 s); a trial's time grows with the JSON it
reads, so the sample is four times that.

A trial is refused, before its first pass, while a build of the dump cut in
its second pass waits for the next build of its file to pick up after it
(#1493): its copies share the `_next` tables, and the trial would throw them
away. A trial's own leftovers — from one the worker's end stopped before it
could drop them — no build picks up after, and the next trial drops them. The dump begins with the oldest
items, which are among the largest and the most often kept, so a sample keeps
a larger share of its lines than the whole dump does, and its time per
gigabyte is not the whole dump's.

## The admin panel

Admin → **Public Dumps** opens on what an admin needs (#1583, #2415): one card
for each copy the catalogue reads (`CopyCard.tsx`), in the catalog's order. A
card gives:
- the copy's name (the keeper's `title`), with what the dump holds and how a
  file of it is read behind the info mark (`about` and `how`, `DUMP_WORDS` in
  `catalog.ts`);
- one sentence on what reads the copy (the keeper's `feeds`);
- the dump it was built from and when it was swapped in;
- the dumps its build reads beside its own (a descriptor's `inputOf`: English
  Wikipedia's page properties, link targets and category links, read by the
  structure build);
- how often it updates itself (`DumpScheduleLine`, § Every copy updates itself);
- only when something needs doing, a notice naming the one action and what the
  last build of the copy took, read from its own history (beside a newer dump
  only, and never for the OpenStreetMap layer, whose *Update* takes the daily
  changes rather than a planet's build, `lastBuildTook`):

| What the copy needs (`needs`) | The notice | The button |
|---|---|---|
| `newer-dump`: the host lists a newer dump than the one it was built from, or than the last it still serves for (`servesUntil`) | A newer dump of … is out | *Update*, a `keep` build of the newest file |
| `recompute`: the code now makes the derived tables differently | The app was updated, and the tables need recomputing | *Recompute*, a `rederive` (minutes) |
| `rebuild`: the code now keeps or writes the copy differently, or no copy is in place | The app was updated, and the copy needs a full update | *Update* (*Build* where there is none) |
| `rebuild` of a copy that follows another, its input moved and every part held (`inputsMoved`): readership after the redirects moved | The redirects were updated, so the copy is counted again with them; its schedule starts this (or, with the schedule off, it waits for *Update*), and the runs read the copy as it stood meanwhile | *Update* |
| `rebuild` of a copy that follows another, not readable (`partMissing`): a month a stopped build never kept, or a year folded with no redirects at all | The copy is not whole, so the runs cannot read it; its schedule starts the build (or, with the schedule off, it waits for *Update*), which reads what is missing and counts again the months whose redirects changed | *Update* |
| `rebuild` of a copy that follows no other, a part missing (`partMissing`): the articles about houses after a stopped build | Part of the copy is missing: a build stopped before the end; the next build reads only what is missing | *Update* |
| `nothing`, a newer dump being out that the copy still serves for: the articles about houses, for four weeks, and the pictures of Wikimedia Commons, for ninety days | "Up to date: a dump of … is out, and this copy is still recent enough." | none |
| `nothing` otherwise | "Up to date: no newer finished dump is out.", with when the host was last asked, and a newer run it is still writing | none |

While a build runs, the card shows its progress and *Stop*. What the copy needs
is `whatTheKeptNeeds` (`keepers.ts`). It reads two things, and
for the articles about houses and the pictures of Wikimedia Commons the last dump date the copy
serves for (`servesUntil`):
- The rules the build in place was made under. Each swap records them in
  `wikidata_subset_builds.rules` (migration 112, `buildRules.ts`): the first
  pass's version and rules, `WRITE_VERSION`, and `DERIVE_VERSION`, which is
  raised by hand with any change to what the derived tables hold. A re-derive
  records the build's scope and writing with the code's derivations. A row
  from before the rules were recorded is read as current.
  The OpenStreetMap layer records a digest instead (`osm_layer_builds.rules`,
  migration 287, `layerRules.ts`): a SHA-256 of the flex style `layer.lua`
  as it is on disk, the selection and drawn files the build hands it
  (`selectionFile`, `drawnFile`), the street lines' reach and highway types
  (`STREET_REACH_M`, `STREET_HIGHWAYS`), and the cut's own choices: the cell
  of the street lines' polygon, the strategy and filter their ways are cut
  with, what `osmium getid` cuts beside a named object and how the site
  relations' members are listed (`STREET_CELL`, `STREET_WAYS_CUT`,
  `PINNED_CUT`, `SITE_RELATIONS_FILTER`), and the statements that choose which
  records' items are kept whole for a line, a surface, a part's or a place's outline
  (`LINED_ITEMS_SQL`, `SURFACED_ITEMS_SQL`, ADR-0235, `STREET_LINED_ITEMS_SQL`,
  ADR-0240, `PART_ITEMS_SQL`, ADR-0242, and `PLACE_ITEMS_SQL`, ADR-0357), with the administrative tags that
  keep a part's or a place's item's area a point (`administrativeFile`).
  Nothing is raised by hand: a
  change to any of them is a changed digest, and the card asks for *Update*,
  which brings the current planet forward and cuts the layer again with the
  new code. The lists a build reads from the catalogue (the items it draws
  whole, the objects the catalogue names, the street items) are not in it,
  since they follow the catalogue and the next build reads them as they are.
  The digest is taken beside the load, from the code the dump worker runs,
  so a worker that has not restarted since a pull records the code it cut
  by, and the card asks again. A layer cut before the digest was recorded
  (`rules` null) is read as current, as the subset's is: nothing says
  otherwise, and the next build records it.
- The newest dump the host lists (`newestOnHost.ts`). The dump worker asks
  the host, at most once a day per dump, beside the build it may be running
  (`newestLoop`, every ten minutes it looks for a dump whose answer is a day
  old), and keeps what it learnt in `workbench.dump_newest_on_host`; the page
  reads that and never waits on the host. Until the worker has asked
  (`newestChecked: 'not-yet'`) the card says it is checking rather than
  "Up to date", and the page asks again every ten seconds. When the host did not answer (`unreachable`), the card says a
  newer dump may be out. An up-to-date card says what it compared and when
  (#2716): "Up to date: no newer finished dump is out. Checked 20h ago."
  (`newestCheckedAt`, the row's `asked_at`). A copy a month old is current
  where the host has finished no newer dump: English Wikipedia publishes its
  tables once a month, and on 1 December its run had started with the table
  jobs still waiting. Where a dump's host states a run's jobs (a wiki's run,
  `dumpstatus.json`), the worker also keeps the date of the newest run whose
  job for the dump is still `waiting` or `in-progress`, if it is newer than
  the newest finished dump (`writing` in `catalog.ts`, `wikiRunWriting`;
  `writing_date`, migration 324), and the card adds "The dump of 1 Dec 2026
  is still being written." Wikidata's weekly directories state no job, so its
  card says nothing of a run.

Everything else sits in the collapsed section *For developers*: every dump,
every build button, the sample and the trial, and the build history. A dump
only a copy's build reads (`inputOf`) sits under that copy's row, indented, with
a line naming the copy whose build reads it, and no *Never built* of its own. A
trial's outcome shows what it kept, and its step times sit behind *Step times*
(`DumpRowLines.tsx`).

The developers' section (`frontend/src/components/admin/DumpsPanel.tsx`)
groups the catalog's dumps by who publishes them (each descriptor's `source`),
one table per publisher on one column grid. A row is a dump with what it holds
and how its last build ended: *Verified*, *Failed* or *Cancelled* (or
*Built*, for a keeping build that read nothing of the file its row names: one that
brought a kept copy forward, § The OpenStreetMap layer, or one of the articles
about houses whose first file was read already or is recent enough), when, the
dump's date — a day, or for the pageview files the month their counts cover
(`datedBy`) — its size and lines, and what verified it (`sha1 matched`,
`size matched`). A failed build's reason sits under its chip, and is left out
where it only restates the chip (`reasonBeyondChip` in `DumpsPanel.tsx`); a refused
start, and the failure of a re-derive, a sample or a trial, which the row shows no
chip for, sit under the actions. A row's actions take one line (`rowActions`): the
one most often wanted as a button (*Build newest* where something is built from
the dump, *Verify newest* otherwise), the rest in a menu with each one's
explanation, so the table fits a laptop's width. The other builds
among its last three (`recentBuilds`) open under the row. The row's build is
the newest *verify* or *keep*, an update that brought the OpenStreetMap
layer's current planet forward included; such updates are counted apart from
the builds that read a file, as re-derives are, so three of them never push
the last file build out. A keeper whose copy is brought forward past its dump
(`keeps.currentTo`) is said to be *current to* its date rather than *built
from the dump of* it. *Verify newest* queues
a build of the counting consumer over the newest complete file and the row
turns into its progress, polled every three seconds while the page is visible:
*Waiting for the dump worker* while it is queued, then the worker's phase, its
bytes and lines, the time the pass has left, and when it was last seen alive; *Cancel* stops it, queued or
running. A dump something is built from (`keeps` in the list) also has *Build
newest*, which starts a `keep` build, and, where a local copy exists
(`localCopy` in the list, shown under the row's description with its date and
size) and its builder builds from a copy (`keeps.fromCopy`: the subset's and the OpenStreetMap layer's), *Build \<date\> copy*, which starts one from that copy. Where a build
is in place and its builder can derive again without the dump (`keeps.rederives`:
`subset` for the Wikidata copy, `outlines` for the OpenStreetMap layer), *Derive
again* (#1526) or *Read the outlines again* (#3293) starts a `rederive`, which
reads no file.
*Cut a sample* and *Try the build* are offered only where the builder can be
tried on a sample (`keeps.samples`); readership keeps only whole files and has
neither.
The row's last build stays the last that read a file; the re-derive has a
line of its own under what is built (*Last derived again …*, or *Outlines last
read again …*, with its outcome when it did not succeed), and among the
earlier builds it says *Derived* and *Derived again from the subset in place*,
or *Read* and *Outlines read again from the layer in place*, with the read's
figures and step times as its outcome. `recentBuilds` keeps the last three
of each, so re-derives never push the file builds out. A re-derive is refused
where the entities table is empty, as a crash of the database leaves it
(unlogged) while the record of the build says a subset is in place, and a
worker that meets a kind of build it does not know fails it rather than
reading a file. Such a row
also names what is built and the dump date of the build in place, or says it
was never built. Where a local copy exists, *Cut a sample* starts a `sample`
build, and once a sample exists (`sample` in the list, shown under the row
with the copy's date and its size), *Try the build* starts a `trial`. The
last trial has a line of its own under the sample (*Last trial …*, with its
`outcome`: what it kept and how long each step took), and among the earlier
builds a sample says *Cut* and a trial *Tried*, each with its outcome.
`recentBuilds` keeps the last three of each of these kinds as well. While a build of the dump is queued or running, the row offers no other
button; it shows the step's message, its measure when it has one, when the
step started and when the worker was last seen alive, or, after a minute
with no beat, that the worker may have stopped.
The routes are `GET /api/admin/dumps`, `POST /api/admin/dumps/:dump/build`,
`POST /api/admin/dumps/:dump/keep`, `POST /api/admin/dumps/:dump/rederive`,
`POST /api/admin/dumps/:dump/sample`, `POST /api/admin/dumps/:dump/trial`,
`POST /api/admin/dumps/:dump/cancel` and `PUT /api/admin/dumps/:dump/schedule`
(`backend/src/controllers/admin/dumpController.ts`);
`docs/security/SECURITY.md` § Current Security Stack has their controls.
