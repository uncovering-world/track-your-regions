# The model transition

**Temporary — transition regime, removed by #2646.** The catalogue moves onto its target model
area by area. This document holds the rules every slice of that move follows. Queue #2458 runs the
move, and #2646 removes this document when it is done: what stays true becomes a rule of the
development guide, and the rest goes.

## The reference model

The target model is a reference map, not a schema adopted whole (ADR-0226). Its snapshot is
`docs/research/2026-11-28-catalogue-target-model/`: the schema by domain, the owner table, the
smoke cases and the measurements, with a README on how a slice reads it.

- A slice takes from the model only what its area needs now, together with the model's cases for
  the rules it ports. A ported rule arrives with its case.
- A slice may simplify. Where the code shows that a part of the model is built for more than the
  product needs, the slice builds less and says why in its area review.
- A model rule that differs from an accepted ADR is not in force until the slice that builds it
  lands with its own ADR or amendment.

## The areas

| Slice | Area |
|---|---|
| S1 (#2648) | World Heritage |
| S2 (#2649) | time and gone |
| S3 (#2650) | admission and curation |
| S4 (#2651) | works |
| S5 (#2652) | regions and shape |
| S6 (#2653) | visits |

## The slice rules

1. **One area per pull request.** A slice moves its area's schema, every writer (the runs, the
   curator's writers, the review answers, the triggers) and every reader (the endpoints and the
   generated client, the screens, the Catalogue Checks, the public dumps, the tests and the docs).
2. **The old is deleted in the same pull request.** Nothing of the area's old shape survives the
   slice that replaces it: no column, code path, helper, lint rule or doc sentence.
3. **No data migration and no intermediate format.** The area's tables are created empty in
   a domain file of `db/init/` (ADR-0227, `docs/tech/gates.md` § The SQL gates), and its runs fill them. No backfill, no copy from an old table and no
   curator decision carried over. Nothing converts the new tables to an old shape or back: no
   adapter, no view under an old name, no compatibility column. Translation happens only at the
   real external borders, the answers of Wikidata, UNESCO and OpenStreetMap.
4. **An area review in the pull request body.** Every construct the old model shaped gets a
   verdict, with its outcome in the pull request: **DELETE** (the model makes it unnecessary),
   **SIMPLIFY** (the problem remains and is stated again in the model's terms, with a test that
   names the real case) or **KEEP** (with the reason). The body also gives the lines the slice
   removed and added, with the command that counted them.
5. **Old and new answers are compared before a deletion.** For each reader the slice switches,
   the old and the new answer are compared on the development catalogue, on named real places of
   the area: a serial site, a cross-border site, a gone place, a museum and its works. Every
   difference is explained or fixed.
6. **A fix outside a slice stays small.** A bug in an area not yet moved is fixed without a new
   table, column, owner, format or trigger. A fix that needs one belongs to the area's slice.

## The no-legacy ledger

The one check the move adds is `lint:retired` (#2131), in the `check` tier. Its ledger,
`scripts/retired-model.json`, lists what the model retires, with the slice that retires each
entry. A slice flips its entries to `retired` in the pull request that deletes them, and from then
on the gate fails on any mention of them in living text. `docs/tech/gates.md` § The retired model
says how to read it.

## The keeper's refill

The keeper is the session that keeps the development stack. After each slice merges, it:

- drops and recreates the area's tables on the development stack from the schema file, and runs
  the area's runs from the admin panel, UNESCO first, then the Wikidata kinds, the museums and
  their works;
- clears the curation gate of the sources it runs before the refill, and sets each one back to
  its previous answer afterwards, so that the refilled area can be looked at (approved by the
  maintainer on 2026-11-18);
- keeps the workbench: the local Wikidata subset, the OpenStreetMap layer and the dumps they are
  built from are never dropped with an area (`docs/tech/dumps.md`);
- records the refill and its result in the journal of queue #2458.

At the end of the move, a database built from the schema file alone and refilled by every run is
the acceptance (#2129). `npm run build:project` builds one, stage by stage, in a stack of its own
(`docs/tech/first-run-setup.md` § Building the project in one command).

A session outside queue #2458 that would change the catalogue's tables, migrations or writers asks
that queue's owner first (`/queue status` names the owner).
