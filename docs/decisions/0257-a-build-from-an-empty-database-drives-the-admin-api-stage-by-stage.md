# ADR-0257: A build from an empty database drives the admin API stage by stage, in a stack of its own

**Date:** 2026-12-13
**Status:** Accepted
**Built by:** #2076

---

## Context

A database built from the schema alone is filled by about a dozen actions an admin starts by hand:
GADM's load, the base-layer world view and its geometry, the countries of its leaves, eight dump
builds in the order each needs, the switch of the sources to the local Wikidata subset, the runs and
what follows them. #2129, the acceptance of the catalogue's move to its target model, rebuilds the
development catalogue that way, and a deployment's first start needs the same path with no clicks.
The actions take from seconds to most of a day each, and a build that stops part-way must not start
again from nothing.

Three questions decide how the path is built: through what each stage is started, what records how
far a build got, and how the command acts as an admin with no person signed in.

## Decision

1. **Every stage is started through what exists.** A stage runs the repository's own scripts
   (`db-migrate.sh baseline`, `db-cli.sh load-gadm` and `gadm-attributions`) or calls the admin API
   the panel calls, and waits on the reads the panel polls. No stage writes a table of its own or
   reimplements a service. Runs stay in the backend process that owns them, and dump builds and
   geometry computations in the dump worker.
2. **The build runs in a Compose project of its own.** Its project, container names, ports, database
   volume and data directory are its own, read from `BUILD_*` variables, and the development stack's
   names, ports and data directory are refused. Compose and the database scripts read the build's own
   environment file in place of the checkout's `.env` and `.active-db`.
3. **The record of a build is a file beside its stack.** `.build/<project>/stages.json` records each
   stage and the builds and runs each started, by id, so a rerun waits for one still going rather
   than start a second. It names the database it was kept for by Postgres's system identifier, so a
   volume made again is not read as the old one. No table holds it: the catalogue's tables are
   moving to the target model (ADR-0226), and the record describes a stack, not the catalogue.
4. **The command acts as the build's own admin account.** A script run inside the backend's
   container (`backend/src/scripts/buildToken.ts`) creates an admin with no password and no sign-in
   provider on its first call and prints a 15-minute access token for it. The build mints the next
   token before one ends and keeps it in memory. Running that script takes a shell in the backend's
   container, which already holds the database and the JWT secret, so the account opens no way in
   that was not already open.
5. **A build in a database of its own runs with the curation gates off.** It has no curator, so each
   gated source's gate is cleared for the runs and set back after them, as the keeper's refill does
   (`docs/tech/model-transition.md`, approved by the maintainer on 2026-11-18), and the stage's
   record says so. A deployment sets `BUILD_GATE=keep` and its gates stay as configured.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Call the services in a process of the build's own | A run would live in a process the backend does not know: the backend's startup closes such a run's log as orphaned (`closeOrphanedSyncLogs`), and the panel could neither follow nor cancel it. |
| A table of build stages | A new table in an area the transition has not moved (ADR-0226 regime), for a record of a stack that a database made again would lose with it anyway. |
| Sign in with a password | The password would have to be stored for a rerun hours later, or reset by another script; a token minted in the container needs no stored secret. |
| Publish what the gated kinds hold after the runs | It writes a curator's answer nobody gave, under the curator's writers; the gate off leaves the arrivals as a trusted source's are, which is what a database with no curator is. |

## Consequences

**Positive:**

- The build is the panel's path, so a stage changed in the backend changes in the build with it;
  the operations it calls are held to the OpenAPI document by a spec.
- A stopped build resumes at its last finished stage, and inside a stage at its last finished
  build or run.

**Negative / Trade-offs:**

- The build needs Docker and the stack's images on the machine; it cannot run against a database
  alone.
- The build's account is an admin row in every database a build filled, named on the runs it
  started.

## References

- Related ADRs: ADR-0041, ADR-0106, ADR-0122, ADR-0226
- Related docs: `docs/tech/first-run-setup.md` § Building the project in one command
- Issue: #2076
