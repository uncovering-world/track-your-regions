# ADR-0342: A long list comes without what its rows are drawn with, which is read as the list comes to them

**Date:** 2026-12-28
**Status:** Accepted

---

## Context

A region's list is one read of up to 5,000 places (`WHOLE_REGION_LIMIT`). The browser needs all of
them at once for what it does with the set: the dots, the order by fame, the kinds and their counts,
the search by name, what is under which whole. It needs the line under a name, the picture's address
and the photographer's credit only of the rows on screen, some twenty.

On 2026-12-28 Europe's list weighed 501.7 kB (brotli, quality 4), and those three fields 218 kB of it.
The page stood at 1,537 kB of a limit of 1,550, and the shape of each photograph (#3700) adds 11 kB more.
The limit had been raised 47 times since August, mostly for steps like that one (#3718).

## Decision

1. **A list may be asked for with the cards of its best known pictured places only** (`cards=60` on
   `GET /api/experiences/by-region/:regionId`). Every other row with a picture leaves out
   `subtitle`, `image_url` and `image_credit` and says `has_picture`. Without the parameter every row is whole, so another client
   changes nothing.
2. **The cards of the rest are read by id**, up to a hundred at once, from `GET /api/experiences/cards`.
   It answers what a reader is shown and is the same to every caller, so it can be cached for all.
3. **What the browser works out over the whole list stays in the list.** A field goes to the card only
   when nothing but a drawn row reads it.
4. **What a reader is reading does not move when a card comes.** A tile keeps the frame of its picture and the
   room of its line. A row drawn by its words alone, for want of a picture or under the person who lived
   there, keeps its line in the list, since its height follows the line.
5. **The web asks ahead of the scroll, in portions of the list's own order**, and shows a row's name and
   frame while its card is read.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Raise the limit | It moves the wait to the traveller, and the next field raises it again |
| Pages of the whole list | The dots, the counts, the order and the search need every place. The server would have to answer each of them for a page to be possible |
| A lower ceiling than 5,000 places | Fewer dots and a shorter list for the same page. The ceiling already leaves out half of Europe |
| Leave empty fields out of the rows | 4 kB: compression has already paid for them |
| Every line apart, those of rows without a picture included | 10 kB less, and a person's places move under the reader's eyes as their lines come |
| Every card apart, the first included | The list would open on empty frames and wait for a second read |
| One read for each place | A screen would ask twenty times, and a scroll through Vienna hundreds |

## Consequences

**Positive:**
- Europe's list weighs 293.9 kB, and a portion of 60 cards about 4 kB.
- A new field of a card costs the page nothing.

**Negative / Trade-offs:**
- Somebody who throws the list far down sees names over empty frames until a read answers.
- A dot far down the list shows its picture a moment after its name.
- A component that takes a row must ask for its card (`usePlaceCard`): the three fields are optional in the
  row's type, so the compiler asks.

## References

- Related ADRs: ADR-0241 (a region's outlines are read for the view), ADR-0314
- Related docs: `docs/tech/experience-map-ui.md` § The list renders the rows in view, `docs/tech/performance.md`
- PR / issue: #3718
