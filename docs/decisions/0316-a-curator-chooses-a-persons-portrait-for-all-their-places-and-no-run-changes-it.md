# ADR-0316: A curator chooses a person's portrait for all their places, and no run changes it

**Date:** 2026-12-24
**Status:** Accepted
**Issue:** [#3462](https://github.com/uncovering-world/track-your-regions/issues/3462)
**Narrows:** [ADR-0313](0313-a-famous-persons-portrait-is-their-picture-in-wikidata-held-once-for-all-their-places.md) decision 5, and with it the
two sentences of its decision 3 that take a portrait away

---

## Context

ADR-0313 shows each famous person by the image their Wikidata item states. It says a wrong picture is corrected on Wikidata, and leaves open the
poor picture of the right person: Yulii Khariton's is a stamp, on which his face is hard to see. A curator who sees it at a place of his has nothing to press.

The portrait is held once a person, and a curator works on one place, within a scope of places. The history a curator reads is a place's too.

## Decision

1. **A curator says one of three things**: this picture, no portrait, or Wikidata's again. They say it from the curation dialog of a place whose
   life it was part of, within their scope at that place, and it holds at every place of the person. The dialog says so before anything is pressed.
2. **The choice is the person's one row** in `person_portraits`, marked as a curator's (`chosen_by_curator`), and not a claim beside it. A
   curator's row has no Wikidata statement, "no portrait" is a curator's alone, and a picture always has its credit. The table's checks hold all three.
3. **No run writes over a curator's row or takes it away**, and each statement of a run says so itself, so a choice saved while a run is
   writing stands. It stays too while no place names the person: nothing shows it then, and nothing read from a source could bring it back.
4. **Wikidata's again is read at once** from the kept copy, not with the next run, and Wikidata is not asked. From then on the row is the runs'.
5. **The picture is a file on Wikimedia Commons**, named by its own address or by its page's. A picture we host is refused here, though a place may
   have one. Its credit is the one read before, else Commons is asked once and briefly, else the file's page is the credit.
6. **The act is in the history of the place it was made from**, and the row keeps which place that was (`chosen_at_id`). A curator at any of
   the person's places reads beside the portrait that a curator chose it, and where, by the name the place has now. A place merged since is the
   one that stayed, whose history holds the act. Of a deleted one only the choice is said. A traveller is told none of this.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A choice for one place, as a place's own picture is | The person would have two faces in one list, and the stamp would stay at every other place |
| A `curated_fields` claim on the row, with Wikidata's picture kept beside | Nobody is asked about the difference, so the second picture would be written by every run for no reader. Giving the row back reads it from the copy |
| The act in the history of every place of the person | One act would be many entries, and a place that names the person later would have none |
| Nothing said at the other places, as a work's correction is logged at one museum alone | A curator would find a changed portrait and no trace of who changed it. A work's correction leaves the same gap, which this does not close |
| Drop a curator's row with the last place that names the person | A marker mapped anew under another number would cost the choice, and the row costs nothing |

## Consequences

**Positive:**
- A poor picture is corrected where a curator sees it, once for all the person's places.
- A person whose item states no image can have a portrait.

**Negative / Trade-offs:**
- A curator with a scope over one region changes what readers see in another, as with a work that hangs in two museums.
- A curator's picture that Commons did not answer about in time stays credited by its file page. No run reads the credit again.
- A file deleted from Commons later leaves the initials, and nobody is told.
- The choice is kept by the person's item. Where Wikidata merges two items of one person and the places come to name the other, the choice stays with
  the first and is not shown: nothing follows such a merge for a place's people.
- The crop is the same for every picture, from the top. A face elsewhere in the frame asks for another file.

## References

- Related ADRs: ADR-0043 and ADR-0182 (pictures and their credit), ADR-0040 (a work corrected from one of its museums), ADR-0303 (what a run asks)
- Issues: #3462
