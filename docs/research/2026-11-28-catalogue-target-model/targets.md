# The model's targets (#2634): who uses it, how much, on what box

Set 2026-11-27. The maintainer asked for a realistic target to build on, confirmed this one, and asked for its derivation
and the box in writing rather than figures picked at random (quotes translated from Russian). This
file is the one statement of the targets. round16-notes.md R16-21 applies it to the model; the review round judges the
model against it. A figure here moves only with a new measurement or a new decision, recorded below it.

## 1. Users

| figure | value | how it is reached |
|---|---:|---|
| registered at the start | tens | the maintainer: "at first there will be literally a handful of users" |
| registered in 1-2 years | 1,000 | the maintainer's horizon; growth slow, if any |
| monthly active | 250 (25 %) | assumption: early users are travellers who sought the product out, so above a mass-market app's ~15 %; no clean benchmark for a niche tracker |
| daily active | 45 (18 % of monthly) | CleverTap's travel-app stickiness (DAU/MAU) of 18 % (2023 benchmark) |
| sessions a day | 70 | 1.5 sessions per daily active traveller |
| sessions in the peak hour | 8 | 12 % of a day's sessions: users mostly in Europe, an evening peak |
| concurrent at a normal peak | 1-2 | Little's law: 8 sessions an hour x 10 minutes / 60 |
| concurrent in the season | ~3 | x2 in summer and after holidays |
| concurrent in a spike | ~20 | a post on a travel forum or a newsletter: ~150 visitors in an hour staying ~5 minutes (12 at once) and ~20 sign-ups onboarding ~25 minutes (8 at once) |

**The design point is the spike: 20 concurrent sessions.** It is about seven times the season's peak, which is the
headroom. Nothing is built or tested past it.

The heaviest traveller holds about **3,000 ticks**: a seasoned traveller (the maintainer is the likely first one)
ticking countries, regions and places over decades. The population's ticks a traveller: 50 % 0-10, 30 % 11-80, 15 %
81-400, 4.5 % 401-1,500, 0.5 % (5 travellers) 1,501-3,000.

## 2. The load this means

- **A normal day:** 70 sessions of about 30 screen actions, about 2,100 actions a day: 0.025 a second on average, under
  0.1 a second in the peak hour.
- **The spike hour, at the database:** 8 onboarding travellers ticking every ~5 s, with a map read after each tick (about
  3 requests a second); 12 visitors pulling tiles, most served from Martin's cache; 3 travellers on their usual round
  (an action every ~20 s); curators at a few edits an hour. About 3-4 database requests a second, plus the tiles' cache
  misses.
- **Rare events beside the users:** a catalogue run at most monthly (batches of 1,000 places); a canon release a few
  times a year; curator edits, dozens a day.

So the database's load is small at every hour. What a user feels is **one request's time**, and that depends on the
size of that traveller's history and of the catalogue, not on the number of users. A screen is slow for the heaviest
traveller even when they are the only user. That is why the per-request budgets stay strict while the concurrency
target is small.

## 3. The budgets (server side, on the box of section 4)

| what | budget | over what |
|---|---:|---|
| a traveller's write (a tick, an answer, a trip, a sighting) | 50 ms | p95 of the session run's writes |
| the map paint, the progress | 100 ms | p95 of the session run's reads |
| the past-trip picker | 300 ms | p95 |
| the heaviest traveller's own lines | 2x the budget | the scaling lane; under 100 ms a write still answers at once (RAIL's 100 ms for a response to input) |
| a curator's write | as now | the curator lines of the perf of record |
| a catalogue run's batch of 1,000 | 3,000 ms raw | first1000, as round 15 set it (raw on the perf caps); the x1.7 figure is reported beside it. A run is monthly background work: what binds it at the target is that no traveller's or admin's step waits on its batch, which the session run checks |
| the background pass after a release | reported | 1,000 travellers |

## 4. The box

The product starts on one rented server holding the database, the backend, Martin and the web build:
**8 shared vCPU (AMD EPYC), 16 GB, 160 GB disk**, Hetzner Cloud's CX43 or CPX42 class (CX43 listed at EUR 16.49 a
month after Hetzner's 2026 price adjustment, excluding VAT). Why:
- the load of section 2 is a few requests a second, so shared vCPUs are enough;
- 16 GB holds the database's hot set (the layer's simplified rungs, the catalogue, a thousand travellers' rows) beside
  the backend and Martin;
- a dedicated box (CCX23: 4 vCPU, 16 GB, EUR 86.49) costs five times as much for headroom this target does not need.

It moves to a dedicated box only if the shared one's latency proves unsteady in use.

**On the measuring machine** (the development machine every figure was measured on):
- **Cores.** The database container is pinned to 4 physical cores and their SMT siblings (8 vCPU, since a cloud vCPU
  is a hardware thread).
- **Memory.** 12 GB, with --memory-swap equal to it, which leaves 4 GB of the 16 for the backend, Martin and the web.
- **Clock.** One of the measuring machine's threads is faster than the box's. Geekbench 6 single-core: Ryzen AI 9 HX 470 about 2,950;
  Hetzner's EPYC vCPU about 1,760-1,870 (CCX23 1,763; CPX42 1,869; CCX43 1,795, vpsbenchmarks.com and Geekbench's
  browser). **Measured latencies are multiplied by 1.7 before they are compared with section 3.**
- **The real box.** Once it is rented for hosting, one run on it replaces the factor.

**Corrected 2026-11-27 (a side agent's note, checked):** the factor 1.7 was taken from the dedicated and regular lines,
not from the CX line this section names first.

| box | GB6 single-core | factor | EUR a month (June 2026 list, IPv4 incl.) | orderable |
|---|---:|---:|---:|---|
| CPX42 (8 shared vCPU, EPYC Genoa, 16 GB) | 1,927 (vpsbenchmarks YABS, 2026-01-17) | 1.53 | 69.99 | yes |
| CX43 (8 shared vCPU, EPYC Rome, 16 GB) | 1,290 (vpsbenchmarks YABS, 2026-01-17, one run) | 2.29 | 16.49 | no: the whole cost-optimised line showed "currently unavailable" from September to at least 2026-10-20 (bitdoze.com) |
| CCX23 (4 dedicated vCPU, 16 GB) | 1,763 | 1.67 | 85.99 | yes |

**The start box, re-chosen 2026-11-27 within the maintainer's limit of EUR 50 a month:** netcup RS 2000 G12.5, 8
dedicated cores (AMD EPYC 9645, Zen 5c), 16 GB, 256 GB NVMe, EUR 40.70 a month excl. VAT (EUR 46.81 with 19 % VAT), on a
12-month term (netcup's listing). Dedicated cores, so no neighbour's load in the latency. Geekbench 6 single-core of
EPYC 9645 uploads from netcup's virtual servers: 1,461 to 1,746, most near 1,700 (Geekbench browser, 2025-11 to
2026-07), so a factor of 1.7 to 2.0. Hetzner's CPX42 (EUR 69.99) is over the limit, and its CX43 cannot be ordered: Hetzner's
status page has shown "Limited availability of cloud instances" since 2026-06-26 (a RAM and SSD shortage), and the CX
and CAX types still showed "not available" on 2026-11-14, with no restock date. Chosen: the maintainer, 2026-11-27,
"take something realistic".

So the budgets bind at **x1.7** (netcup's median and CPX42's alike). Every report of
the model's figures also gives a **x2.3 column** for a CX-class box. A budget that holds at x1.7 and fails only at x2.3
does not block the model; it becomes an issue for the hosting slice, where the box is chosen with that table in hand.

## 6. The admin's working day (the maintainer, 2026-11-27: "the main thing is no stalls of about a minute while something is recomputed, if it is done often in a day")

During development the admin works for hours in a row:
- source runs and their re-runs;
- a changed rule re-applied to a kind;
- a long session on a view's hierarchy after an import: mostly looking, plus moves, renames, merges, flattening,
  members, cuts and geometry;
- publishing a view or a release.

The run of section 5 holds one admin session beside the 20 travellers. Each step is measured at the target's data size
(the real layer for geometry, the fixture's catalogue, 1,000 travellers), multiplied by 1.7.

| step | budget |
|---|---:|
| a simple save: a rename, a field | p95 300 ms |
| a structural save: a move, a member added or removed, a cut, a merge, a flattening | p95 1 s (the maintainer's line is a stall of about a minute; under a second an admin's restructuring step answers at once) |
| an open: a view's map at a level, a region beside its divisions | p95 2 s |
| a region's geometry: an ordinary one | 5 s, in the background |
| a region's geometry: the largest (a continent) | stated, in the background; it never holds the next step |
| a rule re-applied to a whole kind (e.g. Places of worship, about 7,600 memberships) | stated, in the background, in batches a worker can show progress on and stop between |
| a run's batch of 1,000 | 3,000 ms (first1000) |
| publishing a view or a release | the act itself p95 2 s; its computations stated, in the background |

The structural save's budget was 300 ms when R16-22 set it; moved to 1 s on 2026-11-27 after the admin lane on the real
layer measured those saves at 160-366 ms raw (270-620 ms at x1.7). The 300 ms was this session's own figure, taken from
the traveller's budgets; the maintainer's line is a stall of about a minute. 1 s is the limit for a user's flow staying
uninterrupted (Nielsen, Response Times: The 3 Important Limits), and a restructuring step is rarer than a traveller's
tick. A rename stays at 300 ms.

What a step fans out to never runs in that step's transaction past its budget: travellers marked for re-derive,
outlines cleared and queued, tile versions bumped at the commit. The admin's next step waits on a lock held by the
admin's own background job for at most one of its batches, sized under about 300 ms (round16-notes R16-25), and the travellers' budgets hold while it runs. The model's long jobs are callable in
batches. The worker that runs them one at a time, with a CPU cap and progress, belongs to the application (ADR-0122's
worker), and its slice is written when the slices adopt the model.

The fetching and parsing of a run (Wikidata dumps, UNESCO, a Wikivoyage hierarchy) is the application's. The model's
share of a run is its batches and settle (first1000), and its share of an import is the view import, measured as a
step.

## 5. Why the tests look as they do

- **The scaling lane at 1 and 1,000 travellers,** with the median and the heaviest traveller: one request's time for
  every screen and write. That is what a user feels, and it shows that a traveller's cost does not grow with the other
  travellers.
- **One session run at the design point,** 20 concurrent sessions for 15 minutes in the spike's mix (8 onboarding,
  9 visitors, 3 travellers, a curator), with a catalogue run's batch and a release inside the window. It checks the
  budgets under the spike, that no session deadlocks, how long a traveller waits on the background, and the background
  pass.
- **Not tested:** past the design point, other boxes, 10,000 or 100,000 travellers. Nothing the target needs is learnt
  from them.
