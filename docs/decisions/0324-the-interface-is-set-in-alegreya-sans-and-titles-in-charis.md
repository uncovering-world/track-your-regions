# ADR-0324: The interface is set in Alegreya Sans, and titles in Charis

**Date:** 2026-12-24
**Status:** Accepted

---

## Context

ADR-0314 decision 7 set the whole interface in Overpass. On the running app the maintainer found it cold and machine-made, and asked for another face. The maintainer also sorted some fifty maps into liked and disliked ones. The liked ones are lettered as a printed atlas is: a serif for the land, its italic for the water, a plain sans beside them.

The catalogue's names set the other condition. They hold Vietnamese, Maltese, Polish, Turkish, transliterated Arabic and Khoisan letters, and a face without one of them shows a name in two faces at once.

## Decision

1. **Alegreya Sans sets the interface**, in two weights: 500 for text, 700 for whatever is heavier.
2. **Charis sets the title of a page**: the region or the place that is open, and the heading of a page of text. It has one weight. A heading inside a page stays in Alegreya Sans.
3. **A face is chosen by the letters it holds.** A new one is checked against every letter the catalogue's names use before it is judged by its look.
4. The files stay on the page's own origin. Charis is served as *Atlas Serif*, since its licence keeps the name Charis for files nobody has cut.

This replaces ADR-0314 decision 7.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| PT Serif and PT Sans | The maintainer's own choice by its look. It has no letter for 113 uses in the names of 2026-12-24: *Huế* and *Ġgantija* would be drawn in two faces. Charis is the closest to it that holds them all |
| Alegreya for titles too | It holds the letters. The maintainer preferred the sturdier drawing of PT Serif |
| Source Serif, Literata, Noto Serif, STIX Two | Each lacks two or three of the letters, or is wider and heavier than the one chosen |
| Fira Sans or Source Sans for the interface | Both read well and say nothing: beside Charis the page looked like any other |
| Overpass, kept | The maintainer rejected it on the running app |

## Consequences

**Positive:**
- A first screen in English loads three font files, 34 kB in all, against one of 29 kB before and the budget's 85 kB. They hold the letters, the figures and the signs the screens use; the rarer signs are in the extended Latin files.
- A name is drawn in one face whatever Latin or Cyrillic language it comes from.

**Negative / Trade-offs:**
- There are two faces to keep where ADR-0314 had one, and a component that sets a title's weight itself gets no bolder title: Charis has no bold file here.
- Alegreya Sans has no *ǂ* and no *ḱ*, which one name each uses. The device's font draws those two letters in a list, and Charis in the title.
- Neither face holds Telugu, Georgian or Arabic. The device's own font draws those few names, as before.

## References

- Related ADRs: ADR-0314
- Related docs: `docs/tech/shared-frontend-patterns.md` § Fonts
- Issues: #875
- Sources: [Alegreya Sans](https://github.com/huertatipografica/Alegreya-Sans), [Charis](https://software.sil.org/charis/), both under the SIL Open Font License 1.1
