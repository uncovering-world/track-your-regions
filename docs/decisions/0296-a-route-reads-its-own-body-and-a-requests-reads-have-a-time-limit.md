# ADR-0296: A route reads its own body, and a request's reads have a time limit

**Date:** 2026-12-22
**Status:** Accepted
**Issue:** [#3388](https://github.com/uncovering-world/track-your-regions/issues/3388)

---

## Context

The API Security Top 10 asks what one request may cost the server (API4). Two answers were "as much as
it likes":

- **The body.** One JSON parser stood in front of every route and took up to 50 MB, before the route's
  limiter and before the caller was known. The size is one admin import's. Measured on Node 22 on
  2026-12-22, 48 MB of small objects held the server's one thread for 0.65 s and took 290 MB of memory.
- **The database.** Only the geometry computations set a `statement_timeout`. An ordinary read had
  none, and the pool's twenty connections serve everybody, so twenty slow reads stop the rest.

[ADR-0071](0071-a-route-is-declared-once-and-its-middleware-follows-from-the-declaration.md) already
builds every route's middleware from its declaration, in one order.

## Decision

1. **The registry reads a body, and only for a route that declares one.** It does so after the limiter,
   the caller and the cache header, which puts one step into the order of ADR-0071 decision 2. A route
   that declares none never reads what it is sent.
2. **A body holds at most 1 MB.** A route that needs more says how much and why (`bodyLimit`), and the
   router refuses an empty reason. Six do, all of them an admin's: the import of a world view (50 MB),
   four that take a shape at the divisions' full detail (50 MB) and the one that takes a reference map
   as text (15 MB). Past the limit the answer is 413, and it names the limit.
3. **A limiter that decides by the body runs once it is read** (`bodyLimiter`), and only where the caller
   is known by then. There is one, the extraction's answer.
4. **Apple's sign-in answer is the one form.** The route says who posts it (`foreignForm`), as Google's
   callback says it of its query. No other route parses a form.
5. **What a `GET` reads is cancelled after 30 seconds a statement, and answered 503.** The registry marks
   the handler's work, and the pool hands marked work a connection of a second pool, opened with that
   `statement_timeout`. No controller names a pool. The mark ends with the handler, so a job it started
   and left running is not held to the limit.
6. **Everything else keeps its own time.** The writes, the runs, the builds, the computations and the
   streams use the first pool, which sets no limit. An admin's read over a whole world view or the whole
   catalogue says why it takes longer (`longRead`), and only an admin's route may say so. Three do: the
   catalogue checks, whose slowest statement took 25 s, and the two coverage reports of a world view,
   which took 20 s and 85 s over 3,831 regions.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A lower limit on the one parser, with the large routes mounted before it | The body is still read before the caller is known, and the order in `index.ts` decides what a route's own declaration should say. |
| `statement_timeout` for the whole database or for its role | The runs, the builds and the computations take minutes in one statement. Each would have to lift the limit, and the one that forgot would fail after an hour of work. |
| `SET LOCAL statement_timeout` around every read | Each single query becomes a transaction of three round trips. |
| A second pool that the controllers import by name | More than a hundred reads would each have to choose, and a new one that chose wrong would look the same. The registry already knows which request is a read. |
| Cutting the answer off in Express after a time | The client is answered, and the statement goes on holding its connection, which is the thing in short supply. |
| One limit for the writes too | A re-match takes up to 130 s in the request that asks for it, and every write that takes long is an admin's or a curator's. |

## Consequences

**Positive:**
- A stranger's request costs at most one megabyte of parsing and 30 seconds of a connection a statement.
- Slow reads can no longer take the connections the writes and the runs use.

**Negative / Trade-offs:**
- The backend may hold forty connections and not twenty. With the dump worker's twenty and the tile
  server's twenty that is eighty of PostgreSQL's hundred.
- The limit is a statement's. A handler that sends ten slow statements in turn is held ten times over,
  and the limiters answer for that.
- A read that grows past 30 seconds with the catalogue starts to fail with 503. On the development
  catalogue on 2026-12-22 the heaviest reads open to a visitor (every point of the world map, every
  region of a view, a search) answered within 0.3 s and a curator's review queue within 0.6 s. The
  slowest admin's read outside the three was the editor's search over the divisions, up to 12 s on a
  busy machine.
- A refused large body is still received and thrown away by Node, since the connection stays open.

## References

- Narrows: ADR-0071 decision 2, whose order gains the reading of the body
- Related docs: `docs/tech/development-guide.md` § API Layer, `docs/tech/rate-limiting.md`
- PR / issue: #3388, #3011
