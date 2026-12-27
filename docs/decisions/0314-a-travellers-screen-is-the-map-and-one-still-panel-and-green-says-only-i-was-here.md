# ADR-0314: A traveller's screen is the map and one still panel, and green says only "I was here"

**Date:** 2026-12-24
**Status:** Accepted — decision 7 replaced by [ADR-0324](0324-the-interface-is-set-in-alegreya-sans-and-titles-in-charis.md): the interface is set in Alegreya Sans and titles in Charis; the faded street tiles in decision 5 replaced by [ADR-0315](0315-the-travellers-map-is-a-relief-globe-of-our-own-and-streets-come-in-near.md); the heat's colour in decision 4 replaced by [ADR-0333](0333-the-heat-is-stepped-and-madder.md)

---

## Context

The interface grew feature by feature on MUI's defaults. The map screen gives the map a 500 px window with empty space round it (#274). Its list opens from an arrow, is grouped by kind, and grows and shrinks as rows open inside it (#878). Discover shows the same catalogue on a second screen over the same region tree (#875).

Colour says several things at once. Eleven kinds each have a hue, regions have the hue their world view gave them in the editor, the heat runs from violet to amber, and a visited region is an emerald beside a teal interface. So the one thing the product is for, seeing where one has been, does not stand out.

A full prototype was built on the catalogue's own places and reviewed by the maintainer over several rounds. They rejected a map with photographs on it as garish, asked for one calm version that covers every use case, and on 2026-12-24 took that version as the base to build from.

## Decision

1. **The map fills the window, and one panel stands beside it.** The panel holds the list. The list stays still while the map moves. An open place takes the panel's whole height, and closing it returns to the list where it was. On a phone the panel is a sheet over the map.
2. **One place to explore.** The map screen answers *My map*, *Places* and *Works*. Discover retires once they do what it does, and its addresses keep opening the same place.
3. **The list is one list, best known first.** The kind is one control over it. It is not a group in the list, nor a pill on every row.
4. **Green says "I was here", and nothing else on a traveller's screen does.** The rest is ink on white, or light on dark. The kind is said in words. The one open place has a dark red line on the map, and the heat is one blue.
5. **The map is quiet.** The street tiles are faded and tinted by the theme, in the dark theme they are turned dark, and no region wears its editor's colour.
6. **Every colour is a token with one meaning, in both themes** (`frontend/src/theme/tokens.ts`). A component takes it from the theme and spells none of its own. Words read at 4.5:1 and an edge that says something at 3:1.
7. **One typeface, Overpass**, at 500, 600 and 700. Hierarchy comes from size and weight.
8. **The app moves over in slices that each leave every screen usable:** the look everywhere first, then the map screen, the account, the curator's review and the admin panel.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep Map and Discover as two screens | They differ in layout and not in the question they answer, so a traveller has to learn which one does what |
| Photographs on the map | Beautiful one at a time and unreadable together: the maintainer's word was that the eyes scatter |
| A colour for each kind | It cannot survive the kinds still to come, and it hides the visited places among eleven hues |
| The Meridian system of #629 | A teal interface with display headings. It is close to what the app already had, and its green-blue competes with the visited regions |
| Vector tiles of our own for the basemap | The best look, and a service to build and keep up to date. The faded tiles give most of the quiet today and do not stand in its way |

## Consequences

**Positive:**
- A visited region or place is the strongest mark on every screen, in both themes.
- A new screen starts from tokens, and a new kind needs no colour.

**Negative / Trade-offs:**
- A traveller who learned the kinds' colours loses them. The kind is in the row, on the card and in the one control.
- A world view's region colours show in the editor only.
- Until the later slices land, the kinds' pins and chips keep their hues on the new ground.
- Overpass's Latin file, cut to the four weights the interface draws, is about 9 kB larger than Figtree's.

## References

- Related docs: `docs/tech/shared-frontend-patterns.md` § Colours and § Fonts, `docs/tech/experience-map-ui.md`, `docs/tech/maplibre-patterns.md`
- Issues: #875, #878, #274, #629, #3101
- Guidance the frame follows: [Material 3, canonical layouts](https://m3.material.io/foundations/layout/canonical-layouts/overview) (list and detail beside each other), [WCAG 2.2, contrast](https://www.w3.org/TR/WCAG22/#contrast-minimum) and [use of colour](https://www.w3.org/TR/WCAG22/#use-of-color)
