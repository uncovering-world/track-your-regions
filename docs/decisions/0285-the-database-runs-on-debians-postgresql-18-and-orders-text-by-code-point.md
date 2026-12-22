# ADR-0285: The database runs on Debian's PostgreSQL 18 and PostGIS 3.7, and orders text by code point

**Date:** 2026-12-22
**Status:** Accepted
**Issue:** [#2458](https://github.com/uncovering-world/track-your-regions/issues/2458), its last item

---

## Context

The stack ran `postgis/postgis:17-3.5-alpine`: PostgreSQL 17 and PostGIS 3.5. The tag was not pinned,
so the geometry library under it could change with any pull. Three things ask for a move:

- **The boundaries of regions need it.** A provider's units are cleaned once as a coverage with
  `ST_CoverageClean` (#2982), which came with PostGIS 3.6. The image in use has no such function.
- **The target model is written for it.** The catalogue's reference model
  ([concepts.md § 11](../research/2026-11-28-catalogue-target-model/concepts.md)) was built and
  measured on PostgreSQL 18 and PostGIS 3.7. Its key for a region's members over time
  (`WITHOUT OVERLAPS`) does not exist in 17.
- **Alpine's C library makes 18 slower.** The same document measured an index scan on PostgreSQL 18
  at 4.87 µs on Alpine and 1.85 µs on Debian. The cause is the memory allocator of Alpine's C library.

The move changes the C library, and with it how text could be ordered. Alpine's library orders
every text by code point, whatever the locale's name says. Debian's orders `en_US.utf8` as a
dictionary does, and that order changes with some of its releases, which silently breaks a text
index built before one.

## Decision

1. **The database's image is `postgis/postgis:18-3.7` (Debian), pinned by digest.**
   `docker-compose.yml` says it once for the development and test stacks. The SQL gate's image is
   built from the same digest, and a test holds the two together.
2. **Text is ordered by Postgres's own provider, by code point** (`builtin`, `C.UTF-8`), set when a
   cluster is created. The order never changes with an image update. It is the order the stack had
   on Alpine, so no list changes. A list that needs a reader's alphabet is sorted by the client.
3. **The data volume is named for the major version** (`postgres18_data`). A cluster of another
   major version cannot be opened in place. Its volume stays whole beside the new one, and a
   database moves by a dump and a restore (`docs/tech/first-run-setup.md` § Moving a database to a
   new major version).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| `postgis/postgis:18-3.7-alpine` | Index scans cost about 2.6 times as much as on Debian (Context). |
| PostgreSQL 17 with PostGIS 3.6 | It has `ST_CoverageClean`, but not the temporal key, so the same dump and restore would be done twice. |
| Debian's default `en_US.utf8` order | It would reorder every list sorted by the database, and an image update could break its text indexes. |
| `pg_upgrade` in place | It needs both versions' programs in one image and one text-ordering provider on both sides, and this move changes the provider. |
| Keep the volume's name | The image of 18 expects its volume one directory higher. It would start an empty cluster inside the files of the old one. |

## Consequences

**Positive:**
- A provider's boundaries can be cleaned, and the model's temporal keys can be used.
- An image pull no longer changes the geometry library. A new one arrives in a pull request.
- The old volume is the way back until someone removes it.

**Negative / Trade-offs:**
- Every existing database is moved by hand, once per major version. A stack that pulls this change
  starts with an empty database until then.
- Both volumes are on the disk until the old one is removed.
- The pin is moved by hand. Nothing proposes a newer digest.
- `upper('ß')` answers `ß`, where Alpine answered `ẞ`.

## References

- Related ADRs: [ADR-0036](0036-a-rung-carries-the-holes-its-source-has.md) (what the simplification
  keeps, measured again on GEOS 3.15.1 with the same answer)
- Related docs: `docs/tech/geometry-columns.md` § PostGIS requirements, `docs/tech/gates.md`
