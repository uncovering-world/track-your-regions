# Performance

Performance has numbers, budgets and a gate. This document says what is
measured, how, what the numbers were when the budgets were set, and the rule
for moving a budget. It is the reference for the CI jobs that enforce
them — **Build**'s bundle-size step and **Performance (Lighthouse)** — and for
the local commands that run the same checks and one more —
`perf:size`, `perf`, `perf:api`, and `perf:local` on the developer's own
data.

The lane exists to make an anti-pattern visible in the pull request that
introduces it — a dependency that doubles the bundle, a layout that shifts
under the visitor, a screen that blocks the main thread, a read that grows
with the catalogue — while the UI is still cheap to change. It does not
certify the current frontend as fast; the baseline below says plainly that
it is not, and the budgets sit just above that truth so that the gate
ratchets instead of aspiring.

## What is measured

| Tier | What | Budget lives in | Runs |
|------|------|-----------------|------|
| Bundle size | gzip size of the entry chunk, the map's worker chunk and the stylesheet, from `vite build` | `frontend/package.json` → `"size-limit"` | CI **Build** job, after the frontend build; locally `npm run perf:size` |
| Lighthouse | LCP, TBT, CLS, TTI, the performance score, and transfer size per resource type, on the map view, a region's page and an open card, against the **production build** served compressed inside the isolated test stack | `frontend/perf/lighthouse-budgets.json` | CI **Performance (Lighthouse)** job; locally `npm run perf` |
| Backend latency | p50/p95/max of the hot read endpoints — the by-region experience reads, search and the Martin tile functions — and the bytes each one puts on the wire, in the encoding it puts them there in | — (a measurement, recorded here) | locally `npm run perf:api` against a stack holding the real catalogue — owed on a change to what the probe's reads reach: a module their import closure holds, the schema or the tiles (`npm run gates -- run stack` marks it `run here`; `docs/tech/gates.md` § The tiers lists what that is) |
| Local run | all three, on the dev stack's production build and its real catalogue: the map view of the world view the database exposes, and a region's page and an open card in it | `frontend/perf/lighthouse-budgets.local.json` | locally `npm run perf:local` — owed on a change to a module a visitor's first load imports (the entry's imports, lazy ones included, short of the curator's and admin's screens) or to the build's configuration (`npm run gates -- run stack` marks it `run here`; `docs/tech/gates.md` § The tiers) |
| Played devices | LCP, TBT, TTI, CLS and the bytes of the local run's pages, as on a fast desktop, an inexpensive phone and an inexpensive laptop | — (its figures warn; no gate asks for it) | by hand, `npm run perf:devices` (§ A slow phone and a slow laptop, played) |
| The screen in use | how soon the map screen answers a click and the pointer, how evenly it moves, and the scripts that hold it up | — (its figures warn; no gate asks for it) | by hand, `npm run perf:use` (§ The map screen while it is used) |

Both CI jobs are gates in the map, on the product's input classes (`backend`,
`web`, `shared`, and for the Lighthouse lane the database, the tiles, the runner
scripts and the compose files as well): they run on a pull request that touches the
product and are skipped, with the reason printed, on one that does not (`docs/tech/gates.md`, ADR-0062). A prose change measures nothing
because there is nothing it could have moved.

Why two tiers and not one: the bundle check is deterministic and needs no
browser, so it runs in the minutes the build already takes and fails on
exactly the change that caused it. Lighthouse needs a browser, a backend
and a tile server, and its timings carry the runner's noise — it runs on the
isolated stack the smoke lane uses, with the same "one command locally, the
same command in CI" symmetry.

## How the Lighthouse lane runs

`npm run perf` → `scripts/test-report.mjs perf` → `scripts/test-stack.sh
run-perf`, which:

1. brings the test stack up with `FRONTEND_MODE=preview`
   (`docker-compose.yml`), so the frontend container runs
   `frontend/docker-entrypoint.sh` in its preview shape: `vite build`, then
   `vite preview` on the same port and hostname the dev server uses
   (`http://frontend:5173`), so the backend's CORS origin and the browser's
   URLs do not change with the mode;
2. builds and starts the `e2e` container (the Playwright image) and runs
   `npm run lighthouse` inside it — `frontend/perf/lighthouse.mjs` — with
   `CHROME_PATH` pointing at the image's own pinned Chromium, so the
   numbers do not move with whatever Chrome a developer or a runner has
   installed. Chromium runs there as the image's `pwuser`, with no kernel
   capability, and with `--no-sandbox` and `--disable-dev-shm-usage` (a
   container's 64 MB `/dev/shm`). A browser without its own sandbox is
   acceptable only because it browses the stack's own pages inside an
   ephemeral container — never point the lane at content the repository
   does not control;
3. the runner audits each URL in `lighthouse-budgets.json` three times
   with Lighthouse's desktop preset, keeps the **representative run**
   (Lighthouse's own `computeMedianRun`, the run closest to the median of
   its key timings — one real report, not a metric-by-metric composite no
   single run produced), judges it against the budgets — the shared ones,
   or, where a `urls` entry carries `assertions` of its own, those over the
   shared ones key by key, since a page flown into a region and a shell at
   world zoom cannot share one set of byte lines (#669) — and writes every
   run's HTML/JSON report plus `manifest.json` and
   `assertion-results.json` into `frontend/lighthouse-report/`
   (bind-mounted out of the container, gitignored; CI uploads it as the
   `lighthouse-report` artifact on every run, green ones included, because
   the reports are how a budget is re-read when it is ratcheted);
4. `scripts/lighthouse-summary.mjs` turns the results into the lane
   summary `test-report.mjs` prints: one line per page with the score, LCP,
   TBT, CLS, TTI, script/total transfer and the Lighthouse and Chrome
   versions that measured it (`toolVersions`), and one line per assertion that
   spoke.

Two properties of the measurement are deliberate and worth knowing before
reading a number:

- **Everything is served compressed — the build and the API both.** `vite
  preview` sends the entry chunk raw — 2.87 MB where any static host or CDN
  sends its gzip — and Lighthouse's simulated throttling works from transfer
  size, so a budget set against raw bytes would ratchet on a download no
  visitor makes. The preview server gets a `compression()` middleware in
  `vite.config.ts`; only the preview server, since the dev server serves
  unbundled modules and is not what the lane measures. The backend has its
  own, in `backend/src/middleware/compression.ts` — see § The API is
  compressed too, below, which is the half the lane found missing on its
  first run against real data. `vite preview` still answers
  `Cache-Control: no-cache`, which Lighthouse notes under its diagnostics;
  it is not asserted, and a real host sets its own headers.
- **Desktop preset.** Both lanes that judge a change, this one and
  `perf:local`, measure a fast desktop, and every budget is that desktop's. A
  phone and a slow laptop are measured by a command of their own, whose
  figures only warn (§ A slow phone and a slow laptop, played).

The budget syntax is Lighthouse CI's (`"<key>": ["<level>", { <threshold> }]`),
evaluated by `frontend/perf/assertions.mjs`, so anyone who has read a
`lighthouserc.json` reads ours. One key is the lane's own,
`requests-except:<host>:size|count`, for the pages that draw a basemap the
repository does not serve, which is every page of the lane (ADR-0118, § The
region and card pages, § Budgets and the ratchet rule). Lighthouse CI itself is not used: at the time
of writing `@lhci/cli` pinned a year-old Lighthouse whose dependency tree
carried nine high-severity advisories, for a feature set this lane needs a
small part of — N runs, a median, a handful of assertions, reports on disk.
`lighthouse` itself (13.x) resolves clean. The runner keeps Lighthouse CI's
file shapes, so the tool can be swapped back in without touching the
summary printer or the CI job. The decision, the alternatives and what
would justify reversing it are ADR-0033.

`TEST_REPORT_LOCAL=1` has no meaning for this lane and is refused with a
message: there is no host-side shape of it that would produce comparable
numbers. The runner also refuses a page served by Vite's dev server (it
looks for `/@vite/client` in the document): the first run of the lane hit
the dev server through a stack left up in the other mode and reported 370
script requests, 19.7 MB and a 17.6 s LCP as if they were the bundle's —
numbers that describe the development shape, and a mistake the lane must
not be able to make twice.

## The API is compressed too

The frontend's preview server was given a `compression()` middleware so the
lane would not budget a download no real host sends — and then the lane's
first run against the real catalogue found that the backend was sending
exactly such downloads for real. Every response left it raw: no middleware,
no `Content-Encoding`, 1.6 MB to open Europe. That is fixed in
`backend/src/middleware/compression.ts`, mounted in `index.ts` above
everything that writes a response, and the sizes in the baseline below are
what a browser now receives.

The interesting part is not that it compresses but what it refuses to:

- **Server-sent events are never compressed.** The middleware buffers writes
  until it has a block to emit, so the three SSE endpoints — region geometry
  computation, the import match pipeline, import coverage — would deliver a
  run's progress in one lump at the end of the run it was reporting on. The
  filter matches on `text/event-stream`, and `compression` restores the
  untouched `write`/`end` when a filter refuses, so a refused response
  streams exactly as it did before the middleware existed.
- **Nothing under `/api/auth` is compressed.** Those bodies carry the access
  token, and compressing a body that mixes a secret with attacker-supplied
  input is the BREACH class of attack. Excluding the prefix removes the
  class instead of arguing about each response, and costs nothing: no route
  there is large enough to gain from compression. The reasoning is in
  `docs/security/SECURITY.md`.
- **Below a kilobyte nothing is compressed.** `compression`'s own default,
  kept and made explicit: the encoding's framing and the CPU it costs are
  worth more than the bytes they save. `/health` (77 B) and the region
  counts (985 B on the dev catalogue) go out as they are — and the counts
  start being compressed on the database where they grow past it.
- **Already-compressed formats are untouched**, by the library's default
  filter: images, and the vector tiles, which Martin has always gzipped
  itself.

Brotli where the client takes it, which every browser does, gzip where it
does not; `compression` negotiates, at its own default brotli quality of 4.
On this catalogue brotli beats gzip by four to eight per cent — 241 kB
against 261 kB on the leaf-region list, 148 kB against 154 kB on the
locations read. Neither encoding's cost is visible in the probe's timings;
what that measured is in the baseline below.

**Why here and not in a reverse proxy.** A proxy in front of the backend
would be the conventional place, and #585 will put one there. But the dev
and test stacks talk to the backend directly, and they are where this lane
measures and where a developer opens the product: compression that exists
only in production would leave every number in this document describing a
transfer no visitor makes — which is the mistake this section exists to
record having made once already.

**What gates it.** The byte budgets catch a regression in the *result* — remove
the middleware and the local run's map root goes from 1 366 kB back over
its 1 440 000 B line. They cannot catch a regression in the *rules*: the
fixture's three experiences answer below the threshold, so the CI lane's
numbers do not move whether the middleware is there or not. The rules are
held by the backend's own tests (`compression.test.ts`), which assert the
filter and then assert it again through a live server — that a large read
arrives encoded, that an auth response does not however large it is, and
that an event reaches the client before its stream ends.

## The local run: the developer's own data

The CI lane measures a fixture and therefore the shell. Most of what a
visitor feels on the real catalogue lives in the data — the size of a
region's reads, the number of markers, the geometry behind a tile — and
that data lives on the developer's machine. `npm run perf:local`
(`scripts/perf-local.sh`) measures everything one machine can, in the order
things fail fastest:

1. the bundle-size budget (`npm run perf:size`);
2. Lighthouse against the **dev stack's frontend in its production shape**
   — `scripts/frontend-mode.sh preview` switches the container to
   `FRONTEND_MODE=preview` and waits for the built page — on the map
   view of the world view the database exposes (`/wv/2`) and on
   a region and a card in it (`/wv/2/r/2428`, Europe; `/wv/2/r/2428/e/21796`,
   the Museo del Prado's card), driven
   by the machine's own Chrome and judged against
   `frontend/perf/lighthouse-budgets.local.json`;
3. the latency probe (`npm run perf:api`).

The dev stack keeps the product's limit of 60 public reads a minute, and the
runner's own loads can spend it. A load the backend answered 429 is therefore
not one of a page's three: the runner waits a minute and loads the page again,
and after three refusals in a row it stops and names the limit
(`frontend/perf/pace.mjs` § `askUntilAnswered`). In CI the isolated stack's
limit is raised (`docs/tech/rate-limiting.md` § Technical details), so its loads
are not refused.

**Performance is measured on the production build, never on the dev
server.** The dev server serves unbundled modules with HMR and no
compression, and its numbers describe the tooling: 370 script requests,
19.7 MB and a 17.6 s LCP where the built page is one request, 783 kB and
1.4 s. The Lighthouse runner refuses it. The dev stack's frontend has both
shapes and three commands — `npm run dev:frontend:preview`,
`dev:frontend:dev`, `dev:frontend:mode` — and two tells without a command:
the dev server's tab is titled "Track Your Regions (dev server)" and its
document loads `/@vite/client`; the built page has the plain title and one
hashed `/assets/index-*.js`. The local run leaves the frontend in its
production shape, ready to be opened and looked at.

Two things make the local run's numbers its own, not the lane's: the
machine (the one that carries the dev stack, drawing in software) and the
database (whatever the dev stack holds). Its **byte budgets are the gate** — they are deterministic — and its
timings are set wide, at `warn`, to be read rather than to fail. The pages
and the probe name one world view and one region, and the card page one
experience the region lists; the budgets file carries the dev database's
(`worldView: 2`, `region: 2428`, `experience: 21796`, substituted into
`{worldView}`, `{region}` and `{experience}` in its URLs). They are the pages
the baseline was measured on, the mirror world view, Europe and the Prado's
card, under the ids the database built fresh from the schema gave them on
2026-12-15 (#2129); the baseline's tables name them by the ids they had on
the database the tables were measured on (world view 5, region 6737,
experience 6185). Another database names its own:
`npm run perf:local -- --world-view 7 --region 42 --experience 1234` — the
world view and the region reach both the probe and the runner, the
experience the runner alone. The world view has to be public for the pages to load
(`is_public` on `world_views`; the dev database's mirror world view is
public for this reason) — and because a world view the visitor cannot see
falls back to the default one without a word, after one request for it
that answers 404, the runner checks that the representative run made a
request containing `/api/world-views/<id>/` **that was answered 2xx** — a
CORS preflight's 204 does not count — (`expectRequestMatching`) and fails
rather than measuring another page under the same name. The map view
carries one expectation more, on its own `urls` entry: a request to a
Martin tile function (`/tile_`) answered 2xx (Martin's 204 for an empty
tile counts — it is still the map asking). The fragment is the family
rather than one function because the root map asks for
`tile_world_view_all_leaf_regions` on a custom world view and
`tile_root_divisions` on the default one, and `--world-view 1` is a
documented way to run the local lane. That one exists because a
map whose tile worker has died still paints its raster basemap, mounts a
canvas and reads as a loaded page to every timing in the file — which is
exactly what maplibre-gl 6's bundled worker did on its first production
build (#849: the worker's URL resolved against the entry chunk, to a file
the build never emits) while every test the repository had stayed green.
The unit suites run in happy-dom, which has neither WebGL nor workers; the
smoke lane loads the production build in CI too (#654), but what it asserts
is a painted canvas, which a dead tile worker still paints — so this lane is
where "the map asked for its regions" has to be said. Both lanes are the same runner and the same file shape
(`frontend/perf/assertions.mjs` § `pageExpectations`), so the CI budgets and
the local ones each name the tile function on their map URL. The frontend's port comes from `.env` like the world
view comes from the flag (`{port}` in the local budgets' URLs). The local budgets
launch Chrome with SwiftShader, its software renderer
(`--use-angle=swiftshader --enable-unsafe-swiftshader`): headless Chrome does
not find the machine's GPU on every system, and a measurement that depends on
whether it did compares two different things. Without WebGL the app explains
that the map can't be displayed and asks for no tile, so both lanes ask Chrome
for a WebGL context before the first page and stop by that name when there is
none (`frontend/perf/webgl.mjs`). The switch
touches only the frontend container (`--no-deps`) and waits for the
backend's `/health` before anything is measured.

The probe checks its own precondition the same way (#834). Before
measuring, it reads the world view's root regions
(`/api/world-views/<id>/regions/root`), as a visitor would. It fails naming
every root whose `focusBbox` is null, and the focus trigger clears that
column exactly when the region has neither a geometry nor a hull. A region
in that state is a derived ancestor that ADR-0035 blanked when a
descendant's geometry was written, and it stays blank until the world
view's next run rebuilds it. Until then, a root-regions tile that region
reaches draws less of the world than the baseline did, and a tile that only
that region reaches answers 204. A root drawn as a hull is the one blank
root the read cannot see: invalidation clears its geometry and keeps its
hull, and with the hull its frame. Its tiles still fail, reported as an
empty tile, just without a region's name. The probe still measures every row
and prints the table, so the other endpoints' numbers stay readable. Below
the table it lists each endpoint that failed with its reason — *an empty
tile (204)*, *no answer*, *answered N*, or, for a grounds row, *no ground in
the box* or why the read of its ground went wrong (§ The grounds read in the
probe).

A selected region and an open card are addresses (#644), and both lanes
load them as pages (#669): Europe and the Museo del Prado's card here, the
fixture's region and card in CI. What a navigation
cannot show is the cost of the click itself, since Lighthouse's
navigation mode measures page loads: that is `perf:use`'s (§ The map screen
while it is used). Making the
CI lane itself see production-like data — a scaled synthetic fixture on
pull requests, the golden dump nightly — is #647.

**A branch's latency is compared with main's started the same way.** `npm run perf:api -- --api URL`
measures any backend, a branch's own read-only one among them (`npm run dev:branch`). The stack's
backend runs in a container beside the database, while a branch's runs on the host and reaches the
database through a published port, and the heaviest reads take longer there whatever the code. On 2026-12-23
(#3410, the mini PC) a branch on the host read Europe's list 24 ms slower than the stack's main and
its locations 40 ms slower, twice in turn, though it had not touched the second read. With both on
the host, asked in turn, the two read alike:

| Read, Europe, p50 | main | branch |
|---|---|---|
| `GET /api/experiences/by-region/2428?includeChildren=true&limit=5000` | 400 ms | 402 ms |
| `GET /api/experiences/by-region/2428/locations?includeChildren=true` | 217 ms | 218 ms |

So serve both sides with `scripts/branch-preview.sh`, main's from a worktree of its own on other
ports, and measure the two in turn:

```bash
npm run dev:branch                                        # in the branch's checkout: backend on 3091
BRANCH_API_PORT=3092 BRANCH_PORT=5182 npm run dev:branch  # in a worktree of main: backend on 3092
npm run perf:api -- --api http://localhost:3091           # then the same with 3092, and both again
```

No catalogue run may be on the database meanwhile (`experience_sync_logs`, `status = 'running'`):
it loads one side more than the other.

## A slow phone and a slow laptop, played

`npm run perf:devices` (`frontend/perf/devices.mjs`) measures the local run's
four pages on three profiles, one after another in one browser:

| Profile | Processor | Connection | Where the numbers come from |
|---|---|---|---|
| `desktop` | the machine's own, not slowed | 10 Mbps, 40 ms | Lighthouse's desktop preset, as in both lanes |
| `phone` | `benchmarkIndex` 264 | slow 4G: 1.6 Mbps down, 750 kbps up, 150 ms | the index Chrome's DevTools calibrates its low-tier phone to, a Moto G Power of 2022 ([`CalibrationController.ts`](https://github.com/ChromeDevTools/devtools-frontend/blob/main/front_end/panels/mobile_throttling/CalibrationController.ts)); the screen and the connection of Lighthouse's mobile preset ([its throttling document](https://github.com/GoogleChrome/lighthouse/blob/main/docs/throttling.md)) |
| `laptop` | `benchmarkIndex` 1000 | 9 Mbps down, 3 up, 100 ms | the lower end of Lighthouse's *Low-End Desktop* class, 1000–1500 (the same document); the connection three users of four do no worse than ([The Performance Inequality Gap, 2026](https://infrequently.org/2025/11/performance-inequality-gap-2026/)) |

The dev stack's frontend has to be in its production shape already
(`npm run dev:frontend:preview`): the command switches nothing and refuses
the dev server.

```bash
npm run perf:devices                                             # every page on every profile, 3 runs each
npm run perf:devices -- --profiles phone --page /wv/2 --runs 5   # one page as the phone
npm run perf:devices -- --old http://localhost:5182 --new http://localhost:5181   # two versions
```

`--world-view`, `--region` and `--experience` name another database's pages,
as for `perf:local`. The tables are printed, and every run's report and
`runs.json` are in `frontend/lighthouse-report/devices/`.

**Every run stands for the same device, whichever machine it is made on.** A
fixed slowdown is relative to the machine: Lighthouse's own 4× makes a
different phone of each. So the slowdown is worked out from
the machine's speed. At its start the runner takes Lighthouse's benchmark
three times and divides the middle reading by the device's index: a
machine of 3 470 is slowed 13.14× to be the phone, one of 2 400 9.09×. Both
fall inside the range [Lighthouse's calculator](https://lighthouse-cpu-throttling-calculator.vercel.app/)
gives for its phone. A machine slower than the device can't play it, and the
runner says so instead of measuring. The slowdown is one for the whole command:
worked out again for each run, it went from 7.17× to 16.08× in one set of five,
which is five different phones. Before each round the speed is read again. When
it is more than 15 % off, other work holds the machine: the runner waits up to a
minute, and then names the round as not measured. `benchmarkIndex` and the slowdown stand
in the table beside each page's figures: the index is the one Lighthouse
measured in the runs themselves.

**The slowdown is applied in one of two ways**, `--method`:

- `devtools`, the default: the browser slows the page while it loads. Chrome
  holds up the page's main thread alone. Its workers, which parse the tiles, and
  the process that draws the map run at the machine's own speed.
- `simulate`, the lanes' way: the page loads at full speed, and Lighthouse works
  out how long it would have taken.

The `desktop` profile is always `simulate`, so its figures are the page lane's.

Both ways were run on the dev stack's catalogue in the night to 2026-12-29, five
runs a page, on b84ee6187 with the measuring machine otherwise idle:

| Page, device | LCP, `devtools` | LCP, `simulate` | TBT, `devtools` | TBT, `simulate` |
|---|---|---|---|---|
| World, phone | 5.9 s (5.8–6.0) | 5.1 s (5.1–5.1) | 4.3 s (4.1–4.8) | 34.9 s (33.2–35.1) |
| Europe, phone | 9.7 s (9.3–9.7) | 8.1 s (7.9–8.1) | 5.1 s (5.0–5.1) | 26.5 s (23.4–28.1) |
| World, laptop | 1.7 s (1.7–1.8) | 1.5 s (1.5–1.6) | 4.6 s (4.4–4.6) | 14.8 s (14.3–16.3) |
| Europe, laptop | 4.0 s (3.9–4.0) | 3.1 s (3.0–3.2) | 3.8 s (3.7–3.9) | 11.8 s (11.2–12.2) |

They agree on the main content within a third. On the blocking time they do not:
`simulate` multiplies the wait for a map drawn in software by the slowdown, and
two equal versions of Europe on the phone, five runs each, came out 1.7 s apart
with runs from 24.5 to 32.2 s. A change of less than about 8 s can't be seen
there, while the five runs of `devtools` lie within 0.1 s of each other. That is
why `devtools` is the default. Its own pair of equal versions is not measured yet.

**Two versions of a page** are two addresses that both serve a production
build. Serve both the same way, since a proxy in front of one side alone would
be measured as its slowness:

```bash
npm run dev:frontend:branch:built                    # in the branch's checkout: its build on 5181
BRANCH_PORT=5182 npm run dev:frontend:branch:built   # in a worktree of main: main's build on 5182
```

The two take turns, and the one that went first goes second in the next round.
The table gives each
version's median with its lowest and highest run, the difference, and one word:
*apart* when every run of one version is above every run of the other, *overlap*
when they mix. With three runs a side, two equal versions still come out *apart*
on one line in ten, and with five on one in 126, so a difference to act on is
measured with `--runs 5`.

**What decides and what warns.** The budgets of the two lanes decide, and
nothing about them depends on this command. All its figures warn. A median over
the value published as good for a visitor is marked `(!)`: 2.5 s to the main
content and 0.1 of jumps ([web.dev](https://web.dev/articles/defining-core-web-vitals-thresholds)),
200 ms without an answer while loading ([web.dev](https://web.dev/articles/tbt)).
The command fails only when something it was asked for was not measured.

**What it does not say:**

- **What the map costs on a device's graphics chip.** The browser draws in
  software, on the processor, as in both lanes, and a phone and a laptop have
  a chip that takes this work over. `simulate` multiplies the time the page
  waits for that drawing by the slowdown as well, so the blocking time of a
  page with a map is probably too high there. By how much can't be told
  without a browser that uses a chip. Two versions that draw the same map can
  be compared. A version that draws more on the map can't be judged here.
- **Memory, heat and a battery saver**, which slow a real phone further.

### Against a real phone

On 2026-12-29 a Galaxy S10 of 2019, on a cable, opened
the build of `d2e365902` that the played phone opened the same day (#3717). It came
with its battery saver on and its background busy, and measured a
`benchmarkIndex` of 190–251, a little under the played phone's 264. Slow 4G was
played by Chrome on both:

| Page | Main content, played | Main content, real | No answer while loading, played | No answer while loading, real |
|---|---|---|---|---|
| World | 7.7–8.0 s | 8.3, 8.7 s | 5.3–5.4 s | 3.1, 2.1 s |
| Europe | 9.1–9.3 s | 8.9, 9.2 s | 5.6–6.2 s | 3.9, 3.0 s |

The main content comes within a tenth of the real phone's time, so it is judged on
the played one. The time without an answer is 1.4 to 2.6 times too long there,
since the processor draws the map as well, so it is only compared between two
versions.

A real phone is several phones. Half an hour later, with the saver off and its
fastest cores let go, the same one measured 464–747, opened Europe by cable in
1.3–1.6 s in place of 3.9–5.2, and moved the map at 40–50 frames a second in place
of about 20. A measurement on a phone names its index and the state of its battery
saver. Airplane mode is no way to quiet it: the streets come from OpenFreeMap, and
without them the page is lighter than a traveller's.

On 2026-12-30 the same phone opened Europe by cable on the last build before the map's redesign
(e7fa98b2a) and on bdfa02fc0's, six loads each in turn, medians:

| | before the redesign | after |
|---|---|---|
| main content | 1 108 ms | 1 117 ms |
| busy while it opens | 156 ms | 264 ms |
| ready to answer | 1 863 ms | 2 329 ms |

The later answer is mostly the names of seas, countries, rivers and towns, which the old map did
not have. The maintainer accepted these figures on 2026-12-31 (#3692), since an application of its
own is planned for phones.

## The map screen while it is used

`npm run perf:use` (`frontend/perf/use.mjs`) plays a traveller at the map screen and measures how it
answers. A page that opens fast can still light a row late or move in jerks, and no other tier sees that.

| Page | What is played | With what on the map |
|---|---|---|
| `world`, `/wv/2` | the pointer over the regions' list, over the map and over the dots; the map dragged and zoomed; a kind chosen | the shading that shows where places are many, nothing, the dots |
| `region`, `/wv/2/r/2428`, Europe with 5,000 places listed | the same, the *Places* tab opened, the pointer over the places, their list scrolled, a place opened and closed | nothing, the shading, the dots, an open place |
| `city`, `/wv/2/r/2459`, Vienna | the same | nothing, the dots, the streets and buildings close by, an open place |

The steps are `frontend/perf/useScenarios.mjs`. The dev stack's frontend has to be in its production shape
already, or `--new` names a branch's build:

```bash
npm run perf:use                                                 # every page, 5 runs each
npm run perf:use -- --pages city --profile laptop                # one page, on a processor slowed to an inexpensive laptop's
npm run perf:use -- --old http://localhost:5182 --new http://localhost:5181   # two versions, in alternating runs
```

`--world-view`, `--region` and `--city` name another database's pages, and `--dots 12,48` the longitude
and latitude where the dots of the world and of the region are pointed at: another region needs a point inside it. The two versions are served as
§ A slow phone and a slow laptop, played says, and the words *apart* and *overlap* mean what they mean
there. The machine's `benchmarkIndex` is printed first and held as it is there too: a round on a machine that has become slower or faster by more than 15 % is named as not measured. Every run is kept in
`frontend/lighthouse-report/use/runs.json`.

**What each figure is.** All input is real: the browser gets it as it gets a mouse's.

| Figure | Of | Counted |
|---|---|---|
| next paint (INP) | a click | the browser's own Event Timing: the longest of the click's events, from the input to the next paint. It counts in steps of 8 ms and reports nothing under 16, which is written as 16 |
| its own code | a click | the part of that until the page's handlers were done |
| what was asked for is there | a click | to the frame that shows the list, the place's page or the chosen kind |
| row lit, lit on the map, card there | the pointer | from the pointer's event to the frame that shows the lit row, the ring or the lit region on the map, the card. The middle of twelve moves a run; an answer that never came counts as the slowest, and the runner says how many there were. INP leaves hovering out ([web.dev](https://web.dev/articles/inp)). The card fades in for a quarter of a second after that frame, on purpose |
| script a frame | a movement | the processor time the page's main thread gives to script, style and layout, over the frames that came. Waiting is not in it |
| 95 of 100 frames within, late frames | a movement | the time between frames. One is late past 25 ms, when a 60 Hz screen has missed at least one |
| frames over 50 ms, and those with over 50 ms of script | a movement | Chrome's [Long Animation Frames](https://developer.chrome.com/docs/web-platform/long-animation-frames) |

Under each table stand the scripts of the long frames, by the time they took a run. They are named by
source file where the build is served with its source maps, and by built file elsewhere:

```bash
cd frontend && VITE_API_URL=http://localhost:5181 VITE_MARTIN_URL=http://localhost:5181/tiles npx vite build --config vite.branch.config.ts --sourcemap
npx vite preview --config vite.branch.config.ts
```

**The map's own frames need a graphics chip.** The browser this command starts has none: the processor
draws the map, many times slower than a traveller's chip. So of a movement during which the map was drawn
it prints the script's part alone, marked *script part only*, and leaves the frames out. The next paint after a
click waits for that drawing too, and is too high wherever the map changes with it. *Its own code* is not. In the list of
long frames a script of MapLibre's may be waiting for the drawing rather than working.

Somebody at a computer with a chip starts a browser there, and the command uses it. It opens a private
window of its own and closes only that:

```bash
google-chrome --remote-debugging-port=9222 --user-data-dir="$(mktemp -d)"
npm run perf:use -- --connect 9222
```

The window has to stay in sight, or the browser stops drawing. The first lines say what draws the map, by
its own name, and with a chip every figure is printed. No agent and no lane starts such a browser.

**What stands in for others' servers.** The photographs and the streets are drawn by the runner itself
(`frontend/perf/outside.mjs`), so a run asks neither Wikimedia nor OpenFreeMap (#2351), and every run
gets the same. The photographs have the size asked for. The city is a plan of square blocks with 2,048 buildings a tile
(`frontend/perf/streetTiles.mjs`), a round number and not a measured one: two versions can be compared on it, and what
a real city's streets cost is not measured. The rest comes from the dev stack: its catalogue, its regions, the relief. A page is opened
only once the reads of the last minute leave it room under the backend's limit, so five runs of one page
take about ten minutes.

**Why not Lighthouse's timespans.** Lighthouse can judge a stretch of time between two moments instead of a
page load ([user flows](https://web.dev/articles/lighthouse-user-flows)), and gives INP, blocking time and
layout shift for it. It has nothing for a hover or for the time between frames, which are most of what is
asked here, and it is driven through Puppeteer, a second browser library beside the Playwright of the smoke
lane. So Playwright sends the input, and the browser's own observers are read directly.

**What the first runs said** (2026-12-28, the machine the dev stack is on, `benchmarkIndex` 3 100–4 330, no graphics
chip; one build of the branch, on the dev catalogue). Europe is ten runs, five of them as the "old" and five as the "new"
version of the same build. The two came out as *overlap* on all 31 lines. The world is five runs.

| Page | Map shows | Action | Figure | Median | Lowest–highest | Limit at the published value |
|---|---|---|---|---|---|---|
| Europe | nothing | go to the Places tab | next paint | 252 ms | 208–296 ms | warns: over 200 ms |
| | | | its own code | 137 ms | 113–160 ms | warns: swings too far |
| | shading | choose a kind | next paint | 236 ms | 176–288 ms | warns: over 200 ms |
| | | | its own code | 60 ms | 57–75 ms | can block, 200 ms |
| | | scroll the places | script a frame | 13.2 ms | 11.4–14.5 ms | warns: over 10 ms |
| | dots | open a place | next paint | 208 ms | 184–256 ms | warns: over 200 ms |
| | | | its own code | 155 ms | 141–198 ms | warns: swings too far |
| | an open place | close the place | next paint | 56 ms | 32–56 ms | can block, 200 ms |
| | all | row lit, the region lit on the map, card there | | 14–15 ms | 13–16 ms | can block, 100 ms |
| | shading, dots | the ring on the map | | 30 ms | 29–31 ms | can block, 100 ms |
| | all | sweep, drag, zoom | script a frame | 0.9–6.1 ms | 0.8–6.8 ms | can block, 10 ms |
| World | shading | choose a kind | next paint | 56 ms | 56–64 ms | can block, 200 ms |
| | all | row lit, lit on the map, card there | | 14–30 ms | 13–30 ms | can block, 100 ms |
| | shading | zoom in and out | script a frame | 7.1 ms | 6.7–8.2 ms | can block, 10 ms |
| | the rest | sweep, drag, zoom | script a frame | 1.0–5.3 ms | 1.0–5.5 ms | can block, 10 ms |
| Vienna | nothing | go to the Places tab | next paint | 128 ms | 104–168 ms | warns: swings too far |
| | dots, streets, an open place | choose a kind, open a place, close it | next paint | 56–72 ms | 32–72 ms | can block, 200 ms |
| | all | row lit, lit on the map, card there | | 13–30 ms | 13–30 ms | can block, 100 ms |
| | all | sweep, scroll, drag, zoom | script a frame | 0.7–4.6 ms | 0.7–4.7 ms | can block, 10 ms |

**On an inexpensive laptop's processor** (`--profile laptop`, 2026-12-29, slowed 4.2 times, three runs) Europe's
Places tab answers in 332 ms, a kind in 100 ms, and a place opens in 148 ms, of which 89 ms is the page's own code. A scroll
through the places costs 13 ms of script a frame, most of it the tiles that come. No browser with a chip has been measured.

**A slower version is told apart.** The same build was played against itself with 25 ms of work added to every pointer move
over a row (2026-12-29, Vienna, three runs a side). Every hover and sweep of the two
lists came out as *apart*, 24 to 34 ms later or 10 to 12 ms a frame heavier. So did the own code of opening a place, which begins with
the pointer moving onto its row. All the rest came out as *overlap*.

**Which figures could stop a slower change, and which warn.** The value a limit would stand at is published for a
visitor's sake and is never fitted to a result here:
200 ms from a click to the next paint, and 500 ms for poor ([web.dev](https://web.dev/articles/inp)); 100 ms from an
input to an answer that is seen, and 10 ms of work a frame, which leaves the browser 6 of a 60 Hz screen's 16
([web.dev](https://web.dev/articles/rail)); 50 ms for a long frame. A figure *can block* when the highest run, with the
whole distance from the lowest to the highest added on top, still lies under that value. An unchanged version then does
not meet the limit by chance. Every other figure *warns*: it swings too far, it is over already, or nothing is
published for it, as for the time until what was asked for is there. A figure that is over is a defect to repair
(#3692), and the limit stays. Nothing blocks yet: the words are a proposal, and the command never fails for a figure.

A limit at those values stops only a coarse slowdown: a row lit in 14 ms could take six times as long under it. A small
one shows in the comparison of two versions. The hovers and the script of a movement lie so close together there that
a few milliseconds more would come out as *apart*.

## Baseline

Recorded when the budgets were first set. Re-measure and replace the tables
when a budget is deliberately moved; do not append — a living document
carries the current truth, and git carries the history.

### Bundle — 2026-12-30

`vite build` (vite 8.4.4), each file by its size and by `gzip -9`:

| File | Raw | gzip | Loaded |
|------|-----|------|--------|
| `dist/assets/index-*.js` (the entry chunk: the shell's own code) | 361.3 kB | **116.3 kB** | at startup |
| `dist/assets/startup-*.js` (what the shell shares with the lazy screens) | 470.7 kB | **141.7 kB** | at startup |
| `dist/assets/maplibre-gl-*.js` (the map library) | 1 035.9 kB | **269.0 kB** | with the map |
| `dist/assets/maplibre-gl-worker-*.js` | 506.0 kB | **143.4 kB** | by the map, as a worker |
| `dist/assets/RegionMapVT-*.js` (the map screen's map) | 90.0 kB | **30.8 kB** | with the map |
| `dist/assets/map-shared-*.js` (what the map shares with other lazy screens) | 48.4 kB | **18.3 kB** | with the map |
| `dist/assets/place-page-*.js` (the page of an open place) | 44.6 kB | **15.7 kB** | once a region is open |
| `dist/assets/parts-*.js` (the list of a place's parts and the card of one) | 17.0 kB | **5.9 kB** | with a place that has parts |
| `dist/assets/place-shared-*.js` (what that page shares with other lazy screens) | 20.1 kB | **9.0 kB** | once a region is open |
| `dist/assets/WorldViewActions-*.js` (the menu of world views and its dialogs) | 8.3 kB | **3.2 kB** | for an admin |
| `dist/assets/AdminDashboard-*.js` | 533.3 kB | **150.6 kB** | on `/admin` |
| `dist/assets/WorldViewEditor-*.js` | 538.3 kB | **133.4 kB** | when an admin opens the editor |
| `dist/assets/ReviewPage-*.js` | 169.8 kB | **51.5 kB** | on `/review` |
| `dist/assets/visitTrips-*.js` (the trips editor) | 20.1 kB | **7.2 kB** | with a place's trips |
| `dist/assets/index-*.css` | 80.1 kB | **11.1 kB** | at startup |

Rolldown names a chunk after the module that leads it, so only a chunk with a stable name can have a
`size-limit` row (§ Budgets and the ratchet rule). What a page loads at startup, whatever its chunks are
called, is Lighthouse's `resource-summary:script:size`, below.

### The shell's shared code in one chunk — 2026-11-03

Rolldown groups a module by the set of entries that reach it, and every lazy
screen is an entry. A screen that uses part of a shared chunk therefore cuts
it in two, and the shell, which needs both halves at startup, pays one more
request and the compression lost across the cut. The crowded-city window
(#2282) did exactly that: two lazy chunks of its own cut the code the shell
shares with the curator's screens from fifteen startup files into
twenty-one, 4.9 kB heavier, with not one module added to or taken from what
the shell loads. Lighthouse read it as 610 555 B of script on each of its four
visitor pages and 58–59 requests where the budgets allow 610 000 and 54.

Since then `frontend/vite.config.ts` gives that code one chunk of its own
(`codeSplitting.groups`, `startup`): every module the shell imports
statically (Rolldown's `$initial`) that a lazy screen imports too. A visitor
loads each of them at startup either way, so the group changes how many files
carry them, and a new lazy screen no longer re-partitions the shell. The map library keeps its own file in a group ahead
of it, and stylesheets stay out of both, so the page still loads one
stylesheet. `gzip -9` over the entry chunk and every chunk `index.html`
preloads, map library included:

| Build | Startup files | Startup script, gzip | Entry chunk (`size-limit`) |
|-------|---------------|----------------------|----------------------------|
| `main`, Rolldown's own chunks | 15 | 596 250 B | 193.2 kB |
| `main` with the group | 4 | 589 134 B | 172.8 kB |
| #2282 with Rolldown's own chunks | 21 | 601 152 B | 196.4 kB |
| #2282 with the group | 4 | 589 500 B | 175.1 kB |

The four files are the entry chunk, `startup-*.js` (142.5 kB), the map library
and Rolldown's 0.5 kB runtime. The group brings one module the shell did not
load before: a captured module takes its imports along, which keeps the
chunks acyclic, and `@turf/meta` imports `@turf/helpers` (1.9 kB gzip), whose
functions the shell never calls. On `main` the lazy screens' chunks are
unchanged within 0.2 kB, but for the chunk the admin panel and the editor
share, 0.7 kB lighter for importing from one file instead of several. The
entry chunk's `size-limit` row now measures the shell's own code alone, so its
line ratcheted from 210 to 182 kB, and `startup-*.js` has a row of its own,
148 kB over 142.5 kB measured (§ Budgets and the ratchet rule); what the shell
loads in all is still Lighthouse's `resource-summary:script:size`.

The map screen's map is a lazy screen too since #3658 (`RegionMapVT`), and
the curator's maps use part of its code. Left to Rolldown, each module they share
is a small file of its own, a request on every page with a map. Two
more groups hold them together: `map-shared`, what the map shares with another
lazy screen (`sharedWithTheMap`), and `icons`, the icons only lazy screens
share. The map screen loads two files more than it did with the map in the
shell. The circles of the towns (`TownCircles`) and the photographs by the streets
(`PlacePhotos`) are lazy chunks only the map asks for, so what they share with it
stays in the map's own file (`LATER_ON_THE_MAP`): counted as another screen, the
circles moved 3.2 kB of it into `map-shared`.

The page of an open place is code of its own as well, fetched once a region is
open (`placePageAhead.ts`). What it shares with the works' window and
the curator's screens is one chunk, `place-shared` (`sharedWithAPlace`): left
automatic it is a small file per shared module, each a request on every region's page. What the
shell needs too stays with the shell, so the group leaves out a module the entry
imports and does not bring its modules' imports along.

Most places have no parts, so the list of them and the card of one are fetched
only where a place has some (`parts.ts`, through `codeAhead`): beside the reads its page waits for
anyway, and no longer than those (`READY_CAP_MS`). A list that could not be fetched leaves the rest of the page. The rows of a museum's departed works are fetched as their fold is
pointed at or pressed (`LeftWork.tsx`). What the two share with the page stays in the page's own file,
`place-page` (`LATER_IN_A_PLACE`, `ownOfAPlace`): left automatic it is two more files on every region's page.
With it a region's page loads 605.3 kB of script where it loaded 614.7 (`gzip` over each file of one machine's builds).
The reads and small functions that the shell, the map and an open place all use stay with the shell
(`READ_OR_HELPER`): counted as the map's they take `map-shared` past its line. The lines stand where they were,
and `map-shared` is 45 B under its own, so the next thing the map shares has to take something out first.

The group does not hold every shared module still: the bytes a visitor loads stay
the same, but a lazy screen's new import can carry the router from `startup-*.js`
into the entry chunk, whose own line it then breaks. So a lazy screen that needs a shell
component or the router's link takes it as a prop, as the Account page, the admin panel and
the privacy pages do. Measured on 2026-12-22 on one machine, `gzip` over each chunk of a
production build, with the footer line of `SiteFooter` as the case:

| Build | Entry chunk | `startup-*.js` |
|-------|-------------|----------------|
| without the footer and the privacy pages | 195 714 B | 136 723 B |
| the admin panel imports `SiteFooter`, which the shell draws too, and the privacy pages import `react-router` | 209 348 B | 122 966 B |
| the shell hands the admin panel its footer; the privacy pages import `react-router` | 199 471 B | 133 576 B |
| the shell hands over both | 197 123 B | 135 843 B |

### Lighthouse — 2026-09-09, re-measured 2026-09-25

Against the test stack's fixture (world view 9001, one region, three
experiences), so these describe the **shell** — the bundle, the map's first
paint, the layout — not a region's worth of markers and cards. The
region-heavy paths are measured by the backend probe below, on the real
catalogue.

Representative run of three, desktop preset, transfer sizes as served
(gzip).

Local machine (Intel i7-6600U, 2 cores / 4 threads, 2016 laptop; Docker on
Fedora):

| Page | Score | FCP | LCP | TBT | CLS | TTI | script | total (requests) |
|------|-------|-----|-----|-----|-----|-----|--------|-------|
| `/wv/9001` (map view) | 74 | 0.87 s | 1.13 s | 553 ms | 0.006 | 2.38 s | 562.1 kB | 692.5 kB (47) |
| `/discover/wv/9001` | 80 | 0.95 s | 1.16 s | 362 ms | 0.000 | 2.24 s | 562.1 kB | 765.7 kB (48) |

Re-measured on 2026-09-25 after the split (#643), on a machine other
sessions were loading, so the timings describe that afternoon rather than
the bundle. The bytes are the change: 562.1 kB of script where the single
chunk was 879.3 kB, and 692.5 / 765.7 kB in total where it was 1 007.9 /
1 082.5 kB. The request count grew by nine: the chunks the page now loads,
and the curation dialogs no longer among them.

What the report says behind those numbers, on the day the lane was
switched on:

- **The unused JavaScript is the map library's now, not the admin's.**
  "Reduce unused JavaScript" found 70–72 % of the single chunk unused on
  either page (549–563 kB of 782 kB), the admin, editor, curation and review
  code the visitor never ran; split out (#643), it finds 305 kB of 562 kB on
  the map view and 327 kB on Discover, most of it inside maplibre-gl.
- The two fonts the first paint drew then (Syne, Figtree; 54.8 kB of WOFF2; Figtree alone since #2700) came
  from Google Fonts, the only origin outside the repository's control that the
  shell touched; since #653 they are served from the page's own origin
  (`frontend/public/fonts/`, `docs/tech/shared-frontend-patterns.md` § Fonts)
  and preloaded. Lighthouse's `third-party` resource row still counts the
  stack's own backend and tile server, which are different origins — which is
  why no budget is set on that row: it would be gating the stack's shape, not
  a dependency.
- A CORS **preflight** goes before every backend request that is not a
  simple one: the frontend and the backend are different origins in every
  stack this repository runs, and a request with a body names
  `Content-Type: application/json` and a signed-in one carries
  `Authorization`, neither of them CORS-safelisted. An anonymous read sends
  neither (#1542), so on the fixture's cold load the one preflight left is
  the session refresh's `POST`. The backend
  answers a preflight with `Access-Control-Max-Age: 7200`
  (`PREFLIGHT_MAX_AGE_SECONDS` in `backend/src/middleware/cors.ts`; Chrome
  caps the cache at 7 200 s, Firefox at 86 400 s), so a session pays it once
  per URL rather than once per request — but the browser caches it per URL,
  and a cold load like the lane's asks each URL for the first time: on the
  lane's run of 2026-10-15 the fixture's map view and Discover each made 5
  preflights, the same with the cache as without it (#652), and 1 each once
  anonymous reads stopped naming a content type (#1542). A same-origin
  deployment (#585, the API behind a reverse proxy on the page's own origin)
  removes preflights altogether; the dev and test stacks keep paying the
  cached one.
- 11–15 long tasks, the longest 180 ms, all inside the entry chunk's
  evaluation — TBT is the bundle being parsed, not the map being drawn.

CI runner (GitHub-hosted `ubuntu-latest`, 4 vCPU; the lane's first run on
the pull request that added it, and the numbers the timing budgets are
calibrated against):

| Page | Score | FCP | LCP | TBT | CLS | TTI | script | total (requests) |
|------|-------|-----|-----|-----|-----|-----|--------|-------|
| `/wv/9001` (map view) | 95 | 0.96 s | 1.37 s | 16 ms | 0.006 | 1.52 s | 782.7 kB | 912.3 kB (39) |
| `/discover/wv/9001` | 93 | 1.17 s | 1.36 s | 0 ms | 0.000 | 1.36 s | 782.7 kB | 985.9 kB (42) |

The runner's byte columns predate maplibre-gl 6 (#849): with 6.8.0 the
script column read 879.3 kB and the totals 1 007.9 kB / 1 082.5 kB on any
machine, bytes being the build's rather than the runner's, and since the
split (#643) they read 562.1 kB and 692.5 / 765.7 kB. Its timings are
recorded from the pull request that changed them, not from a laptop: on the
one that split the bundle the medians were score 97 / 97, LCP 1.16 / 1.10 s,
TBT 79 / 0 ms and TTI 1.47 / 1.10 s (map view / Discover), with the map
view's TBT at 58–288 ms across its three runs.

Across the three runs per page the runner's spread was LCP 1.33–1.49 s,
TBT 0–128 ms, TTI 1.33–1.64 s, and the request count did not move. The
runner is faster than the laptop above on everything the CPU decides
(TBT, TTI) and identical on what the simulated network decides (LCP), which
is why the timing budgets are set from here and a loaded laptop can trip
them: a local run while Semgrep and Trivy were scanning in parallel
measured 665 ms of TBT on the map view. Run the lane on a quiet machine, or
read a local timing miss as information rather than a verdict.

### The region and card pages — 2026-10-17

Since #644 a selected region and an open card have addresses, and since #669
the lane loads both on the fixture: `/wv/9001/r/9001` (Testland, its three
experiences listed) and `/wv/9001/r/9001/e/9001` (Testland Old Town's card
open on it). Each page's representative run must have made the region's
experience read answered 2xx (`/api/experiences/by-region/9001?`), and the
card page the card's own read too (`/api/experiences/9001`), so a page that
fell back to the world view's root fails instead of being measured under the
wrong name.

Every run of three, on the CI runner (the pull request that added the pages)
and on the laptop above (load average about 4, so its timings describe that
afternoon):

| Page | where | total (requests) | of which the OpenStreetMap basemap | the rest |
|------|-------|------------------|------------------------------------|----------|
| `/wv/9001/r/9001` | CI | 2 008.9 / 1 365.9 / 1 995.3 kB (115 / 108 / 114) | 1 329.5 / 685.8 / 1 316.4 kB (46 / 34 / 46) | 679.4 / 680.1 / 679.0 kB |
| | laptop | 1 452.0 / 1 664.8 / 1 603.4 kB (73 / 83 / 92) | 778.1 / 991.7 / 928.0 kB (26 / 36 / 36) | 673.9 / 673.1 / 675.4 kB |
| `/wv/9001/r/9001/e/9001` | CI | 1 732.7 / 1 684.3 / 1 689.3 kB (84 / 91 / 92) | 1 054.8 / 1 004.2 / 1 008.0 kB (42 / 36 / 36) | 677.9 / 680.1 / 681.3 kB |
| | laptop | 1 509.1 / 1 768.9 / 1 731.8 kB (76 / 88 / 86) | 829.9 / 1 088.5 / 1 051.8 kB (28 / 34 / 34) | 679.2 / 680.4 / 680.0 kB |

Script is 585.9 kB on both, the shells' figure, and everything that is the
repository's own — the bundle, the fonts, the backend's reads, Martin's
tiles — holds to within 8 kB across machines and runs. **The spread is the
basemap's alone**: how many raster tiles a map flown into a region fetches
before Lighthouse calls the page loaded moved between 26 and 52, about 30 kB
each. One page's total ranged from 1.37 MB to 2.01 MB on one machine in one
job, the difference about half its weight, far wider than the 5 % a byte line
is otherwise given. A total line set above the heaviest of the first job's
runs (2 008 881 B, plus 10 %) failed the next unrelated pull request at
2 317 656 B: a byte line over that spread gates the tile count, not anything the
repository decides. So these pages are **gated on what they fetch from every
host but the basemap's**, `requests-except:openfreemap.org:size` and `:count`
(`frontend/perf/assertions.mjs`, this lane's own form beside Lighthouse CI's).
What follows is how these pages measured while the lanes still fetched the
tiles; since #2351 no run does, and § Budgets and the ratchet rule says what
the totals' lines read now.
Across all eighteen CI runs of the region and card pages, on #1641, #1644 and
#1646, that measured 677.9–682.9 kB on 44–82 requests. The total, basemap
included, is still read on every run at `warn`, because a visitor pays for
those tiles whoever serves them.
The flight was the spread's cause. Since #1842 the map frames a region opened
from the whole world at once rather than flying in, and the basemap held at
18 tiles and 333.8–333.9 kB on each of three CI runs of #1900. The totals with
it held at 1 006.5–1 006.7 kB on 60 requests on the region page and
1 011.7–1 011.8 kB on 63 on the card. The `warn` lines were lowered to those
figures plus the usual headroom. They stay at `warn` while the tiles' bytes
are a public server's rendering.

On the CI runner the pull request that added the pages measured LCP 1.21–1.30 s,
TBT 125–197 ms and TTI 1.61–1.78 s on the region page, and LCP 0.93–1.25 s,
TBT 159–228 ms and TTI 1.51–1.70 s on the card, all under the shells' lines.
Gating them at `error` on that one job's runs was premature. The next pull
request to run the lane, #1644, which changed nothing the browser loads,
measured the card's TBT at 304 ms and failed on it. So both pages' timings are
`warn` at the shells' values. They move to `error` once enough CI runs show
where they sit, per the rule below: a page flown into a region does more on its
first screen than a shell, and one job's three runs did not show its spread.

The card's **layout shift** is gated at `error`, at the shells' 0.02. It was
0.17–0.29 on the runner across #1641 and #1644. A page opened on a card laid
itself out with the explore panel closed while its region loaded, then opened
it: the navigation slid from 320 to 48 px and the map from the whole width to
65 %, moving the region's header and the map under the reader. The region's
line arriving pushed the map down too. Since #1639, a card in the address lays
the page out open from the first paint (`MainDisplay`'s
`openedOnPlacesRef`, `MapPanel`'s `RegionOnItsWay`), and the line is held while the
addressed region loads. Three runs on the mini PC on 2026-10-19 measured
0.00005 on each.

The map view's own shift, about 0.006 on the mini PC, was the navigation's
*World View* select arriving once the world views loaded. It pushed the search
and the region list 56 px down at about 400 ms: the select's 40 px and its
16 px margin, measured with a `layout-shift` observer in headless Chromium on
2026-11-08. `HierarchySwitcher` now holds the select's place with a placeholder
of its height while the world views load (#2376), and renders nothing only for
a catalogue that holds no world view. Each map's credit is named
in its corner from the map's creation (#2364), so the credit's arrival moves
nothing either.

Discover's shift, 0.010, had the same shape. Its own *World View* select appeared once the
world views loaded, and the breadcrumbs, the kinds' counts and the region tree moved 54 px down
at about 0.8–1 s. That is one entry of 0.0104 per load, measured with the same observer on
2026-11-08. The select was then drawn empty and disabled while the world views loaded, holding its
height (#2378), until Discover itself was retired.

### Local run — 2026-09-09

`npm run perf:local` on the same laptop, against the dev stack's production
build and its database (1 604 experiences / 6 693 locations; world view 5
"Administrative", 3 831 regions, 3 594 of them leaves). Representative run of
three, desktop preset, the machine's own Chrome:

| Page | Score | FCP | LCP | TBT | CLS | TTI | script | total (requests) |
|------|-------|-----|-----|-----|-----|-----|--------|-------|
| `/wv/5` (map view — the world painted leaf region by leaf region) | 59 | 1.23 s | 1.52 s | 1 683 ms | 0.006 | 3.74 s | 879.4 kB | 1 194.3 kB (39) |
| `/discover/wv/5` | 62 | 1.27 s | 1.55 s | 782 ms | 0.011 | 2.93 s | 879.4 kB | 1 118.7 kB (44) |

Re-measured on 2026-09-09 with maplibre-gl 6.8.0 (#849), on the same laptop
straight after the fixture lane: the bytes moved by the library's +96.6 kB of
script on both pages and by little else (the map root's total by 72 kB,
Discover's by 99 kB); the timings are this machine's on that afternoon and
are read, not gated, here.

Two changes moved the map root's total this week, and the ratchet has taken
both savings as the floor:

- **2 231.3 kB → 1 366.1 kB** when the backend started compressing (#650) —
  865 kB off one page load, the largest single saving this lane has
  measured. Discover barely moved (1 022.5 → 1 020.0 kB): its reads are the
  small ones, below the threshold.
- **1 366.1 kB → 1 122.3 kB** when the map stopped reading the metadata of
  every leaf region in the world view (#649) — 244 kB and two requests (the
  read and its CORS preflight), and with them the parse of 3 594 rows, which
  compression could not touch. What that parse was worth in milliseconds
  this laptop will not say precisely: the six runs of the changed code
  measured TBT at 679–1 361 ms, the quiet ones near the bottom of that and
  the ones taken while a container rebuilt near the top, where the code
  before it measured 993 ms quiet and 1 531 ms busy. Discover, which never
  made the read, sits at 115–202 ms throughout. The saving is the bytes;
  the milliseconds are the direction, on this machine.

Across six runs the map root's total sat between 1 122.3 and 1 123.7 kB
(1 194.3 kB since the maplibre-gl 6 bump moved the entry chunk, 916.9 kB
since the admin screens left it (#643), and as steady), which is what makes this a byte budget rather than a timing one —
and why every timing in the local file is a `warn`, with the `error` lines
calibrated on the CI runner instead.

What the map root downloads now, largest first: 562.4 kB of script — the
entry chunk and the map library, since the admin screens became chunks of
their own (#643) — then its own map tiles — 85.1 kB for the z1 tile over
Eurasia and two more near 36 kB. The favicon was 86.1 kB until #648 cut it to
the two sizes a tab draws; on 2026-10-16 the page fetched the 32 px PNG, 2.5 kB. No API read is among
them. The worker chunk (135.2 kB, 144.4 kB with maplibre-gl 6.23.0) maplibre-gl 6 loads is downloaded too, and
does not appear here: Lighthouse's resource summary does not see a worker's
own fetch.

The first run on real data found three things the fixture could not show,
each filed with its numbers. Two are settled: every backend response went
out uncompressed (#650), and the map root read every leaf region in the
world view (#649). The third, an 86 kB `favicon.ico` fetched on every page,
was settled by #648.

### Local run: a region and a card — 2026-10-17

The same laptop, the dev database's world view 5 on `main` at c5aeaac7e,
every run of three:

| Page | total (requests) | its largest reads |
|------|------------------|-------------------|
| `/wv/5/r/6737` (Europe) | 1 047.9 / 1 085.6 / 1 085.8 kB (45 / 46 / 46) | the region's list of places, 274.6 kB; the basemap 52 kB over 12 tiles |
| `/wv/5/r/6737/e/6185` (the Museo del Prado's card on Europe) | 1 466.9 / 1 504.7 / 1 506.7 kB (82 / 83 / 83) | the same list, 274.6 kB, and the region's locations, 248.8 kB, which the region page does not read |

On the real catalogue the weight is the data's rather than the basemap's: a
map framed on a continent fetches few raster tiles, and the region's own
reads are the largest things on the wire after the map library. The pages
hold steady within 38 kB, so their byte lines carry the usual 5 %. The
card's layout shift is 0.233–0.240 here, as on the fixture (#1639).

### Local run with software rendering — 2026-12-24

`npm run perf:local`'s pages on `main` at 18998d0cc: the mini-PC that carries
the dev stack, Chrome 159 with SwiftShader, load under 2 before the start, the
representative run of three. These are the timings a local run is read against.
The earlier local tables were measured on a laptop with its GPU, so their
timings are not comparable; their bytes are.

| Page | LCP | TBT | script | total (requests) |
|------|-----|-----|--------|-------|
| `/wv/2` | 1 145 ms | 919 ms | 608 kB | 903 kB (47) |
| `/discover/wv/2` | 964 ms | 15 ms | 608 kB | 687 kB (52) |
| `/wv/2/r/2428` (Europe) | 1 140 ms | 601 ms | 608 kB | 1 144 kB (48) |
| `/wv/2/r/2428/e/21796` (the Museo del Prado's card) | 2 190 ms | 722 ms | 608 kB | 1 697 kB (88) |

Across the three runs TBT was 848–957 ms on the first page and 665–817 ms on
the last. Every budget was met, the `warn` lines included.

### The drawn ground — 2026-12-24

The traveller's map draws relief of our own (ADR-0315), which Martin serves from
the files the recipe in `martin/ground/` draws, where it drew OpenStreetMap's raster tiles. What a
page asks of it as it opens, in a window of 1350 × 940, measured on 2026-12-28 with the relief drawn to
zoom 7 (ADR-0346):

| Page | tiles | bytes |
|------|-------|-------|
| the world | 11 | 150 kB |
| Europe | 10 | 138 kB |
| Austria | 9 | 188 kB |
| Trentino-Alto Adige | 4 | 138 kB |
| Wien | 1 | 28 kB |

The names of the water and the land bring the italic face as soon as the map opens, 13.6 kB in two
files: plain Latin, 11.5, and `names`, 2.1, which holds the few letters past it that these names have, such as the
ā of *Tihāmah* (`frontend/scripts/cut-fonts.py`). Their vector tiles (`/ground-names`), with the
coasts and the rivers, are 32 to 42 kB on a page of the world, Europe or Austria. The streets come from
OpenFreeMap once the map is near a city, and no lane fetches them
(`UNSERVED_BASEMAP_HOSTS`). The relief is ours to serve, so it
is counted by a page's `requests-except:openfreemap.org` lines (ADR-0118).

From zoom 8 the streets and rivers are named too, in letters the page cannot know
beforehand, so the Latin Extended and Vietnamese files of both atlas faces come
as well, 70 kB.

Without a graphics chip, as Lighthouse runs here, the map blocks the page about
twice as long as the flat one did. MapLibre builds a dozen shader programs for a
globe with letters where the flat map had nine, and each takes 100 to 200 ms in
software. Medians of three runs of `perf:local` on 2026-12-27, before (e9280e67b)
and after:

| Page | blocked, ms | first screen's main element, ms | requests | kB |
|------|-------------|---------------------------------|----------|----|
| the world | 1 176 → 2 511 | 968 → 968 | 57 → 77 | 966 → 1 357 |
| Europe | 920 → 2 232 | 1 186 → 1 576 | 56 → 72 | 1 250 → 1 477 |
| the Prado | 1 833 → 3 073 | 2 555 → 2 290 | 95 → 107 | 1 974 → 2 174 |

Europe's main element is another one now. It was the region's name, and it is the
line that credits the map, which grew longer than the name and is drawn with the map.

With a chip the two maps are alike. Medians of three loads each in an ordinary
Chrome with an integrated chip (Radeon 890M), on the dev stack's data the same day:

| Page | blocked, ms | the name is drawn, ms |
|------|-------------|-----------------------|
| the world | 0 → 0 | 120 → 140 |
| Europe | 0 → 0 | 276 → 252 |
| the Prado | 78 → 83 | 1 060 → 1 012 |

The lane draws in software, so its lines for the map's pages are set from this
map's own figures and watch for the next growth. Whether the map is quick enough is
judged with a chip (#3692), and beside a real phone (§ Against a real phone).
What these lines are held against is § Budgets and the ratchet rule.

### A region's header paints before its map starts — 2026-12-14

`perf:local` measured Europe (`/wv/5/r/6737`) in two modes over the same
bytes, about 1.05 s and 1.45 s LCP (#2795). The LCP element is the hint under
the region's name, "Select a subregion from the list or click on the map."
The three runs of 2026-12-13, read from their reports (times observed,
unthrottled):

| Run | LCP (simulated) | the hint painted | the region's list of places (373 kB) | requests before the hint |
|-----|-----------------|------------------|--------------------------------------|--------------------------|
| 1 | 1 447 ms | 344 ms | 258 → 561 ms | 36 |
| 2 | 1 006 ms | 211 ms | 187 → 528 ms | 18 |
| 3 | 1 009 ms | 237 ms | 210 → 544 ms | 18 |

The hint painted before the list arrived in every run, so the list was not
what the slow mode waited for. The slow run's 18 extra requests were the
map's: MapLibre had built its map and asked for its base-layer tiles (from
274 ms) before the header painted, and Lighthouse's simulation charges the
LCP for the CPU work it finds ahead of it. So `RegionMapVT` builds its map
one painted frame after the addressed region's header has rendered
(`useAfterPaint`). The library itself is in the startup graph (`main.tsx`
imports `setWorkerUrl` from it), so the construction is the only thing left
to defer. An address whose region never
arrives gets its map after a second (`MAP_START_DEADLINE_MS`).

### What each page downloads — 2026-12-29

A cold visit without an account, a 1366 × 800 window, the production build against the
development catalogue, in kB as sent, with the requests in brackets (#3718). The map library's
worker, 144 kB, is not seen by the browser's page events and comes on top of every column.

| | world | Europe | Vienna | the Prado | what a traveller needs of it at once |
|---|---|---|---|---|---|
| map library | 272 | 272 | 272 | 272 | the whole file, though about half of it runs while the page opens |
| our code and styles | 325 | 357 | 357 | 357 | about 40 % runs while the page opens |
| letters | 50 | 50 | 121 | 50 | all |
| relief | 153 (11) | 141 (10) | 29 (1) | 0 | all |
| region tiles | 366 (22) | 88 (20) | 22 (18) | 5 (12) | all |
| names on the map | 36 | 32 | 0 | 0 | after the land |
| list of places | 0 | 300 | 19 | 12 | the rows on screen, and the counts |
| points and outlines | 65 | 0 | 13 | 16 | all, where the dots are drawn |
| photographs | 0 | 0 | 262 (36) | 318 (15) | those in the window |
| streets of OpenFreeMap | 0 | 0 | 537 (7) | 1,624 (5) | those in the window |
| other answers | 58 | 16 | 12 | 27 | most |
| **all** | **1,327** | **1,259** | **1,644** | **2,684** | |

What follows from it:

- **The streets are the heaviest piece, and no budget counts them**, since the lanes leave outside
  hosts out. A tile of central Madrid at zoom 14 is 300 to 610 kB. It carries every shop and house
  number, and the map draws roads, water, parks, buildings and names. A map of our own can leave
  the rest out (#2596).
- **The world's region tiles hold every smallest region**, which is pressed and coloured straight
  from the globe.
- **Europe's list comes while its tab is closed**: the counts beside the tabs and the filters are
  worked out from it.
- **One kind chosen in Europe is read whole**, 216 kB for famous people's places. Of its 1,923
  rows 394 are in the list already, so asking only for the rest would save a fifth, and the list
  would be put together from two orders.
- **The unused code** is the interface kit, React and the map library's other half, which the next
  press or the next zoom uses. The curator's and the admin's code comes when it is opened.

What is decided for each large piece (#3718):

| Piece | Decision | Measured |
|---|---|---|
| the list of places | the cards of all but the best known places are read as the list is scrolled (ADR-0342). The rows stay whole, for the counts and the filters | Europe 1 502 → 1 300 KiB, the Prado 1 928 → 1 728 |
| code of our own | what few places need is fetched for them (`codeAhead`, `partsCode.tsx`), an admin's menu for an admin, Discover is gone | Europe's scripts 619 327 → 608 855 B by the last step |
| map library, relief, region tiles | stay: the screen is the map | — |
| one kind chosen in a continent | stays whole: a list put together from two orders is not worth a fifth of 216 kB | 44 kB not saved |
| photographs | in the window only, sized to the tile (#3700) | — |
| streets | a map of our own with our layers alone (#2596) | 300 to 610 kB a tile today |

### How the files should reach a visitor — 2026-12-31

The development stack is no public host: it speaks HTTP/1.1, sends the built files in gzip and with
`Cache-Control: no-cache`, so every visit asks for each of them again, though their names change
with their content. For the public host (#1324) four ways of sending the same build of 91683f007
were tried, each added to the one above. The page, the API and the tiles came from one address,
through a line of 9 Mbps down, 3 up and 100 ms there and back, the laptop's line in § A slow phone
and a slow laptop, played. Main content in ms and kB received, medians of three:

| | Europe, first visit | Europe, again | the Prado, first visit | the Prado, again |
|---|---|---|---|---|
| as the development stack sends them | 2 536, 1 413 kB | 1 968, 33 kB | 3 228, 995 kB | 2 520, 31 kB |
| built files in brotli at quality 11 | 2 576, 1 293 kB | 2 032 | 3 268, 876 kB | 2 684 |
| and kept in the browser for a year (`immutable`) | 2 652 | 1 820 | 3 220 | 2 376 |
| and HTTP/2 | 2 388, 1 264 kB | 1 516, 2 kB | 2 992, 847 kB | 2 196, 3 kB |
| and a server 30 ms away | 2 092 | 1 316 | 2 668 | 1 908 |

One run stood up to 0.8 s from its median, so a difference of 0.1 s says nothing. The streets were
left out, as no run fetches them. The line has no slow start and loses nothing, so a real one gains
more from HTTP/2 than this shows.

What follows for the host:

- **Files under `/assets/` are sent as `public, max-age=31536000, immutable`, and `index.html` as
  `no-cache`.** With HTTP/2 this is the largest gain: a second visit shows its main content 0.3 to
  0.45 s sooner, with ten requests fewer.
- **HTTP/2 is on.** HTTP/3 was not measured. Caddy, the server #1324 names, speaks both unasked.
- **Built files are compressed once, at the build, in brotli at quality 11**: 15 % less than gzip,
  120 kB of a first visit. The time it saves lies within the spread here, and it costs the host nothing.
- **One address for the page, the API and the tiles**, which the runs above already had. It saves
  the question the browser asks before each read of another origin (#652).
- **No network of servers around the world at the start.** Being near saves 0.2 to 0.3 s a visit,
  and here the API came nearer as well, which such a network would not bring. So the host stands
  near most visitors, and the question is asked again when visits from afar are measured.

### Backend latency — 2026-08-25

`npm run perf:api` against the dev stack (the same i7-6600U laptop,
PostgreSQL 17.10 / PostGIS 3.5.6 in Docker),
database holding 1 604 experiences / 6 693 locations, world view
"Administrative" (id 5, 3 831 regions, the base-layer mirror every
experience is placed in), region Europe (id 6737, 683 experiences assigned
directly, the heaviest read a click on a continent makes). 30 timed
requests per endpoint after one warm-up, backend requests paced to stay
under `publicReadLimiter`'s 60 a minute; p95 by linear interpolation
between ranks, since nearest-rank p95 is the maximum under another name at
any sample count below twenty. Tile requests carry a cache-buster, unique
per run, so Martin's in-memory tile cache is not what gets timed. A sample
that times out or answers anything but 200 is counted as a failure and left
out of the timings.

The bytes are what crossed the wire, in the encoding they crossed it in —
the probe counts them off the socket and asks for the encodings a browser
asks for. The first version of this table did not: it read the length after
decoding, so the tile rows understated nothing and overstated everything by
whatever gzip had saved.

| Endpoint | wire bytes | enc | p50 | p95 | max |
|----------|-----------|-----|-----|-----|-----|
| `GET /api/experiences/by-region/6737?includeChildren=true&limit=5000` | 142.0 kB | br | 110 ms | 134 ms | 197 ms |
| `GET /api/experiences/by-region/6737/locations?includeChildren=true` | 148.3 kB | br | 163 ms | 212 ms | 235 ms |
| `GET /api/experiences/region-counts?worldViewId=5` | 985 B | identity | 16 ms | 17 ms | 27 ms |
| `tile_world_view_root_regions/3/4/2` (Europe, z3 — the #551 tile) | 3.2 kB | gzip | 25 ms | 26 ms | 26 ms |
| `tile_world_view_root_regions/5/16/10` | 2.4 kB | gzip | 33 ms | 34 ms | 34 ms |
| `tile_region_subregions/5/16/10?parent_id=6737` | 7.8 kB | gzip | 58 ms | 62 ms | 63 ms |
| `tile_world_view_all_leaf_regions/3/4/2` | 44.7 kB | gzip | 157 ms | 223 ms | 225 ms |
| `tile_root_divisions/3/4/2` | 5.0 kB | gzip | 54 ms | 83 ms | 433 ms |

The tile timings are roughly double the first table's, and none of that is
this change: that table was the second run of a probe whose cache-buster
repeated from run to run, so it timed tiles Martin already held. These are
generated tiles. The `tile_root_divisions` maximum of 433 ms is one
sample of thirty against a p95 of 83 ms — the laptop, not the query.

The locations read now includes one more cost when the probe runs against the
dev stack, which is in development mode. Outside production, `respond()` parses
each success body against its response schema before sending it (ADR-0066). On
2026-09-22, on the development machine, a strict parse of this read's 4,860
rows (1.3 MB before compression) took 7.4 ms p50 over 30 runs. Production does
not parse.

The bare `npm run perf:api` names these targets: world view 5 and region
6737 were its defaults on the database of this table, and world view 2 and
region 2428 are since the dev database was built fresh from the schema on
2026-12-15 (#2129), the same mirror and the same Europe under new ids. It
times the same reads over the catalogue the database holds now, not this
table's 1 604 experiences; a different database needs `--world-view` and
`--region`. The probe is anonymous, as a
visitor is, so it can only read a world view that is public — the dev
database's mirror world view is public for this reason; against a world
view that is not, every backend row comes back as a 404 failure rather
than a number.

Three readings of that table:

- **Opening Europe costs 290 kB before a marker is drawn, where it cost
  1.6 MB.** The two whole-region reads (`WHOLE_REGION_LIMIT`) are 624 kB
  and 973 kB of JSON, and they leave as 142 kB and 148 kB. Still under half
  a second on this database at p95, and still growing with every sync — the
  reads themselves are unchanged, which is the point of #657 and of the
  `WHOLE_REGION_LIMIT` row under Known breaches. The lane's fixture cannot
  see any of it, which is why the row is here.
- **Compression costs no measurable latency.** The by-region read's p50
  went from 101 ms to 110 ms and the locations read's from 153 ms to
  163 ms, across a re-measurement on a laptop whose other runs moved by
  more than that. Brotli at quality 4 on a few hundred kilobytes is not
  where the time in these endpoints goes.
- **The #551 tile no longer costs 676 ms on this database.** The same z3
  tile that issue measured answers in tens of milliseconds and 3.2 kB, with
  Martin's cache busted per run: ADR-0031 (2026-08-23) sized the
  coarse rung by the pixel rule after re-measuring the same tile at
  483–508 ms, and the probe's row is that rung. The issue carries this
  measurement and should be re-verified against the probe before any
  further work on it starts.

### The database compiles nothing — 2026-09-24

The database runs with `jit = off` (#994): `db/init/01-schema.sql` sets it
on the database it builds, and migration 057 on one that already exists.
The setting belongs to the database rather than to the backend's pool, so
Martin, the sync and import scripts and psql read it too.

PostgreSQL compiles a statement with LLVM once the planner's estimate
passes `jit_above_cost` (100 000), and inlines and optimises it past
500 000. The estimate is not the run: a `LATERAL` or a recursive CTE is
priced as though every row ran the whole subquery. The region location
feed for Europe gives each point its region path through such a
`LATERAL`, and its plan was priced at about 6.3 million. `EXPLAIN
ANALYZE` on the development database, 2026-09-24:

| `jit` | JIT time | Execution time |
|-------|----------|----------------|
| on (the server default) | 1 079 ms (inlining 102, optimization 563, emission 406) | 1 341 ms |
| off | — | 232 ms |

A rewrite that computes each region path once per leaf rather than once
per point was measured first and did not help: the recursive CTE's
estimate stayed at 650 000, and it spent 1 449 ms in JIT. The review
queue had met the same tax earlier and been kept under the threshold by
hand. The setting ends that for every statement. JIT compiles expression
evaluation and tuple deforming. This workload is short interactive reads,
where a compile costs more than the run, and batch geometry work whose
time goes into PostGIS functions that JIT does not compile.

`npm run perf:api` before and after, same machine, same data. The tile
rows did not move, and the probe's z5 root-regions tile answers 204 on
the development data either way:

| Endpoint | p50 before | p50 after |
|----------|-----------|-----------|
| `GET /api/experiences/by-region/6737/locations?includeChildren=true` | 1 304 ms | 311 ms |
| `GET /api/experiences/by-region/6737?includeChildren=true&limit=5000` | 378 ms | 355 ms |

The locations read stays above its 163 ms of 2026-08-25, and so does
the whole-region read above its 110 ms. Neither gap is JIT. The
catalogue has grown since that table was recorded. The whole-region
answer now puts 268 kB on the wire against 142 kB then, and the locations
answer 188 kB against 148 kB. What those reads carry is #657.

### The hot reads' step on the mini PC — 2026-10-20

The dev stack has run on the mini PC (an AMD Ryzen AI 9 HX 470) since
2026-10-18, and between a probe on 2026-10-18 and one on 2026-10-19 its
backend reads got about 20 % slower with byte-identical answers (#1712).
Martin's tiles, generated per run, did not move. The run of 2026-10-20 is
the one the investigation below measured against, and it repeats the
2026-10-19 figures within 2 ms:

| Endpoint | p50 2026-10-18 | p50 2026-10-20 |
|----------|---------------|---------------|
| experiences by region | 149 ms | 177 ms |
| experience locations by region | 118 ms | 146 ms |
| experience counts per region | 25 ms | 32 ms |
| world points: overview | 30 ms | 37 ms |
| world points: overview, folded | 46 ms | 56 ms |
| world points: markers, Europe | 59 ms | 71 ms |

The 2026-10-20 figures stand as the baseline, measured with PostgreSQL at
its defaults (`shared_buffers` 128 MB, `work_mem` 4 MB, no parallel-worker
or planner-cost overrides); a probe against a differently tuned server is
compared only with another under the same settings. The software was ruled out,
each by `npm run perf:api` against a second backend beside the dev stack's,
on the same box and database:

- **Not Node.** A backend on `node:22.22.3-alpine`, `22.23.2` and `22.23.3`
  measured the same p50 within 2 ms on every row. The image the step was
  first blamed on runs 22.23.3; the image the laptop ran until the move,
  built 2026-10-17, runs 22.23.1, between the two older patches tried.
- **Not the code.** The backend source of e42122211, the checkout of the
  2026-10-18 run, measured the same as main.
- **Not the dependencies.** The lockfile did not change in the window, and
  that 2026-10-17 image and today's hold the same versions of `express`,
  `compression`, `tsx`, `pg` and `zod`.
- **Not the data.** Twelve places were added in the window, all of them held
  for review and in no answer.
- **Not table bloat.** A plain `VACUUM (ANALYZE)` of the eight tables the
  reads join moved the p50 by 0–5 ms.

The cause is not established. SQL is the largest part of each request
today, timed in the backend around every query: 145 of the whole-region
read's 178 ms, 27–37 of the region counts' 32–41 ms. No such split exists
for the 2026-10-18 run, so this says where the time goes now, not which
part of it grew. It found one lever, which the next section pulls: the
whole-region read sorted its wide rows to disk at the default `work_mem`
of 4 MB, and with 16 MB the statement ran in 70 ms rather than 107 ms.

### The whole-region read sorts ids, not rows — 2026-10-20

The read with children joins a place once per descendant region and once
per rejection. It used to deduplicate those rows with a `GROUP BY` whose
sort carried every column it selects. For Europe that was 5 112 joined
rows of about 1.7 kB, and the sort ran as an external merge, writing
4.8 MB to disk on every request. `buildRegionQueries`
(`experienceRegionQuery.ts`) now groups the places by id in a `places`
CTE and joins the wide columns to the grouped ids. The sort that remains
holds ids, in 193 kB of memory (#1766).

The statement's execution on the dev database at `work_mem` 4 MB, five
runs each, went from 72–117 ms to 57–78 ms, with no temp file. The probe
ran against a second backend beside the dev stack's, on origin/main's
source and on the branch's in turn, twice each. The dev database was then
as tuned on 2026-10-20 at 18:31 UTC: `shared_buffers` 6 GB, parallel
workers raised, `random_page_cost` 1.1, `work_mem` still the default. So
these figures compare with each other, not with the table above:

| Endpoint | p50 before | p50 after |
|----------|-----------|----------|
| experiences by region | 175 / 173 ms | 151 / 153 ms |
| experience locations by region | 141 / 140 ms | 140 / 140 ms |
| experience counts per region | 30 / 30 ms | 30 / 30 ms |

The answer holds the same 1 612 places. 29 of them share one of 14 names
with another place in it, two Alexander Nevsky Cathedrals among them,
and their order among themselves had been whatever the sort left. Both
arms of the statement, with children and without, now order by name and
then id, which moved 14 of them. That is also why the answer crossed the
wire in 272 908 bytes rather than 272 967: the same rows compress a
little differently in another order.

### The reads skip the arrivals that wait — 2026-11-02

The first places pass under ADR-0175 added 10 063 memberships waiting for
a curator, with their unread points (#2283). `source_records`
grew to 22 036 rows, 11 582 of them pending, and the point table of the
time (dropped by migration 294) to 21 095 points, 11 550 of them pending. No reader sees any of them, and
every answer kept its size, but `npm run perf:api` on the dev stack moved
on every backend row:

| Endpoint | p50 before the pass | p50 after the pass |
|----------|--------------------|-------------------|
| experiences by region | 237 ms | 306 ms |
| experience locations by region | 206 ms | 266 ms |
| experience counts per region | 35 ms | 51 ms |
| world points: overview | 35 ms | 68 ms |
| world points: overview, folded | 54 ms | 74 ms |
| world points: markers, Europe | 105 ms | 144 ms |

`EXPLAIN (ANALYZE, BUFFERS)` of the statements the controllers send, with
the probe's parameters, showed where the waiting rows were read. JIT is
not involved: the database runs with `jit = off`, as § The database
compiles nothing records.

- **The overview and the folded overview** read every membership and
  filtered after the scan (`admission <> 'refused' AND curation_state <>
  'pending'`, 11 956 of 22 036 rows removed), and every point the same way
  (12 092 of 21 095 removed).
- **The Europe markers** picked each place's kind
  (`catalogueKindJoinSql`) in one `DISTINCT ON` pass over all 20 240
  memberships of a real kind, merged with all 19 466 places, before the
  reader's conditions dropped most of them.
- **The counts** fetched a membership from the heap for each of the
  world's roots' 14 895 rows of `experience_regions`, and dropped the
  pending ones.
- **The whole-region read and its count** joined Europe's 23 238 rows of
  `experience_regions` with every place (a scan of all 21 293) and every
  point a reader may see (a scan of the points, 12 092 removed), and
  16 669 of the rows failed the region membership test.
- **The locations read** tested each of Europe's 23 238 place memberships
  for a point a reader may see, fetching each waiting place's point from
  the heap only to drop it.

Two partial indexes now hold what a reader may be shown, on the terms the
reader modules spell: `idx_source_records_reader`, a
membership admitted and passed (`membershipAdmittedSql`,
`membershipVisibleSql`), and a second on the point table, a point offered
and passed, which went with that table (migration 294). Both carried the
row's id, so a read's crowding check and the region membership's join
stay inside the index. The membership index carries `stands_today` as
well (#1719), the standing a list, a count and the map ask beside its terms
(`shownSql`), and `source_membership`, whether the membership is
listed, which they ask too (#2649): without them each of those probes went
back to the heap: the by-region read of Spain measured 89 ms on the dev catalogue with
the standing asked outside the index, against 47 ms before it was asked
(`perf:api` p50, #2640). The world's kind pick reads shown memberships
only (`shownSql`), which is the same pick for every place the read
keeps. Its rows are the same: the overview, the folded overview and the
Europe markers return the same rows with the same fingerprint before and
after.

Statement execution on the dev database, the median of five custom-plan
executions after a warm-up, the indexes created inside a rolled-back
transaction. The box was otherwise idle (load 0.6); a second round under
load 6 kept the same order:

| Statement | before | after |
|-----------|--------|-------|
| world points: overview | 29 ms | 24 ms |
| world points: overview, folded | 58 ms | 48 ms |
| world points: markers, Europe | 105 ms | 87 ms |
| experience counts per region | 35 ms | 23 ms |
| experience locations by region | 177 ms | 137 ms |
| experiences by region: the list | 138 ms | 122 ms |
| experiences by region: its count | 73 ms | 44 ms |
| experiences by region: the crowded-out tail | 33 ms | 21 ms |

The pass does not go away entirely. Placement writes a waiting place's
regions like any other's, on purpose (ADR-0025 decision 5,
`readerRegionMembershipSql`), so `experience_regions` holds 45 290 rows,
only 12 464 of them for a place with a membership admitted and passed. A read that starts from a
region still tests each of its rows. The test is now an index-only probe
that finds nothing for a waiting place, but there is one per row: the
locations read spends about 58 ms on Europe's either way. The region
junction is reshaped by #2120.

#### Round 2: the reads that start from a region

`perf:api` after round 1 still read the by-region list 66 ms, the
locations 31 ms, the counts 6 ms, the folded overview 5 ms and the Europe
markers 21 ms over the medians before the pass. To tell what the pass
added from what was there before it, each statement also ran against a
copy of the five tables it reads (`experiences`, the memberships, the
points, `experience_regions` and the points' regions) without the
pass's 9 663 places, their 9 656 points and the pass's 10 063 memberships,
the copies carrying the same indexes, inside a rolled-back transaction.

Where the rest goes, by `EXPLAIN (ANALYZE, BUFFERS)` of the statements
the controllers send for world view 5 and Europe (region 6737):

- **Every region read is planned for a large region.** The descendant
  set is a recursive CTE the planner always estimates at 691 regions,
  so it plans for about 18 000 rows of `experience_regions` whatever the
  region: Europe has 23 238, Italy 2 409, Lazio 336. With that estimate
  the reader membership test is built once as a hash over the region rows
  of every point a reader may see, which scans all 59 782 rows of
  the points' regions, and every place is read to be joined.
  That cost is the same for Lazio as for Europe and grew with the
  catalogue: the pass nearly doubled the places and the point regions.
- **The by-region count** asked each place's lifecycle (shown, and
  offered for the lost count) once per joined region row: 6 572 rows for
  the 2 100 places Europe holds.
- **The tail counts and the tail.** `LEFT JOIN experience_rejections ...
  WHERE rej.id IS NULL` over a table this small is estimated to keep half
  a percent of the rows, so the tail was planned as a walk over all
  21 293 places and their memberships, then a nested loop of 151 557
  region comparisons, where it is a matter of 505 crowded memberships.
- **The locations read** tests each of Europe's 23 238 region rows for a
  point a reader may see, one by one (about 39 ms), and its `in_region`
  column reads Europe's 32 013 point regions from the heap, once per arm
  of the read, where there were 17 735 before the pass. On the copies
  without the pass the read took 125 ms against 165 ms with it.
- **The Europe markers and the folded overview** spend it in per-row
  subqueries over the points of serial sites' parts. 209 parts now hold a
  membership of a real kind waiting for a curator, and
  `placeHoldsKindSql`, which a point's name reads, counts it, so the
  per-row test that used to stop at an empty set now reads the kinds. On
  the copies: 60 ms against 78 ms for the markers, 38 ms against 47 ms
  for the folded overview. That count was also a leak of the waiting
  arrivals: eight points a reader is shown were named by the source's
  label for the component once their part held an unread kind, Mount
  Fuji's as "Fujisan Moutain Area" and Antwerp City Hall's as
  "Stadhuis". A point's name and claims now ask a kind a reader is shown
  (over `placeOfferedSql`); the world
  points, the folded overview, the Europe markers, the region lists and
  the locations differ from main in those eight names only. The markers
  (75 ms) and the folded overview (36 ms) take as long as before: the
  per-row test reads a part's memberships either way.

What changed: the whole-region count and both tail statements ask the
region of the place, once (`placedInReaderRegionsSql`), and a rejection as
an anti-join (`notRejectedInSql`). The rows are the same: every changed
statement returned the same row count and the same md5 of its rows, in
their order and as a set, for Europe, Italy and Lazio, for a reader, a
curator and with lost rows shown, with no rejection and with 91
rejections inserted in the comparing transaction.

Statement execution on the dev database, the median of custom-plan
executions after a warm-up, main and the branch interleaved: Europe's
count and tail counts in three rounds of nine, the rest in two rounds of
five. The box ran a sync throughout, load 1.1 to 1.5, so a row moves by a
few milliseconds between rounds:

| Statement | Europe before | Europe after | Italy | Lazio |
|-----------|---------------|--------------|-------|-------|
| experiences by region: its count | 47 ms | 37 ms | 30 → 30 ms | 22 → 22 ms |
| experiences by region: the crowded-out tail | 22 ms | 7 ms | 17 → 2 ms | 17 → 2 ms |
| the tail's page | 45 ms | 28-34 ms | 21 → 22 ms | 20 → 20 ms |

The count and the tail counts run side by side after the list, so the
by-region read loses about 10 ms. The list, the locations, the region
counts and the world points send the statements they sent before.

The region's indexes carry the columns a region read takes from its rows
(migration 212): `idx_experience_regions_region_rows` holds the place and
its assignment type, in place of the plain index on `region_id`; the point
rows' index of the time went with the points' regions (migration 290,
ADR-0232 decision 5). The locations read's `in_region` and its region
rows were then read from the index:
Europe's locations read 148 → 136 ms, and the list, the counts, Italy and
Lazio stay within a few milliseconds of where they were, measured with the
migration's statements in a rolled-back transaction.

Since migration 231 the place index is `idx_experience_regions_region_listing`,
holding the place and its `listing` (ADR-0197): a reader's region read asks the
row's listing and no longer walks the place's points into the point rows.

Measured and not taken:

- **The list and the locations read asked of the place**, as the count
  is: Europe's list 128 → 107 ms, but Italy's 38 → 50 ms and Lazio's
  28 → 42 ms, and the locations read 22 → 37 ms on Lazio, because the
  planner then builds the shown places first for every region, for the
  reason in the first point above.
- **Asking the region's own row.** Placement writes a place into every
  ancestor of the region that holds its point, so Europe's own 7 657 rows
  name every place under it, and `er.region_id = $1` is estimated right.
  The rows were identical for all three regions, but the planner kept the
  hashed membership test, and Lazio's list read 28 → 32 ms. It would also
  make the reader reads rest on that propagation, which today only the
  review queue's region facet does.
- **The kind test spelled `kind_id = ANY (ARRAY(...))`**: the Europe
  markers 81 → 60 ms and the locations 145 → 126 ms, but the region counts
  25 → 31-37 ms, because the reader index then probes once per real kind.
  It is the kind test of every reader read, so it is not changed for
  three of them.

#### Round 3: a serial site's kinds once a site (#2301)

After round 2, `perf:api` on dev still read the Europe markers at 123 ms and
the folded overview at 58 ms, against 105 and 54 before the pass. Measured
at `00ec9760f` by `EXPLAIN (ANALYZE, BUFFERS)` of the statements the
controller sends, on an idle box (load 0.1 to 0.6):

- **The Europe markers** (75 ms of statement time) spend 69 ms of the
  `EXPLAIN` on the parts' arm, for 3 120 points of 1 421 serial sites. Each
  point reads its name (about 28 ms) and the site's kinds
  (`placeKindsSql` over the site, about 19 ms) as a subquery per row, so a
  site's kinds were read once for each of its parts' points.
- **The folded overview** runs in 36 ms, and the copies without the pass ran
  it in 38 ms (round 2). The statement carries none of the pass's cost, so
  what its endpoint still reads over the medians before the pass is outside
  the statement. Its JSON grew with the 3 831 places it folds.

What changed: the parts' arm of the markers joins the sites' kinds once a
site (`shownKindsByPlaceSql` over the arm's `wholes`, `db/membership.ts`).
The places' own arm keeps the per-row read, whose rows name each place
once. Every shape of the world points read returns the same rows, the same
count and the same md5 of its rows as a set, for the markers, the markers of
one kind, the folded markers, the overview and the folded overview.

Statement execution on dev, the median of eight runs after a warm-up, main
and the branch interleaved, load 0.1:

| Statement | main | branch |
|-----------|------|--------|
| world points: markers, Europe | 74 ms | 65 ms |
| world points: markers of one kind, Europe | 58 ms | 46 ms |

Measured and not taken:

- **The point's name asked of a set built once**, the parts with a kind a
  reader is shown read as one hashed `IN` in place of the per-row `EXISTS`:
  over every membership, 145 ms against 122 ms under `EXPLAIN ANALYZE`; over
  the parts' memberships alone, 84 ms against 75 ms of statement time. The
  per-row probe is an index probe that finds nothing for most parts.
- **The name's real-kind test written as a join** to `experience_kinds`:
  79.6 ms against 79.8 ms, the same.

### What the world layer cost the map root — 2026-09-16

The map root draws the catalogue itself before any region is chosen (#910,
[ADR-0061](../decisions/0061-the-catalogues-world-map-is-a-read-of-the-api-not-a-tile-source.md)),
and that is the first time this page paints a heatmap. Measured as a controlled
pair — the same laptop, the same database, the same hour, `main` and the branch
each built and audited by `npm run perf:local`, back to back, medians of three:

| `/wv/5` | `main` | with the world layer |
|---|---|---|
| score | 56 | 58 |
| LCP | 1 649 ms | 1 519 ms |
| TBT | **2 188 ms** | **2 675 ms** |
| TTI | 4 437 ms | 4 877 ms |
| total bytes | 1 204 454 B | 1 247 172 B (budget 1 255 000) |
| requests | 39 | 43 (budget 60) |
| `/discover/wv/5` TBT (the control) | 863 ms | 658 ms |

Discover is the control: it draws no world layer, so nothing the branch adds can
reach it — and it moved 205 ms in the *opposite* direction, 863 → 658 ms. That is
what this lane's noise looks like from the side, and it is the reason the spread
below is quoted rather than the difference alone.

**Every *error* budget passes — bytes and request count — and the two timing
lines do not: 2 675 ms against a 1 200 ms `warn` and 4 877 ms against a 3 500 ms
one**, which is what puts them in § Known breaches rather than in the gate. The
+42 718 B accounts for itself:

| what grew | bytes |
|---|---|
| the overview read and its CORS preflight | 38 352 |
| the kinds the chips are drawn from, and its preflight | 1 491 |
| the entry chunk — 886 352 B gzipped against `main`'s 883 596 | 2 756 |
| unaccounted | 119 |

The 119 B sits inside the lane's own per-run spread on this number (1 247 172,
1 247 571 and 1 248 090 across the three runs — 918 B), so it is noise rather
than a component left out. That leaves 7 828 B of the total-size budget unspent,
which was not true on the first pass: see the two decimals below.

**Two honest gaps in this table, and the second is the one to read.**

An earlier build measured 2 911 ms TBT, before the coordinates were cut to two
decimals and the badge layers were gated on the fold. This one measures 2 675 ms.
That 236 ms sits inside a lane whose own spread is over a thousand, so it is
**not** claimed as a saving: those two changes were made for the byte budget and
for a regression, and neither is measurable through this noise.

**And this pair predates the mounting gate below.** It was taken before the
layer stopped putting its sources and layers into the style ahead of any data —
the change the fixture lane forced, which the runner priced at 158 ms. That cost
was being paid here too: the dev stack's overview read is a network round trip,
so the style carried a heatmap and three more layers with nothing in them for
the whole of that window on this page as well. So **2 675 ms is a figure for a
build that no longer exists**, and the layer's remaining cost on this page is
unmeasured rather than measured — the number is left standing, named as stale,
because re-running a pair whose spread is over a second would buy a different
number rather than a better one. This file's own rule is that a figure from
another day is not comparable; the same holds for a figure from another build.

**Read the TBT figures with their spread.** `main`'s three runs were 1 907,
2 188 and 3 017 ms — a range of 1 110 ms, comparable to the 487 ms difference
being measured. This laptop is also slower today than it was for the 2026-09-09
baseline above, where the same page measured 1 683 ms: the pair is valid because
both halves were measured within the hour, and a figure from another day is not
comparable to either.

**The cost is the layer, not the transport, and not the bytes.** Three
hypotheses were measured and two of them died:

- *The JSON route costs what the tile route did not — parse and build on the
  main thread.* Measured, in the browser, on the real 8 830-point answer:
  `JSON.parse` of the columnar body 0.8 ms, building the `FeatureCollection`
  2.8 ms, the structured clone `setData` pays to reach MapLibre's worker
  36.4 ms — **40 ms in total**, against a 487 ms difference. Handing MapLibre a
  URL so its worker fetches and parses the GeoJSON itself would buy those 40 ms
  and cost 13.1 kB on the wire (60.7 kB against 47.6 for the same points as
  GeoJSON, brotli q4 — the framing compresses away) plus a cache-busting
  mechanism of the kind ADR-0061 rejected. Not done.
- *It scales with the number of points.* Measured by switching the kind chips on
  a page already up, which changes only the data volume: 8 830 points and 271
  produced **no main-thread task over 50 ms either way**. The heatmap's blur
  passes are sized by the viewport, not by the point count.
- *It is the heatmap.* Not disproved, and the same layer over a Martin tile
  source was measured costing the same order on the branch that PR #916 holds —
  a different transport, the same cost. What remains is MapLibre drawing a
  viewport-sized heat framebuffer each frame while the page loads, on a 2016
  laptop's integrated GPU. Reducing it means drawing something other than a
  heatmap at world zoom, which is a change to the feature rather than a tuning
  of it.

**Two things were fixed rather than recorded**, and both came out of this pair:

- **The overview's coordinates are two decimals, not three.** Three put the
  first screen 2 930 B over the total-size budget. Two is 1 113 m at the
  equator, against a screen pixel of 78 km at zoom 1 and 6.9 km at zoom 4.5,
  where this tier hands over to the pins — a seventieth of a pixel at the
  opening and a sixth of one at the handover. It is worth 10.4 kB of the
  overview's 47.6, which is what puts the page back inside the budget with
  7 828 B to spare, so **no budget was raised**. One decimal was measured too
  (26.5 kB, another 10.7 off) and refused: 11 km is 1.6 pixels at zoom 4.5,
  which is visible jitter in the last half-zoom before the pins arrive.
- **The count badge's layers — `markerCountBadgeBgLayer` and
  `markerCountBadgeTextLayer` — are mounted only while the reader has folded.**
  Their own filter would already hide them — an unfolded answer carries no
  `locationCount` — but a layer with a filter that matches nothing is still a
  layer the style walks per tile and per frame, and unfolded is the state the
  map opens in. Too small to see through this lane's noise, which is why it is
  filed as restoring what the first build did rather than as a measured saving.

**The fixture lane found what the local pair could not.** CI's
`Performance (Lighthouse)` job runs the same audit against the isolated test
stack, whose world view holds **three** experiences, and it failed on
`total-blocking-time`: 320 ms against a 300 ms budget calibrated at 0-128 ms on
that runner. Three points cannot cost 200 ms, so the cost is not the data — this
is the same conclusion the controlled pair reached, measured on a page with
almost nothing on it, which is the cleaner instrument.

What it was: the layer mounted both sources and every layer on its first render,
over an empty collection, and filled them when the read landed. So for the whole
of the page's load the style carried a heatmap, a circle layer and two hover
layers with no features in them — and a layer added to a live style is a
synchronous style update and a repaint, react-map-gl adds them one at a time,
and a heatmap's blur passes are sized by the viewport rather than by what is in
the source. Nothing now goes into the style until there is something to draw.

**The runner priced it, because this laptop cannot.** The fixture lane here
measures 1 033-2 092 ms of blocking time on that same page, and fails the
runner-calibrated budget on `/discover/wv/9001` too, where no world layer is
drawn at all — so a change worth tens of milliseconds is invisible from here in
either direction. On the runner, where the budget was calibrated:

| `/wv/9001` on the CI runner | layers over an empty source | nothing in the style until there is data |
|---|---|---|
| total blocking time | **320 ms** (budget 300 — failed) | **162 ms** |
| time to interactive | — | 2 307 ms (budget 2 500) |
| score | 0.78 (its own `warn` line, ≥ 0.80) | 0.88 |

**158 ms, or 49.4 per cent of it — just under half rather than over**, and every
budget met, warn lines included. The runner's own baseline
before this branch was 0-128 ms, so what the world layer still costs the shell
is on the order of 40 ms rather than 200 — and painting an empty heatmap was
most of what the fixture was measuring. Recorded here because the first version
of this note said the change could not be priced locally and therefore stood on
its reasoning alone; that was the honest thing to write before the runner
answered, and this is the honest thing to write after.

**What was left alone, deliberately.** The two hover layers are also unusable on
the first screen — nothing can be under the pointer before the reader moves it —
but mounting them on first hover costs a re-render exactly where the hover path
exists to avoid one, and a ring that misses the first pin.

The three probe rows the lane now carries for this endpoint were not captured on
this pair: the Lighthouse step's first pass failed the byte budget and stopped
the run before the probe, and the pass that met every budget was the one taken
for this table. What the endpoint answers, measured directly with `curl` against
the dev stack at HEAD, after the coordinates were cut to two decimals: 37.2 kB
on the wire for the overview of every kind, 18.2 kB folded, 26.0 kB for World
Heritage and 7.2 kB for World Heritage folded, 102.7 kB for the widest marker box
a reader can ask for and 32.8 kB for a central-European one; 36–90 ms per read in
Postgres. The overview figures are all smaller than the ones quoted further up
this section, which were taken at three decimals — the marker ones are
unchanged, since only the overview tier was cut. They belong in the next full run's table.

### No fold — 2026-11-13

#2122 took the fold out of the world layer and out of both region maps. The latency probe lost
its row *world points: overview, every kind, folded* with the parameter it asked for
(`scripts/perf-api.mjs`); no budget names that read. Measured read-only on the development
catalogue, each read's handler called on `main` (9f9cdb213) and on the branch against the same
database, the body sized as `respond()` sends it (brotli quality 4, the API's own): every
remaining read answers the same rows in the same order, without the 15-byte `"folded":false,`
key.

| read | main | branch |
|---|---|---|
| world points, overview, every kind (the first screen) | 8 969 points, 37 847 B | 8 969, 37 827 B |
| world points, overview, folded | 3 874 points, 18 816 B | refused (400) |
| world points, overview, World Heritage | 6 356, 26 113 B | 6 356, 26 070 B |
| world points, markers, Europe box | 4 788, 106 480 B | 4 788, 106 367 B |
| world points, markers, Europe box, World Heritage | 3 406, 75 716 B | 3 406, 75 795 B (brotli's own variance on a body 15 B shorter) |
| by-region list, locations, counts per region (Europe, 6737) | 346 362 / 270 693 / 327 B | the same |

### One row per point — 2026-11-14

#2122 made the world points endpoint answer one row per point: a point a place's own arm and its
whole's both read is one pin, under the place it belongs to, with the kinds of both rows. The
statement is the one before the change with the point's id added to both tiers and the arm to
the markers, and the handler drops a point's second row (`onePerPoint` in
`worldPointsController.ts`), so the rows come in the order the arms answer them, as before.
Measured as the record above, on the branch without the fold (2026-11-13) and on this one
(2026-11-14, against a catalogue that had moved by a few points):

| read | before | after | why |
|---|---|---|---|
| world points, overview, every kind (the first screen) | 8 969 points, 37 827 B | 8 782, 37 212 B | 203 points both arms read (a part that is a place of its own kind, Seville Cathedral; a site that is a part of another, the Historic Centre of Zacatecas on the Camino Real) |
| world points, overview, World Heritage | 6 356, 26 070 B | 6 352, 26 050 B | 4 points two sites list |
| world points, markers, Europe box | 4 788, 106 367 B | 4 691, 105 436 B | 102 points both arms read, now one row with the kinds of both (Seville Cathedral: World Heritage and Places of worship) |
| world points, markers, Europe box, World Heritage | 3 406, 75 795 B | 3 405, 75 764 B | one point two sites list (the City of Bath and the Great Spa Towns) |
| by-region list, locations, counts per region (Europe, 6737) | 346 362 / 270 693 / 327 B | the same | not touched |

The first build resolved the doubled points in the statement: the union as a `MATERIALIZED`
CTE, `DISTINCT ON` the point and, on the markers, a window gathering a point's kinds. The latency
probe on the development stack (idle, 30 runs) put it at a p50 of 54 ms against 45 ms on `main`
for the overview, 109 against 96 ms for the markers in the Europe box and 174 against 140 ms for
the markers of the whole world. All of it was the collecting and the sorting of some 9 000 rows,
of which 2 % were doubled: the overview's plan materialised the union (8 985 rows) and sorted it
by point, and the markers' sorted it twice with the kinds' JSON in each row (3 MB in memory).
Resolving only the doubled points in SQL was tried too, with the parts' arm leaving out a point
whose own place the read draws (`NOT EXISTS`), and cost more than the sort: a probe of the place's
memberships for each of 5 542 part rows, and a plan that turned parallel and paid for the workers.

`EXPLAIN (ANALYZE, TIMING OFF)` of the statement each build sends, read-only on the development
database, 31 runs twice, p50 of the execution time (JIT is off there, and every plan's cost is
under `jit_above_cost`), with the handler's own time over the same rows:

| read | main | the first build | this one | handler, first build / this one |
|---|---|---|---|---|
| world points, overview, every kind | 19.1–26.2 ms | 26.6–27.2 ms | 19.5 ms | 0.1 / 1.1 ms |
| world points, markers, Europe box | 50.1–50.4 ms | 57.8 ms | 49.9–50.4 ms | 1.7 / 1.4 ms |
| world points, markers, every kind | 73.5–74.2 ms | 92.1–92.4 ms | 73.3–73.8 ms | 3.4 / 2.5 ms |

`main`'s overview has two plans a run can get, 19 and 26 ms. The handler's millisecond on the
overview is the map of 9 000 point ids that finds the doubled ones.

### The grounds on a region's points — 2026-12-03

#2652 sends each place that stands on its own outline or line with its region's points
(`groundsByExperience`, `controllers/experience/placeGrounds.ts`). Europe's 153 grounds held
15 040 vertices, the squares' curbs to the centimetre, and added 114 kB to the brotli body: 133
outlines about 85 % of it and 20 lines the rest, Plaça de Catalunya (798 vertices), Kraków's
Main Square, the Vasco da Gama Bridge and Place du Carrousel the largest. #2762 sends them
simplified to half a pixel at zoom 18 and at six decimals, which the map draws the same at every
zoom. A tolerance set by the place's first zoom saves more, and moves a long bridge's deck off the
basemap's bridge at the zooms a visitor reads it at; what is left is the outlines' real detail.

`perf:api`'s method, 30 runs, twice in turn, against the development database read-only from a
container of `main` and one of the branch on the mini PC (load 1 to 2, the same Zod body check
as the development stack):

| `GET /api/experiences/by-region/6737/locations?includeChildren=true` | `main` | #2762 |
|---|---|---|
| bytes, brotli | 388 599 | 348 470 |
| p50 | 255 / 254 ms | 262 / 263 ms |
| p95 | 267 / 273 ms | 276 / 282 ms |

The grounds' statement goes from 6 to 17 ms: `ST_SimplifyPreserveTopology` pays per vertex,
whichever grounds it is limited to, and the 4 ms its fewer vertices save in the body check, the
JSON and brotli do not cover it. The 40 kB it takes off the wire are 32 ms at 10 Mbit/s, so a
visitor slower than about 40 Mbit/s gets the read sooner. A copy stored by the ground's trigger
would keep both, at the price of a column.

### The grounds read for the view — 2026-12-03

ADR-0239 made 1,135 more places areas, and Europe's points read carried all 407 of its grounds:
576 kB on the wire and 438 ms at p50 on `perf:api` on 749cb9e19, with the card page
`/wv/5/r/6737/e/6185` over its total-size budget by 8.7 % (#2786). ADR-0241 takes the outline or
line out of the points read, which keeps where each ground stands and from which zoom it is drawn,
and the map reads them for its view (`GET /api/experiences/by-region/:regionId/grounds`,
`useGroundsInView`).

The handler's own function, warm, nine runs, read-only against the development database from a
worktree of `main` (3228364ed) and one of the branch on the mini PC (load about 2), body as
JSON; the HTTP probe adds the route's overhead on top:

| Read | `main` | #2786 |
|---|---:|---:|
| Europe's points read (6737, either `includeChildren`), p50 | 345 ms | 140 ms |
| the same, gzip / brotli | 573 / 379 kB | 312 / 218 kB |
| its grounds, raw JSON | 968 kB | 58 kB |
| grounds in view, Europe framed at zoom 3 | — | 3 outlines, 10 kB gzip, 56 ms |
| grounds in view, Madrid at zoom 8 (the Prado's card) | — | none, 36 ms |
| grounds in view, Potsdam at zoom 12 | — | 1 outline, 3.6 kB gzip, 18 ms |

The points read is back under the 348 kB it sent before ADR-0239, and its time drops with the
cut it no longer runs on any outline. The grounds read pays the cut for the few in view, and a pan
inside the snapped box asks nothing. `perf:local` and `perf:api` on the development stack measure
the card page and the read after the merge.

### The grounds read in the probe — 2026-12-13

`npm run perf:api` times the read of a region's outlines and lines in view,
`GET /api/experiences/by-region/:regionId/grounds?bbox&zoom` (ADR-0241, #2793), at four views.
The map asks it on each pan or zoom that leaves the held view.

| Row | Region | Zoom | Why this view |
|---|---|---:|---|
| Europe's frame | Europe (6737) | 3 | the zoom the region opens at: the widest read a region asks |
| Asia's frame | Asia (5212) | 3 | its box (`25.96,…,-166.04,…`) crosses the antimeridian, so the read splits it in two; Europe's does not cross it |
| Potsdam | Europe (6737) | 12 | a city where outlines draw |
| Barcelona's centre | Europe (6737) | 15 | a dense view |

The map asks one to two zooms past its view once it has zoomed (ADR-0330), so a row is the read of a map
that opened at its zoom, or of one zoomed to one or two short of it.

The table names the regions by their ids in world view 5, on the database of that day. Each box
belongs to its region. Since the dev database was built fresh from the schema on 2026-12-15
(#2129), the three rows in Europe read `--region`, whose default is Europe (2428 in world view
2), so the flag has to name the database's Europe. Another region answers those boxes 200 with
no ground, so each row reads its answer once, untimed, and fails as *no ground in the box*
rather than time an empty answer. Asia's row names Asia (903 in world view 2) whatever the
flags, and against another database its id answers 404 and the row reports a failure. The
function-level readings of the subsection above are where the read started. The probe's own
rows on the development stack are its baseline from here on.

**The first readings** (development stack at 1ac3dab94, after `VACUUM (ANALYZE)`, on an idle box,
30 runs, the probe of cd2892a22, whose targets are this branch's). Bytes are the answer as
sent, compressed with Brotli:

| Row | Bytes | p50 | p95 | max |
|---|---:|---:|---:|---:|
| Europe's frame, z3 | 8,768 | 65 ms | 70 ms | 80 ms |
| Asia's frame across the antimeridian, z3 | 16,240 | 173 ms | 177 ms | 179 ms |
| Potsdam, z12 | 3,988 | 45 ms | 47 ms | 53 ms |
| Barcelona's centre, z15 | 4,275 | 47 ms | 48 ms | 49 ms |

Asia's frame is the slowest grounds read: about 2.7 times Europe's for about 1.9 times the bytes.
The same run read the region's experiences at 254 ms and 292 ms (p50 and p95) and Europe's markers
at 102 ms and 108 ms. No budget names the grounds read.

### Search — 2026-12-10

`GET /api/experiences/search` is the search box's read: a visitor sends it on every query typed.
The probe did not measure it until #2950, so #2947's change to it, a subquery per result row
that names a work's cast by its work, was timed by hand on the development stack. These are
anonymous calls 1.2 s apart, the median of six for each query, before the merge (fe356d012)
and after it (4a07181a6):

| Query | before | after | body |
|---|---:|---:|---:|
| Maman | 27 ms | 27 ms | 5,522 B |
| Louvre | 11 ms | 11 ms | 1,330 B |
| Notre-Dame | 16 ms | 14 ms | 14,523 B |
| Rome | 18 ms | 22 ms | 7,952 B |
| castle | 22 ms | 25 ms | 25,500 B |

The probe now reads three of these: "castle", the heaviest answer, matched by contains and by
trigram both; "Louvre", one place; and "Maman", a work whose casts stand in several regions.
Search answers under its own limiter (`searchLimiter`, 30 a minute per address), half the
public read's, so the probe paces its samples 2.2 s apart, against the other reads' 1.1 s: a
429 would count as a failed sample rather than a time. The three targets add about three and
a half minutes to a run at its default 30 runs. No budget names search.

The probe's first reading of search, `npm run perf:api` at 30 runs against the development stack
on 944568fe1, the box idle (load 0.26), every sample answered 200:

| Target | p50 | p95 | max | on the wire |
|---|---:|---:|---:|---:|
| "castle" (many rows) | 25 ms | 26 ms | 26 ms | 4,054 B br |
| "Louvre" (one place) | 13 ms | 14 ms | 14 ms | 558 B br |
| "Maman" (a work and its casts' regions) | 26 ms | 27 ms | 28 ms | 1,295 B br |

It sits on the hand timings above, which read the bodies uncompressed.

### The overview as cells — 2026-12-17

The catalogue passed 20 000 places in December 2026. The world points overview answered one
point per place under its 20 000-row cap, so it came back `truncated`. The map then drew
identity-less pins on the first screen in place of the heat (#3100). The overview now answers
one point per cell of a tenth of a degree that holds a place. Each point stands at the mean of
its cell's places and carries a weight, their count (`overviewCells` in
`worldPointsController.ts`). The heat reads that weight. A coarser grid is taken only if the
cells pass 20 000. Measured read-only on the development database, every kind, the statement
each build sends. The body is sized as `respond()` sends it (brotli quality 4):

| read | main | this branch |
|---|---|---|
| answer | 20 000 of 22 291 pins, `truncated` | 10 249 cells for 21 081 places, whole |
| on the wire | 234 575 B, 89 987 B brotli | 144 023 B, 53 674 B brotli |
| execution, `EXPLAIN (ANALYZE, TIMING OFF)`, p50 of 11 | 50.2 ms (stops at the cap) | 74.9 ms (reads every pin) |
| World Heritage / Places of worship | — | 3 887 / 4 742 cells, 20 510 / 24 651 B brotli |

The grids were also measured over 19 653 of those places, the ones a capped read of points returns: 9 678 cells at 0.1°, 11 222 at 0.05° and 14 672 at 0.01°.
A tenth of a degree is 1.6 screen pixels at zoom 4.5, where the heat hands over to the pins,
well inside the heat's kernel (`heatmapLayer`). Rounding each pin before grouping cost a third of the time
(135 against 85 ms through `psql`), so only a cell's mean is rounded. The mean is rounded to
two decimals, as the overview always was. One decimal would save another 11.6 kB, and it was
refused for the reason recorded on `DECIMALS`.

The overview cost more on `main` too: 37.2 kB at 8 782 points in November 2026. The page
total-size budget is the one this read weighs on, and `perf:local` on the merge head reads it.

### The list cut to the best known — 2026-12-26

Europe's list held the first 5 000 of its 9 818 places by name, so it ended
after "María Cristina Bridge" and left out the Prado, Stonehenge, the Parthenon
and the Tower of London. It now takes the best known of each kind in turn
(`standingSql`) and sends what it took by name. The two statements were run in
turn, three times each, through `psql` on the development catalogue; execution
time without per-node timing:

| Region | by name | best known of each kind |
|---|---|---|
| Europe, 5 000 of 9 818 | 334 / 317 / 347 ms | 332 / 348 / 331 ms |
| Asia | 259 / 242 / 249 ms | 224 / 251 / 211 ms |
| Italy | 55 / 66 / 60 ms | 78 / 69 / 63 ms |
| Wien | 15 / 20 / 14 ms | 24 / 15 / 18 ms |

The rank is read off one derived table. With the ranks joined back to the
places, PostgreSQL expected one row, compared the two row by row and took 7.1 s
for Europe. Europe's rows gzip to 694 kB where they were 700; sent in the order
they are taken, they gzip to 711.

2 256 places changed: 1 657 places of worship, 402 famous people's places, 121
archaeological sites and 76 squares and streets left, and as many places of ten
kinds came in.

## Budgets and the ratchet rule

| Budget | Level | Value | Set from |
|--------|-------|-------|----------|
| entry chunk, gzip (`size-limit`) | error | 117 kB | 113.95 kB measured on #3855's head + ~2.5 %, since an admin's menu of world views, its dialogs and the form layer they stand on became a chunk of their own (`WorldViewActions-*.js`, 3.2 kB), fetched for an admin alone. It was 123 kB: 118.0 kB measured on #3692's head + ~4 %, since the page of an open place became a chunk of its own (`OpenPlace-*.js`) and what it shares with other screens another (`place-shared-*.js`). It was 147 kB over 140.87 kB, #3658's head, since the map screen's map became a chunk of its own (`RegionMapVT-*.js`) and what it shares with other screens another (`map-shared-*.js`). It was 185 kB over 178.42 kB, since Discover became a chunk of its own (`DiscoverPage-*.js`, 21.5 kB), fetched by whoever opens it. The wall of photographs (#878) takes the entry to 199.09 kB without it, 95 B over the line there was. The same split lost when it was measured before `startup` existed, since the shared code moved into the entry; now `startup` lost 0.9 kB too, and what the map loads at start fell by 21.5 kB. The three sign-in dialogs behind a chunk were measured beside it and saved 0.2 kB. The line was 199 kB, and stayed at #3462, whose list by person took the chunk 0.9 kB up and over it: the card that asks about a tick an edit moved (`MovedVisitCard`, with `ReasonPick`, the curator's reason picker) was in the entry, although most travellers never have such a tick, and it became a chunk fetched with the first one. The entry measured 197.2 kB where it was 198.6, and the page's startup scripts 603.3 kB where they were 607.1, on one machine; the page that verifies an email as a chunk of its own saved 0.4 kB in all and took the entry up by 0.7. The line was set at 193.03 kB measured on CI's build of #3279's second head + ~3 %, where a place of worship's years not in worship read on its card's dates line beside its uses (#3254, ADR-0274): the spans from the place's condition, the uses ordered by the writer's own `startOrder` from `@tyr/shared/lifetime`, and a use that still says not in worship left out where the condition holds a span. The card's dates line is drawn on every place's card the shell opens, so it is the entry's; `main` stood at 192.92 kB, 80 B under the line, on the mini PC's build. The value that use carries leaves the code with #3254's next slice, which takes some of these bytes back. No lazy chunk was measured: the dates line is drawn on the card's first paint, which a chunk fetched afterwards would leave empty until it arrived, and the branch adds about 110 B, too little for a chunk to win back: a split of a smaller piece, #2120's mark and button, saved 23 B. It was 193 kB: #2652's parts' outlines took the chunk from `main`'s 192.60 kB to 193.61 kB: the outline drawn for each part, its name on the chooser and the hover, and the rings and the selection of a part from its ground, which the region's map and Discover run on the first hover or click. The line stayed: the dialog a curator corrects a work in (`WorkPreviewDialog`, with `WorkCorrection`, its maker list and the maker list's drag-and-drop library, `@dnd-kit/sortable`) was in the entry, although a visitor never opens it, and it became a chunk fetched once a curator opens a work (`LazyWorkPreviewDialog`). The entry measured 179.02 kB and the startup shared chunk 131.41 kB, where they were 193.61 and 136.42 kB, both on this branch's build with the same gzip CI reads. The curator's new chunks weigh 20.9 kB (`sortable.esm` 15.2, `WorkPreviewDialog` 5.1). The line was set at 187.38 kB + ~3 %, measured on CI's build of #2789's first head, where an outline or a line answers the pointer as its pin does (#2776): the hover over the grounds and the overlap list on both hover cards (`groundPointer.ts`, `GroundPlacesList`), the click that asks which place where outlines overlap (`GroundChooser`), the mark a list row's hover writes on its place's ground (#2772), and the list's test of a place whose outline meets the view (`shapeMeetsView`, #2782). That is code the shell carries for every visitor, and it took the chunk 1.95 kB over `main`'s 185.43 kB. A lazy chunk for the chooser's menu was built and measured first, on the mini PC's zlib-ng, and saved nothing: the entry stayed at 187.58 kB and the startup shared chunk at 152.53 kB. MUI's `Menu` is already in the startup shared chunk through `OpenInMapsLink`, and the chooser's own markup gzips to less than the measurement shows. Before #2789 the line was 187 kB, 182.13 kB + ~3 %, measured on #2120's head, where a whole's visit is read from its parts: the status mark that stands where a whole's checkbox was, the whole's own tick on its card (*Visited, not sure which part*), *Mark all in region* and *Unmark all in region* on the card, the card's name as a button a keyboard reaches, the partly visited state in the visits hook, and the one pending state every visit control waits on — logic the shell carries for every visitor. It took the chunk 1.0 kB over `main`'s 181.13 kB on CI's gzip, and to 182.38 kB over `main`'s 181.35 kB on the mini PC's zlib-ng, where `perf:local` stops at the size step. A lazy chunk was measured first and is no saving: the mark and the button behind one saved 23 B, and the sign-in and register dialogs behind one took 1.3 kB from the entry and moved 1.1 kB into `startup`. It was 182 kB over 175.1 kB + ~4 %, since #2306 gave the code the shell shares with a lazy screen one `startup` chunk (§ The shell's shared code in one chunk — 2026-11-03): the entry now holds the shell's own code, and the saving of about 21 kB was more than the headroom, so the line ratcheted. It was 210 kB over a 201.6 kB baseline + ~4 %, measured on `main` once #1604's choice of a maps app (the provider every route sits under, the place's chosen app with *Other maps* beside it, and the way to the setting) and #1691's close pair on the component-items map landed together: each measured under the line on its own base, 195.91 and 197.39 kB, and the two took the chunk to 201.57 kB. It was 200 kB over a 191.7 kB baseline, measured on #1271's grouped browsing of a serial site's parts; 190 kB over a 181.0 kB baseline, by when `main` stood at 189.94 kB, the headroom spent by the features since #643, and the part cards' groups, search and photo filter added 1.72 kB; and 920 kB, the whole application in one chunk, until #643. A lazy chunk was measured before each raise and is no saving here, since it moves shared code into this chunk: splitting the part card or Discover out grew the chunk to 204.8 and 200.0 kB, and splitting *Open in maps* out grew it to 211.8 kB, and what the page loads at start from 311.2 to 313.2 kB (`gzip -9` over the entry and the chunks `index.html` preloads, the map library aside) |
| startup shared chunk, gzip (`size-limit`) | error | 146 kB | 143.5 kB measured on #3855's head + ~1.5 %: the parts of MUI only that menu's dialogs used are no longer the shell's, and 1.9 kB moved to `map-shared-*.js`, whose row below rose by 1.3 kB as this one fell by 4 and the entry's by 6. It was 150 kB: 147.9 kB + ~1.5 %, measured with the curator's calls in a client of their own (`curatorClient.generated.ts`), 3.2 kB lighter than with them. It was 152 kB over 148.6 kB, measured without Discover (#3693): what only the map and Discover shared is no longer the shell's, and part of it moved to `map-shared-*.js`, whose row below rose by 1 kB as this one fell by 3. It was 155 kB over 152.14 kB, measured on #2652's map head on CI's build and on this machine alike, where an area is drawn as its outline and a line as itself on both experience maps (#2652): the layers and their features (`groundLayers.ts`), the click on a ground (`groundPointer.ts` and `GroundChooser.tsx` since #2776) and the OpenStreetMap credit beside it (`GroundCredit.tsx`) are imported by the region's map, which the shell holds, and by Discover, a lazy screen, so they sit in this chunk. They took it from `main`'s 151.6 kB, 0.4 kB under the line. A lazy chunk was weighed first and is no saving worth its cost: it would save at most the 0.54 kB the branch adds, and the code is on the place's first view, since a square's card flies to its outline at a zoom where its pin has handed over to the outline, which a lazy chunk would leave undrawn until it arrived. It was 152 kB over 149.58 kB + ~2 %, measured on #2698's head, where react-router moved from 8.3.0 to 8.5.3 past three advisories (GHSA-2rq8-3rm6-2w8f, high; GHSA-qhgm-jj2j-75wj; GHSA-mjj8-rxh9-q8f5): the router is in this chunk, and the move took it from 147.01 kB, and 8.5.1, the first patched release, to 149.40 kB (the mini PC's zlib-ng, the branch with and without the move). As for maplibre-gl under #849, the router the visitor gets is the one without the advisories, and no other line moved. It was 148 kB over 142.5 kB + ~4 %, measured on #2306: every module the shell imports statically that a lazy screen imports too, which a visitor loads at start beside the entry. Without this row that code was measured by Lighthouse's `script:size` alone |
| map shared chunk, gzip (`size-limit`) | error | 18.3 kB | 17.78 kB measured on #3855's head + ~3 %, with 1.9 kB that moved here from `startup-*.js` (the row above). The eight files the map screen starts with weigh 609.3 kB together where they weighed 617.3. It was 17 kB: 16.18 kB + ~5 %, measured without Discover (#3693). The dots of a region, the outlines in view and the card of a place pointed at (`buildMarkers.ts`, `useGroundsInView.ts`, `usePlaceCard.ts`) came here from `startup-*.js`, which lost 4.8 kB by it. The scripts the first screen names in its page weigh 555.8 kB where they weighed 559.1, so the two rows together fell from 171 to 169 kB. It was 16 kB over 15.14 kB, measured on #878's phone sheet + ~5 %: what the map screen's map shares with the curator's maps (`map-shared-*.js`, § The shell's shared code in one chunk). It was 14 kB over 13.3 kB. Of the growth 0.8 kB is a file of its own that moved in (`useMediaQuery`), and the rest the places that lead a country's map and the room a phone's sheet takes from the frame; the first screen's scripts grew by 3 kB in all, to 595 kB |
| place shared chunk, gzip (`size-limit`) | error | 9.2 kB | 8.9 kB + ~3 %, measured once the curator's calls were fetched at the press (`curatorsCalls` in `OpenPlace.tsx`). It was 10.3 kB: 9.8 kB + ~5 %, measured without Discover (#3693): what an open place shared with Discover alone is now its own (`OpenPlace-*.js`). It was 20 kB over 18.7 kB measured on #3692's head + ~5 %: what the page of an open place shares with the works' window and the curator's screens (`place-shared-*.js`, § The shell's shared code in one chunk) |
| map library chunk, gzip (`size-limit`) | error | 285 kB | 271.2 kB baseline + ~5 % |
| trips editor chunk, gzip (`size-limit`) | error | 7.4 kB | 7.10 kB measured on #3042's head + ~4 %, where the date offered after a tick keeps to the years the ticked place stood (`fitsYear`, `askYears`, `earlierYear`, `yearsMeet` in `dateOffer.ts`): a place that does not stand today is asked about rather than dated today, a carried year and a followed answer apply only where they fit, and the question a refusal opens keeps to those years. That took the chunk from 6.70 to 7.10 kB (`main` and the branch built on one machine, the entry chunk 188.79 kB on both); the rule is the traveller's line's, which only this chunk draws. It was 6.8 kB over 6.54 kB, measured on #2653's second pull request + ~4 %: the trips section of a place's card, the Undo of an untick that removed trips, each saying in a line when its write fails, and the line offering a date after a tick with its session rules, its question about the dates it guessed as today and that question's Undo (`components/shared/trips/visitTrips.tsx`), fetched on a signed-in traveller's first open card, first tick or first such untick. It was 6.3 kB over 5.97 kB, measured on #2536's head, until a date refused because the place did not stand then was shown in the server's words, in the section and on the line under a tick, which asks again and takes back the year it carried, and a trip that no longer fits was flagged under its date (#2653), which took the chunk from 6.26 to 6.54 kB with the date words it now shares with the backend (`@tyr/shared/dateWords`; `main` and the branch built on one machine, the entry chunk 180.61 kB on both). It was 5.9 kB over 5.64 kB, measured on #2120's question about the dates guessed as today, until the offer's session was kept in the tab's storage so a reload does not lose it (#2536), which took the chunk from 5.78 to 5.97 kB (`main` and the branch built on one machine); sharing one reader and one writer between the session and the silence was measured and came out 7 B heavier under gzip. It was 2.2 kB over 2.09 kB until the two failure lines ("Your trips were not changed. Try again.", "Your visits were not put back. Try again.") took the chunk to 2.24 kB: they reuse the alert the section already draws, and the shell, which every visitor loads, was no place for words only a signed-in traveller's failed write shows; it was 2.35 kB over 2.24 kB until the date offered after a tick took it to 4.50 kB, and 4.5 kB until a *Today* in past travels was made to return the session to a trip only until the next jump or burst (#773), which took it to 4.51 kB; it was 4.75 kB until the line was made to ask once a session about the dates it guessed as today, with an Undo, and the session to keep the trips it guessed, which took it from 4.67 to 5.64 kB (`main` and the branch built on one machine). What the shell keeps of it is the loader, the untick's note with its watch for the next visit write, and the row the date line stands under: 0.42 kB on the entry chunk for the first two (182.17 to 182.59 kB), and 0.25 kB for the date line, each row's subscription and the tick's note (181.77 to 182.02 kB, `main` and the branch built on one machine), and 0.01 kB for an untick handing its places to the offer (180.70 to 180.71 kB); the trip calls of the generated client sit with the rest of it in `startup` (+0.13 kB, and +0.21 kB for the offer's two writes) |
| admin panel, world-view editor and review queue chunks, gzip (`size-limit`) | error | 155 / 139 / 53 kB | 151.1 / 132.1 / 45.3 kB baseline + ~5 % (the admin panel's about 2.6 %, 3.9 kB, since #1613): a screen growing, or its code moving back into the entry chunk, fails visibly. The admin panel's was 148 kB until #1583 gave Public Dumps an admin's card for the Wikidata copy and a collapsible developers' section, and it measured 148.83 kB; loading that page on its own was tried and moved 12.8 kB of shared components into the entry chunk, so the page stays in the admin chunk. It was 151 kB until #1613 gave a running re-match its Cancel: the admin screens added since had grown the chunk to 150.93 kB on main, 70 B under the line, and the cancel's 130 B took it to 151.06 kB, so the line moved with the measurement rather than every admin feature after it being refused for a margin of bytes. The review queue's was 32 kB over a 30.1 kB baseline until #1264 gave the queue a question per kind of a place — a card per place with a section per kind for arrivals, held changes, refusals and a kind its source dropped — and it measured 32.16 kB; 34 kB until #1272 gave it the card for a serial site's candidate component items, and it measured 35.38 kB; 37 kB until #1249 gave it the card for two near places with similar names — the other place beside this one and three answers per pair — and it measured 38.27 kB; 40 kB until #1599 asked a fact two kinds propose alike once, in a section for the place, and it measured 40.09 kB; 42 kB until #1853 gave it the card for a component the World Heritage list placed only roughly — its hints, the minute's cell on the map and three answers per point — and it measured 43.36 kB on CI's build; 45 kB until #2158 named a component's property on every card and linked each source's record on the sources card, when `main` stood at 44.94 kB, 60 B under the line, and the branch measured 45.27 kB; 47 kB until #2213 gave an arrival's card its third answer, the kind the place belongs in, when `main` stood at 46.84 kB, 160 B under the line, and the branch measured 47.21 kB with the form in a chunk of its own that the card fetches when it is opened (47.64 kB with the form in the queue's chunk); 49 kB until #2306 gave the queue the crowded city's way in, a card's line and button and the shadowed arrivals' header, with the window and the list in chunks of their own, when `main` stood at 47.9 kB and the branch measured 48.82 kB on CI's gzip (49.01 kB on the mini PC's zlib-ng); 51 kB until #1751 gave the queue the card that asks where a famous work is shown, with its search for the place, when `main` stood at 50.85 kB, 150 B under the line, and the branch measured 51.01 kB, so the line moved with the measurement |
| map worker chunk, gzip (`size-limit`) | error | 152 kB | 144.4 kB measured with maplibre-gl 6.23.0 (#3111) + ~5 % — the one payload Lighthouse's resource summary does not see. It was 142 kB over 135.2 kB with 6.8.0: the worker grew about 9 kB gzip (505.96 kB raw against 486.8 kB) with the releases between, while the entry chunk (190.46 kB) and the map library chunk (270.53 to 270.11 kB) did not move |
| stylesheet, gzip (`size-limit`) | error | 11.5 kB | 10.6 kB baseline + ~9 % |
| `resource-summary:script:size` | error | 620 000 B | 562 066 B transferred — every script the page loads at startup, whatever its chunks are called (+ ~5 %; was 925 000 B until #643). The admin screens' endpoints then grew the startup chunk week by week, to 589.8 kB on every page of the CI lane (#1862's run, 2026-10-22) and 590 021 B locally: a function the generated client defines stays in its module's chunk wherever it is called from. Since #1850 the `admin` operations are a module of their own that only the admin screens load, and the lane measures 586.9 kB on each of its four pages. The line stayed: it was already within 1 % of the page, and a saving smaller than its headroom earns no ratchet. It was 590 000 B until #2010 credited UNESCO's description wherever it is shown (CC BY-SA 4.0 asks for the credit on every surface that shows the text): `perf:local` then measured 590 476 B on each of its four pages on 2026-10-25, and the line moved with the measurement, as the admin panel's did for #1613, rather than refusing the next feature for a margin of bytes. It was 600 000 B until #2224 gave Discover a crowded city's tail and the fame order of a kind's list: `perf:local` measured 599 432 B on `main` on 2026-11-01, 568 B under the line, and 600 241 B on the branch on each of its four pages, the tail's read with the subregions and its rows in the list's window being Discover's, which the entry chunk carries. Splitting Discover out was measured before (above) and grows what the page loads, so the line moved with the measurement. It was 610 000 B until #2652 drew an area as its outline and a line as itself on both experience maps: the CI lane measured 609 943 B on `main`, 57 B under the line, and 611 796 B on the branch on each of its four pages. That drawing is the startup chunk's growth (§ the startup shared chunk's row above), and a lazy chunk for it was weighed there and is no saving, so the line moved with the measurement. The line stayed at #3658, whose heat in steps and rows read by view took Discover to 621 004 B in CI and, once the full-size picture and the setup steps were chunks of their own (`LazyPictureLightbox`, `SetupInstructions`), to 620 053 B in `perf:local`. The map itself then became a chunk (`RegionMapVT`, 42.6 kB raw), which Discover and the pages of text load without: with what the two maps share kept in one file (§ The shell's shared code in one chunk), Discover's scripts are 10 kB, gzip, under `main`'s on one machine's builds. The map screen asks for it as it mounts, beside the world views the map waits for anyway (`MainDisplay`). An open place's page as a chunk was weighed beside it and saved Discover 0.9 kB, since Discover draws most of its parts. |
| `resource-summary:stylesheet:size` | error | 12 100 B | 11 503 B, the app's CSS with the `@font-face` rules in it (#653; 13 000 B over 12 377 B before, when the Google Fonts stylesheet was a second one) |
| `resource-summary:font:size` | error | 58 000 B | 55 300 B, the two Latin faces the first paint drew (Figtree and Syne, served first-party since #653); since ADR-0324 a first paint in English draws three files of two faces, 34 332 B of Alegreya Sans and Atlas Serif together, so the measured size is under the line, and the line waits for a measurement before it ratchets. No `third-party` line beside it: on the fixture that row is 34 / 35 requests, every one the stack's own backend and tile server or the OpenStreetMap basemap, so a budget there would gate the stack's shape |
| a page with no line of its own: `requests-except:openfreemap.org:size` | error | 715 000 B | 685 827 B on the map view on #2312's head, the heavier of the two, + ~4 %, then the region and card pages' line too (#2290). Everything the page fetched but the basemap, OpenStreetMap's tiles then, which held to within 5 B: 684 187–684 192 B on the map view and 681 426–681 431 B on Discover across nine CI runs on three heads with one frontend (603 342 B of script, #2257, #2267, #2271, 2026-11-03) |
| a page with no line of its own: `requests-except:openfreemap.org:count` | error | 54 | 42 requests on the map view on every one of those runs, under the count line the page carried before (#2290), a quarter of headroom — an N+1 shows up here as tens |
| a page with no line of its own: `resource-summary:total:size` | warn | 845 000 B | 804 243 B on Discover, the heaviest of twenty-one CI runs on 2026-11-03, its 25 basemap tiles included (+ ~5 %). Read, not gated, since #2290: on one frontend the tiles weighed 120.9–122.6 kB, and on #2285, which changed no frontend file, the total reached 805 304 B and failed the lane at the error line of 805 000 B, which it carried until then over 765 698 B (1 140 000 B until #643) |
| a page with no line of its own: `resource-summary:total:count` | warn | 67 | 52 / 53 requests on the map view / Discover, 12 / 25 of them tiles, with the quarter of headroom; an error line of 54 until #2290, over 42 / 43 once an anonymous read stopped paying a preflight (#1542) |
| `largest-contentful-paint` | error | 2 000 ms | 1.33–1.49 s on the CI runner (1.38 / 1.39 s locally); network-simulated, so the least noisy timing |
| `total-blocking-time` | error | 300 ms | 0–128 ms on the CI runner (229 ms locally, quiet); the noisiest number the lane has, hence the widest headroom |
| `cumulative-layout-shift` | error | 0.02 | 0.001–0.006 / 0.000 on the CI runner |
| `interactive` | error | 2 500 ms | 1.33–1.64 s on the CI runner (1.90 / 1.59 s locally) |
| `categories:performance` | warn | 0.8 | informational — the composite score moves ±5 points on identical hardware and is not a gate |
| map root `/wv/9001`, its own lines: `requests-except:openfreemap.org:size` and `:count` | error | 880 000 B, 84 | 836 311 B on 67 requests on #3714's head on CI (+ ~5 %, and the quarter of headroom on the count), 153 kB of it eleven tiles of the relief, which is ours to serve and so counts (§ The drawn ground) |
| map root: `resource-summary:total:size` and `:count` | warn | 880 000 B, 84 | the same figures and the same lines as above: the map asks OpenStreetMap's tile server for nothing now, so all it fetches is what the lines above count |
| map root and card page: `categories:performance` | warn | 0.6 | 0.65–0.66 and 0.68–0.69 over three runs each on #3714's head on CI; the score is mostly the blocking time above, and is no gate |
| map root: `total-blocking-time`, `interactive` | warn | 1 850 ms, 3 500 ms | the globe is drawn in software here, so both follow the processor CI happens to give. The same page code took 1 290 ms and 2.87 s on one with a `benchmarkIndex` of 3 470, and 2 222 ms and 3.82 s on one of 2 400 (#3714). A limit loose enough for the second would let a third more work through on the first, so the lines that hold are the bytes and the requests, which no processor changes. Judged with a graphics chip instead (#3692) |
| region page and card page: `resource-summary:font:size` | error | 83 000 B | 78 885 B on each of six runs of #3872 on CI (+ ~5 %). It was 126 000 B over 119 411 B (#3714): the fixture's region opens near enough for the names of streets and rivers |
| region page `/wv/9001/r/9001` and card page `/wv/9001/r/9001/e/9001`: `requests-except:openfreemap.org:size` | error | 772 000 B | 735 597 B on the region page on #3872's head (+ ~5 %). It was 812 000 B over 772 848 B on the card page on #3714's head, 119 kB of it letters and 17 kB a tile of the relief, and before that 715 000 B over 682 912 B, the heaviest of eighteen CI runs on #1641, #1644 and #1646 (+ ~5 %): everything the page fetched but the OpenStreetMap basemap, which held within 5 kB |
| both pages: `requests-except:openfreemap.org:count` | error | 57 | 42 / 45 requests on the region / card page, the same on each of three CI runs on #1900, with the shells' quarter of headroom over the heavier. Was 105 over 44–122: the map flew to the region from the whole world and fetched Martin's vector tiles at every zoom the animation rendered; it now frames the region at once, and fetches the tiles of zoom 1 and of the region's zoom only (#1842) |
| both pages: `resource-summary:total:size` and `:count` | warn | 772 000 B, 57 | the same figures and lines as above, since no run fetches the basemap (#2351). It was 1 065 000 B and 79 over 1 006 525–1 011 773 B on 60 / 63 requests on the region / card page on each of three CI runs of #1900, the basemap's 18 raster tiles included (+ ~5 %, and the quarter of headroom on the count). Was 2 200 000 B and 145 over 1 365 877–2 317 656 B on 108–132 requests, while a flight into the region fetched 34–52 tiles (#1842). Read, not gated, while the basemap is a public server's |
| both pages: `largest-contentful-paint`, `total-blocking-time`, `interactive` | warn | 2 000 ms / 430 ms on the region page and 850 ms on the card page / 2 500 ms | TBT 295–340 and 654–713 ms on #3714's head on CI, where the atlas is drawn in software. Before it: LCP 0.93–1.30 s, TBT 125–304 ms, TTI 1.51–1.78 s on the CI runner across #1641 and #1644. `error` once more CI runs show where they sit |
| region page: `cumulative-layout-shift` | warn | the shells' 0.02 | 0.011 on the CI runner, 0.001–0.017 on the mini PC |
| card page: `cumulative-layout-shift` | error | the shells' 0.02 | 0.00005 on each of three runs on the mini PC, where main measured 0.259–0.309 (#1639) |

The local run has its own file, `frontend/perf/lighthouse-budgets.local.json`.
Since the relief (§ The drawn ground) the map's pages have lines of their own in it,
1 425 000 B and 94 requests for the map root, 1 357 000 B and 84 for Europe, 1 875 000 B
and 78 for the Prado's card, and warnings for the time each blocks (3 000, 2 050 and 1 850 ms).
Europe's bytes, both pages' counts and their times were lowered to the runs of 91683f007 on
2026-12-31 (+ ~5 % on bytes, a quarter on the rest), from 1 411 000 B and 88, and from 102.
Before that the last two pages came down from
1 550 000 B and from 2 285 000 B and 131 once the list left most of its rows' cards to be
read apart (#3718): the runs of 2026-12-28 on #3742 measured 1 343 918 B and 1 785 861 B. A page with no line of its own
keeps the lines the map root had. The figures before the relief: the file came
with the same script and stylesheet lines, a font line at 85 000 B — the
real catalogue's names reach past Latin-1 (Łódź, Plzeň), which fetches each
family's Latin Extended file beside the Latin one, 80.3 kB for the two — a
total-size line at 1 015 000 B
(the map root's 967.2 kB on 2026-11-01 plus the usual 5 %. The line was
965 000 B from the root's 916.9 kB — 562 kB of script at startup, then the
favicon of #648 and the map's own tiles; on 2026-10-16, with the favicon cut
to 2.5 kB, the page measured 939.6 kB, its saving outrun by what the page had
gained, so the line stayed. It moved on 2026-11-01 (#2233) when the page
measured 967.2 kB: the crowded city's tail (#2225, ADR-0172) put 3.7 kB of
script in the entry chunk, and the root's data had grown with the catalogue.
A lazy chunk for the tail was built and measured twice first and is no
saving: Rolldown re-partitions the shared startup chunks around it, so the
startup set lost 0.7 kB at best while the entry row grew. What the visitor
gets for the bytes is the tail: a crowded city's lesser places a click away
and a shadowed search answer that opens, which the root page's own code
carries because the region list has no lazy boundary) and a request count of
60 as errors, the region and card pages' own byte lines (1 280 000 B and 58
requests for Europe, 2 025 000 B and 104 for the Prado's card: their
heaviest runs + 3 %, and the shells' quarter of headroom on the counts;
1 140 000 B and 1 585 000 B until 2026-10-25, when the run after #2010
measured 1 161 038 B and 1 604 673 B — Europe's list had grown to 1 977
places as the new kinds filled, and #2010 added about 3 kB to it, each
place's description source and whether it is an adaptation; the card's was
1 685 000 B until 2026-12-22, when the runs on the new database measured up
to 1 694 530 B: Famous people's places (#1884) had put 586 of its 612 places
in Europe, and Europe's locations answer grew from 360 to 373 kB, which is
what draws them as pins; and 1 780 000 B until 2026-12-24, when the run on the
wide place page measured 1 863 105 B: the Prado's photograph is asked for at
960 px rather than 330, 189 kB instead of 34, because the panel that shows it
is up to 640 px wide. The line is 5 % over that run less the 23 kB of tiles of
the whole world, which the map no longer asks for on its way to a region;
and 1 220 000 B and 1 930 000 B until 2026-12-26, when `main` measured
1 267 595 B on Europe and the list cut to the best known 1 259 936 B, and
1 981 509 B on the Prado's card: a run had brought houses of famous people,
and what each person did there takes 42 kB of Europe's list and their
portraits 35 kB. The wall of photographs (#878) measured 1 240 438 B and
1 964 025 B the same day, with Discover's code out of the entry chunk, and both
lines are 3 % over it, the 68 kB of coordinates in the list's rows, which
Discover reads, included),
and every timing at `warn` set wide for a laptop (LCP 2.5 s,
TBT 1.2 s, CLS 0.02, TTI 3.5 s, score 0.5): the local run's bytes gate, its
timings inform. Every one of these lines was set on the database the dev stack
held before 2026-12-15. The database built fresh from the schema that day
(#2129) holds another catalogue under the same pages, so its first run is
read against these lines, and a line it crosses moves by the rule below, with
what grew named.

That total-size line has come down twice in a week — 2 350 000 B →
1 440 000 B when the backend started compressing (#650), and → 1 180 000 B
when the map root stopped reading every leaf region (#649) — which is the
ratchet doing what it is for: each saving becomes the floor. It went up
to 1 255 000 B, with the byte lines beside it, when maplibre-gl 4.7.1
was replaced by 6.8.0 (#849): the 4.x line carries a critical advisory and
no patched release, and the 6.x build is 96.6 kB gzip larger — the map
library the visitor gets is one without the sanitizer bypass, and every
other line of the ratchet stayed where it was; and again on 2026-11-01
(#2233), as the parenthesis above records. The CI lane's
own total was left alone both times (1 050 000 B then, 1 140 000 B
since the maplibre-gl 6 bump). Its fixture is one region
("Testland", `backend/src/db/seed/e2eFixture.ts`) and its responses sit
below the compression threshold, so the first change moved its total by
200 bytes and the second removes a one-row read; a budget is lowered by a
measurement, not by a change elsewhere that ought to have moved it. Both
totals then came down together with the script lines, when the admin
screens left the entry chunk (#643): the local one from 1 255 000 B to
965 000 B, the CI lane's from 1 140 000 B to 805 000 B, each from a
measured run.

**Where a limit comes from.** A limit answers how long a traveller waits, so each has a goal
worked out from a published time, and the line in the file is never looser than the page needs today.

| What a traveller waits for | Goal | Where it comes from |
|---|---|---|
| the main content | 2.5 s, poor over 4 s | [Core Web Vitals](https://web.dev/articles/defining-core-web-vitals-thresholds), three visits of four |
| an answer to a press | 200 ms, poor over 500 ms | the same page |
| nothing jumps | a shift of 0.1, and we hold 0.02 | the same page |
| the page is usable in 3 s | 1 258 kB in all, 650 kB of it code | [The Performance Inequality Gap, 2026](https://infrequently.org/2025/11/performance-inequality-gap-2026/): 9 Mbps, 100 ms, a Galaxy A24 and an HP 14 laptop, a page that is half code |
| the page is usable in 5 s | 2 411 kB in all | the same page |

The last two are one author's model and no standard. Held against the pages (`perf:local`,
91683f007, 2026-12-31, medians of three), with the 144 kB of the map library's worker added, which
Lighthouse does not see:

| | code | in all | goal in all | over it |
|---|---|---|---|---|
| the world | 728 kB | 1 514 kB | 1 258 kB, 3 s | 256 kB: the worker, and the region tiles a traveller presses from the globe |
| Europe | 753 kB | 1 437 kB | 1 258 kB, 3 s | 179 kB: the worker, and a part of the list of 5 000 places |
| the Prado's page | 753 kB | 1 936 kB | 2 411 kB, 5 s | under it, but the streets of an outside host come on top (§ What each page downloads) |

So the code is 78 to 103 kB over the 650 kB of three seconds. More than half of it, 416 kB, is the
map library with its worker. The lane's script line of 620 000 B leaves the worker out, so its part
of the goal is 506 kB. That line, and the total of a page over its goal, are therefore temporary:
they may only come down. How long the screen may be busy is judged on a traveller's machine and
not by these lines: the maintainer accepted the phone's figures on 2026-12-31 (§ Against a real
phone), and an application of its own is planned for phones.

The rule:

- **A budget sits just above the last measured baseline.** Bytes get about
  5 % of headroom — a routine feature moves the chunk by a kilobyte or two,
  a new dependency by tens to hundreds, and the budget is there to catch
  the second, not to be re-set by the first every other week. Timings get
  the headroom the runner's own noise needs: they are calibrated on the CI
  runner, not on a laptop, at roughly the 90th percentile of the runs
  observed there, rounded up.
- **Lowering a budget is a deliberate pull request** — after a change that
  earned it, with the new baseline recorded here.
- **A budget is raised only with the maintainer's word, given before the merge.**
  Between August and 27 December 2026 the lines went up 47 times and down 21,
  mostly in small steps after a new feature. So the pull request first says what grew, by file, and what was tried against it with its
  measured gain, in this order: leave it out, fetch it where it is needed
  (`codeAhead`, `lazyChunk`), split it from what every page loads, take
  something else out of the same file. It then says what a traveller gets for
  the rest. "The gate went red" is not a reason, and neither is a line that
  stands close to the page.
- **Code moved between two chunks is no raise** where the scripts of the page
  do not grow: the two `size-limit` rows move together, by the same bytes, and
  the pull request shows the page's sum before and after.
- **A bump of the lane's tools re-measures the baseline before its pull
  request merges.** Lighthouse revises its scoring between majors and a
  Chromium release changes what a long task costs, so a budget that turns red
  or gains headroom on a `lighthouse` bump or on a new Playwright image
  (`frontend/Dockerfile.e2e`, which carries the Chromium) is the tools'
  doing, not the code's. Every result's page line names both
  (`Lighthouse 13.4.1, Chrome 145.0.…`, written by `toolVersions` in `scripts/lighthouse-summary.mjs`),
  and a budget moved on a bump says so in its "Set from" cell (#656). The
  baselines in the table above were measured with Lighthouse 13.4.1 driving
  the Chromium of `mcr.microsoft.com/playwright:v1.58.2-jammy`.
- **No run fetches the basemap** (#2351). OpenFreeMap serves everybody for
  free, which no test run should lean on, so every headless
  runner launches Chrome with its host
  unresolvable (`withoutUnservedBasemap`, `frontend/tests/unservedBasemap.mjs`),
  as the Playwright specs do. A request fails on the machine with
  `net::ERR_NAME_NOT_RESOLVED` and brings no bytes, and the maps draw the
  regions over a plain ground (ADR-0343). Everything else a page loads is what a
  reader loads, so since #2351 a page's total is what the repository serves.
  The map root asks for no basemap at all: its streets come in from zoom 8.
- **A byte line gates what the repository serves.** A page that may draw
  the basemap is gated on everything else it fetched
  (`requests-except:openfreemap.org:size` and `:count`), and its total is
  read at `warn`. The lines were set while the lanes still fetched the tiles,
  because a visitor pays for the tiles but a public server renders them; the
  total's `warn` line of a page with no line of its own still carries the tiles'
  bytes as margin until it is next measured. Every page of the CI lane is gated so
  since #2290 (the region and card pages since #669). On the pages at
  world zoom the tiles moved by up to 1.7 kB between runs of one head, while
  what the app served moved by 5 B, so a line on the total left 0.1 % of
  headroom that the tiles alone could spend. The lines without the basemap
  stand 4.3 % over the heaviest run measured (685 827 B), as other byte
  lines stand about 5 % over theirs. The totals of the map's pages are measured
  without the tiles now, which no run fetches since #2351, so they say the same
  as the lines beside them. The local
  run keeps its total lines: there the root's line stands 47 kB over the
  page, and its tiles moved by 0.3 kB across the three runs of `perf:local`
  on 2026-11-03 (50.8 kB on the map root).
- **Bytes are `error` from the day they are set.** They are deterministic.
  **Timings start at `warn`** when a page is first measured and move to
  `error` once CI runs have shown where they sit — a timing budget copied
  from a developer's machine gates on the wrong hardware. The map view
  went through exactly that on the pull request that added the lane:
  first run at `warn`, budgets set from its numbers, second run at `error`.

When the gate goes red, read the report before touching the budget:
`frontend/lighthouse-report/` (locally) or the `lighthouse-report` artifact
(CI) holds every run's HTML, which names the element behind the LCP, the
long tasks behind the TBT and the request behind a byte budget.

## Known breaches and gaps

Filed, and linked here so the baseline is read with them in mind:

- #551 — the region tile LOD ladder: a z3 tile costs hundreds of
  milliseconds of Postgres time for a few kilobytes. The first known breach
  on the backend side; the probe's row for `tile_world_view_root_regions/3/4/2`
  is its number.
- #560 — island specks survive simplification and bloat cold tiles.
- The map's first screen blocks longer than before its redesign on a machine that draws in
  software, as the lanes do. With a graphics chip the two are alike (§ The drawn ground), and the
  phone's difference is accepted (§ Against a real phone, #3692). For the world layer's part (#910)
  three causes were ruled out: the bytes, the transport and the number of points.
- #557 — closed by ADR-0043: every picture a run writes is a Commons file,
  sized by Wikimedia's own CDN through `Special:FilePath?width=`, where four in
  five used to be the World Heritage portal's originals of up to 40 MB behind a
  third-party resizer. A database that predates it keeps its portal URLs — the
  drawing side refuses them, so those cards show nothing — until *Fix pictures*
  is pressed in the admin panel; on the dev database that was 2026-09-01. Still not visible in the fixture-backed Lighthouse run
  (three experiences, no pictures), which is one reason the fixture's numbers
  describe the shell.
- The region's list and what its rows are drawn with: since #3718 the list carries
  the line, the picture and its credit of the 60 best known places with a picture and of those
  drawn by words alone, and the rest are read as the list is scrolled (`docs/tech/experience-map-ui.md` § The
  list renders the rows in view). Europe's list of 2026-12-28, 5 000 rows with
  brotli at quality 4: 501.7 kB whole, 293.9 kB so, and about 4 kB for a portion
  of 60. The statement takes the same 300 ms.
- The unpaged region list: `WHOLE_REGION_LIMIT = 5000` rows in one read
  (`docs/tech/experience-map-ui.md` § Shared state model); the probe's
  by-region row is what that costs on Europe today. Compression made those
  rows four times cheaper to ship and did not make them fewer, or make the
  browser's work of parsing them smaller. #657 took out of the list's rows
  and the locations batch what only an open card reads, which the card now
  asks of the place's own reads. Europe on the Administrative world view
  (region 2428) on 2026-12-16, read through the controllers with brotli at
  quality 4:

  | read | before | cards' fields out | file pages, decimals, own pins out |
  |---|---|---|---|
  | the list, 5 000 rows | 708.6 kB | 522.8 kB | 428.9 kB |
  | the locations batch, 11 114 pins | 539.7 kB | 490.1 kB | 338.1 kB |
  | the list whole, 7 944 rows | — | 810.2 kB | 661.8 kB |

  The second step leaves a credit's file page out where it is the Commons
  page of the picture, which the web derives, sends coordinates to six
  decimals, and leaves out of an object's own pin what its row says. The
  region holds 7 944 places a list shows, so a 5 000-row ceiling still cuts
  it, to the best known. Read whole, the list would put Europe's
  page past its byte budget, so the ceiling stays where it is until the list is
  paged. It cuts the list of every kind, which says so above its rows
  (`CutListLine`); a link to a card past the cut opens it from its own kind's
  list (`useCardPastTheCut`). A kind chosen is
  read for itself (`useRegionList`), and the largest of Europe's, 4,190 places of worship on 2026-12-23,
  fits under the ceiling (#3410).

What the lane does not measure, by design or not yet:

- **Field data.** Everything here is lab data on one machine class; there
  is no real-user monitoring, and there is no production host to attach
  one to (#585).
- **A real phone or laptop.** The slow devices are played by a browser. The
  phone was checked against a real one once (§ Against a real phone), the laptop
  never, and no lane that judges a change measures them (§ A slow phone and a
  slow laptop, played).
- **A loaded region, in CI.** The fixture is three experiences; the lane
  sees the shell. The local run sees the real catalogue on one machine;
  #647 brings production-like data to CI (a scaled fixture on pull
  requests, the golden dump nightly).
- **The screen in use, in a gate.** A click, a hover and a drag are measured
  by hand (§ The map screen while it is used), and no gate holds them yet.
- **Whether the API is still compressed, in CI.** The fixture's responses
  are below the threshold either way, so removing the middleware would not
  move a single number in the CI lane. The backend's unit tests are what
  hold that; #647's production-like data would put it back inside the lane.
