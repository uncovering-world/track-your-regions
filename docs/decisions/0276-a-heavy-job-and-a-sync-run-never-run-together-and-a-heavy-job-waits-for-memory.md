# ADR-0276: A heavy job and a sync run never run together, and a heavy job waits for memory

**Date:** 2026-12-21
**Status:** Accepted
**Issue:** [#3285](https://github.com/uncovering-world/track-your-regions/issues/3285)
**Extends:** [ADR-0195](0195-every-copy-built-from-a-dump-updates-itself-and-no-swap-lands-under-a-run.md)
decision 2 (the swap lock gains a fourth party).
**Narrows:** [ADR-0122](0122-a-world-views-geometry-computation-runs-in-the-dump-worker-beside-its-builds.md)
decision 3 (a computation may wait for memory a build holds). The maintainer handed this issue's
resource decisions to the dev stack's keeper, which accepted the narrowing and the floors on
21 December 2026, the Wikidata copy's floor raised to 12 GB on its measurement of build 13.

---

## Context

On the night of 20 to 21 December 2026 a places pass and the OpenStreetMap layer's weekly
self-queued update ran together on the development host: 28 GB of RAM, 8 GB of zram. The update cut
the planet with `osmium`, its parts side by side. The host thrashed for nine hours, and the kernel's
OOM killer never fired. Postgres went down, and its crash recovery emptied every UNLOGGED copy: the
Wikidata subset, English Wikipedia's structure and the redirects. Every later sync failed until the
subset was built again.

Nothing held either job back:

- **The swap lock** (`swapGuard.ts`, ADR-0195 decision 2) keeps a kept copy from being swapped in
  under a run. The build itself started whatever ran.
- **A run's start** waited only for a swap under way, a few seconds at most.
- **The dump worker** runs builds and a world view's geometry computation side by side
  (ADR-0122 decision 3), whatever else the host is doing.

Each of these jobs is among the heaviest the host runs. A places pass's backend measured 1 to 1.5 GB.
An `osmium` extract over the planet once reached 18 GB. A copy's build has Postgres build indexes
with 2 GB per maintenance worker.

## Decision

**1. A heavy job and a sync run never run together, and whoever holds first goes on.** A heavy job
is a dump build or a world view's geometry computation. A run is a sync run, a dry run or a pass.
A verify of a dump's file is no heavy job: it reads and checksums the file and loads nothing into the
database. It holds no work lock and waits for no memory, so no run waits hours for the download of
the 156 GB entities dump.
- **A heavy job's start** takes the swap lock alone, as a swap does. Where no run is alive, it takes a
  work lock of its own and lets the swap lock go. The work lock is an advisory lock keyed by the job's
  ledger row (`BUILD_AT_WORK` or `COMPUTATION_AT_WORK` with the row's id, `heavyJobs.ts`), held on a
  client the job keeps until it ends. While a run is alive or a pass holds the copies, the job lets the
  swap lock go and asks again every 30 seconds.
- **A run's start** holds the swap lock shared while it writes its log row, as before. It writes none
  while a work lock is held, and asks again every 15 seconds (`openWhenHostIsFree`). Each kind of a
  pass starts that way, so a pass that started first holds the swap lock shared, and no heavy job
  starts between two of its kinds.
- **A run already alive is never blocked by a job queued after it.** The job asks after the run's row
  is written, sees it, and waits.

**2. A build lets its work lock go while its swap waits for a run.** A pass that waits for a build to
end holds the swap lock shared, so the build's swap would wait for the pass. The build's heavy part is
done by then. It takes its work lock again when the swap comes, holding the swap lock alone with no
run alive, so readership's build goes on to its next month without a run beside it. No wait goes in a
circle:
- a run waits only for a work lock,
- a heavy job's start waits only for runs and the swap lock,
- a swap waits only for runs and the swap lock, and holds no work lock while it waits.

**3. A heavy job waits for its floor of memory.** Before the swap lock, the job reads `MemAvailable`
from `/proc/meminfo`, which a container shares with its host. It waits while that is below the floor
the job declares (`hostMemory.ts`). The floors are named in one place:

| Job | Floor | Why |
|---|---|---|
| A cut of the OpenStreetMap layer (a keep, a sample, a trial) | 12 GB | `osmium` over the planet, then osm2pgsql with 4 GB of node locations |
| A build of the Wikidata copy (a keep, a sample, a trial) | 12 GB | The database's own memory: build 13 on 21 December 2026 took Postgres from 0.4 to 16.6 GB and 5 GB into swap, from 15–17 GB available at its start, while the worker held under 1.8 GB (`docker stats` every 15 s). The worker's container limit does not hold memory the database uses |
| Any other build (redirects, the Wikipedia page table, readership) | 6 GB | The database builds the copy's indexes, 2 GB per maintenance worker |
| A geometry computation | 4 GB | The unions run in the database, one region at a time |

No floor is a job's whole peak. The idle development host had 16.8 GB available on 21 December 2026.
A floor above that would hold its job back for good. A system with no `/proc/meminfo` waits for no
memory.

**4. A wait is seen, and a cancel ends it.**
- **A build's row** says what it waits for: *Waiting to start until the run of Monuments & memorials
  ends*, or *until the host has 12.0 GB of memory available*.
- **A computation's status** says the same without naming a run or the host's memory, since anyone
  may read it: *Waiting to start until the host has enough memory available*.
- **A run's card** names the work: *Waiting to start until the dump worker finishes: OpenStreetMap
  layer (a build)*.
- **The logs** say so whenever what a job or a run waits for changes: the worker's under
  `[Heavy jobs]`, with the memory figures, and a run's under its source's prefix.
- **A cancel** on the build's row, the computation's or the run's card ends the wait. A cancelled run
  has no log row.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| One advisory lock both sides hold for as long as they run | A run's start would block inside `pg_advisory_lock` for hours with nothing on its card, and a pass waiting for a build would hold the swap that build needs: a circle. |
| A build waits as a queued row, not a running one | The panel shows a queued row as waiting for the worker, not for what it waits for, and a cancel already reaches a running row through its heartbeat. A running row costs the one thing a queued row avoids: a worker restarted during the wait closes it, as it closes any running build. |
| Mark a working job on its ledger row | The heartbeat writes the row's progress every five seconds from the worker's memory, and could write an older mark over a newer one. A lock is exact, and goes with a crashed worker's connection. |
| A floor at each job's measured peak | 18 GB for the layer's cut is more than the idle host has, so the update would never start. |
| Memory limits on the containers alone | A limit keeps one runaway from freezing the host. Two jobs each under their limit can still meet, since the limits add up past the host's memory. The limits are the issue's second slice. |

## Consequences

**Positive:**
- A pass and the layer's update no longer meet: whichever comes second waits, and says so.
- A heavy job does not start while the host is already short of memory, whatever else holds it.
- A crashed worker holds no work lock, so no run waits for a job that is gone.

**Negative / Trade-offs:**
- **A run may wait hours** behind a build, where ADR-0195 expected a few seconds. A self-queued build
  may wait a whole pass.
- **A build that waits holds its row running**, so a restart of the worker during the wait fails it,
  as it fails a build that runs. A self-queued update failed that way waits for its next interval.
- **A computation may wait behind a build** while the build holds the host's memory under the
  computation's floor. Before, the two ran side by side whatever the host held.
- **The surroundings dry run** (`scripts/surroundingsDryRun.ts`) holds the copies the way a pass does,
  so a heavy job waits for it. It does not wait for a heavy job itself, since it writes no run's row.

## References

- Related ADRs: ADR-0195 (the swap lock), ADR-0106 (the dump worker), ADR-0122 (the computation in
  the worker)
- Related docs: `docs/tech/dumps.md` § A heavy job never runs beside a sync run,
  `docs/tech/experiences.md` § Sync orchestrator
- Issue: #3285
