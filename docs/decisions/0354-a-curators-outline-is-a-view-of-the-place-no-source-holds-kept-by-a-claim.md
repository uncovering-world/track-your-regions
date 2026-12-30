# ADR-0354: A curator's outline is a view of the place that no source holds, kept by a claim

**Date:** 2026-12-30
**Status:** Accepted
**Issue:** [#2471](https://github.com/uncovering-world/track-your-regions/issues/2471)
**Narrows:** [ADR-0232](0232-a-place-holds-its-ground-each-sources-geometry-is-its-records-and-the-point-tables-go.md) decision 2
(every geometry is a source's record's), [ADR-0239](0239-a-place-holding-an-outline-of-a-hectare-or-more-is-an-area.md) decision 1
(an outline is a place's own within 1 km of its point) and
[ADR-0146](0146-a-places-outline-belongs-to-the-source-that-drew-it.md) decision 4 (a claim keeps the outline shown)

---

## Context

Al-Hirah, the capital of the Lakhmids in Iraq, shows an outline of 70.8 ha (OpenStreetMap way 1155256213) that lies 9,983 m from its
pin. Either the outline is of another site, or the pin is. A curator can move the pin, and has no way to say anything of the outline. The
other faults are of the same kind: an outline of one church inside a whole ancient city, or a place whose outline OpenStreetMap lacks and
Wikimedia Commons holds.

The model was half ready. `shown_view()` keeps under a claim on `boundary` the view the place shows, and no screen made that claim. A
claim could keep an outline; it could not bring one, since every row of `record_geometries` was a source's record's.

## Decision

1. **A curator's outline is a row of `record_geometries` with no record.** It names the place, the object it was read from, when, and the
   curator and the time (`curated_by`, `curated_at`). A place has one at most. `shown_view()` and the copies on the place stay the one
   mechanism, and every reader of an outline reads a curator's without knowing it.
2. **A claim on `boundary` is the curator's word, and three acts make and end it.**
   - *Remove*: the claim, with no view shown. The source's view stays on its record, and is not shown.
   - *Replace*: the curator's view and the claim. The view is shown before any source's.
   - *Use the sources' outline*: the claim goes, the curator's view goes with it by a trigger, whoever ends the claim, and the order of
     the sources chooses again.

   No run and no layer build writes or clears either. A run goes on writing its own record's view under the claim, so what is handed back is
   what the source draws now.
3. **The outline is an object of OpenStreetMap or a map file of Wikimedia Commons.** A way or a relation, or a `Data:….map` file, by its id
   or its page's address. Only areas are taken: a line or a point is refused, and so are an outline of more than 250,000 points (the largest
   held on 2026-12-30 has 133,023) and one off the globe. The curator sees the object's name, area, distance and shape before saving, and
   the save reads the object again on the server. No geometry is taken from the browser.
4. **A Commons file is taken under the licence it states, and credited by it.** Taken are CC0 1.0, CC BY and CC BY-SA of any version from
   1.0 to 4.0, ODbL 1.0 and the German *Datenlizenz Deutschland* (Zero 2.0, BY 1.0 and 2.0), each also as "or any later version". A file that
   states another licence or none is refused and says so, and a constraint of the table refuses it too. The credit names Wikimedia
   Commons, links the file, whose history names who drew it, and links the licence. It stands wherever an outline is credited today. An
   outline of OpenStreetMap keeps "© OpenStreetMap contributors", which never stands under a Commons outline.
5. **A curator's outline is the place's own at any distance.** Under the claim nobody asks whether it lies within 1 km of the place's point.
   A hectare or more makes the place an area as before; a pinned shape stands over it; and one that covers more than three times the
   inscribed property still makes no area. A coordinate the outline replaces comes back when the outline goes: a curator's, and one no
   source gives, such as that of The Burghers of Calais at Stanford University, are kept for that (`claimed_location`); any other is read from its source again.
6. **A merge carries the word to a survivor nobody spoke of, and an undo takes it back.** The curator said it of the ground, which the
   merged place now stands on.
   - An outline the curator named is copied to the survivor.
   - Where the outline had been removed, it is not shown on the survivor either. A survivor that shows the same object or none takes the
     removal. One that shows another outline keeps it as the choice of its own record (`experience_view_choices`), with no claim: under a
     claim the outline would count as the place's own at any distance, and no curator said so of it.
   - A survivor with a word of its own keeps it, and one shown by its parts takes none.
   - The undo ends what the merge brought, unless a curator has spoken of the survivor's outline since.
   - A separation leaves the word with the place it was said of. The new place shows what its own records draw.
7. **What would leave a place off the map is refused.** A removal is refused where the outline is all that puts the place on the map. A place
   shown by its parts takes no outline: each part has its own.
8. **Each act is in the place's history**, with the object, its name and what was shown before.

Drawing an outline by hand is not offered.

## Alternatives considered

- **A table of its own for curators' outlines.** Every reader would then join two tables, and the choice of which outline shows would be
  written twice, once per table. The one constraint it would save, that a row is a source's or a curator's, is one CHECK.
- **A record of the Curators source that holds the view.** A record says the source lists the place in a kind or a whole. A curator who
  corrects Al-Hirah's outline lists nothing, and the record would need an exception in the counts, the admission and the merge.
- **Columns on the place.** The copies on the place have one writer, which reads the views. A second would be the thing ADR-0232 removed.
- **A choice between the sources' views (`experience_view_choices`).** It chooses among what sources draw. It can neither say "none of
  them" nor bring an outline no source has.
- **Keep the 1 km rule for a curator's outline.** The pin is then the judge of the outline, and at Al-Hirah the pin may be the wrong one.
- **Take the shape the browser previewed.** One read fewer, and anybody with a curator's session could store any shape under
  OpenStreetMap's name.
- **Take any Commons file and show its licence.** The project may not show a file under a licence that forbids changing it or using it
  commercially, whatever the credit says (ADR-0043 for pictures).
- **On a merge, keep nothing of the folded place's word.** The outline a curator took off Al-Hirah would come back on the day the place is
  merged with its double.

## Consequences

- A curator can put a wrong pin and a wrong outline right together, in either order, and both stay after the next run.
- `record_geometries` holds rows with no record, so a reader that joins it to `source_records` reads the sources' alone. That is meant in
  the comparison of two sources' outlines, and has to be thought of in anything new.
- An outline a curator named is not read again. When OpenStreetMap corrects the object, the curator names it once more.
- The export of the OpenStreetMap-derived part of the catalogue (ADR-0059 decision 2) reads `origin = 'osm'`, a curator's included.
