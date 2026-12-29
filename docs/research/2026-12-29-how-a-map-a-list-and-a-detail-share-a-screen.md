# How a map, a list and an open detail share one screen (2026-12-29)

The research slice #878 asked for this. The product had two screens over one catalogue: Map mode,
a small map beside a list where everything opened in place, and Discover, a large map with cards.
Does it need one exploring surface or two, and how do the map, the list and an open place share it?

The decision came first: ADR-0314 took one map and one panel on 2026-12-24, after rounds of review
of a prototype on the catalogue's own places. This report sets that decision against what has been
published since and before, and names what speaks against it.

## Method

Six published sources were read on 2026-12-29, each on its own page. The three questions a visitor
asks were walked on the new map screen in the week before. No user was tested. The full Baymard
guidelines are behind a subscription. The help pages of Google Maps, Apple Maps and Airbnb were read
for how each lays out its own screen. Those of AllTrails, komoot and Zillow refuse automated reading
and were left alone.

The counts of places below are of every place offered in the region, with those the list keeps
folded, on the development catalogue on 2026-12-29:

```sql
SELECT r.name, count(DISTINCT er.experience_id)
  FROM experience_regions er JOIN regions r ON r.id = er.region_id
 WHERE r.id IN (2459, 2588) AND er.listing = 'offered' GROUP BY 1;
```

## What is published

| Source | What it says |
|---|---|
| [Baymard, hotel and rental results](https://baymard.com/blog/accommodations-split-view), 2022 | Of large hotel and booking sites, 70 % open on a list without a map, and 65 % of the users there never used the map. Where Hilton shows both side by side, 95 % used it. On Expedia 75 % of those who zoomed the map and went back to the list got a list that ignored it. The advice is a list and a live map side by side, with the filters in a row and not in a column of their own |
| [Android, canonical layouts](https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts) | On a wide window the list and the detail stand together. On a narrower one the detail takes the list's place, and Back brings the list again |
| [Apple, Human Interface Guidelines, Maps](https://developer.apple.com/design/human-interface-guidelines/maps.md), 2024 | The map stays interactive. What a person selects is marked clearly. The place stays in view while its card is open |
| [Nielsen Norman Group, bottom sheets](https://www.nngroup.com/articles/bottom-sheet/), 2023 | A sheet suits a task that needs what is behind it, as Google Maps lets the map pan behind one. People overlook the grip, so there is a visible *Close*. Back closes the sheet. Sheets are not stacked and are for short tasks, not for long content |
| [Nielsen Norman Group, maps on phones](https://www.nngroup.com/articles/mobile-maps-locations/), 2014 | On a phone a list is the better first view for finding a business: panning fights scrolling, and pins stand too close for a finger |
| [9to5Google on Google Maps for Android](https://9to5google.com/2025/01/21/google-maps-redesign-sheets/), 2025 | A place no longer opens on a screen of its own. It opens on a sheet, and even a full one leaves a strip of the map |

## What the products say of themselves

Little. [Google Maps](https://support.google.com/maps/answer/3092445) has one side panel on a
computer, which an arrow hides to give the map the whole window. Choosing a result shows it on the
map with more about it. [Apple Maps](https://support.apple.com/guide/maps/search-for-locations-and-places-mps724f1a39a/mac)
on a Mac searches in a sidebar and opens a place as a card with a *Close* button.
[Airbnb](https://www.airbnb.com/help/article/479) tells people to move the map to find listings that
did not appear at first. None says what hovering does, whether the list changes by itself as the
map moves, or what a phone shows.

## One surface or two

**One.** No source read here keeps two screens over the same things. What Baymard measured is the cost of
parting the map from the list: people do not find the map, or lose on one what they set on the
other. Map mode and Discover had that cost, with the same region tree on both.

**The open place takes the list's place, also on a wide window.** On a narrower window that is
Android's advice. On a wide one it is this project's own choice and departs from it: Android shows
the list and the detail together there. The reason is the map. A place's page needs about 400 px and
so does the list, which on a window 1,350 px wide would leave the map 550 px. Apple asks that the
place stay in view while its card is open, and a wide map gives that room.

## The three questions on the one screen

| Question | How it is answered |
|---|---|
| What is here? | A region's places, best known first, beside the map: 151 in Vienna, 382 in Île-de-France. The list is of what the map shows. While it is being read it waits, says *The map has moved* and offers what is there now |
| Where in the world is a kind of place? | The map of the world with one kind chosen. The kind goes along into a region |
| Which works are in this city? | The region's *Works* tab, each work once, with the museum that shows it |

What is kept of Discover is the room its map had, a fixed area for the open place, the choice of one
kind held in the address, and the reveal of places no longer there. Its old addresses open the same
place on the map.

## What speaks against it

- **A wide window has room for both.** Android puts the list and the detail side by side there. With
  one panel, comparing two places takes a press back to the list and another on the next place.
- **A long page on a sheet.** On a phone the list and an open place are one sheet over the map, and
  a museum's page is long. Nielsen Norman Group advises against long content on a sheet. This
  project's own answer is the sheet's full height, at which it reads as a page. Whether that is
  enough is not tested.
- **A map first on a phone.** The same group found a list the better start in 2014, for people who
  look for a shop. A traveller who asks where they have been starts from the map. Whether they do
  is not tested.
- **A list that waits.** Baymard's figure is about a list that forgets the map. Here the list follows
  the map, but not while it is being read, since a list that moves under the eye was the first
  complaint about the old screen. Somebody who expects a booking site has to notice the line that
  says the map has moved.

## What this does not show

The survey of products #878 asked for is not here: how each shares the screen at desktop and phone
widths, and what hovering and selecting do across its list and its map. Their own pages do not say,
so it takes somebody using them side by side.

No published test was found of a list and a map that light each other up under the pointer, nor of
where a hover card should stand. Nothing here says how fast the screen is on a cheap phone, and no
traveller outside the project has used it.
