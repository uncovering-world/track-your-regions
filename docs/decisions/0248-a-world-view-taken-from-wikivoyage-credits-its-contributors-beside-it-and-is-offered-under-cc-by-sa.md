# ADR-0248: A world view taken from Wikivoyage credits its contributors beside it and is offered under CC BY-SA

**Date:** 2026-12-08
**Status:** Accepted
**Built by:** #2086

---

## Context

The *Wikivoyage Regions* world view is imported from English Wikivoyage's region hierarchy
(`services/wikivoyageExtract/`, `docs/tech/world-view-import.md`). Its regions carry
Wikivoyage's names, and its tree is Wikivoyage's tree. A visitor who opened it saw both
with no word of where they came from. The import kept each region's article
(`region_import_state.source_url`), but only the admin screens showed it.

Wikivoyage's content is published under CC BY-SA 4.0
([Wikivoyage:Copyleft](https://en.wikivoyage.org/wiki/Wikivoyage:Copyleft)), its structure
included, and version 4.0 also licenses sui generis database rights. Reuse asks for four
things:
- the creators credited, by the name the source gives them, with a link to the source;
- the licence named, with a link to it;
- changes indicated;
- adapted material offered under the same licence (§ 3(b)).

The view is adapted material. In review an admin merges, splits, renames and regroups the
regions. The ground each region stands on is assembled from administrative divisions, which
Wikivoyage does not hold.

ADR-0149 settled the same question for UNESCO's descriptions, and ADR-0059 for
OpenStreetMap's outlines. The credit sits next to what it credits, is visible without
interaction, and is drawn with it or not at all. What was taken stays separable from what we
made. #2086 records the product decisions of 2026-11-16: the surfaces the credit is drawn on,
and that the names and hierarchy are offered under CC BY-SA 4.0 while the division geometry
is a separate work under its own terms (ADR-0078).

## Decision

1. **The view's names and hierarchy are offered under CC BY-SA 4.0.** A world view imported
   from Wikivoyage adapts Wikivoyage's work, and what it adapted is offered under the licence
   it came under. That is the regions' names, their tree, and the review's merges, splits and
   renames of them.
2. **The ground is a separate work.** The geometry a region stands on is assembled from
   administrative divisions, and it stays under those divisions' own terms (ADR-0078). It is
   not adapted from Wikivoyage, and the share-alike term does not reach it. A region's
   hand-drawn outline is our own.
3. **The view holds its credit.** `world_views.source_credit` ("Wikivoyage contributors"),
   `source_licence` ("CC BY-SA 4.0") and `source_adapted` are written by the import that
   creates the view, from `@tyr/shared/viewCredits`. Both credit and licence are set, or
   neither, and only a credited view is an adaptation. No reader works a credit out from how a
   view was made: a view whose import wrote none shows none, and a view of our own has none.
4. **The credit is drawn beside the view, visible without interaction.**
   - **Under the world-view picker**, on the map page and on Discover: "Adapted from Wikivoyage
     contributors · CC BY-SA 4.0". The contributors link to Wikivoyage and the licence to its
     page.
   - **Under a region's name:** "Wikivoyage: <article title> · CC BY-SA 4.0", linked to the
     region's own article. A region a curator added by hand has no article, and carries the
     view's line instead.
   - A tooltip or an ⓘ alone is not the credit.
5. **A copy of the view carries the same credit.** A copy that leaves the product, such as a
   public dump or an export, carries the credit and the licence in its description and its
   files' header. No such copy of a world view exists today, so this binds the first one.
6. **The credit belongs to the source, not to the view's name.** A view imported from another
   source whose licence asks for a credit gets its own entry in `@tyr/shared/viewCredits`,
   and its import writes that entry.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Derive the credit from the view's `source_type` at read | Two rules for one fact: the import knows what it read, and a reader guessing from a type would credit a view the import never marked. The target model holds the credit on the view (`world_views.source_credit`), and a view of our own is told by holding none. |
| One credit line in the page's footer for the whole site | It does not sit next to the data it credits. A reader of one region would not know which part is Wikivoyage's, and ADR-0059 and ADR-0149 ask for the credit beside the data. |
| Offer the whole view, geometry included, under CC BY-SA | The geometry is assembled from administrative divisions under their own terms (ADR-0078). Putting it under Wikivoyage's licence would grant what is not ours to grant. |
| Backfill the credit on the views already imported | The transition's rule forbids a backfill in a moved area (`docs/tech/model-transition.md`), and the target is a fresh database the import fills. Until a view is imported again, it shows no credit. |

## Consequences

**Positive:**
- A visitor reading a Wikivoyage view sees whose work it is, under which licence, and that it
  was adapted. Each region also links to its own article.
- The rule for credit is the one ADR-0059 and ADR-0149 apply, so the three sources read the
  same way.

**Negative / Trade-offs:**
- A view imported before this change carries no credit until it is imported again. On the
  development database that is *Wikivoyage Regions* (2) and its copy (30). Neither is public.
- The credit's words live in one shared module, and adding a source means adding an entry
  there.

## References

- Related ADRs: ADR-0059, ADR-0078, ADR-0149, ADR-0225
- Related docs: `docs/tech/world-views.md` § Whose work a view is, `docs/tech/world-view-import.md`
- PR / issue: #2086
