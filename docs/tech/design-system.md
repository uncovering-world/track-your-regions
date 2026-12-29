# The design system

What a screen of this app is made of, and how to choose. Read it before drawing or changing a screen. The decisions behind it are [ADR-0314](../decisions/0314-a-travellers-screen-is-the-map-and-one-still-panel-and-green-says-only-i-was-here.md) (the map, one panel, what green means) and [ADR-0324](../decisions/0324-the-interface-is-set-in-alegreya-sans-and-titles-in-charis.md) (the typefaces). The words on a screen have a guide of their own, [interface-writing.md](interface-writing.md).

The code is the source: `frontend/src/theme/tokens.ts` for the colours, `theme.ts` for the type, and the component each section names. A picture of the system outside the repository, such as an artifact, is a copy and may be behind.

## The idea

A printed atlas: a quiet map, a serif for the title of a page, a plain sans for the rest, few colours, each with one meaning. The places' own photographs are the only bright things on the screen. A traveller should see the places and not the interface.

## Colour

Each colour is a token named for its meaning, in both themes. The table of which one to take is in [shared-frontend-patterns.md § Colours](shared-frontend-patterns.md#colours).

- **Green is "I was here".** A ticked place, a visited region, nothing else on a traveller's screen: not a saved form, not a main button, not an open museum.
- **The main button is ink**, dark on light and light on dark. A screen has one.
- **A kind of place has no colour in a list, nor on a traveller's map.** It is said in words. On the map a pin is ink and an outline or a line is brown, a street from close by ochre; each is green where the traveller has been and red for the place that is open (`PIN`, `GROUND`, `OPEN_PLACE`). A curator's outline previews still tell kinds by colour (`experienceColor`).
- **Red, amber and blue** say that something failed, needs a look, or is worth knowing. Always with words, never by the colour alone.

## Type

| For | Variant | Size |
|---|---|---|
| The title of a page: the region or the place that is open | `h4` | 34 px, Atlas Serif |
| A heading inside a page, the title of a dialog | `h6` | 20 px, bold |
| A group's heading, a place's name in a list | `subtitle1`, `body1`, with `fontWeight: 600` | 16 px, bold |
| Ordinary text | `body2` | 15 px |
| The words on a button | `button` | 14 px, bold |
| A second line, a hint, a credit | `caption` | 13 px |

- Nothing a person needs to read is under 13 px.
- Weight and size make the order. No capitals for a label, no letter-spacing, no small line above a title.
- Take the variant. A `fontSize` in `sx` is for an icon.

## Space

The step is 8 px (`theme.spacing(1)`).

| Between | Step | Pixels |
|---|---|---|
| An icon and its word, a name and its second line | 0.5 | 4 |
| Things of one group: buttons in a row, chips | 1 | 8 |
| A field and the next one, two rows of a card | 1.5 or 2 | 12, 16 |
| Two groups | 3 | 24 |
| The edge of the panel and what is in it | 2 on a phone, 3 beside it | 16, 24 |

What belongs together stands closer than what does not. Space divides better than a line, and a line better than a box.

## Corners, lines and shadows

- **4 px** (`borderRadius: 1`): a button, a field, a picture, a dialog, a menu. The one corner of the app.
- **2 px** (`0.5`): something under 24 px high, such as the word New.
- **Round**: a tick, the picture of a person, a button on the map.
- **A shadow** is for what lies over something else: a menu, a dialog, a hover card, the sheet on a phone. A card in a page has none.
- **A line** (`divider`) stands between rows and under a head. A box round every group is not needed.

## Tile, row, card, panel or dialog

| Take | When | Component |
|---|---|---|
| A tile | A place with a photograph, in a list | `PlaceTile`, in the wall `wallRows.ts` lays out |
| A row | A place without one, a region, a choice: read by its words, one line or two | `PlaceTile`'s plain row, `RegionList` |
| A table | Facts of one shape, a value now and a value proposed | `FieldRows`; on a narrow card its rows stack (`curation/stackedRows.tsx`) |
| A card | One question to a curator, with its answers | `CardHead`, [§ An answer is recorded by one button](shared-frontend-patterns.md#an-answer-is-recorded-by-one-button) |
| The panel | A page of its own that keeps the map in sight: an open place | `PlacePage` |
| A dialog | One short task that ends in Save or Cancel, or a picture looked at large | `CurationDialog`, `PictureLightbox` |
| A pop-up list ▾ | One of several values | `ChoiceMenu`; a row of chips only for two or three that are often changed |

A dialog never opens from a dialog. What a reader may want to send to somebody has an address, so it is a page and not a dialog.

## Pictures

- **In a wall** every picture is as high as the rest of its row and keeps its own shape, within limits: a frame is never narrower than 0.66 of its height nor wider than twice it (`drawnShape`). Beyond them a place's picture is cut to the frame, held a little above its middle, where a tower keeps its top (`PlaceTile`), and a work is shown whole with room beside it (`WallTile`).
- **Every picture shows where it ends**: a hairline inside its edge, or its frame's where a work leaves room, in the wall and on the place's page (`pictureEdge`). Without it the Melun Diptych, two panels on a white ground, reads on a white page as two works.
- **On the place's own page** the picture is whole: the panel's width at most, 420 px high at most, nothing cut.
- **Every picture has its credit** ([shared-frontend-patterns.md](shared-frontend-patterns.md), `ImageCreditLine`): the © on a small one, the line on a card, the whole credit under a large one.
- **A place without a picture** is a row. No grey box, no drawing of a building in its stead.

**An example: two pictures to choose between.** A curator compares the photograph shown now with a proposed one. One may be a panorama and the other a tower. Two boxes of one size would cut both, and two of one width would make the tower four times as large. So the two share the row by their proportions: one height, nothing cut, and the credits on one line. On a phone they stand one under the other. Each is named *Now* and *Proposed*. This is `PictureChoiceLightbox` in `PictureLightbox.tsx`.

## What has to work

- **By keyboard:** everything the pointer does. The theme draws the ring round the control in use; do not remove it.
- **By finger:** a target of 44 px where there is room, as `PlaceTick` has, and never under 24 px, WCAG 2.2's least. The mark inside may be smaller, as the © on a photograph.
- **In the dark theme**, on a phone's width, at 200 % zoom, and with the longest name in the catalogue. In a window too low for the list the whole panel scrolls (`MapPanel`).
- **By a screen reader:** a button that is only an icon has a name ([§ Icon buttons](shared-frontend-patterns.md#icon-buttons)).
- **Text** at 4.5 : 1 and an edge that says something at 3 : 1. `tokens.test.ts` holds the tokens to it.
- **While it loads** nothing jumps: a row keeps its height before its content comes.
- **When a read fails** the screen says so and offers *Try again* (`ReadFailedNote`). It never says that there is nothing.
- **For whoever asked for less motion** nothing slides. Motion only answers what a person did.

## What not to do

- Rounded cards with a grey shadow, one inside another.
- A label in small capitals over a title, a run of facts strung on dots (*A · B · C*), an arrow at the end of a link.
- A coloured pill for each kind, state or count.
- A plate behind a name on the map.
- Two buttons of the same weight, or an answer that is written before a button says so.
- A gradient, a glow, a drawing that says nothing.

## How a screen is finished

It is looked at, on real data with the awkward cases, before its pull request: [development-guide.md § The screen is checked before the pull request](development-guide.md#the-screen-is-checked-before-the-pull-request). The cases that found the most so far: Europe, whose list ends before its places do; a museum of a thousand works; a region of one place; a name of two lines; a panorama beside a tower; a place with no picture.

## Screens older than this page

Many of the curator's and the admin's screens set their text and corners by hand. A change of such a screen brings the part it touches to this page, and [#629](https://github.com/uncovering-world/track-your-regions/issues/629) brings the rest.
