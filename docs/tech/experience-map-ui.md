# Experience Map UI and Marker Behavior

This document describes how experience markers work in both map surfaces:

- The world layer: `frontend/src/components/WorldExperiencePoints.tsx` — what Map Mode draws
  before a region is chosen, read from the catalogue's own endpoint rather than from a
  region's read (§ The world layer, below)
- Map Mode: `frontend/src/components/RegionMapVT.tsx` + `frontend/src/components/ExperienceMarkers.tsx`
  (the sources, the layers and the list→map hover), with every MapLibre listener on the markers —
  the popup, the hover ring, the click that selects — in
  `frontend/src/components/experienceMarkers/useMarkerInteractions.ts`, and what a place's
  outline or line does under the pointer in `experienceMarkers/groundPointer.ts` and
  `experienceMarkers/GroundChooser.tsx` (§ An outline or a line answers the pointer)
- Discover Mode: `frontend/src/components/discover/DiscoverExperienceView.tsx`, which owns the
  selection and the camera and delegates the rest to one file each: `useDiscoverMap.ts` (the map
  instance and every listener on it), `useDiscoverHover.ts` (hover, in both directions),
  `discoverMapLayers.ts` (the sources and layers, its clusters added to the shared scene) and
  `DiscoverExperienceList.tsx` (the windowed rows)
- The scene both draw: `frontend/src/components/experienceMarkers/scene.ts` — the pin, its
  split disc, the highlight and the hover ring, with the data they are drawn from (§ One scene,
  two maps)
- Shared interaction state: `frontend/src/hooks/useExperienceContext.tsx`, and hover alone in
  `frontend/src/hooks/useHoverContext.tsx` — see § What a hover is allowed to re-render. Both
  surfaces ride that store now (#573): `ExperienceProvider` mounts its provider for Map mode, and
  `DiscoverPage` mounts one of its own for the whole Discover page — the map and list, and the
  detail panel's location list, whose hover used to be page state re-rendering all three panels
  per pointer move. Region hover has the same shape in its own store,
  `frontend/src/hooks/useRegionHover.tsx`, mounted by `NavigationProvider` — as context state it
  re-rendered every `useNavigation` consumer, the region map among them, on each mouse move

## Shared state model

`ExperienceProvider` is the source of truth for region exploration state:

- Fetches region experiences with `includeChildren=false` and `limit=WHOLE_REGION_LIMIT` — a region is read whole, never paged. "Whole" is bounded: `WHOLE_REGION_LIMIT` is 5000, equal to the route's ceiling, so a region holding more than that is returned incompletely and neither surface has a paging path to fetch the rest. Europe on the Administrative world view holds more than `WHOLE_REGION_LIMIT` places, so its list stops at the 5 000th by name; read whole, even with the rows cut to what the list draws (#657), its page would pass its byte budget, so the ceiling stands (`docs/tech/performance.md` § Known breaches and gaps). `total` is a real count, and a list that holds fewer says so above its rows (`CutListLine`, in both surfaces): "This list ends at 5,000 of 8,625 places, in name order." Discover's list is one kind's and asks the server for that kind (`kindId`), so the ceiling cuts the kind alone, and every kind of Europe fits under it. Neither this list nor Discover has a "load more", and the rows come back by name (ties between two places of one name by id), so a limit under the region's size truncated alphabetically rather than paging: at 200, Europe's 661 ended after "G". The markers are built from this same array, so the cut removed pins as well as rows. Within each kind's group the list then puts the best known first (`groupByEveryKind`, `byFame`): each kind of a row carries its `fame` (ADR-0172), Rome's places of worship open on St Peter's and the Pantheon, a place not measured yet follows the measured ones, and a kind that measures no fame — World Heritage Sites, Art Museums, Archaeology — keeps the rows' name order
- **Derives** the selection (`selectedExperienceId`) from the address rather than storing it: a
  card is a place, so `/wv/5/r/6737-europe/e/1234-stonehenge` is what says which one is open
  (#644, [addresses.md](addresses.md)). Opening and closing write the address, pushed, so Back
  undoes them; a card the region's list turns out not to hold is dropped from the address once
  that list has answered, in place and in silence. Read only while the provider is on the region
  the address names — during a restore the region arrives after the address, and the previous
  region's list must not be asked about the next region's card. A card in the address means the
  explore panel is open, which is why a link lands on the card rather than on a closed panel
- Stores the map's one trigger, `flyToExperienceId`.
  There used to be a second, `shouldFitRegion`: closing a card flew the camera back to the whole
  region, on the theory that opening it had flown you in. It is gone. By the time a reader closes
  a card they have usually panned or zoomed for themselves, and refitting threw that away — and
  since #553 it did more than move the camera, because republishing the view changes which rows
  are listed, so closing one card quietly re-filtered the list
- Carries the **arrival**: the card the page was opened at, until the list has focused it. A
  reader who followed a link with a keyboard or a screen reader is put in what the link named
  rather than at the top of the page; once, so a card opened later by a click moves no focus
- Holds the region's **tail** (`tail`, `hooks/useRegionTail.ts`): what a crowded city leaves out
  of the list (ADR-0172), which kinds' tails are open and their places, and the open card where
  only a tail holds it — see § A crowded city's tail. `getExperienceById` finds a place in the list
  first and in a tail read second, so the map can fly to and highlight a tail's place without it
  ever joining the list or a count

This lets list and map stay synchronized without prop drilling. Hover is **not** here — it moved
out, for the reason below.

## What a hover is allowed to re-render

Hover state — the hovered object, the hovered place, where the hover came from, and the preview
card's contents — lives in `useHoverContext.tsx`, outside React, in a small store. The context
carries the store and its setters and nothing else, so its value never changes identity and reading
it never costs a render.

It is not a preference. A context value is one object, so hover as React state re-rendered every
consumer on every mouse move: the map, the list's chrome, both dialogs, and the whole of an open
card. Profiled in the browser on the Historic Centre of Saint Petersburg, whose card lists 112
places, one hover re-rendered **1489 fibers** and blocked the main thread for **600-860 ms** — the
highlighted row trailed the pointer by three to five rows and the map's ring answered seconds late.
The same hover after: **109 fibers**, and that number no longer grows with the card's size.

Four rules follow, and each is load-bearing:

- **Read the one value you draw with.** `useHoverSelector(s => …)` must return a primitive or a
  reference the store holds — `useSyncExternalStore` compares with `Object.is`, so a selector that
  builds an object re-renders on every read. `LocationRow` selects "am I the hovered place";
  `HoverPreviewCard` selects the preview.
- **React in an effect where you do not draw.** `ExperienceMarkers` and `useListScrollAnchor`
  subscribe rather than render: the first reconciles every `<Source>` and `<Layer>` when it
  renders, and the second belongs to the component that builds every row.
- **Where a hover changes one CSS property, do not render at all.** Two of them do. The map's
  hover ring is written straight to its source (`getSource(SOURCE_HOVER).setData()`), the way
  Discover's map has always drawn it — as React state it re-rendered the component that *is* the
  map's sources, and an object rings all of its places where a place rings one. And an experience
  row marks itself with `data-hovered` from its own subscription, styled by `&[data-hovered]`:
  the pointer's own case was already pure CSS (`&:hover`), so React was carrying only the
  map→list direction, and paying two rows' MUI subtrees for it. Both are still theme tokens and
  both still answer a hover that started on the map. Measured on Northwestern Federal District:
  hovering an object's row cost 437 fibers over two commits, then 296, and now **109 in one** —
  the same as hovering a place, and the only thing rendering is the preview card.
- **A listener that answers a hover by writing must not listen to what it writes.**
  `ExperienceMarkers` answers a hover by setting the preview, so subscribed to the whole state it
  woke itself — the first hover of a place recursed until the stack ran out and every marker on the
  map went dark. `subscribeToHoverTarget()` is the narrow subscription that fixes it, and
  `hooks/hoverStore.test.tsx` pins all of the above by counting renders.

The memos are the other half: `ExperienceListItem`, `ExperienceExpandedDetails` and `LocationRow`
are each wrapped in `memo`, and their props are chosen so it holds. Unwrap any one and the hover
reaches everything below it again while every test still passes — which is how it regressed before
(`hoverIsolation.test.tsx` guards the wrappers).

Discover follows the same rules since #573, with its own cast (`discoverListWindow.test.tsx`
guards its memo and its render counts): `DiscoverExperienceRow` selects "am I the hovered one",
`DiscoverHoverCard` selects the preview, `PanelLocationRow` selects "is the map pointing at me",
and `useDiscoverHover` only *writes* the store — its ring drawing stays imperative, and the two
scroll answers (the card list's and the panel's) are `subscribeToHoverTarget` subscriptions in the
components that own the virtualisers. A highlight-dot hover names the selected object *and* the
place (`setHoveredFromMarker(selectedId, locationId)`), which is what lets the panel row highlight
itself and the card list decline to scroll for it — a dot hover is about the panel's list, and
moving the card list under a reader looking at the panel was the old behaviour's one kindness,
kept. The panel-row direction inverts it: the row writes `setHoveredFromList(expId, locationId)`
and the ring is drawn by `useDiscoverHover`'s subscription, which holds the coordinates.

## Batch location data

`ExperienceMarkers`, `ExperienceList` and `DiscoverExperienceView` consume `useRegionLocations(regionId, includeChildren)` — a shared React Query hook that fetches all locations for all experiences in the region via a single `GET /api/experiences/by-region/:regionId/locations` call (5-min staleTime). This replaces the previous N+1 pattern where each component individually fetched `GET /api/experiences/:id/locations` per experience. Each row is a pin, keyed by the place it is the pin of (ADR-0232 decision 3): an object's own pin (`own_pin`) and each pin of its offered places, never a stored point, so a place two sources placed is one row. Both arguments are part of the query key. `includeChildren` defaults to `false` — Map mode's readers, `ExperienceMarkers` and `ExperienceList`, take that default; `DiscoverExperienceView` passes `true`, because it lists a region *and* its descendants. Those are different sets rather than different views of one. A row of the batch carries what a pin is drawn, keyed and hovered by, and nothing only a card reads (#657): its place (`id`) and object (`experience_id`), its coordinate, how roughly its source placed it (`approximate`, which the map draws as a ring), `in_region`, `own_pin`, and the name, component reference and a part's own picture with its credit, which the pin's hover card shows. An object's own pin leaves out what its row in the list says, its name, and its reference and picture where it has none, and the three surfaces that read the batch join each object's pins to its row first (`listedPinsBy` in `api/experiences.ts`, called by `ExperienceList`, `ExperienceMarkers` and `DiscoverExperienceView`), so the hover card names and pictures an own pin as the row does. A crowded-out place's pins come from its own read, which sends every key. What a card's list of places writes beside each pin — the region path under a place outside the region, the fields a curator has claimed on the place, so a row says *pin corrected* rather than showing a moved pin as the source's (#583), and a part's own article — comes with the object's own read of its places, asked about the region on screen (`cardPlacesQuery` in `api/experienceCardQueries.ts`, `GET /api/experiences/:id/locations?regionId=`), which the card waits for (§ A card opens at a size it keeps) and joins to the batch's pins by id. Discover's panel lists the object's places from the same read, under the same key, which its map's open card shares (`useDiscoverExperiences`).

A row's visited state is the place's own, from one read for the whole list, `useVisitedExperiences().visitedStatusOf(id)` (#2120, `docs/tech/experiences.md` § User visits), as Discover's list draws it: a place of no parts shows a checkbox, ticked or not, and a whole shows a status mark, *Visited* once one place of it is visited or the whole was ticked, *Not visited* otherwise (ADR-0206). A serial site visited at one station is visited in every region's list it is in, its title struck through as any visited place's, and how much of it is left is its count. Its pins' boxes read the same visit read, `usePinVisits().isPinTicked(placeId)`: a pin's box is a tick on its place (`pinTickedIds`), so a whole visited only through one of its places is visited and its own pin unticked, the City of Graz after one house.

A row carries one count, the same in every region's list it is in (ADR-0206). A whole's is over the places its list names among its offered leaves, each listed place once (`whole_counted_places`, `docs/tech/experiences.md` § User visits), and a whole whose parts are only claimed reads none; it comes from `wholeCountLabel` (`visitWords.ts`), which Discover's card reads too: the traveller's own entry (`useVisitedExperiences().progressOf(id)`, `wholeProgress` of the visited-ids read) where they have been, and the row's `leaf_count` where they have not. The Struve Geodetic Arc reads "1 of 34" in Moldova's list after a station in Finland, "? of 34" ticked without naming a station, "0 of 34" before any visit, and "34 places" to a visitor who is not signed in. A whole of one offered leaf, as the Historic Centre of Prague, shows none. A work cast more than once (`cast_group`, ADR-0232 decision 4) says how many places it stands in, "4 places" for *Maman*, and never a visit count, since every cast is the work (`castGroupCount`). Any other place is one pin and shows no count. How many of a place's pins lie in the region is the open card's to say (*1/34 in region*), never the row's. A pin is in the region where its place is placed there (`in_region`, ADR-0232 decision 5): a part's pin by the part, and a place's own pin by the place. On the open card the visit chip (`VisitedStatusButton`, "1 of 34 visited"), and in Discover's panel the summary line and the places list's header, read the same count through `cardVisitCount`, never their own rows of points; a work cast more than once shows none there, its chip reading *You have seen Maman* once one cast is ticked (`visitedLabel`).

A place of no parts is ticked and unticked by its checkbox, as in Discover. A whole (`has_parts`) shows its state as a mark that is not a control (`VisitStatusMark`): no pointer, not focusable, read out as *Visited* or *Not visited*, and a click on it opens the row like any other; nothing else stands beside it. On the open card (`CardLocationList`), beside *In this region: k/n visited*, *Mark all in region* shows while a place of it in the region is unticked and *Unmark all in region* while one is ticked, as text buttons whose accessible names start with those words and name the place; both send the region and leave the places outside it alone, so the Struve Arc in Moldova's list offers only its point in Moldova. Discover's panel, which reaches every place of the whole, says *Mark all* and *Unmark all*. Its parts are ticked one by one on the card. A work cast more than once (ADR-0232 decision 4) is such a whole, and its card says so: under its makers, "Louise Bourgeois · stands in 4 places" (`CastGroupLine`, `CastGroupNote.tsx`), to a visitor who is not signed in too; its list of places is *Where it stands*: every cast a row to tick, in the region or not, one outside it saying where it stands (Ottawa's cast on Spain's list), with no fold of the places outside, no *Mark all*, no *k/n visited* and no *k/N in region* chip beside its kinds (`ExperienceExpandedDetails`), since every cast is the work, and a line under it says *Seeing any one cast is seeing the work. Tick the one you stood under.*, its second sentence gone once the work is seen (`CastGroupHint`). Each cast's pin carries the work's name with the place it stands at under it, opens the work's card, and on the map's hover card reads *You have seen it* once any cast is ticked (`HoverPreviewCard`); the pins themselves carry no visited state, as no pin on the map does. On a whole that shows no pin of its own (`offersWholeTick`), the card also holds the whole's own tick, *Visited, not sure which part* (`WholeVisitButton`): one visit on the whole that names no part, and taking it back leaves the parts. Pressing it opens one line, *Which places were you at?* (`WholeVisitAsk`), with *Mark them in the list* and *I don't remember*; the card's own list of places is the picker, with no dialog and no second list. *Mark them in the list* brings `CardLocationList` into view and takes the keyboard to it, leaving its caps as they are (Discover's `LocationsSection` opens its folded section the same way); *I don't remember* closes the line and leaves the whole at "? of N", and that whole is not asked again until the tab is closed or another traveller signs in (`wholeAsk.ts`, memory only). The line goes once a place is named, "? of 34" turning into "1 of 34", when the tick is taken back and when the card closes, so a later open does not ask. In Map mode it stands under the row, below the line offering a date for that tick (`LazyVisitDateLine`); in Discover's panel, whose date line stands under the place's row in the list, it stands under the button. Once a place is named the button is no longer offered, unless the whole's own tick stands, which stays to be taken back. On a whole that shows one, such as the City of Graz, that pin's checkbox is the whole's own tick. Every control here that writes a visit waits while any visit write of the traveller is on its way (`useVisitWritePending`). Below the card's actions, a signed-in traveller sees *Your trips*, the trips of their own visit to the place, and a part's own card (`PointCard`) shows the part's (`LazyTripsSection`, `docs/tech/experiences.md` § User visits), and an untick that removed trips leaves one line with an Undo above the list's rows (`LazyVisitRemovedLine`).

### The date offered after a tick

A tick by a signed-in traveller opens one line under the row that made it, never a dialog, and the tick
never waits for it (#2120; the rules are `docs/tech/experiences.md` § User visits). In Map mode the row is
the place's own: the list row (`ExperienceListItem`), a part's row in the open card (`LocationRow`) and a
part's own card (`PointCard`); a region's tick opens it under the region's row (`RegionList`), and a work
seen under the work's row in the works list (`ArtworksList`, #2653). In Discover it is the list row, also for a part ticked in the panel or on
its own card (`usePinVisits`' `lineAt`), and there the line names the part. The shell's store
holds which row it stands under (`lineAt` in `visitRemovals.ts`, a `RowKey`: a place's id, or one of
`pinRowKey`, `regionRowKey` and `workRowKey`, so a part listed as a row of its own and as a pin of its
site never shares one, and a region's row and a work's row hold their own line),
each row subscribed to its own boolean (`LazyVisitDateLine`); the line itself is `VisitDateLine` in the
trips chunk, fetched on the first tick.

- On a trip: "Visited today, 12 Nov · Change", today already saved, for a place that stands today; one
  that does not, Nelson's Pillar, is asked about with the years it stood (#3042, `docs/tech/experiences.md`
  § User visits). *Change* turns the line into "When
  were you here?" with the quick choices of the card's *Add a trip* (Today, Yesterday, This month, A
  year…, Pick a date, I don't remember), and Escape closes them.
- In past travels: "When were you here?" with the four latest years the place stood in, this year
  and the three before it for most, *Earlier…* (the date
  editor) and *I don't remember*; after a year, "Visited in 2015. Using 2015 for the next places ·
  Change". A tick far from the place that set the year asks again with "2015, like Pantheon" first.
  *Today* there makes the session a trip again: the next ticks say "Visited today" with no question,
  until a tick too far, too soon, or a burst of ticks asks again.
- A batch says how many places it covers: "3 places visited today, 12 Nov", "When were you at these 3
  places?".
- A work seen is one thing seen, not two places, though the tick gave its venue a visit too (#2856):
  "When did you see Venus de Milo at Louvre Museum?", or with no venue where the venue was visited
  before, and "Seen today, 8 Dec" once a date is saved (`Seen` in `dateOffer.ts`; `thingsIn` in
  `offerRuntime.ts` counts the venue with its work). A later tick that joins the line counts places again.
- A wrong guess, once a session: a tick that turns a trip into past travels while places were saved as
  today in the last 2 hours first asks "Museo del Prado and Museo Thyssen-Bornemisza were saved as
  today. When were you there?" (two places by name, then "and 1 more place"), with the years of past
  travels, *Earlier…*, *I don't remember* and *Today is right*. An answer says "Moved to 2019: Museo
  del Prado and Museo Thyssen-Bornemisza · Undo" above the tick's own question, which offers "2019,
  like Museo del Prado" first when the tick is far from them; a place dated meanwhile is left out of
  that sentence. *Today is right* moves nothing and asks the tick's own question. A place saved
  before midnight is named with the date its trip holds, "Museo del Prado was saved as 13 Nov,
  Museo Thyssen-Bornemisza as today", and the choice that keeps the dates is then *That's right*.
- The cross closes the line: a date it showed stays saved, a question it asked saves none. *Don't ask
  in this session* closes it and opens no line for 12 hours, or until the tab closes or who is signed in
  changes if that comes first, a reload keeping it; on a trip today
  is still saved for each tick, and shown on the place's card.
- The session itself — the recent ticks, past travels or a trip, the followed answer, the carried
  year and the places saved as today on a guess — survives a reload and an address opened in the same
  tab, and ends with the tab or a change of who is signed in, as the silence does (#2536): Museo del
  Prado and Museo Reina Sofía saved as today, then Kyoto opened by its address and Kinkaku-ji ticked a
  minute later, asks "Museo del Prado and Museo Reina Sofía were saved as today. When were you there?"
  It is kept in `sessionStorage` (`OFFER_SESSION_KEY`, `dateOffer.ts` `storedSession`), keyed to its
  traveller, its coordinates rounded to about a kilometre, and cleared too by a load that finds the
  session over or another account's (`forgetStoredOtherThan`, called from `useAuth.tsx`), under the rule `docs/security/SECURITY.md`
  § Data Classification sets for a traveller's history in browser storage.

Only the newest tick keeps a line; an untick closes it, and so does a change of who is signed in, the line being the ticking traveller's alone. The sentence is a `role="status"` region, so
it is read out once when the line opens or changes; every choice is a button, held by
`useVisitWritePending()` while a visit write is on its way, and no focus moves.

### A tick the server refuses

A tick or an untick the server refuses opens no line: it says why in a snackbar at the foot of the
screen, in Map mode and Discover alike, and the box stays as it was (#2856). The tick and untick
writes of `useVisitedExperiences`, `usePinVisits` and `useViewedTreasures` keep the refusal in their
`onError` for the traveller who made it (`refusedVisit` in `visitRefusals.ts`); `useVisitedRegions`
rolls its optimistic tick back first and then keeps it (`noteRefusedVisit`). `VisitRefusedSnackbar`,
mounted once in the shell (`App.tsx`), draws it through `EditRefusedSnackbar` until it is dismissed
or the next visit write starts. A trip's date is not among these: a refused date is said in the date
line or the trips section itself. The words are the server's where it wrote them for the traveller,
a 409: "Old St. Peter's Basilica was demolished in 1505. No visit can be recorded before 1900.",
"This region is not on the map yet, so it cannot be marked visited." A 404 on a work, one a curator
took off the list while the page was open, says "This work is no longer offered, so your visits were
not changed. Reload the page to see the list as it is now.", and on a place the same of the place.
On a region it says "This region is no longer in this world view, so your visits were not changed.
Reload the page to see it as it is now." On the answer to which side of a place the traveller was
on, whose place stays offered, it says "Your visit to this place, or a region you chose, is gone,
so nothing from that region on was saved. Reload the page to see your visits as they are now.", since under
*Both* the sides before it stand. A failure with no answer, or a server error, may come after
the write was made, so it says only "Saving this could not be confirmed. Reload the page to see your
visits as they are now." (`refusalWords`). A write the server answered 401, whose session could
then not be renewed because the renewal got no answer, was refused unread and not sent again, and says so in the words `apiFetch` gives it: "Your session could not be renewed just now, so
nothing was done. Try again in a moment." On a side it says "…so nothing from that region on was saved.", since under
*Both* the sides before it stand. It is kept for the sign-in that made it: another traveller
signed in after it never reads it, nor does the same traveller once they signed out and in again.

### Lifecycle and what the map draws

The markers draw what stands and is listed today, as the list does: offering somewhere
demolished as somewhere to go is the one thing this data can get actively wrong. A place that
no longer stands there, or that a list kept outside the catalogue no longer names, is in its
kind's section at the end of the list (ADR-0217 decision 7), and its pins are drawn while that
section is open and not before (`useNoLonger().shown`, read by `ExperienceMarkers` and by
Discover's view). The batch holds the sections' pins with the list's, so opening a section
asks for nothing new, and a row the list shows always has its pins rather than a confident
`0/N in region`. See `docs/tech/experiences.md` § The section of what no longer stands for the
rule itself.

**As of a past year** (#2653, mock V4). A moved place's card in Map mode offers a year of its own, the last year the place stood at its old site all year ("See it in 2009", `PastSitesLine`, #3044), which sets the same setting and flies to the old site; Map mode offers it only where the open region's list as of that year still draws the place (`useSeeInYear`), and Discover's card says where the place stood without the year. A signed-in traveller sets *Places as of: Today ▾* at the
head of Map mode's Experiences panel (`RegionDescriptionSection`) or of Discover's kind list
(`DiscoverExperienceList`), both one `PastYearControl` (`components/shared/`) over one setting for
the tab (`pastYear.ts`, a module store read with `usePastYear`): both lists, their counts,
Discover's tree counts and the map follow it, and the visits do not change. Its menu holds
*Today*, the years given on a trip in this tab, each captioned "The year you gave for Chavín"
(`noteLineOffer`, told the offer the date line shows), and *Another year…*, a
*Year* field held to 1900 to this year in UTC, the rule the read holds its body to (`isListYear` in `@tyr/shared/visits`). A year set tints the strip, puts an ⓘ beside it ("Lists
show what stood and was listed in 1980. Your visits do not change.") and *Back to today*. The date
line under a tick offers it once per year in the tab, "Show places as they were in 1980?" with
*Show 1980* and *Not now* (`PastYearOffer`, which `LazyVisitDateLine` draws under the line); it
never switches by itself, and a trip saved with no date offers nothing. The offer and the year
live in the list's chunk, not the trips editor's, which a tick fetches and which adds nothing for
them: the offer hands itself to the date line's store (`showDateLine` in `visitRemovals.ts`), as
it did its row, and `LazyVisitDateLine` reads it there (`useDateLine`) and tells `noteLineOffer`
(`pastYear.ts`) the year the tick saved, or while the tick's own date is still asked the year its
answer to the guessed dates moved them to, Museo del Prado and Museo Thyssen-Bornemisza to 2019.

A year set reads the traveller's own past lists (`fetchPastRegionList`, `fetchPastRegionCounts`
in `api/experiences.ts`), under query keys that carry the year (`queryKeys.experiences.byRegion`,
`discover.experiences`, `discover.regionCounts`), so going back to today reads today's cached
answer. Each kind's sections follow its list in the order *No longer there* or *No longer
listed*, then *Not yet listed*, each folded and opened by its own key (`sectionKey`,
`components/shared/sectionMarks.ts`: a kind and a section); a not-yet place's chip reads
"Inscribed in 1983" (`noLongerWords`), and a kind that listed none of its places in the year
says so above its sections ("None was listed here in 1980. Those listed later are below.",
`sectionsLead`), asked of the kind's places in the whole region, not of those the map's view and
the type chips leave (`totalByKind`). The locations batch stays today's: it holds every past screen's pins already,
since what a past list or section offers is offered today or in today's sections, and neither
the past list nor its sections hold a place a crowded city crowds out today, whose pins the
batch leaves to its tail. The year is
in no address and no browser storage, and a change of who is signed in forgets it
(`forgetPastYear`, from `forgetTraveller`).

## Marker model

**Every place, not one of them** ([#558](https://github.com/uncovering-world/track-your-regions/issues/558), ADR-0028 decision 1). A serial nomination *is* its parts, and the map used to draw one of them: Gondwana Rainforests was a single dot 171 km from any component, and the Rock Art of the Mediterranean Basin one dot for 734 rock shelters. `buildExperienceMarkers()` now emits a marker per place a reader may go to, and both surfaces call it — Map Mode and Discover cannot disagree about what an object is. Measured on Europe with the World Heritage kind expanded, which is the set both surfaces were reading: its **467 objects drew 467 markers and now draw 3463**. The whole region holds 661 offered objects over 3725 visible places in the database (3531 of them under UNESCO); the app draws fewer than the raw count because an object with any in-region place draws only those. The Rock Art of the Mediterranean Basin contributes 734 of the 3463, the Frontiers of the Roman Empire 420 and Aalto Works 13. Panning at marker zoom holds a **59.9 FPS median** (p95 50 ms, worst frame 83 ms) with 1698 of them drawn.

**An object made of parts has no pin of its own** (#2122). Seville's World Heritage site is its three places — the cathedral, the Alcázar, the Archivo de Indias — and nothing is drawn for the site itself: not a pin at a coordinate of its own, not a pin standing in for its parts before the region's batch has loaded them, not a dot for it on selection. Only the map merges parts on zoom-out: Map mode's heatmap below `HEATMAP_MAX_ZOOM` and Discover's clusters. A place that is not made of parts keeps its own coordinate as the pin while the batch holds none of its pins (`standInMarkers`). The reads say which is which: a whole's row carries no coordinate, `latitude` and `longitude` null, and `focus` instead, the frame of its places the server measured (`docs/tech/experiences.md` § Where a reader is told an object is), and every surface asks `ownPoint()` (`utils/placePosition.ts`) rather than reading the two fields, so a whole falls through to its places or to its `focus` and never to a dot. A whole that shows no place has neither, and its card says *None of its places is on the map yet.* (`NoPlaceShownNote`).

**One place is one pin** (#2122, ADR-0232 decision 3). A place is one pin whatever number of points its sources gave it: the Monastery of Saint John of Rila, two points 131 m apart, is one. The batch lists a place's pin under every object that shows it: Seville Cathedral, a place of worship of its own, is also a part of Seville's site, so its pin arrives under both, keyed by the cathedral. `buildExperienceMarkers()` draws it once, opening the place itself — the row the batch sends with `own_pin`, where the other row lists the pin for a place below it (#2534): with Oshino Hakkai a whole inside Fujisan, a pin at Oshino Hakkai's own pin opens Oshino Hakkai, though both are made of parts, and a pond listed under both opens the row drawn first — with the kinds of both (`mergedKinds`: each kind once, in the kinds' order, so the cathedral is a split disc of World Heritage and Places of worship where both are shown). `MarkerData.experienceIds` names every object the pin is a place of: a row's hover rings it (`updateHoverFromList`), selecting either row takes it off the marker source for the highlight, and Discover reads the same list from the feature's `alsoOf` through `featureShowsExperience` (`scene.ts`). The world layer answers one row per place on the server (below).

**An area is its outline, a line is its line, from the zoom it reads as one** ([ADR-0218](../decisions/0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md) decision 5, [ADR-0233](../decisions/0233-an-outline-from-the-layer-is-read-only-from-an-area-object.md), [ADR-0239](../decisions/0239-a-place-holding-an-outline-of-a-hectare-or-more-is-an-area.md), #2652). A place standing on its own outline or line (`extent` set, `docs/tech/experiences.md` § A record's shape and its ground) is a pin while it would read as a speck and itself from `shape_min_zoom`, the zoom from which its frame's longer side spans 16 pixels, or for an outline of several pieces the first piece's: Naqsh-e Jahan Square, 560 m from end to end, is a pin at zoom 10 and its outline from zoom 11; the Øresund Bridge is its 8 km line from zoom 7; the Palaces and Parks of Potsdam, an area by its 644 ha outline, are a pin at zoom 8 and their six parks from zoom 9. The ground arrives in two halves ([ADR-0241](../decisions/0241-the-map-reads-a-regions-outlines-and-lines-for-its-view.md), #2786). The region's locations batch carries where it stands: its `shape`, `pin`, `extent` and `shape_min_zoom` (`groundsByExperience`, `groundsOf` in `controllers/experience/placeGrounds.ts`), which every pin, ring, hover and fly-to reads. The outline or line itself is read for the view: `useGroundsInView` asks `GET /api/experiences/by-region/:regionId/grounds` for the places the same batch answers for (`regionPlaces.ts`), drawn at the map's whole zoom and meeting its viewport, snapped outward by a quarter of its span (`groundsView.ts`, the world layer's `boxForViewport`), on `moveend` after 150 ms, with the batch's `includeChildren`: Map mode the region alone, Discover with its descendants, so both maps draw the same grounds at the same zooms. Each is cut by half a pixel at the next whole zoom as well as by the cut a card's is sent at (the outline or line without the vertices that move it by less than half a pixel at zoom 18, or of a 1,024-pixel frame where that is coarser, the cut doubled until it leaves 800 vertices at most, and with six decimals, #2762, ADR-0239: the Okavango Delta's outline says where the site is, and the basemap's water draws its channels). The snapped question is the cache key, under the batch's; a view the question held covers, the same whole zoom inside its box, asks nothing (`heldQuestionCovers`), so neither a pan nor a zoom-in within a zoom asks again, a write that refetches the batch refetches the grounds, and the previous answer stays drawn while the next is in flight. `withShapes()` (`api/experiences.ts`) joins the two halves; a place whose outline or line is not in hand yet is its pin at every zoom (no `untilZoom` on the pin or on its selection's dot), so the hand-off is never neither. Over Europe framed at zoom 3 the read sends three outlines, over Madrid at zoom 8 none, over Potsdam at zoom 12 the Palaces and Parks. A crowded-out place's ground, outline included, rides on its own locations read once its card is opened (`ground`, `drawnGroundsOf`: `useTailLocations` in Map mode, `selectedExperienceGround` in Discover, which marks and frames the open card by it, and draws its outline from it while the view's read has not brought it). `buildExperienceMarkers()` draws such a place as one pin at its `pin` — the point the database put on the outline's surface or on the line, never the coordinate it gave up — carrying `untilZoom`; the scene's pin layers keep a feature only below it (`UNTIL_ITS_GROUND`), and the ground's layers only from its `fromZoom`. MapLibre reads a zoom in a filter at the tile's whole zoom, so both switch at the same step. `buildGroundedPlaces()` picks the grounds under the pins' kind rule and in the pin's colour, and `groundLayers.ts` declares how they are drawn, for both maps: an outline as a 15 % wash with a 2 px edge, a line as a 5 px stroke with round ends, and no name on either (#2776): the hover card names the place, and the open card a selected one. They are added before every pin, so the Shah Mosque on the square's southern edge keeps its pin over the outline. A whole made of parts that holds an outline of its own is drawn as its outline with its parts' pins over it. A serial object (shape `none`) holds no ground and is framed and marked by its parts, each of which stands on its own outline like any place ([ADR-0242](../decisions/0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md)): the batch keys a ground by the place its pin is, and `buildGroundedPlaces()` reads a part's ground from the object's locations, carrying the object (`experienceId`) and the part (`locationId`) on the feature keyed by the part (`placeId`); a place shown by its own row as well owns its ground there, whichever row comes first, and the object that lists it keeps it among its own (`alsoOf`), so selecting the Berlin estates still marks Britz's outline. An unnamed part's outline is named by its reference (`locationLabel`). A serial object's row is in view where one of its parts' outlines meets the view (`experienceIdsInView`), and its hover marks every part drawn as its own ground. In Discover the open serial object's parts are marked at their own pins, each going at its zoom, from the parts' grounds its locations read carries (`partGrounds`, `selectedPartGrounds`), and its parts' outlines are drawn from that read's places, an unnamed one named by its reference, when a crowded city's tail leaves the object out of the batch, else from the batch's (`groundLocations`); every one of its places is drawn as its outline, one outside the region included, as its dots mark every one, so no dot hands over at its zoom to nothing (`buildGroundedPlaces`' `wholly`), and a part's dot stands at its ground's pin before the outline is read, as its marker does; a part's outline hovered names the part on its object's card, and clicked opens the part on its object's card in one step (`openPart`). A part row's hover, in either map, rings the part at its own pin while that pin is drawn, and marks its outline from its zoom; a row still hovered when an outline arrives is drawn once more over it. A serial object's own read draws no extent in Map mode (`useExtentLayer`), whatever outline another source left on it. The Berlin Modernism Housing Estates are seven estates, each its pin and then its own area, Britz's horseshoe included; the smaller outline is drawn above a larger one it lies in (`SMALLER_ABOVE`), so the Villa dei Misteri stays under the pointer inside Pompeii. The outline or line answers the pointer as the place's pin does, its hover and its click (§ An outline or a line answers the pointer). Selecting the place marks it at its pin while its pin is drawn, and on its own outline or line from its zoom (#2763): the selected place's ground features carry `selected` (`buildGroundFeatures`), which draws its wash at 30 % and its edge at 4 px, or its line at 8 px, over its neighbours, and the highlight's dot at its pin carries the pin's `untilZoom` (`groundPinPlace`, `scene.ts`), so the highlight layers stop where the pin stops (`UNTIL_ITS_GROUND`) and no ring stands in the middle of Meidan Emam at zoom 16. The list's fly-to frames its `extent` through `smartFitBounds` with the pin as anchor, never a box re-derived from the geometry (§ Antimeridian Handling in `CLAUDE.md`). In Discover the open card's outline is drawn even when a crowded city's tail leaves it out of the list (`groundedRows`, `discover/discoverSelection.ts`), the open card is marked at its pin with each of its places beside it where it has several, so a dot of one still opens that place's card (`highlightPlaces`), the pin's dot going at its zoom as Map mode's does while the places' dots stay, and on its outline or line from there, a card hover rings the pin rather than the point the place gave up, below its zoom only, and an outline that arrives after a frame of the card's points frames it once more, never after a selection made on the map (`shouldFrameSelection`). Every outline or line drawn carries its credit: `GroundCredit` asks the map what it draws each time it comes to rest and writes "Outline © OpenStreetMap contributors" (or "Line", "Outlines and line") as a control of the map's bottom-right corner, over the basemap's attribution so the two stack on a phone, while one is on screen, nothing otherwise, the rule `ExtentLine` follows on a card. The world layer reads `pin` for a place's own row, so the Øresund Bridge's pin stands on the bridge rather than at the coordinate a source gave; it draws no outline, since below a region it shows pins only.

**A pin shows the kinds of its place that the surface is showing** (#1262). `buildExperienceMarkers()` gives each pin `kindColors`: the colours of the place's kinds among those shown — the one kind of Discover's `?kind=` view, and otherwise every kind but those whose groups the reader folded in Map Mode's list (#2777) — in the kinds' display order. One colour is the plain disc. Two or more different ones add a split disc over it, one slice per kind, named by its colours (`splitPinIconFor`, the feature's `icon`; the world layer asks the same rule) and drawn on first use by a `styleimagemissing` listener each map registers (`addSplitPinImages`, `scene.ts`); its layer (`sceneSplitMarkerLayer`) is one of the pin's interactive layers, and the plain disc under it is what shows if no canvas can draw the image. Seville Cathedral is half World Heritage and half Places of worship with every kind shown, and plain in either kind's view.

**A pin the source placed only roughly is a ring** (#1912). `buildMarkerFeatures` carries `approximate` on a pin whose point the World Heritage list gave only to the whole minute or on a point several components share (`pointRoughSql`, read off the line's record, #1853, #2123), and the scene's pin layer (`sceneMarkerLayer`) draws it white with a thicker ring in the kind's colour rather than a disc: "about here", so a traveller does not navigate to the Longmen Grottoes' point, 10 km from the caves, as if it were exact. The world layer rings its pins too (below). A place shown in several kinds keeps the ring rather than its split disc (#1262), which would cover it: the ring is what a traveller navigating by the map needs. The rows and cards say why (`ApproximateLocationNote`, `utils/approximateLocation.ts`): the point's own card and a place of one point in full, a row of a card listing many with the focusable word *approximate location* beside whatever the row says already (a claim, or where a place outside the region lies), its reason in the tooltip, unless a curator placed the point. A curator's placement clears the mark and the ring with it.

The world layer draws the same disc, and the same ring for a point placed only roughly: its markers read carries `approximate` (#1912), and `KIND_PIN_COLOURS` (`worldPointLayers.ts`) reads the ring's colour off the kind as the layer reads its disc's. Its markers read carries `kinds` — every kind of a place offered in more than one, null for the rest, so the column costs next to nothing (163 bytes gzipped over 5 580 points of Europe on 2026-10-05) — and `worldPointsCollection` turns a point's kinds into its `kindIds` property, as text since `queryRenderedFeatures` hands properties back as scalars, and its `icon`, which `worldSplitIconFor` names on the map of every kind only; `worldSplitMarkerLayer` draws it, listed in `WORLD_MARKER_LAYERS` so the disc answers the pointer. The hover card names every kind of the place on both layers — "Art Museums · Archaeology" (`placeKindNames`, `utils/placeKinds.ts`; the world layer's hover reads the names of `kindIds` through `kindNameOf`) — whichever kind the map is showing.

A marker feature's handlers resolve the object through `properties.experienceId` and the pin through `properties.locationId`, the place it is the pin of, on both surfaces: both build their features with `buildMarkerFeatures`. Its top-level `id` is the pin's key, `${experienceId}-${locationId}`, and nothing reads it back — MapLibre parses a string id to its leading integer, so for MapLibre every place of an object carries the object's id, and neither marker source reads feature-state (`maplibre-patterns.md` § Where a feature's id comes from). Discover promotes no id either: `properties.experienceId` is the experience, so promoting it would key every place of an object the same. The hover dedupe is keyed by place for the same reason: keyed by object, the ring and popup stayed on the first part the pointer touched while it crossed the other thirty-nine. A row's hover rings **every** place of its object — in Discover, where the source is clustered, that means a ring on each of its drawn pins plus one on each cluster bubble holding the rest, since a bubble sits at its members' centroid rather than at any of them.

**Which places an object draws is one rule.** `representablePlaces()` in `buildMarkers.ts` answers it — the places in this region, or all of them when none is — and the builder, the highlight, the list-click fly-to and the list's view filter ask it rather than re-deriving the in-region preference. In Discover the selected object is drawn from its own per-experience fetch instead, so its hover ring and its highlight read *that* set, and its marker source reads the region batch.

Map Mode uses five GeoJSON sources:

- `exp-extent`: the outline of one place — whichever is hovered, else whichever is selected — where the catalogue holds one, which today means an Archaeology site's excavation boundary as OpenStreetMap drew it (ADR-0059). Mounted **first**, so its 15% wash and its 2 px outline are added before every marker layer and nothing the reader clicks is painted over; the outline takes the object's own pin colour, carried on the feature. Set on selection, and on a hover that has *rested* — 150 ms, and only for a place whose kind can have an outline at all (`hasExtent`), since the only way to find one is the single-experience read and that route sits under `publicReadLimiter`. Cleared when the pointer leaves and when the selection goes; a place with no boundary draws nothing. The card carries the same fact in words, with the credit ODbL asks for (`ExtentLine`)
- `exp-ground`: the outlines and lines of the places standing on their own, an object's or one of its places', drawn from their zoom (above), under every pin, keyed by the place (`promoteId`, `GROUND_PROMOTE_ID`, `placeId`) for the hover's feature state, the smaller outline over the larger (`fill-sort-key`, `line-sort-key`)
- `exp-markers`: the in-region places, unclustered — one marker each, one for a place two listed objects show, or one at a place's own coordinate while the batch holds none of its pins (never for an object made of parts). Below `HEATMAP_MAX_ZOOM` (5) it draws as a density heatmap — which now measures where the *places* are rather than where their objects were pinned; from that zoom it draws as individual markers
- `exp-highlight`: the places the selected experience *shows* — `shownPlacesFor()`: its in-region places or all of them when none is in region, matching the marker fallback below, so a hand-assigned experience does not vanish the moment it is selected — or the experience's own coordinate when no pins have loaded for it at all, which is the common case in a region fetched without descendants; nothing for an object made of parts then. Selecting removes the marker from `exp-markers`, so without that last case the act of selecting made the experience disappear
- `exp-hover`: hover ring/glow

For an experience with no in-region place at all, every place it has is drawn instead. That state is what a curator's manual assignment produces: `assignExperienceToRegion` writes `experience_regions` alone, and the reason to assign by hand is that spatial containment missed the point. Skipping those left the row without a marker, so hovering it painted nothing and left the previously hovered row's ring standing in for it — `updateHoverFromList` now clears the ring when it finds no marker rather than returning bare. `representablePlaces()` is that rule, and every surface asks it through that one function rather than re-deriving it. Selected experience markers are removed from `exp-markers` and rendered via `exp-highlight` instead.

Map Mode builds a marker for every place — `buildExperienceMarkers()` in `components/experienceMarkers/buildMarkers.ts`, a pure function of the experiences, their pins and the kinds the reader folded. It used to stop at 100 and show an on-map indicator saying so. The cap was removed because it silently disabled the list→map hover past it: the highlight resolves an experience through the marker set, and returns without a sound when it is absent, so in a 200-experience region half the rows hovered to nothing. The heatmap is what makes the full set affordable to render below its threshold.

### An outline or a line answers the pointer

From its zoom a place standing on its outline or line has no pin: the ground is the place (#2776). It answers the pointer the way the pin it replaces does, on both maps, through one module (`groundPointer.ts`) and one component (`GroundChooser.tsx`). Where outlines overlap the design follows what mature map interfaces do: ArcGIS's popup over several features, QGIS's list of identified features, Google Maps' chooser between overlapping places. Every place under the pointer answers, and a click asks which.

| The pointer | Map mode | Discover |
|---|---|---|
| over one ground | the pin's hover card (`HoverPreviewCard`: name, subtitle, kinds, picture and credit), described at the pointer, so it takes the corner away from it, and the name's popup following the pointer | the pin's hover card (`DiscoverHoverCard`), in its corner |
| over two or more | one card: the smallest place's picture, then every place, smallest first, each with its kind's colour, its name and its kinds, five at most and "and N more", then "Click to choose one" (`GroundPlacesList`); the popup names the smallest "and N more" | the same card |
| click on one | selects the place, as its pin's click (Map mode toggles it, as the pin does) | the same |
| click on two or more | a menu at the pointer (`GroundChooser`, MUI `Menu`: `role="menu"`, labelled *Places here*, the keyboard on its first item, Escape or a click outside closes it and selects nothing), the same places as buttons; picking one selects it | the same |
| over a pin, a dot, or a bubble drawn over a ground | the pin, the dot or the bubble answers for itself, as before | the same |

**Which places are under the pointer** is `groundsUnderPointer()`: `queryRenderedFeatures` at the point over the fill and the line layers (`GROUND_LAYERS`), after asking whether a pin, a dot or, on Discover, a bubble is there first (`pinOver`, `OVER_THE_GROUNDS`). A place is one feature in the ground source, but an outline cut by a tile edge, or a line drawn by its plain and its selected stroke, comes back more than once, so the answer is de-duplicated by the place's id. It is ordered by the place's `size`, which `buildGroundFeatures` writes on each feature (`groundSize`: square degrees with the longitude scaled at the latitude, which ranks outlines that overlap; a line covers none). On the dev catalogue, Red Square (0.032 km²) is listed before the Kremlin and Red Square (0.398 km²) it lies in. The card is the first place's: its pin's card, the object's own or the pin of the one of its places the ground is, which names that place (`groundPreview`, ADR-0242): over the object's own outline the object's pin, never one of its places' pins or another object's sharing its point; the row's own card where no pin of it is at hand. A click on one of an object's places opens that place's card with its object's, as its pin's does (`openGround`).

**The hover is imperative**, as § What a hover is allowed to re-render requires. `wireGroundHover()` listens to the map's `mousemove` and `mouseout` and reports *over* (the places and the point) on every move and *off* once. Each map's own hover code answers in the key space its pins dedupe in: a ground's key is `ground:` and the places' ids (`groundHoverKey`), so moving between two places, or from one place onto an overlap, writes the card again, and moving within one writes nothing but the popup's position. Moving from a pin onto a ground and back hands the hover over within one move, as a pin and a dot do. In Map mode the pins' leave asks the ground as well (`hoverKeyAt`). In Discover the ground's listener is registered before the pins' leaves, which stand aside for a hover the ground has taken. A ground hover writes no ring (`EMPTY_FC`). It marks the places on their ground through feature state (`markHoveredGround`: `hovered` on `exp-ground`, keyed by the place), which draws the wash at 30 %, the edge at 4 px and a line at 8 px, as a selected place is drawn. The hover writes flags and rebuilds no source. A flag written before the view's read brings the outline is kept for it.

**A row's hover marks the ground too** (#2772). Hovering a row in Map mode's list, or a card in Discover, marks the place's outline or line the same way, from its zoom. The ring at its pin carries the pin's `untilZoom` (`RingPoint`, `buildPointsHoverData`), and the hover layers keep a feature only below it (`UNTIL_ITS_GROUND`, the pins' and the selection's filter), so the ring stands at the pin while the pin is drawn and never at the centre of the outline. Map mode marks a row's place only where it holds its outline (`groundsRef`); a part's row names a point and marks nothing. Discover reads the zoom through `groundZoomRef`.

### Density instead of clusters

Overview zoom shows a heatmap rather than clustered counts. It replaces clustering rather than sitting beside it: a clustered source cannot drive a heatmap, because MapLibre substitutes aggregates for the points and the heat would be computed from cluster centroids. With `cluster` off, the one source serves both the heatmap below `HEATMAP_MAX_ZOOM` and the individual markers from it.

Three paint properties carry the design, and each is set against a specific failure:

- `heatmap-radius` is **flat** (16px). It is in screen pixels, so zooming in spreads the points across more of the screen while the blur stays the same size — which is what makes a blob resolve into the structure inside it. Growing it with zoom cancels exactly that.
- `heatmap-intensity` **rises with zoom, from well below 1**. Because the radius is fixed, each zoom level covers roughly a quarter as many points and density falls about fourfold per level — flat intensity made the layer fade out on the way in. The overview value is held low for the opposite reason: at 1 a single lone point peaked near the top of the ramp on its own, so a one-site town read the same as Rome and the continent came out a single blob. Saturated density cannot be separated by any palette, because every such pixel asks the ramp for the same value.
- `heatmap-color` is **one blue** whose lightness runs the whole way ([ADR-0314](../decisions/0314-a-travellers-screen-is-the-map-and-one-still-panel-and-green-says-only-i-was-here.md) decision 4), so it says "much more here than there" and not only "something is here", and the green of a visited region reads beside it. On the dark ground the ramp is turned over, since there the light end is the strong one: `onGround(layer, mode)` in `layers.ts` gives a heat layer the ramp of its theme and hands every other layer back as it is.

The handover is a cross-fade, not a threshold. `minzoom` cannot express one — MapLibre applies no fade to circle or symbol layers at a zoom bound, so markers bound to `HEATMAP_MAX_ZOOM` appeared at exactly z5 while the heat had already ramped to nothing just below it, leaving a band around z4.9 with faint heat and no markers. Both now span `MARKER_FADE_START` → `HEATMAP_MAX_ZOOM` and ramp opacity across it in opposite directions.

Removing clustering removed the only asynchronous path in the hover: `getClusterLeaves` was what made an answer arrive after the pointer had moved on, and the ownership-token machinery existed solely to discard those stale answers. A list hover now paints the ring on the marker's own point directly — `updateHoverFromList` takes no map handle at all, which also removed a guard that had started skipping the "clear the ring" branch whenever the map was not ready yet.

Discover Mode still uses clustering (cluster circles, count labels, hover ring, selected-location highlights) with a dedicated map instance and imperative MapLibre event wiring — the heatmap is Map Mode only. Its clusters count **places** since #558: measured on the same set as above — UNESCO in Europe — 467 objects draw the same 3463 points, the largest clusters reading 843 over central Europe and 526 over the Balkans. A cluster label counts rendered features, one per point (§ Marker model). A cluster of one-point-per-object counted sites; a cluster of places counts what a reader zooming in is about to be shown.

### One scene, two maps

Map Mode declares its layers in react-map-gl JSX and Discover calls MapLibre on its own map instance, but what they draw is one declaration (#1132): `components/experienceMarkers/scene.ts`. It holds the three source ids (`SCENE_SOURCES`: `exp-markers`, `exp-highlight`, `exp-hover` — the same on both maps, which are separate instances), the layer ids (`LAYER_MARKERS`, `MARKER_LAYERS`, `LAYER_HIGHLIGHT_POINT` and the rest), the layers with their paint — the pin, its split disc for a place shown in several kinds, the highlight's red ring and dot, the hover's orange glow and ring — and the order they are painted in: the pin and its split disc (`SCENE_MARKER_ORDER`), then the selection and the hover over it (`SCENE_OVERLAY_ORDER`). It also holds the builders of what those sources carry: `buildMarkerFeatures` for the markers (and `featureShowsExperience`, whether a feature is a pin of an object), `buildHighlightData` for the selection (a dot that names no one place carries a null `locationId`), `buildPointHoverData` / `buildPointsHoverData` for the rings, `buildSizedRing` for a ring sized to sit outside a drawn bubble, and `EMPTY_FC` to clear.

Each map adds only what is its own, declared where it is added rather than as a copy:

- **Map Mode's cross-fade with the heatmap.** `layers.ts` spreads the scene's pin layers and adds a `minzoom` at `MARKER_FADE_START` and the opacity ramp across the band (§ Density instead of clusters). The selection and hover layers it takes as they stand, and `worldPointLayers.ts` spreads `layers.ts` in turn.
- **Discover's clustering.** `discoverMapLayers.ts` clusters the markers source, adds the bubbles and their counts (`LAYER_CLUSTERS`, `LAYER_CLUSTER_COUNT`), and keeps each scene pin layer off the aggregates with `unclustered()`, which joins `NOT_CLUSTER` to the layer's own filter. A grounded place's pin is clustered with the rest up to zoom 12, so a bubble may count a square whose outline is already drawn beside it.

The grounds are a declaration of their own beside the scene (`groundLayers.ts`: `SOURCE_GROUND`, `GROUND_ORDER`, `buildGroundFeatures`), which both maps add under everything else: Map mode mounts its `<Source>` second, after the hovered extent, and Discover adds the layers before its bubbles.

Both maps' listeners name layers and sources by these constants rather than by string literals. `scene.test.ts` holds Map Mode's layers to the scene with only the cross-fade added, `discover/discoverMapLayers.test.ts` holds Discover's to it with only the clustering and the grounds added, and `ExperienceMarkers.order.test.tsx` holds Map Mode's mount order to the scene's order. A change to the ring's size or the highlight's red is therefore made once, in `scene.ts`, and either map drifting from it fails one of those specs.

## The world layer: a kind's places before a region is chosen

With no region selected the map used to be empty — markers and the heatmap are built from a
region's own read, so there was nothing to draw — and the places that belong to no region at
all (#470) were on no map anywhere. `WorldExperiencePoints` draws the catalogue itself
(#910, [ADR-0061](../decisions/0061-the-catalogues-world-map-is-a-read-of-the-api-not-a-tile-source.md)):
every reader-visible place of one kind, or of all kinds, across the whole world.

**A link to a region never draws the world on its way there** (#2044). On `/wv/5/r/6737` the
selection arrives a round trip after the map mounts, and without it the map's level reads as
the whole world. `regionPending` from `useNavigation` closes that gap: it is true while the
address names a region and nothing is selected yet. It is derived in the render, so the first
frame already has it. While it holds, `useWorldLayer` keeps the layer off and `useTileUrls`
returns no tile URL, so a link to the Prado's card reads no point of the catalogue and no
world tile on its way. A departure passes through the flag for the one commit before the
address catches up, which draws no world either. An addressed region that never resolves is
written out of the address (`useAddressedRegion`), which ends the wait and brings the world
back. The map itself is built only once the addressed region is the one selected and that
frame has painted, or a second after it mounts where it never is (`useAfterPaint`,
`docs/tech/performance.md` § A region's header paints before its map starts): the identity, not
the flag, since a return to another region through the history keeps the region selected before
until the addressed one arrives. On a region's link the flag stands only on the deadline's path.

**It is a read of pins, not of objects.** The catalogue's objects stand at more than twice as
many places a traveller can be sent to (3 766 objects at 8 842 places on 2026-09-22), and a serial World Heritage site is one row and
hundreds of them. A read of objects answers one row where a traveller has hundreds of places to
go, so the layer reads `GET /api/experiences/points`, which answers one row per place a reader
finds on the map (ADR-0232 decision 3): a place's own pin, and each pin of a whole's offered
places, never a stored point (`placePins.ts`).

**It reads the endpoint rather than a tile source, and that was measured rather than
assumed** (ADR-0061). The first build of this layer *was* a Martin function, and what decided
against it is that a tile cannot go stale honestly: Martin caches under the tile URL and sends
no `Cache-Control` (its `ETag` hashes the cached bytes, stale ones included), so a place a curator had marked lost kept being drawn until the server was
restarted. Through the endpoint the read is a React Query key that `invalidateExperiences`
clears, and a verdict was measured showing up in the very next request.

**Two tiers and one build.** Below the marker band the read is the heat's, and it answers
density rather than places: one point per cell of a tenth of a degree that holds a place, at
the mean of its places and weighted by how many there are (`overviewCells`, #3100) — 10 249
cells for 21 081 places and 53.6 kB brotli for every kind at once on the development
catalogue of 2026-12-17. At and above the band a pin carries its place (`placeId`), its name,
its kind and its type. Each place is counted once: among the markers a place its
own arm and its whole's both read — Seville Cathedral, a place of worship and a part of
its site — is one pin opening the place itself, with the kinds of both rows (`onePerPlace`),
and in the overview it is one place in its cell's weight. A place holding two points is one pin too, the Monastery of Saint
John of Rila among them, since a place holds one pin whatever number of points its sources gave. `worldPointsView.ts` decides which tier and how much world: the
overview is always the whole world, so panning there is one cache entry and no request, while
the marker tier is boxed to the viewport snapped outward to a quarter of its span, which is
both the cache key and the margin. The body is columnar, one array per field — 125 kB against
267 kB as GeoJSON over the whole catalogue — and `worldPointsCollection` is the one place it
becomes the `FeatureCollection` MapLibre is handed.

| | a region's markers | the world layer |
|---|---|---|
| where the features come from | `useRegionLocations`, one batch per region | `GET /api/experiences/points`, one read per kind, tier and box |
| what decides the colour | `experienceColor`, per marker, as a property | `kindColorExpression`, the same rule as a MapLibre expression |
| a place in several kinds | a split disc over its kinds whose groups are not folded (`kindColors`) | a split disc over every kind on the map of every kind (`worldSplitIconFor`), its plain pin's colour on a map of one |
| the hover card | name, its subtitle (`PlaceSubtitle`, #1795), place, every kind, picture and credit — a part's own picture where it has one, else its site's, said beside the credit (`pointPicture`, #1270); the marks of its list row, "Closed until 2027", "In ruins since 1943", "Not in worship since 1958" (`HoverMarks`, #3309) | name, place, every kind; the picture and its credit once the pointer rests on the pin (`PICTURE_REST_MS`), from `GET /api/experiences/:id/picture?placeId=` — the same choice as a region's card, a part's own picture where it has one, else its site's, said beside the credit (`pointPicture`), cached per place; no subtitle and no marks, which the world points read does not carry |
| a click | selects the object in the list | opens it where this world view holds it (ADR-0042) |

**What is shared is the paint**, spread from `layers.ts` rather than restated
(`worldPointLayers.ts`), whose pins are themselves the scene's (§ One scene, two maps): the
heatmap's radius and palette, the marker's size, and the
cross-fade between them at `MARKER_FADE_START` → `HEATMAP_MAX_ZOOM`. Two point layers on one
map that disagreed about any of those would read as two different things being shown.

**One number is not shared, and could not be.** `heatmap-intensity` scales density before
the colour ramp reads it, and the two layers look at different amounts of world: a region's
map is zoomed to that region, and this one holds the whole catalogue on one screen. At the
region layer's overview value Europe came out a single flat amber mass from Ireland to the
Caucasus — the saturation the note beside that property warns of, arrived at from the other
direction. The world layer's overview is driven softer by the factor the density is over by,
and climbs back to meet the region layer's value where the markers fade in. That factor grows
with the catalogue: twenty at 8 842 places in September 2026, and fifty at 21 081 in December,
when the same values drew western Europe as one mass again (#3100).

**An answer is drawn through the layers its own shape supports**, not through the
ones the current question would ask for, and that is the component's central
drawing decision (`worldLayersFor`). The two reads answer different questions and
crossing the band changes the tier and the box at once, so for one round trip the
answer in hand is the previous tier's. Discarding it there unmounts every layer —
which turns the band's cross-fade into a hard cutoff and pays the style churn the
mounting gate exists to avoid, per crossing rather than once per load — so it
keeps drawing, through whatever can read it:

| the answer in hand | heat | pins |
|---|---|---|
| overview | yes, each point weighed by its cell's places | no — its features carry no identity |
| markers | yes | yes |
| capped markers | replaced by the capped pins | as above |

The heat takes either tier because density needs only coordinates and a weight
(`heatmap-weight` reads `w`, and a pin, which has none, weighs one); a pin takes
only the markers tier because a pin is a claim about a named place. A boxed
markers answer feeding the heat inside the band draws density for the viewport
and its margin, which is all that is on screen.

One consequence a reader should expect: **switching the kind keeps the previous
kind's points on screen for the round trip**, the way panning keeps the previous
box. Nothing in the client could do otherwise — an answer echoes the tier it was
built for, never the kind it was asked for — and the pins it draws
are true places either way.

**What a capped read draws, and why it is not the heat.** The endpoint bounds a
marker read at 20 000 pins — `bbox` is optional on both tiers, so without a cap
the work per request grows with the catalogue — and says `truncated: true` when it
hits it. The layer then drops the heat and draws the places as pins instead, at
every zoom. The asymmetry is the whole of it: a pin is a true statement about
somewhere a traveller can go whether or not others were left out, while a density
built from a subset shows the catalogue as thinner exactly where it is thickest,
which is the one reading this layer exists to give. The pins need a layer of their
own (`worldCappedMarkerLayer`) rather than the ordinary marker layer, because that
one starts at `MARKER_FADE_START` and a boxed marker read can still be drawn just
below the band while the next answer is on its way.

**The overview's answer has no size cap to reach, because it answers cells** (#3100).
A read of one point per place would pass the marker cap as the catalogue grows, and
its points carry no identity, so they can only be drawn as heat. The size of its answer follows the number of
cells that hold a place, not the number of places, and where the cells of a tenth
of a degree would pass 20 000 it takes the next coarser grid (a quarter, a half,
one degree), so it stays a picture of the whole world. A tenth of a degree is 1.6
screen pixels at zoom 4.5, where the heat hands over to the pins, against the
heat's 16 px kernel, and a place alone in its cell keeps its own coordinate. Its
work stays bounded too: past 250 000 pins read it says `truncated`, and the map
still draws it as heat, which is its only drawing.

**No fold: a serial site is its places, merged only by the heat.** The Rock Art of the
Mediterranean Basin is one site and 758 rock shelters, and they saturate eastern Spain from
Valencia to the Pyrenees at zoom 4, long before a pin is drawn. That is the picture of places,
which is what this layer draws: a site has no coordinate of its own to fold its places onto
(#2122), and a reader zooming in meets the shelters one by one. Seville at world zoom is a warm
spot in the heat and at city zoom its three places, each its own pin.

**Which kind is on the map is in the address** (`?kind=`, [addresses.md](addresses.md)), so a
link to the world map of Archaeology opens on Archaeology. The control is
`WorldLayerControls`, one **band** of kind chips, each in the colour its pins are drawn in,
wrapping at the top left, where a region's card stands once one is chosen: a row that wraps has
no width at which its own members overlap.

**A click is a way in rather than a selection**, because there is no list to select into. It
asks the object's own read which regions will hold it and opens it at the smallest one in the
world view already open — `openableRegion`, the rule the search and every card-to-card link
follow (ADR-0042) — so the address it writes is one whose list actually holds the card. An
object no region of this world view holds, which is the state of the places #470 is about, is
flown to instead, so no pin on this map is a dead click.

**The region under a pin stands aside for it**, in the click handler and in the hover handler
alike: `onAWorldPoint` asks the map what is under the point, and `useMapInteractions` returns
without selecting a region or naming one in the tooltip. It asks the map rather than reading
`event.features` because the pin layers exist only at the tiers that draw pins, so listing
them as interactive would name layers the style does not always hold.

**It stands aside only for a pin that can answer**, and the two sides ask the same question:
a feature with no `experienceId` does not claim the gesture. An overview point is a cell's
coordinate and weight and nothing else, so the heat drawn from it lets the click through to
the region. Without that agreement a click was claimed by the handler that suppresses the
region and answered by neither: a dead click, which is the one thing this layer promises
never to have.

**The layer is drawn in a custom world view with no region selected, and nowhere else.** The
default world view owns no regions — its map is the administrative tree — so every pin on it
would be one `openableRegion` could not answer, and ADR-0042 refuses to answer a click by
writing another world view's address.

## Interaction behavior

- Hover map marker -> popup + hover ring + list highlight
- Hover an outline or a line, from its zoom -> the pin's hover card and list highlight, the ground drawn stronger in place of the ring; every place listed where outlines overlap (§ An outline or a line answers the pointer)
- Click an outline or a line -> selects the place, or asks which where outlines overlap
- **Hover and click answer the same feature** (#1916): both read `markerUnderPointer()` (`experienceMarkers/markerUnderPointer.ts`), the topmost pin or highlight dot under the pointer among the layers the style holds, and `hoverKeyOf()` is the one key space the hover dedupes in. The selected object's dots are drawn over the other objects' pins, so where the two overlap — the Serapeum of Alexandria's dot over Pompey's Pillar's pin at city zoom — the hover card names the dot's place and a click opens it, rather than the click asking the pins first and opening the place the card did not name. One `mousemove` handler serves the pin layers and the dot layer alike, so the order the layers' handlers were registered in no longer decides what the card says
- Hover list card -> hover ring on the marker's own point, whether or not it is currently drawn (below the heatmap threshold the heat is what shows there instead). The row is memoised and its props are held stable so this costs one row's render rather than the region's: the handlers are declared once in `ExperienceList` rather than per row, each row registers its own scroll ref instead of being wrapped in a `<Box>` the parent rebuilds, and the hover itself is read where it is drawn rather than passed down — see § What a hover is allowed to re-render. Measured at 200 experiences: 2460 ms per hover before, 15 ms after
- Click a **part's** pin, or a dot of the open object's places -> that part's own card (#1271), opened with its object's card in one write (`openPart` in `ExperienceMarkers`, `openPointRef` in `useDiscoverMap`). A part is one of several places of its object; the one pin of a museum is the museum and keeps the rule below
- Click marker -> toggle selected experience, and **keep the view**: the pin is one named place, so framing all of the object's places would take the one the reader clicked off the screen
- Multi-location selected **from the list** -> fit bounds to all its shown points, or to all of them when none is in region — the same qualifier the marker and highlight rules carry. A list click means "take me to it" and a map click means "this one, here", which is why only one of them re-frames
- A **whole** selected from the list while the batch holds none of its places -> framed by its row's `focus` (`frameFocus`, `mapUtils.ts`), through its anchor where its places lie either side of the antimeridian: the Struve Geodetic Arc from Hammerfest to the Danube, the works of Le Corbusier from La Plata to Tokyo in one view. Never a fly-to a coordinate, which a whole has none of (#2122); a whole that shows no place moves no camera. Discover frames a selected whole the same way when its own read of the places did not arrive, which is also what a shared link to one does. A place of its own still flies to its point
- Curator on a place's row (Map mode's `LocationRow`, Discover's `PanelLocationRow`) -> a button named for the place, shown only for the row under the pointer, the one holding keyboard focus or the one lit from the map — and on every row of a device that cannot hover (`@media (hover: none)`), where the row's actions, the copy and maps controls with it, stay shown (opacity, not display, so it stays in the tab order — thirty rows do not carry thirty pencils), opens `PointPreviewDialog` on `PointCorrection` — the same dialog the review page and the object screen open, because a place is corrected wherever a curator whose scope reaches it is looking at one (#583, #613). The way in is one function per object, bound in `ExperienceListItem` beside `handleCurate` and handed down unchanged, since the row is memoised (§ What a hover is allowed to re-render); the closure over the row is made inside the row, where it costs that row's render alone. A save invalidates the region batch, so the marker moves. A place outside the region gets the button too. The single place has no row on a card and is reached through the object screen (`CurationPlaces`)

- Select text on a card's title row -> the card stays as it is (#1190): the row's click toggles only when it does not end a selection inside the row (`endsTextSelectionIn`, `utils/textSelection.ts`), so "Groeningemuseum" can be selected and copied the way any text is. The chevron is the row's named toggle — a button "Open Groeningemuseum" / "Close Groeningemuseum" with `aria-expanded` — and the one way in from the keyboard, since the row itself is not in the tab order. The card's pages are words on a line of their own under the description — "Wikipedia", "Official website", "UNESCO page" (`PlaceLinks`) — where they were a bare book and globe in the action row. The action row carries *Share* beside *Mark Visited* (`ShareButton`, #1192): the card's own address, from `cardUrl`, to the system share sheet or the clipboard. *Open in* offers a point to the visitor's maps apps — the device's own first, then OpenStreetMap and Google Maps (`OpenInMapsLink`, `mapsTargets`, ADR-0115, #1194), or, once the visitor has chosen one on the Account page, that one alone with the others behind an *Other maps* menu (`useMapsApp`, #1604: a signed-in choice is `users.maps_app`, read and saved through `/api/users/me/preferences`; a signed-out one is this browser's `tyr.mapsApp`; a choice of the device's own app on a device with none shows them all; the line and every maps menu end with *Choose a maps app for every place*, a link to the Account page, which is how a signed-out visitor, whose menu holds only *Sign In*, reaches the setting): side by side on the line of links for a place of one point, as one map icon with a menu of them on each place's row for a place of several, so a site's row sends that place rather than one point standing for all of them, and on a part's own card (`PointCard`) for that part. Discover offers it the same way: beside the panel's links for a place of one point (`ExperienceDetailPanel`) and on each row of `LocationsSection`

## Map mode's frame

Map mode's page is the navigation, the map and the experience panel: `MainContent` in `App.tsx` places the navigation, `MainDisplay` the map (`RegionMapVT`) and the panel (`RegionDescriptionSection`).

**On a laptop** the three sit side by side: the navigation a 320 px column (48 px folded), the map a fixed 500 px high, sticky, and the panel beside it at 35% with a 280 px floor and the window's height less the header.

**Below the phone breakpoint** (MUI's `sm`, 600 px) the page is one column (#2784), since side by side a folded rail, a map and a 280 px panel ran off a 390 px screen and the page scrolled sideways:

- The navigation, unfolded, spans the width above the map. Folded, its box has no height and its toggle sits over the start of the region's title row, which `MainContent` pads for it through the title's `data-map-title` mark.
- The map spans the width at `45svh` (`MAP_HEIGHT` in `RegionMapVT`). The small viewport keeps the map one size while the browser's bars slide in and out.
- The panel spans the width under the map and takes the rest of the screen. Every box from the shell's `Container` down to it is a flex column, so the panel gets a height of its own and its windowed list scrolls inside it rather than lengthening the page: a list that lengthened the page would leave the reader's swipe on the list scrolling the list, with no way to bring the panel up. Its floor is 240 px; on a screen too short for that, the page scrolls to the rest of it.
- The shell is `100dvh` high, so the panel's last rows are not under a phone browser's bottom bar.
- The tab that opens the panel sits on the map's bottom edge, pointing down, instead of on its right edge, where 18 px of it stuck out past the page.

A place chosen on the map opens its card in the panel, and the list aims the card inside its own scroll as on a laptop (`useListScrollAnchor`). `RegionDescriptionSection` also brings the panel itself into view on each new selection (`scrollIntoView` with `block: 'nearest'`), which moves nothing while the panel is already on screen and scrolls the page to it where a short screen left it below the fold. `MainDisplay.phone.test.tsx` holds the stacking to the breakpoint, and `map-mode-phone.smoke.spec.ts` holds a 390 px and a 360 px page to no sideways scroll, with the panel under the map at the page's width.

A bottom sheet over a full-height map (the panel dragged up from the screen's foot) is the other shape a phone map takes, and it is a larger change: a drag gesture, snap heights and a map that resizes under it. The stack is the shape the page already had, laid out in a column.

**In the dark theme** (#2774) the panel and the boxes over the map read the theme's surface and text tokens. The bands a step off the paper — the panel's header, a kind's header, an opened card, a strip of a card's places — are `background.shade50` / `shade100` / `shade200`, the theme's `wash` and `washStrong` tokens (`theme/tokens.ts`), steps off the paper in both themes; `grey.*` itself is the same light grey in both modes and put the dark theme's light text on it. The boxes over the map (the region's label, the go-to-parent button, the loading notes, the world layer's kind chips, a work's credit strip, Discover's "Select a kind" note and the outline's credit, `GroundCredit`) are `mapOverlaySurface()`, the theme's paper a little see-through. MapLibre's attribution corner, which its own stylesheet draws half-white with the page's text colour inside, takes the theme's paper and text from the theme's `MuiCssBaseline` override, on every map. Map mode's tiles are OpenStreetMap's own, faded in the light theme and turned dark in the dark one (`CALM_MAP_STYLES`, `docs/tech/maplibre-patterns.md`); Discover's are the same bright ones in both. `darkSurfaces.test.tsx` renders each of these in both themes, with MapLibre's stylesheet loaded, and holds its words to 4.5:1 against the ground computed under them.

## A part's own card

A serial object's part has a card of its own (#1271, the product decision on that issue): `PointCard` (`components/shared/`) takes the object's card's place in the same panel — in Map mode's open row (`ExperienceListItem`, in place of `ExperienceExpandedDetails`) and in Discover's detail panel (`DiscoverPointCard`, in place of `ExperienceDetailPanel`) — and the address names it (`…/e/<object>/p/<part>`, `docs/tech/addresses.md`). It is opened from the part's row (Map mode's `LocationRow`: a click anywhere on the row but on its copy, correction or visited controls, and from the keyboard Enter or Space on the place's name, which is the button; Discover's `PanelLocationRow`: its name) and from the part's pin or dot (§ Interaction behavior). It shows the part's picture with its credit, or the object's, said to be the whole site's (`pointPicture`); its name and component reference with the full name to copy; its Wikidata description as it is; when it joined the World Heritage List, off the same read as its pin (`InscribedLine`, #3560); links to its Wikidata item and article and to the object's own page; and whether the visitor has been there, recorded on the place. Back goes to the object's card, and the steps go through the parts a visitor sees in the source's order — in Map mode those of the part's own group: the region on screen for a part in it (`pointSteps` in `ExperienceList`: "‹ 1 of 2 in Aargau ›"), so a step does not take the card to Lake Geneva while the map stays on Aargau, and the part's group for one outside it where the list draws groups (below). A part only a curator is served (unread under a gated source) opens for them, marked as not published, with no step from it and no visit to record.

**A long list of parts is browsed in groups** (#1271, the product decision on that issue). Above ten places Map mode's card (`CardLocationList`), and above fifteen Discover's panel (`LocationsSection`), offer a search by name or reference, a "With a photo · N" filter (the parts with a picture of their own), and groups: the parts in the region come first and open — what the map is showing — and the rest fold by the first level of their region path at which they part ways (`groupParts`, `utils/partGroups.ts`): the countries of Prehistoric Pile Dwellings around the Alps, the autonomous communities of Rock Art of the Mediterranean Basin on the Iberian Peninsula, whatever the world view names its levels, with the unplaced last. Each group says how many parts it holds and how many have a photo. A search or the filter opens every group. Both read the region path off the object's own read of its places, asked about the region on screen (`cardPlacesQuery`, #657): Map mode's card joins it to the batch's pins by id, and a part's card steps by it (`pointSteps`); Discover's panel lists that read's points, whether each lies in the region off the batch its map reads (`useRegionLocations`, the same key), and draws the group headers as rows of its windowed list (a dot hovered on the map opens the group its part is in). A part's card steps within its group: in the region, or "in Italy" for one opened from the Italian group — the group of every part, not of what a search left, and only where the list draws groups; a shorter list's part outside the region steps through every part. The part is read from the object's own points (`fetchExperienceLocations`, the read `CurationPlaces` caches), which carry the description and the Wikidata item the region feed leaves out. The card reports its height in the layout phase, as an open card does (§ A card opens at a size it keeps).

## What a place stands in, on its card

Map mode's card (`ExperienceExpandedDetails`) and Discover's panel (`ExperienceDetailPanel`) draw what lies within what under the place's *Part of* line (`LiesWithinLines`, `components/shared/`, from the detail read's `lies_within`, `holds_within` and `square`, `docs/tech/experiences.md` § What lies within what): the smallest place the place lies within, "Stands on Palace Square" for a square and "Within …" for anything else, and the places within it, "On the square: …" or "Within it: …", each a `PlaceLink`. The *Part of* line counts a whole's places only where its list names them in full (`part_of.listed`): "Part of Town Hall and Roland on the Marketplace of Bremen" carries no "· 1 place". For a curator whose scope reaches both places (the entry's `may_refuse`, the endpoint's own rule, #2842), a caption under the line says how the place lies in the other ("Its point is inside the outline of Palace Square.") beside *Not on it* or *Not within it* (`NotWithinButton`, `components/shared/`, loaded lazily so a visitor's card, and a curator's outside that scope, carries none of it), which records the no and refreshes the card and the history. A place visited only through a place within it carries "Counted from your visit to …" under its own tick (`CountedFromCaption`, from `useVisitedExperiences().countedFromOf`), and that tick reads as not yet given: the place is visited on the map and in every list, and a click gives it its own tick rather than an untick that would take nothing back.

## The review card's point dialog

Many review questions are about where a place stands (#2186), and the card answers them with one
dialog, `PointPreviewDialog` (`components/shared/`), opened on one of three looks and drawing one
WebGL context by construction (MUI mounts nothing while it is closed):

- **One place**: the pin at street-level zoom, which is what a description's "close to the border"
  is checked against.
- **A move** (`movedTo`): a run proposing another coordinate. The place readers see as a grey pin,
  the proposed one as the pin, an arrow between them, at the zoom the move asks for (`moveView`,
  `utils/moveDescription.ts`); the legend says *readers see* and *the run proposes*.
- **Points that are not a move** (`pins`, #2202): two places that may be one, or two sources' points
  of one place. Each pin is labelled on the map with whose it is (`PinsOnMap`,
  `PointPreviewPins.tsx`), in a colour of its own (`PIN_COLOURS`); what the place is, its kinds
  and the site it is part of, is said in its row under the map (`MapPin.detail`, #2273). No
  arrow is drawn and nothing is called a proposal, since no run proposes anything there. The
  title says how two pins stand to each other (*451 m apart*). The map frames every pin by the one
  framing rule (`frameGeoJson`, § How a crossing region is told from a global one in
  `geometry-columns.md`, #674) once it has loaded, with the ceiling `PINS_MAX_ZOOM` in place of a
  region's: `smartFitBounds` caps a frame at 12 unless its caller names a ceiling, and at 12 two
  pins 450 m apart are twelve pixels. Before the map loads the camera stands on the pins' anchor
  (`pinsView`, measured by `focusFromGeoJson`, so two pins either side of the antimeridian are
  centred between them), at the zoom their span asks for.

**Every pin can be seen and its label read** (#2273, `pinLayout.ts`). The labelled pins, a place's
own and its Wikipedia article's point (#2206) among them, are laid out on screen whenever the camera
moves. Pins within a pin's width of each other (`SAME_POINT_PX`) are drawn as one pin whose label
names each: the Cathedral of Santiago de Compostela and its article's point, which come from one
Wikidata statement and stand on one metre, read *Cathedral of Santiago de Compostela,
and Wikipedia's point*, with a dot of each pin's colour, where the article's pin used to cover the
cathedral's; which article it is, its row and the hover text say. A label names the place and
nothing else, is cut short past 360 px with the whole as its hover text, the name first, and hangs under its pin, or above, right or
left of it, on the first side where it covers no other pin or label and stays on the canvas
(`labelSides`). A move's two pins are in the layout too (`drawnElsewhere`): an article's pin on the
point the run proposes joins that pin rather than covering it, and every label avoids both. No legend
stands over labelled pins, since the rows under the map are the key; a move, whose two pins carry no
label, keeps its legend. The basemap is OpenStreetMap's standard tiles drawn muted
(`MUTED_MAP_STYLE`, `constants/mapStyles.ts`): faded and greyed, its streets and squares stay
readable, and its crosses and café icons no longer compete with the pins.

**The ground can be seen from above** (#2204, ADR-0186). A *Map / Satellite* switch over the map
(top left, shown as soon as the map exists, without waiting for its tiles) swaps the map's style for `SATELLITE_MAP_STYLE`
(`constants/mapStyles.ts`): EOX's cloudless Sentinel-2 mosaic of 2025, about 10 m a pixel, tiles
to zoom 14 and drawn larger beyond it. It is a style swap on the one map, not a second map: the
dialog still holds one WebGL context, the camera stays where the curator left it, and react-map-gl
draws the outlines, the arrow and the pins again on top once the new style has loaded. The dialog
opens on the streets every time, so no imagery tile is asked for until the switch is pressed. The
imagery's credit (`EOX_ATTRIBUTION`: EOX, the Copernicus Sentinel data, CC BY-NC-SA 4.0) is on its
source, so MapLibre's control shows it while the imagery is drawn; the control is built once with
the map, so OpenStreetMap's credit stays in the corner beside it; that line runs the map's whole
width over the imagery, which is why a move's legend stands in the top right corner. What the mosaic settles: a field
of ruins, a tell or a town (Kunya-Urgench's move, Larsa). What it does not: a single building or a
small dig, which the satellite view behind the pin's Google Maps link shows; no keyed detailed
source is waited on (#2204).

Under the map, every look lists each point it drew — whose it is, its coordinate, and the links that
open it in OpenStreetMap and Google Maps (`PinLinks`, built by `utils/mapsLink.ts`, ADR-0115). The
device's own maps app and the visitor's choice of one (`OpenInMapsLink`) are not offered there: a
curator checks a pin against another map at a desk.

Who opens the third look: the near-places card (`MergeGroupPlaces.tsx`, `GroupOnMap`) on *Show the
3 places on the map*, one pin per place of the group, each labelled by its name and none the card's
own (#2829) — *Bisotun*, a World Heritage site, beside *Bisotūn*, part of The Persian Caravanserai,
the caravanserai at the foot of the rock 451 m off; and the sources card (`SourcesCard.tsx`,
`BothPoints`) on *see both points on the map*, one pin per point labelled with every source that
gives it (#2212) and the one readers see first; there each pin's row offers *keep this point* (`MapPin.action`), the same
answer as choosing that source's tile for the point and pressing the card's one button, with the
card's other choices as they stand — the card answers (`keepPoint`) and closes with its outcome line,
and its own button stays what it is. A pin of the near-places pair carries no action: nothing on that
card is answered from the map.

**A site's other places stand around the pins** (#3264). Where a place of the near-places group is a
component of a serial site, the dialog draws the site's other places as the component-items card's
map draws them (`sitePlaces`, `SitePlacePins` in `components/shared/`): a grey dot named by the
place, or by its list line where the source names it nothing, under the group's pins. They are never
framed and never listed under the map, where one line says what the grey dots are and that a
curator zooms out to the farther ones. Whether another component stands near a pair is what tells
"this component is the place" from "a different component": Pinnacle Point Site Complex, line
1723-002, stands 47 m from Pinnacle Point, and its site's other lines, Diepkloof Rock Shelter and
Sibudu Cave, stand 394 km and 997 km off. A group holding components of several sites draws each
site's, and the line under the map then speaks of the sites; a place of the group is drawn as the
group's pin, never again as a grey dot. Places on one point are one dot, named by each in turn, and a
pin's label hangs where it covers no grey dot (`PinsOnMap`'s `avoid`). A cast is no site's component:
the other casts of a work a place is a cast of (Maman beside the Millennium Bridge) are not drawn. The
card reads them from the group's `wholes` (`docs/tech/experiences.md` § Review Queue).

**The outlines of the places it pins** (#2205). Where the catalogue holds a place's outline
(OpenStreetMap's polygon, ADR-0059), the dialog draws it under the pins in the card's own paint
(`extentFillLayer`, `extentLineLayer`), so a curator judging whether a point is inside a site sees
the site: Bisotun's outline beside its caravanserai's pin. The card names the places
(`placesOf`): the near-places pair names both, the sources card and the object's own map name the
place, and a move's row names the place that moves. Each is read the way the place's card reads it
(`experienceDetailsQuery`, the same cache entry), once the dialog opens, never on hover
(`PointPreviewOutlines.tsx`). Under the map each drawn outline gets its extent and
"© OpenStreetMap contributors" through `ExtentLine`, named by place where there are several, visible
without interaction (ADR-0059 decision 3); a place with no outline draws nothing and credits nobody.
Once the outlines arrive the map frames them with the pins by the one rule (`frameGeoJson`), since
an outline read after the map loaded would stand half off the pins' frame.

**What stands at each pin, and where the article says the place is** (#2206). Two pins say where
two claims put a place, not what stands at either point, so a dialog that names its places
(`placesOf`) adds two references (`PointPreviewReferences.tsx`):

- **Each pin's row says what OpenStreetMap holds there** — *here: Αχιλλέα (street) · Άγιος Παύλος*
  under the Church of the Acheiropoietos's catalogue point, *here: building at 6 Π. Παπαγεωργίου ·
  Kamara* under its article's: the object nearest the point at the level of a building, by its name
  and kind, or by its kind and address where it is unnamed, then the narrowest area named
  (`groundLabel`). Read by Nominatim's reverse lookup through `GET /api/geocode/reverse`, which
  queues it behind the product's one request a second with the place search
  (`services/nominatim.ts`), once per pin when the dialog opens and kept for the session by the
  coordinate to about a metre. Under the rows, "What stands at each point: © OpenStreetMap
  contributors", shown with the names or not at all (`GroundCredit`, ADR-0059 decision 3).
- **The article's coordinate is one more pin**, labelled *Wikipedia* — by the article's title where the
  dialog names several places (*Wikipedia: Behistun Inscription*), so the near-places pair's two
  articles say whose each point is, and two places whose articles put them on one point are one pin
  named for both — in a colour no claim's pin wears (`ARTICLE_PIN_COLOUR`: Wikipedia's own
  near-black read as the second source's brown), on the map and in a row of its own
  with its ground: the primary coordinate of the article the place
  links to (`metadata.wikipediaUrl`), read by `GET /api/geocode/article-point/:id`
  (`services/wikipediaCoordinate.ts`), and the map frames it with the rest once it arrives. On dev
  on 2026-11-02 the Acheiropoietos's article puts the church 1.6 km from its catalogue point, in
  central Thessaloniki; the Brâncuși ensemble's article states no coordinate and draws nothing.

Both are a curator's: each asks a third party on the product's behalf, so both endpoints are
`curator` and a reader's dialog, which names no places, asks nothing.

## The review queue on a map

The curator's review page can draw its open questions on a map instead of listing them
(#2477, `view=map`, `docs/tech/addresses.md` § The review page). The map takes the list's
column, and the card stays where it is. The map is `ReviewQueueMap`
(`components/curation/queueMap/`), its own lazy chunk (`LazyReviewQueueMap`), mounted only
while the map is shown.

- **What it reads.** `fetchReviewQueueMap` (`api/reviewQueue.ts`) asks
  `GET /api/experiences/review/queue/map` with the toolbar's chips, in the query words the
  list's page is asked with (one `selectionParams` builds both). The answer is every open
  question the chips select, one entry per place with its point, and how many questions have
  no point. Its query key is under `queryKeys.curation.reviewQueueAll`, so the refresh after an
  answer takes the answered question off the map as it takes it off the list.
- **What it draws** (`queueMapLayers.ts`). Map Mode's layers over two sources of its own:
  `heatmapLayer` below `HEATMAP_MAX_ZOOM` and `markerLayer` fading in across the same band,
  each spread with only its id and its source changed (§ Density instead of clusters, § One
  scene, two maps), and a badge of its own counting a place's questions where it has several,
  fading in with the pin by the same ramp (`MARKER_FADE_IN`). One marker per place, never per
  question. Its feature `id` is the place's id, unique per feature, which a click reads back.
  The open question's place is a second source drawn with the scene's highlight ring and pin,
  with no fade, so it is marked at every zoom, the heat's included.
- **Colour and words** (`queueMapData.ts`). A marker takes its first question's colour, in the
  class order the list sorts by. A kind's colour and word are the Question chip's
  (`kindSwatch`, `kindShort` in `feed/toolbarOptions.ts`, from `KIND_COLOR`), a waiting
  question's by its sub-kind: an arrival green, unread contents teal, a held change blue. The
  chip, the legend and a place's short list therefore name a kind alike.
- **A click.** Through react-map-gl's `interactiveLayerIds`: the pin, its badge and the selected
  pin. A place with one question opens its card by writing the list's key of its row into the
  address (`rowKeyOf` in `queueRows.ts`, so a conflict reads `conflicts:88`). A place with
  several opens a popover listing them, each with its chip word and colour, and picking one
  opens it. A click that lands on several places, as the whole of Rome does under one pin when
  Lazio is framed, brings the map closer to them (`frameGeoJson`) rather than opening the one
  drawn on top; places a closer view would not separate are listed together, by place: those on one
  and the same point, and any under one pin once the map is as close as it frames (zoom 14), such as
  a square and the fountain in it. An open list reads the current answer, so a question answered
  meanwhile leaves it. The list names its places from reads of their names it makes when it
  opens, `QUEUE_MAP_NAMES_MAX` places to a read so a longer list is named whole
  (`useQueueMapNames`, `GET /api/experiences/review/queue/map/names`, under
  `queryKeys.curation.reviewQueueMapNames`, outside `reviewQueueAll` since an answer renames
  nothing), never from the rows the review list has loaded. A place's heading says *this place*
  until its name arrives; an entry under a list of several places says *Reading its name…*, then
  the name, or *Could not read its name* where the read failed or left the place out. Under the
  heat only the open question's pin is clickable, at every zoom, and the
  fading pins answer a click from the zoom they start to show.
- **The camera** is not stored. A region chip frames the region by its stored `focusBbox` and
  `anchorPoint` through `smartFitBounds`, read from the last of its ancestors
  (`fetchRegionAncestors`). Without a region chip, or for a region with no frame, the map frames
  every point with `frameGeoJson`, which measures across the antimeridian. It frames again when
  the chips change and never after an answer, so the camera stays on the quarter being worked.
  After an answer or a *Not sure* it pans to the next question's place, at the same zoom (`easeTo`), only where
  that place is out of view (`pointInView`, which reads MapLibre's bounds in their own frame).
- **Under the map**, after an answer or a *Not sure*, one line says where the next question is: *Next: another
  question about this place.*, *Next: the nearest open question, 115 m away.* or *Next: a question
  about another place at the same point.* (`stepLine`). The line goes once the selection leaves
  that question, and a later Back to it does not bring the line back.
  Then one line says how many open questions the chips select and that all are on
  the map. Where some have no point, it says how many, with a way to the list, which holds them.
  A legend names the kinds the map draws, a place's second kind included.

**After an answer the map opens the nearest open question**, not the list's next row
(`nextOnMap` in `queueMapData.ts`, through `useMapWalk`, which `ReviewPage`'s move-on effect asks). First comes another
question about the same place, in the order its questions are listed. Else the first question of
the place nearest to the answered one, by great-circle distance (`distanceMeters`,
`@tyr/shared/moves`), among the points the map's read holds under the chips: in Rome the next
square over rather than a row across the city. With none left, nothing opens, as the list does
when it runs out. `useMapWalk` reads the map's query itself (`useQueueMapRead`, shared with the map, enabled only
in map mode) and keeps the open question's point across the refresh that takes its place off the
map. The answered question is left out by its key, so a read the answer has not
refreshed yet never sends the curator back to it. The move is a replace, as the list's is
(`addresses.md` § The review page). A row the map never had open, such as a link to a question
answered meanwhile, moves on by the list's order, and the list's own move-on is unchanged.

**A card's *Not sure* walks the map the same way** (`notSure` in `useMapWalk`): the same place's
next question first, else the nearest place's, with the same line under the map. It writes
nothing, so it is a push, as a marker's click is, and Back returns to the question passed over.
The questions passed over in this visit to the page are kept in memory and left out of the walk
(`nextOnMap`'s `passedOver`), so two places near each other never send the curator from one to
the other and back: *Not sure* on the Pantheon opens the church on the square behind it, and
*Not sure* there opens the next place over, not the Pantheon again. The walk after an answer
leaves them for last too, and comes back to them once no other question is left on the map. An
answer still being saved has left the list at the press (`asideKeys`, #2718) while the map's read
still holds its question until the re-read lands; neither walk opens it in that window, and it never
comes back the way a question passed over does. Once
every question the map holds has been passed over, *Not sure* opens the list's next row
(`skipTarget`), a second round in the order the curator sorted by, rather than nothing: a card
with no *Not sure* would read as a question that has to be answered now. A question with no point,
or a map whose read has not arrived, takes the list's next row as well. In the list's view *Not
sure* keeps the list's order. A card that walks through one place's several questions on its own
(`TimeProposalCard`, `HandPlacementCard`, `MergeProposalsCard`'s set-aside) does so first, and hands
over to the page only on its last.

The ticks and the batch answers stay the list's: switching to the map clears the ticks, since a marker can open a
question the list's loaded page does not hold, and on the map the bench always shows one card.
While the chips change, the old markers stay drawn until the new read arrives, and open nothing.

## The list answers about the view, not about the region

Zoomed into Prague, the list used to answer a different question from the map: it listed the region alphabetically, so a reader looking at one city read a list running from *Historic Centre of Prague* to *Wikipedia Monument* — 661 objects for Europe, ordered by their initials (#553). It now lists what the map is showing.

The mechanism is small because the data is already here: a region arrives in one response of up to `WHOLE_REGION_LIMIT` rows — whole for every region but the largest, and incomplete above that ceiling, as § Shared state model says — and its locations in one batch (`useRegionLocations`), so this is a pass over memory rather than a fetch per movement — Europe's 3725 locations take on the order of 0.1 ms. It buys no speed: after windowing (below) the list mounts ~18 rows whatever the model holds. The gain is entirely in what the list *means*.

- **`RegionMapVT` publishes the view on `moveend`**, into `viewBounds` on the experience context, and once on `load` so the first list is already the view's. Never on `move`: re-sorting during a pan rearranges what the reader is in the middle of reading.
- **`experienceIdsInView()` (`ExperienceList/inView.ts`) asks the same points the map draws**, in the builder's own branches: each of `representablePlaces()`, and the place's own coordinate when the batch holds none of its points. A place standing on its own outline or line is asked where the map draws it (#2782): at its `pin` below its `shape_min_zoom`, and from that whole zoom where its outline or line meets the view (`shapeMeetsView`: a segment crosses or lies in the view, or the view lies wholly inside an outline, in the box's own frame). Zoomed to 12 near Maun, the Okavango Delta's south-eastern edge crosses the map while its pin stands 100 km away, and the list names it. Inside Babelsberg Park, one of the Palaces and Parks of Potsdam's six, the list names the place whose pin is in Sanssouci. The view the map publishes carries its zoom (`MapView`), and `useInViewFilter` reads the outlines and lines through `useGroundShapes`, asking by the rule the map's own read asks by: once the view has settled (`GROUNDS_SETTLE_MS`), and the question held while it covers the view, a fresh one otherwise (`questionForView`). The cache answers both with one request. An object made of parts is asked at its parts' pins, each of them standing on its own outline at its `pin`. Anything else would let the list hide a row whose pin the reader can see, or keep a row whose pin is elsewhere. An object is in view when **any** of its places is, which is what a planner looking at a city means by "here" — the Rock Art of the Mediterranean Basin as soon as one of its shelters is on screen. An object made of parts with none of them at hand has no pin to be out of view, and is kept (#2122).
- **The longitude test works in the box's own frame**, because MapLibre's boxes are not shaped like this repository's. `LngLatBounds.extend` assigns `Math.min`/`Math.max` on longitude, so `getBounds()` always answers `west <= east`, and the corners come from `pointLocation` unwrapped around the transform's centre — a view straddling the dateline is `{west: 175, east: 185}`, and panning on past it gives `{west: 170, east: 210}`. Meanwhile the API returns places in `[-180, 180]`, and MapLibre draws world copies, so a place at `-179` has a pin on that screen. `pointInView` therefore measures the width from `west` eastwards and shifts the point into `[west, west + 360)` before comparing — which also answers the `west > east` form `focus_bbox` and the `bbox` parameter use, so one of those can be passed straight in. A literal `west <= lng && lng <= east` empties the list beside a screen full of pins, which is the failure this feature exists to remove.
- **`useInViewFilter` holds the way back**: "12 more in this region — show them all", shown only when the view is hiding something. What hides the control is the count itself: when the view holds every one of the region's objects, `outsideView` is zero and nothing renders — which is what happens whenever the reader is zoomed out far enough, without any zoom threshold being consulted. No mode to remember, and nothing keyed to `HEATMAP_MAX_ZOOM`. The ask is stored as *which region* it was made in, the same shape as the open sections (`useNoLonger`), so it cannot follow the reader into the next region.
- **Kind headers carry both numbers** while filtering — "World Heritage Sites (12 of 467)" — because one number cannot say both what is here and that the region holds more.
- **The open row stays listed** wherever the camera goes: a pan that drifts its last pin off screen would otherwise close what the reader is reading, and that row carries the only control that takes them back to it.
- **A click re-aims at its own card if the flight moves the rows.** The click flies the map, the camera settling republishes the view, and the view decides what is listed — so the opened row can land at a different index about half a second after it was scrolled to (a card is ready at 315 ms; the flight takes 800). The re-aim is gated three ways: only inside the window that click's flight opens, only if the index actually moved, and only if the row has left the screen. Expanding a group, refetching after a curation action, or panning the map by hand all fall outside that window, so none of them moves the list under someone reading it. The window opens only where the list asked the map to fly, and it names the row it flew for — a selection made from a marker moves no camera and opens none.
- **The extra sections answer the same view.** `useListInView` passes today's places, the loaded open tails and the no-longer sections through one `useInViewFilter`, with the batch's points and grounds alongside those of opened tail cards. Their rows stay in their own sections; none joins a kind's catalogue total. No-longer section counts follow the view too. A tail's folded label is counted for the exact view by `GET /by-region/:regionId/tail-counts`, before any tail opens: kind/type counts and matching place ids, without cards. `useTailCountsInView` waits 150 ms after a view changes, keys the answer by region, exact canonical box and whole zoom under the region's invalidation prefix, and shows a counting or failed message rather than the previous view's number. The server composes the tail's admission, gate, placement and rejection predicates, and counts a place once per kind: a pin, an outline or line from its drawing zoom, or any of its representative published points (in-region points first, all when none are in-region). Crossing boxes use the shared two-envelope predicate; world copies are normalized without snapping or widening. Matching ids also filter loaded tail rows, so a folded count and the opened rows answer one set; an open card outside that set stays with a separate caption. The whole-region control restores regional counts. A section with a place in view keeps its kind's group even when all of that kind's main-list rows are off screen. The way back counts the hidden places once across these sets and restores their rows together. An open card stays listed in any of them, and absent bounds leave every row available.
- **Null bounds means the whole region**, not an empty list — a surface with no map, WebGL missing, or the render before the first `moveend`.

## The list renders the rows in view

The list reads as groups and renders as one sequence. `flattenGroups()` in `ExperienceList/utils.ts` turns the kind groups and the experiences of the expanded ones into a flat `FlatRow[]`, and `useVirtualizer` from `@tanstack/react-virtual` mounts only the rows the scroll window covers. A collapsed group contributes its header alone, which is what `unmountOnExit` did before, arrived at differently.

**A place in several kinds is a row in each of their groups, and one of them is home** (#1245). `groupByEveryKind()` (`ExperienceList/kindRows.ts`) lists the place under each kind it is offered in, each row as that kind shows it; the home row is the one of the kind the card was opened from (`useOpenedKind`, forgotten once the selection actually moves — not on the render right after a click, which still reads the address the router has not delivered yet), and otherwise the place's first kind — except for the selected place whose card stands above the groups, which has no home row (below). Only the home row opens the card, registers in `itemRefs` and is in `rowIndexByExperienceId()`, so every movement of the list aims at it and the group this rule opens is its group; the echoes stay folded, keyed by place and kind, and a click on one moves the card into that kind's row rather than closing it. A place in one kind has no echo, but for one of two people in Famous people's places, which are listed by the person (#3462): it is a row under each, at home under the person it was opened under (`useOpenedKind`'s `openedPerson`) and otherwise the first it names, and an echo under the other. Such a group holds its places once in `experiences`, which its count reads, and by the person in `byPerson` (`withPeople()`), which `rowsOf()` and `flattenGroups()` read; each person is a `person` row of the flat list, over theirs.

**A card opened from the map stands above the groups** (#1262). A place in several kinds selected from its pin or an address — not from a row, so `useOpenedKind` names no kind — has no home row: `cardAboveGroups()` (`kindRows.ts`) returns it, `flattenGroups()` puts its card first as a `card` row (a copy of the place's own row, so a click on it is told from a click on its echoes, and it closes the card as any open row does), and every row of it in the groups is an echo (`echoRows(…, cardAbove)`), marked as the selected one (`data-marked` on `ExperienceListItem`) and folded. No kind of the place is the primary one, so the card names every kind — one chip per kind, the kind's name beside its type as the kind's own chips word it, the name alone where it has no type (`typeChipsFor` in `ExperienceList/typeChips.ts`, `everyKind`; #1915): the Serapeum of Alexandria reads "Places of worship · Temple" and "Archaeology · Site", where a card inside a group reads the type alone under the header that names its kind — and reads what any of its kinds brings, the finds of a site among them (`placeHasExtent`, `utils/placeKinds.ts`). A click on one of the marked rows moves the card into that kind's row, and the list aims at it there (`expectCardMove`, `useListScrollAnchor`), since the selection has not changed and the anchor aims once per selection. A place in one kind opens in its row, as it always has.

**A point is named for itself, and its full name for its object too** (#1268). Every place row, pin and hover card names a point through `utils/locationLabel.ts`: its own name, else its UNESCO component reference — the Via Appia's parts, which the source leaves unnamed, read "1708-003" — else its coordinate, so two points of one object never read alike; the old "Location N" off the source's list numbered two sources' lists on one place both from 1. The pins and the hover card add the reference beside a name ("Villa Mairea, Pori (1752-013)", `locationLabelWithRef`); the one point of a museum stays unnamed there so the card reads the museum, and so does an object's own row among its places, which carries the object's name — on the selected object's highlight dot as on its pin (`HighlightPlace.name` is null for it, #1917), so the hover card of a one-point place names no part and claims no "whole site's picture"; the popup falls back to the object's name. Each place row on Map mode's card and Discover's panel offers `CopyNameButton`, which copies the full name — "Aalto Works — Villa Mairea, Pori (1752-013)" (`pointFullName`) — since a part's own name means nothing once pasted elsewhere. The hover card takes no pointer and closes as the pointer leaves the pin, so it shows the name and offers no control; a click on the pin opens the card holding the row.

**A place's works are one list, chosen by kind** (#1263). Each work is listed once and marked with a dot per kind that holds it (`WorkKindDots`, from the read's `kind_ids`), under a chip per kind of the place (`WorkKindChips`): a chosen kind says how many works it holds, another how many it would add — a merged museum opened from Art Museums tells how many of its finds are not already among its works of art. A card opened from a kind's list chooses that kind, the card above the groups every kind, and the choice is reset whenever the card is opened anew (`useWorkKinds`); the last chosen kind stays chosen, and a work no kind holds is listed whichever is. The rule is `utils/worksByKind.ts`, and Discover's panel (`ContentsSection`, `ContentTile`) reads it as Map mode's card (`ArtworksList`) does, its noun included: "finds" while only Archaeology is chosen (`holdingsNounFor`). A place in one kind draws no chip and no dot.

**A place's works that left are folded after its works** (#2622, mock V1). A work the source dates a departure for is not among the works there today and not counted by the heading: it is listed under a folded row at the end of the list, "No longer here (2)" at the Isabella Stewart Gardner Museum, which opens *The Concert* and *The Storm on the Sea of Galilee*, each with its mark ("Missing since 1990", whole to the day on hover; `workLeftWords` in `components/shared/noLongerWords.ts`). One component draws it on both surfaces (`NoLongerWorks`, after `ArtworksList`'s scroller and inside `ContentsSection`'s fold), from the works read's `noLonger`. A traveller who saw one of them there may tick it, unless it left before 1900. One they ticked already, at the venue it went to, shows its tick here too, and can be taken back from here. A work its source merely stopped placing is not listed: only a dated departure is (`docs/tech/experiences.md` § When a work was at a place).

**A work names its Wikipedia article** (#1191, #1608, #2717). Each work's row in `ArtworksList` ends its makers line with a Wikipedia link. The link is kept whole at the end of the line while the makers truncate, and the work's name stays plain text, so it can be selected. It goes to the article the works runs stored on the work (`treasures.wikipedia_url`, `wikipedia_url` on the works read), which they chose in this order (`museum/workArticles.ts`, `docs/tech/experiences.md` § A written work's article): the English article; else the one read most. The reader's own languages come first (`useReaderEdition`), so the link opens the stored article only where the item has none of them. The words name the language it opens in, in its own name: "Wikipedia" for English, "Wikipedia (Italiano)" for Bruegel's *Head of an Old Peasant Woman* in the Alte Pinakothek, which has no English article and is read most in Italian (`wikipediaWords`). A work with no article at all, as the Pfirtscher Altarpiece's Saint Erasmus panel, or one no run has read, or one a curator created, shows no link: a link resolved from the item alone at the click led to Wikidata's "no page found" form for an item with no English article.

**A part names its own Wikipedia article** (#1963). A part of a serial site resolved to its own Wikidata item carries that item's article: its English one, else the one in another language the chooser keeps (#1964) (`wikipedia_url` on the object's own read of its points, which the card's list of places reads, #657), and its row in the site's list — `LocationRow` in Map mode, the Discover panel's row — shows a "Wikipedia" link named for the part (`PointArticleLink`), as a work's row does; the part's card (`PointCard`) links the same stored article. Neuschwanstein Castle, a part of the Palaces of King Ludwig II of Bavaria, links its own article, never the site's. A part with no stored article shows no link: a link resolved from the item alone at the click led to Wikidata's "no page found" for an item with no English article. The row's actions (the link, the copy and maps controls, the curator's correction and the visited box) sit in the row's line with their own width (`INLINE_ACTIONS` in `LocationRow.tsx`), so a long name wraps beside them. At 1440 px "Großsiedlung Siemensstadt (Ringsiedlung)" of the Berlin Modernism Housing Estates ran under its Wikipedia link while MUI's `secondaryAction` kept 48 px for them (#2840). A button shown only under the pointer still holds its width, so the row does not reflow as the pointer moves.

**Every group is open unless the reader folded it** (#2777). The list holds the folds, never the open groups (`useFoldedGroups`, `ExperienceList/useFoldedGroups.ts`): a region opens on every kind's group, a group that joins the list later — a pan that brings a kind into view, a kind only a section or a tail holds — arrives open, and a region change opens every group again. The folds are the map's too (`foldedKindNames` in the experience context): a folded kind's pins and outlines leave the map, so a region opens with every kind drawn, and folding every group leaves the map empty. The list is windowed, so opening every group lengthens the sequence, not what is mounted: the rows the scroll window covers plus the overscan. A fold stands until the reader unfolds it, with one exception: **a card the address names opens its group** (`expansionForSelection`, `ExperienceList/utils.ts`), once per card, so a link or a search result landing on a card in a folded group shows the card (#592, ADR-0042), and folding that group again stands. A card no group holds yet — the window before its rows arrive — is answered once they do.

**A card is mounted straight into its row, and the row measures itself before paint.** Both halves are needed, and each was learned by getting it wrong.

`measureElement` observes through a `ResizeObserver`, which reports after layout: in the frame a card opens the row grows by some 560 px while its neighbours still sit at offsets computed for a collapsed one, so the row below is drawn *inside* the card, printing its title across the picture. Measured on the live list, 702 px. The pre-paint measurement that closes it has to be driven from `ExperienceListItem`, because the readiness that opens a card is that component's own state — its ancestors do not re-render in that commit and cannot measure it in time.

And the card is rendered directly rather than through a `Collapse`. There is no animation to run, and the wrapper was not free: MUI sets the wrapper's height through its transition machinery, a task later than the commit that inserted the card, so the row grew where nothing re-rendered to measure it. With the content mounted straight in, the insertion, the new height and the layout effect that reports it all land in one commit.

The same reporting covers what happens *inside* an open card — the picture arriving in a card the cap opened without it (266 px), the places inside the region unfolding past their own cap (73 rows on the Historic Centre's ninety-three), and the points outside the region unfolding — because none of that state is visible to the row, which does not re-render with the card and so cannot measure it from above. The picture is the card's own state and reports from `ExperienceExpandedDetails`; both caps belong to `CardLocationList` and report from there. Each reports its own height change in a layout effect, and all three land on the one measurement. The works list does not report, and does not need to: it is a 300 px scroller whose "show all" link only appears once its contents already overflow it, so the row's height is the same before and after.

`experience-list-layout.smoke.spec.ts` keeps the opening honest by sampling **every animation frame** rather than polling: the fault it guards against lasted a single frame, and a 50 ms poll steps straight over it. It caught this one when a pre-paint measurement placed in the wrong component looked correct and did nothing.

Rows here are of unequal height — a header is one line, an expanded experience carries its locations — so the sizes are measured rather than assumed, via `measureElement` and a `getItemKey` that keys the measurement cache by the row's identity instead of its index. The admin's import tree is the prior art for that: `WorldViewImportTree.tsx` measures its rows through `nav.virtualizer.measureElement`, and the `getItemKey` that keys the cache by a row's identity sits in the `useNavigationState.ts` beside it. `RegionList.tsx` also virtualises, but with a fixed `estimateSize: () => 48`, and needs none of it.

**A row that moves to another index is measured again, before paint** (`VirtualRow`, #1914). The virtualiser files a height under the key of whatever row holds the element's `data-index` at the moment it reads it, and `useVirtualizer` hands it the new row order during render, before the commit writes the new `data-index`. A render the router's `startTransition` lets yield — a card opening above the groups shifts every row below it — leaves a window in which a `ResizeObserver` report for one row (a header whose type chips re-wrap) is filed under its neighbour's key, and nothing later corrects either: the header keeps its closed height and the first place of its kind is drawn across its chips. `VirtualRow` re-measures in a layout effect on a change of its `index` only, so a hover's re-render still forces no layout; `VirtualRow.test.tsx` holds both halves.

The region is still read up to `WHOLE_REGION_LIMIT`, which cuts the largest by name (§ Shared state model), and every marker of what was read is still built: windowing is about what the DOM holds, not about what was fetched. The scrollbar covers the region, so this is not paging under another name.

Measured on Europe, whose UNESCO kind holds 467 rows, from selecting the region to the list settling — dev build, so `StrictMode` doubles the renders:

| | rows mounted | DOM nodes | mean FPS | worst frame | blocked total | longest single task |
|---|---|---|---|---|---|---|
| before | 467 | 9474 | 36.1 | 567 ms | 3839 ms | 2571 ms |
| after | 18 | 2639 | 47.8 | 350 ms | 1638 ms | 626 ms |

The longest single task is the number that was felt: one 2.5 s block is a frozen tab, where the same total spread across shorter tasks is a slow tab. What remains is a ~890 ms floor with zero rows mounted — map layers, the locations derivation and the impressions pass — which windowing cannot reach; `buildExperienceMarkers()` is not in it (1.8 ms for the 3679 places Europe held when that was measured; the set it builds now is stated above).

Three consequences of rows no longer having elements:

- **Scrolling to a row asks for an index, not an element.** `rowIndexByExperienceId()` gives the list's movements (hovered from the map, selected, the card opening, the re-aim after a click) a position for `virtualizer.scrollToIndex()`. The row a marker points at is usually outside the window, so `itemRefs` holds nothing for it and the element path alone would scroll nowhere without a sound; that path now serves the rejected rows, which render outside the virtualiser and so have an element and no index. Verified live: clicking a Danish pin selected *Jelling Mounds, Runic Stones and Church* and moved the list from row 487 to a window centred on row ~202. That row-index map is read through a ref and is deliberately absent from those effects' dependencies (`virtualizer` stays, being stable across renders) — the index map is rebuilt whenever the rows change, and expanding a group is not a change of selection. One movement does depend on it, and pays for the privilege with a window: the re-aim after a list click, described under § The list answers about the view, fires only while the flight that click started can still be moving the rows. All four movements live in `ExperienceList/useListScrollAnchor.ts`. The scroll no longer glides: `scrollToIndex` jumps, where the helpers it replaced passed `behavior: 'smooth'`, because TanStack documents smooth scrolling as unsupported alongside dynamic measurement — a jump to the right row beats a glide to a stale offset.
- **Kind headers are rows too.** The header of a group below the window is not in the document — anything looking for one has to scroll to it first.
- **A New-badge impression reports what the viewport intersects.** `experienceIdsInVisibleRange()` reads `virtualizer.range`, not the mounted rows: `getVirtualItems()` includes the eight `overscan` rows on either side, which are mounted precisely because they are *not* in view. The server keeps the *first* impression, so reporting an expanded group's 467 experiences spent 467 personal "new" windows on rows the reader had not reached — and reporting the overscan would be the same mistake eight rows at a time. Verified live: scrolling to *Lemnian Athena* sent `{"experienceIds":[6940]}` — that row and no other. The reports are also flushed on a timer (`SEEN_FLUSH_MS`), because the seen-set now changes as the reader scrolls and `authenticatedLimiter` allows 60 requests a minute per IP across every authenticated call; ids accumulate between flushes, so this bounds how often rows are reported, never which of them are.

**An open card caps its in-region places at twenty, and a marker hover lifts the cap.** A serial
site mounts every one of its places into the card — 112 for the Historic Centre of Saint Petersburg,
measured at 432 ms before the card could appear — so the card shows `IN_REGION_INITIAL` of them with
a "Show all N places" control, the shape the out-of-region list has always had. The cap costs nothing
a reader can see until the hover comes *from the map*: that hover names a place, the place's row is
what draws it, and a row that was never mounted draws nothing — the highlight would vanish and
`useListScrollAnchor` would centre the object's row instead of the place. So `CardLocationList`
unfolds itself when a marker names a place past the cap, and only for a marker: a hover from the
list can only have come from a row already on the page.

**What a windowed list costs is mounting, so the row is styled with classes rather than `sx`.**
Virtualisation was never the slow part — measured over a scroll of Europe's 661 rows,
`getBoundingClientRect` is called zero times, so the measuring is not it either. The cost is that
sliding the window mounts twenty-odd rows at once, and each carried fifteen `sx` objects: `sx` is
emotion at runtime, serialised per render and inserted per mount. `ExperienceListItem` now builds
its chrome with `styled()` at module scope — one class per element, computed when the file loads —
with the per-row kind colour passed as a CSS variable (`--tyr-row-color`, a plain inline style,
which also keeps it from outranking the `.Mui-checked` rule) and per-state variation as data
attributes. Its checkbox also asks for `disableRipple`, because MUI mounts `TouchRipple` a render
after each `ButtonBase`, for an animation nobody scrolling past will see. One wheel flick, dev
build: **1833 ms of blocked main thread before, 650-830 ms after**, with no visual change.

Two things tried and rejected, both worth knowing. `useDeferredValue` on `getVirtualItems()` is the
textbook answer to "a fast scroll mounts every intermediate batch", and it does cut the longest
task from 453 ms to 105 ms — but a stale virtual window means *nothing where the reader is looking*,
and a fast scroll left the panel blank for about a second.

**The virtualiser knows where the list starts** (#556). The list is not the first thing in its scroll container: a curator has the "Add experience of a new kind" button above it, 47 px on Europe. The virtualiser counts its range and `scrollToIndex` from the container's top, so `ExperienceList` hands it that distance as `scrollMargin` and places each row at `start - scrollMargin`, since the rows sit inside the list rather than inside the container. The distance is the list's `offsetTop`, which counts from the nearest positioned ancestor — so `RegionDescriptionSection` makes the scroll container `position: relative`; while it was static, `offsetTop` read 102 px from an ancestor further up, a margin wrong for every reader. What sits above the list — the curator's button, the "Nothing in this view" line, the Undo of an untick that removed trips, whose chunk may arrive after the line was asked for — stands in one box, and the distance is measured again whenever that box changes size (`useListStart`, a `ResizeObserver` on it) and once the list is drawn after the region loads; never read during render, so a hover's re-render forces no layout. Measured on the dev catalogue's Europe as an admin: a card opened by its address far down the list (Wachau Cultural Landscape) lands 1 px below the container's top, where it landed 48 px below without the margin; and scrolled to five positions through the list's 29 000 px, the mounted window holds exactly `overscan` rows above and below the visible ones.

### A card opens at a size it keeps

Measuring rows makes every intermediate height a layout pass for the rows below, so a card that grew into place moved the whole list with it. Measured while expanding one card: six heights in 389 ms, the rows underneath moving six times across 489 px.

**A card is therefore not opened until its size is known.** `useExperienceCardReady()` waits for the things that decide it — the details query, the contents query, the picture, and the region's locations batch, with a site's finds (`cardAsksFinds`) and, for a card that lists its places (`cardListsPlaces`), the object's own read of them (`cardPlacesQuery`, #657), each decided off the loaded row — and only then is the card mounted into the row. The paragraph under the name is the details query's, and the region paths, claims and articles of the list of places are the places read's: the region's list and its batch carry neither. The batch is a whole-region request rather than a per-card one, and it belongs inside the gate rather than beside the condition that mounts the card, so that the cap covers it too: a batch that never settles must not leave a row that never opens. Waiting shows where the chevron already is, as a small spinner inside the row that already exists, so a card being fetched moves nothing at all. Settled, not succeeded: a card whose object has no picture answers as fast as one whose picture loads — which most of them did not, until ADR-0043 replaced the portal's photographs with Commons files (#557). A card opened on a read that failed says so where the read's lines would stand, with *Try again* (`ReadFailedNote`, #657): the place's details, missing its paragraph, dates and links, or its read of its places, whose list then stands from the region's batch with each place outside the region in a group of its own, *Outside this region* (`UNREAD_GROUP` in `utils/partGroups.ts`), never under *Not placed in a region*; Discover's panel says the same of either read, and the paragraph and either note reach the virtualiser before paint as the picture does. An open part's steps outside the region wait for the paths in the same way (`pointStepsOf`, `ExperienceList/pointSteps.ts`): none until the places read has answered.

The scroll that follows is asked for by the row itself, when its card has opened — readiness is decided per row, and a second gate kept by the list started its patience at a different moment, so it could call a card open while the row still had it closed and scroll to a row that was still waiting. A row that is not mounted at all, which is what a marker click on a distant row gives, is brought into the window first so that it can open — once per selection, and as soon as the row's index is known rather than only at the moment the selection changes: a link names its card before the region's rows exist, so the selection arrives with no index to aim at and the index a render later, and a card thirty rows down a group (the Cliff of Bandiagara in Africa's World Heritage Sites) used to leave the list at its top with nothing open (#917, `useListScrollAnchor.ts`). A later change of rows — a group toggled, a refetch — finds the selection already brought in and moves nothing; every new selection clears the mark, so choosing a row again from the map — after a selection in between, even one whose index was never found — brings it back.

**The scroll belongs to the selection, not to the mount**, and that rule is what makes the arrangement safe rather than worse. A row reports on mount, because a card can mount already open — a marker click on a row whose data is cached gives no transition to observe — and a windowed row mounts afresh every time the reader scrolls back to it. So a returning open card would scroll the list to itself while the reader is the one scrolling, on every re-entry into the overscan band. `scrolledForSelection` allows one movement per selection, and the mark is cleared during render rather than in an effect: a row's effects run before its parent's, so a reset placed in an effect would clear the mark the selection had just used and let the next remount scroll again.

The row warms **the picture only** when the pointer rests on it for `HOVER_INTENT_MS`, because that is the slow part — measured at 1.3 s, against roughly 150 ms for the two queries — and because it costs the API nothing, going to Wikimedia's CDN rather than to us. The queries are deliberately not warmed: they sit under `publicReadLimiter` alongside the reads that draw the list itself (`by-region`, its locations batch, the region counts), so two requests per rested row is how a list starves itself. A hovered row therefore still shows the spinner for as long as its queries take; what hovering removes is the second of picture.

Measured, not asserted:

| path | heights | opened | spinner | changes after opening |
|---|---|---|---|---|
| clicked cold | 58 → 548 | 315 ms | 28–290 ms | 0 |
| clicked cold, slow picture | 58 → 848 | 1025 ms | 35–983 ms | 0 |

Expanding a row costs one long task of **67 ms**, and collapsing it 72 ms, measured on a foreground tab in the dev build (so `StrictMode` doubles the renders). Before windowing the same act cost **784 ms across four tasks** (#552). The list still re-renders as a whole when a row opens — the suspicion the issue raised — but a whole list is now the ~20 rows the window holds rather than a kind's 467, which is what made a per-row fix unnecessary.

The wait is capped at `READY_CAP_MS`, because a hung request must not leave a row that never opens; past the cap the card opens with what it has.

**Where the list ends up matters as much as whether it shuffles**, and two things were wrong there. The size estimate for an unmeasured row said 72 px where the real one is 59 (46 for a header) — in a 467-row list that is some 6000 px of height that does not exist, so `scrollToIndex` aimed past its row, and the total shrank as rows arrived and were measured, which moves content under a reader who is not scrolling and shows an **empty panel** when the position lands beyond the shrunken end. And the scroll fired at the click, taking the reader to a row that was still collapsed and still waiting, so the card opened afterwards and moved everything again.

Now the estimates come from measurement, and the scroll waits for the card and moves as little as it can: nothing at all when the opened card is already fully visible, `align: 'auto'` — the smallest movement that brings it into view — when it is shorter than the viewport, and `align: 'start'` only when the card is taller than the viewport and has to be read from its top.

Verified against both, since neither shows up in a row-height measurement: five cold rows opened from five scroll positions gave **no blank frames and one scroll movement each**, and five *different* rows clicked 240 ms apart — faster than any card can load — gave no blank frames, 163 px of total scroll travel, and exactly one card open at the end, the last one clicked.

Two further things are about promising the space before the content exists:

- The picture is given a **fixed `height: 250`**, not a maximum, and it renders only once its bytes are here. Reserving before loading was worse than not reserving at all: when this was measured only 330 of 1604 experiences had a picture that resolved, so on four cards in five the box appeared and was taken away again (#557). Every picture a run writes is a Commons file since ADR-0043, and *Fix pictures* in the admin panel replaces the stored ones on a database that predates it, so the failure is the exception now; the rule stays, because a card that moves once is a card that moves.
- **Nothing animates the card in**, and two attempts are the reason. The height cannot: it is measured, so every intermediate value repositions every row below (five heights in 290 ms, stepping at about 17 fps). Nor can the content: a `clip-path` reveal of 260 ms looked graceful slowed down eight times and read as the panel blinking at speed — inspected frame by frame at 60 fps, the rows below drop away, a large pale area stands empty for four frames, and the picture then slides into it. The eye reads "a large area changed" long before it reads "content arriving". So a card is simply there, complete, in the frame it appears; verified by sampling every frame after a click — the card exists in 60 of them and is fully painted in all 60.

A card that opens because everything settled has nothing left to append: the queries whose answers used to arrive late — a description that can be one line or ten, an artworks list that can hold twenty items — are among the things it waits for. There is no honest height to reserve for content of unknown length, so the card is not shown at the wrong length instead. The exception is the cap: a card opened because `READY_CAP_MS` ran out is opened incomplete, and whatever was still in flight appends when it lands, which is the old behaviour kept deliberately for the case where a request hangs.

## A crowded city's tail

A crowded city shows the ten best-known places of a kind and type within 10 km, and the region's
list leaves the rest out (ADR-0172, `docs/tech/experiences.md` § What a crowded city shows). The
list answers how many it left out per kind and type (`crowdedOut`), and Map mode offers them as a
second-order list of their own, never mixed into a group's rows (#2201).

- **The row that ends a group.** `tailSections()` (`ExperienceList/tailRows.ts`) gives each open
  group whose kind leaves places out a folded row after its own places, worded by `tailLabel()`
  (`shared/tailNotice.ts`): "51 shadowed churches" for one type, "40 shadowed places of worship:
  37 churches, 2 chapels, 1 temple" for several, the type's word from its
  kind's vocabulary (`typeLabelFor`). A group narrowed to a type by its chips counts only that type.
  The row is a `tail` `FlatRow`, drawn by `TailRow` as an indented caption that says what
  "shadowed" means on hover (`TAIL_ROW_REASON`).
- **Opening it.** A click opens the kind's tail under the row, in the same windowed list: each
  place as a `tail-place` `FlatRow`, the best known first across the kind's types, drawn with the list's own `ExperienceListItem` inside the tail's indent
  (`TailPlace`). A second click folds it. A kind's tail is read only when it is opened
  (`GET /by-region/:regionId/tail?kindId=`, `fetchRegionTail`), cached under the list's own query
  prefix (`queryKeys.experiences.tail`), so a write that refetches the list refetches it. Which
  tails are open is held per region, as a kind's type is.
- **Rows keep their identity.** `rowKey()` keys a tail's row and its places apart from the group's,
  so measured heights stay with their rows as a tail opens above them. `rowIndexByExperienceId()`
  aims at a tail's place only where the list has no row of it: a place crowded out of one kind and
  shown in another is aimed at, and its card opened, in its shown row, and its tail row is an echo.
- **A card the list lacks.** Search finds a crowded-out place and lands in its region with its card
  in the address. Before the provider drops a card the list does not hold, `useRegionTail` asks the
  open tails, then every kind's tail at once (`kindId` absent) — and only in a region whose list
  left something out. A place found there is `tail.card`: the list counts it in its kind's group
  for the group to open (`withTailCard` into `expansionForSelection`), the kind's tail is opened
  for it once per card, so a reader who folds it afterwards is not overruled, and its card opens
  in the tail. A crowded kind with no group to end — none of its places shown in the region, or the
  selected place's kind — gets an empty group (`withTailGroups`).
- **Its points.** The region's batch of points answers for the shown places only, so a tail's card
  reads its own (`useTailLocations`, held by the experience provider as `tailPoints`, which the list
  and the map both read): the place's own read with `in_region` asked of the region, once its card
  opens, never one per row — every such read is under the limiter the list's own reads share. A
  card opened once keeps its points for as long as the cache does; a tail row never opened has none
  in hand, and its visited box stays disabled as every row's is until its points settle. A visit marked from a tail's card is recorded and counts toward nothing (ADR-0172
  decision 5).
- **The map.** While a tail is open and its group is, `ExperienceMarkers` draws its places
  (`tailPins`, `hooks/useRegionTail.ts`) beside the list's, with the points of the tail's opened
  cards beside the batch's. A place whose card was never opened is one pin at the point its row
  carries, since the batch holds none of its points; a place made of parts has no such point
  (#2122), so it is drawn by its parts once its card has been opened and by nothing before. A
  place the list already holds is not drawn twice. The selected tail place is resolved through
  `getExperienceById` and highlighted by the same rule: at its points once they are in hand, at
  its own point before that, and not at all while a place made of parts has none in hand.

### Discover's tail

Discover offers the same tail after its list of one kind (#2224), through the same pieces rather
than copies of them:

- **The read.** `useDiscoverExperiences` holds a `useRegionTail` with `includeChildren`, since
  Discover reads a region with its descendants where Map mode reads it alone, and the tail has to
  count and hold the same set as the list (`fetchRegionTail(regionId, kindId, true)`, cached under
  its own key). Its counts are the list's `crowdedOut` narrowed to the open kind. A card the list
  lacks is looked for in the open kind's tail only (`lookupKindId`), since a place of another kind
  is not this list's, and opens there: the address keeps it
  (`listMissing` waits for `tail.settled`), and `findExperience` answers the card's place from the
  list or the tail, so the detail panel, its slug and its map fallback work for it. A card the
  address names without a kind — Map mode hands Discover its open card so, and a shared link may —
  takes the kind its own by-id read names (`useKindlessCard`, `hooks/useKindlessCard.ts`, #2236),
  and that kind's list, section or tail opens it: Santa Sabina, open in Map mode among Lazio's
  shadowed places of worship, stays open in Discover. It is never looked up in a list of every
  kind, which Europe's size cuts before Stonehenge (#3410). A card a merge folded moves to the place
  it is now, and one its kind holds nowhere in the region is dropped, with the kind's list left open.
- **The row.** `DiscoverExperienceView` builds one `TailSection` for the open kind, counted over the
  type the list is narrowed to and worded by `tailLabel()`, and `DiscoverExperienceList` draws it
  with `TailRow` as the window's next row, after the list's rows. Opened, its places follow in `TailPlace`, each a
  `DiscoverExperienceRow` like the list's, best known first, narrowed by the list's type and name
  filter. The row and its places are rows of the list's own virtual window, after the list's
  rows: read with the subregions, a country's tail holds every crowded city's places of the kind.
- **The order.** A kind's list in Discover is ordered as Map mode's groups are, best known first by
  the kind's fame (`byFame`, `utils/placeKinds.ts`), and by the name the kind calls each place for a kind that
  measures none (`inNameOrder`).
- **The map.** Discover's map draws the list's places only. A tail place appears on it once its card
  is open, through the card's own points, as any selected place does.

## Discover's card list is windowed too

`DiscoverExperienceList` mounts the rows its scroll window covers (#573), through the same
`useVirtualizer` + shared `VirtualRow` shape as the map-mode list — up to 683 `ExperienceCard`s
mounted at once before, a window of them after, each wrapped in the subscribing
`DiscoverExperienceRow`. The differences from the map-mode list are the
ones its simpler rows earn: no groups, so the experiences are the rows; and no open state, so the
84 px estimate is honest and `measureElement` is a correction rather than a requirement.

Three consequences, each the map-mode list met first:

- **A marker hover scrolls by index, not by element.** The row a marker names is usually not
  mounted, so the `cardRefsMap` of elements went with the windowing; a subscription in the list
  asks `scrollToIndex` instead. The jump replaces the old smooth `scrollIntoView` — TanStack
  documents smooth as unsupported beside dynamic measurement, and a jump cannot slide rows under
  a resting pointer, which is what the old `isAutoScrollingRef` guard existed to absorb.
- **New-badge impressions report what the window has held**, via `useSeenWindowIds` — the shared
  accumulate-and-flush both windowed lists use. Reporting the whole filtered set was honest only
  while every row was mounted; the server keeps the first impression, so a row stamped unrendered
  spends the reader's week without them.
- **The name filter keys the measurement cache by row identity** (`getItemKey` = experience id),
  so a height measured for one row is not handed to whatever the filter moves into its slot.

`RegionList` and `DiscoverRegionList` were windowed already; `DiscoverRegionList`'s hover is pure
CSS and needed nothing, `RegionList`'s rode the navigation context and now rides the region hover
store (§ above).

## Hover preview card placement

Both Map mode and Discover mode render hover cards as React `<Box>` overlays positioned absolutely over the map container — not as MapLibre native popups. This allows consistent styling, image loading, and animation across both surfaces. Both draw the marks of the place's list row under its name (`HoverMarks`, handed over as the preview's `marks`), so a list read as of a past year and its pins say the same; a card listing overlapping outlines names the places alone.

Map mode (`regionMap/HoverPreviewCard.tsx`): positioned by marker screen location (left/right and top/bottom) to avoid covering the hovered marker. Its own component and its own subscriber to the hover store, so the map is not one: `RegionMapVT` used to read the preview and render this inline, which meant a mouse move across a list of places re-rendered the whole map. It still needs the map — only the map can say where on screen the described point currently is — and takes `mapRef`/`mapLoaded` as props for that.

Discover mode (`discover/DiscoverHoverCard.tsx`): positioned in the bottom-left corner of the map. Its own component and its own subscriber to the hover store, for the same reason as Map mode's: rendered inline by `DiscoverExperienceView`, every marker the pointer crossed re-rendered the component that owns the map. On marker hover, `useDiscoverHover` looks up the experience in the `experiences` array by the marker's `experienceId` and writes the preview into the store, at the hovered pin's own point (`useDiscoverMap` hands it over): a whole has no coordinate of its own (#2122), and the pin is one of its places. Uses `extractImageUrl()` + `toThumbnailUrl()` for image thumbnails. Both use `objectFit: 'contain'` with `maxHeight` to handle portrait-oriented images without severe cropping.

## What the map reads at each level

The polygons come from Martin (`useTileUrls`). Everything the map says *about*
them — the name in the tooltip, the box a click flies to — comes from the reads
below, and each is scoped to the level on screen (`useRegionMetadata`):

| Level | Drawn from | Metadata read |
|-------|-----------|---------------|
| World-view root | `tile_world_view_all_leaf_regions`, with the root-region borders overlaid | none — the root regions are already in hand, from `useNavigation` |
| A region with subregions | `tile_region_subregions` | its children, `GET /api/world-views/regions/:id/subregions` |
| A leaf region | `tile_region_subregions` of its parent | its siblings — the same read, under the same React Query key `RegionList` uses, so one request answers both |
| GADM root / a division | `tile_root_divisions` / `tile_division_subdivisions` | the divisions at that level |

The root row is the one worth stating. Drawing *every* leaf region of the world
view at the root is deliberate — the visitor is meant to see the whole world as
the regions they could visit, not eight continents to drill into — and it stays
that way; tiles cost what is on screen, so that holds however many regions a
world view grows to. What did not hold was reading the metadata of all of them
alongside: 3 594 rows on the Administrative world view, 241 kB compressed, the
page's largest transfer after the entry chunk, spent before the first hover, and
growing with every region added (#649).

It needs none of it. A region tile feature carries `region_id`, `name`, `color`,
`parent_region_id` and `has_subregions`, which is everything the click handler
builds a selection from. What no tile function carries is `focus_bbox` and
`anchor_point` — and those arrive with the ancestors read that every selection
makes anyway for the breadcrumbs, whose last entry *is* the selected region
(`completeSelectionFromAncestor` in `useNavigation`). So the fly-to waits one
round trip for the box of the one region that was clicked, instead of the page
downloading 3 594 boxes to use one of them.

Three consequences worth keeping in mind when touching this path:

- **Do not fly from tile geometry in a custom world view.** A feature is clipped
  to the tile it was drawn in, so the box is the box of whatever part of the
  region that tile happened to hold. The completion above always has an answer:
  every region a tile drew has geometry, and the trigger that computes geometry
  computes `focus_bbox` with it. GADM divisions are no exception any more: their
  focus data is stored beside their geometry by the same rule (#674), the
  division lists carry it, and `useRegionMetadata` puts it in the lookup — so a
  division's tile click takes the very branch a region's does, and a list click
  frames from `selectedDivision.focusBbox` without fetching anything. What stood
  there measured a clipped tile feature, then a downloaded geometry — 17 MB for
  the Far Eastern Federal District — with a rule of the client's own; before
  #666 that rule was `turf.bbox`, which framed the whole globe.
- **`tile_region_islands` carries no `parent_region_id`.** A click on the real
  coastline of a hull region therefore arrives parentless, and the same
  completion fills it in; without it the map would stay at the level above and
  the list would show root regions where the region's siblings belong.
- **No region layer draws unscoped**: each names either the world view or a
  parent id inside one. The two GADM layers in the table above are not an
  exception to it — they draw administrative divisions, which belong to no world
  view, so a click on one yields no region id to scope. The island layer named
  neither, and that function filters on `uses_hull` alone, so it drew the
  islands of every hull region in the database over whichever world view was
  open — above the main source, so they won the click, and the selection landed
  on another world view's region (#660). It now carries `world_view_id`, and the
  ancestors completion above still refuses an answer from a different world view:
  that read is keyed on a region id alone, and what bounds it is what the caller
  may see, not what their map is showing. Since #662 the three world-view sources
  — `tile_world_view_root_regions`, `tile_world_view_all_leaf_regions` and, from
  #660, `tile_region_islands` — enforce their half of this: a request that names no world view answers with an
  empty tile, so the way a forgotten scope now fails is a layer that draws
  nothing, not one that draws every world view at once. `useTileUrls` is the only
  place that builds these URLs, and its tests pin the parameter onto each of
  them.

## Region visual feedback

### Selected vs sibling contrast

When a region is clicked (selected but not yet explored), it visually "pops" from its siblings. The key principle is **selected always wins** — it is always more prominent than any hovered sibling:

| State | Fill opacity | Outline width | Outline opacity |
|-------|-------------|---------------|-----------------|
| **Selected** | 0.22 (ink) | 2px | 0.7 |
| **Counted** | 0.48 (green) | 1.2px (green) | 0.6 |
| **Hovered sibling** | 0.16 | 1.5px | 0.6 |
| **Somewhere in it** | 0.14 (green) | 1.2px (green) | 0.6 |
| **Default sibling** | 0.08 | 0.6px | 0.28 |

The `case` expression in paint functions checks selected FIRST, so even if a selected region also has `hovered` feature-state, it keeps its selected styling. A counted region's fill is checked before the hover, so hovering it does not lighten it; the hover shows in its outline.

The colours are the map's tokens (`MAP` in `frontend/src/theme/tokens.ts`), one set for each theme's ground: green for where the traveller has been, ink for the region on screen and the one under the pointer, and a quiet border for the rest. No region wears the colour its world view gave it in the editor ([ADR-0314](../decisions/0314-a-travellers-screen-is-the-map-and-one-still-panel-and-green-says-only-i-was-here.md) decision 5). The basemap under them is `CALM_MAP_STYLES[mode]` (`constants/mapStyles.ts`): OpenStreetMap's standard tiles, faded over the theme's own ground, and in the dark theme turned from light to dark.

### How a traveller's visits paint the regions

Each region of the view on screen that the traveller's visits reach carries a `visited` feature state, `counted` or `somewhere` (`useMapFeatureState`, from `useVisitedRegions().visitStates`, the read of `docs/tech/experiences.md` § A region's visited state, ADR-0219 decisions 3 to 5 and 9). That is every region the read answers, ticked or not, in every view of regions. The default view draws divisions, which hold no visit. Europe in the Administrative view after Toscana, France and the Øresund Bridge were ticked:

- **Counted**, a strong green fill: Italy, holding Toscana. A tick on a region of the counting layer counts, and so does every region above it.
- **Somewhere in it**, a light green fill with the same green outline, so it reads as "been here" and not as unvisited: France, ticked as a whole. A place in two counted regions paints neither of them and paints the region holding both as somewhere. The Øresund Bridge paints neither Denmark nor Sweden; at the world's level it paints Europe, which Toscana counts already.
- **Not visited**: Denmark and Sweden keep the quiet border of every other region.

The two are told apart by the fill, three times as strong, not by a hatch: MapLibre cannot drive `fill-pattern` or `line-dasharray` from a feature state. No legend is needed, since the words say the same. A region's row in the list says "Visited" or "Somewhere in France" under its name and is tinted as its fill is. The map's hover box says it too (`HoveredRegionTooltip`, `regionVisitWords` in `visitWords.ts`). Above the list, one line counts the level on screen: "Visited 2 of 48 · 1 not yet placed" in Europe, and "Visited 1 of 20" in Italy, where its second part is 0 and not said (`regionVisitCount`, ADR-0219 decision 3).

**A lighter tick waits.** A tick of the traveller's own on a region they are only somewhere in waits to be narrowed (`useVisitedRegions().waits`). Its row asks "Where in France were you?" with *Choose a region*, a pop-up list of the regions under it that the traveller may tick (`RegionNarrowLine`). Picking Provence ticks it (`narrowTo`), with the date offer under France's row, where the traveller is, and France's question goes once a region under it reads visited. Where Provence is on the counting layer, France then holds a counted region. In a view that goes deeper, Provence's own tick is lighter in turn, and the question moves to Provence's row. The tick on France stays, with its trips. A tick shows at once, while how a region reads waits for the server's answer: Toscana ticked reads neither counted nor "somewhere" until the read comes back, and an untick keeps the region's reading until then (`useVisitedRegions`).

**A place in two regions asks which side** (#2892, ADR-0219 decision 5). A place the traveller ticked whose ground lies on two or more regions of the view paints only the smallest region holding all of them, lighter, and that region's row asks which side, one line per place in the form of the line above: "Øresund Bridge: Hovedstaden or Skåne?" on Europe's row, with *Choose a region*, a pop-up list of the regions the place lies in (`PlaceSideLine`, from `usePlaceSides`). A place in more than three names the count, "Great Barrier Reef: which of its 10 regions were you in?", and lists all ten. Picking Skåne ticks Skåne (`answerSides`), which counts Skåne and Sweden, and the line goes. The list ends with *Both*, or *All 10* for the reef, which ticks every side not yet said in one step, one region after another, for a traveller who drove across (#3041); it offers no date, since the place's own trips say when. The place's card, in Map mode and in Discover, asks the same without the name, "Which region were you in: Hovedstaden or Skåne?", and once a side is said reads "You were in Skåne." with *Change*, whose list marks the sides said: picking another adds it, as a traveller who drove across the bridge does, and picking a side said unticks its region, with the Undo of any untick (`PlaceSidesOnCard`). A serial site's part is a place of its own, and its card asks the same of the part: a ticked part whose ground lies on two regions asks it on the part's card as well as on the region's row. A side said by a tick on a region under it, or in another view, is taken back there and is not offered on the card. Every tick, untick and answer reads every view's visited state and sides again (`queryKeys.visited.regionsAll`), since a tick in one view counts in another through its cover: Skåne taken back in the Administrative view brings the bridge's question back in the Wikivoyage view.

Discover's region list reads the same state: each row says "Visited" or "Somewhere in France" and is tinted as Map mode's is (`DiscoverRegionList`'s `howOf`). Its map draws places, not regions, so it paints none, and the count stays Map mode's, since Discover lists only the regions that hold places.

**Important**: Paint expressions use `['id']` (MapLibre feature ID expression), NOT `['get', 'id']` (property lookup). PostGIS `ST_AsMVT(..., 'id')` strips the `id` column from MVT properties when it's used as the feature ID — so `['get', 'id']` returns nothing. The `['id']` expression reads the MVT feature ID directly.

Hull fill/outline follow proportional values (hull selected fill 0.18, hover 0.12).

### Ancestor context layers

When a region is selected, its siblings (or children for non-leaf) are shown in the main tile source, but higher-level context would normally disappear. **Ancestor context layers** load parent-level tiles at every breadcrumb level as dimmed backgrounds behind the main tiles, providing full spatial context up to the root.

`useTileUrls.ts` computes a `contextLayers: ContextLayer[]` array from `regionBreadcrumbs`:

- **Non-leaf regions**: all breadcrumbs produce context layers (children are in main tiles)
- **Leaf regions**: breadcrumbs minus the last entry (the leaf itself, whose siblings are already in main tiles)
- Root-level ancestor (parentRegionId=null): loads `tile_world_view_root_regions`
- Nested ancestor: loads `tile_region_subregions` with the ancestor's parent ID
- Root-level leaf with no ancestors: no context layers needed

For example, drilling into leaf "Wallonia" (Europe → Benelux → Belgium → Wallonia) produces 3 context layers: root-level regions (Europe highlighted), Europe's children (Benelux highlighted), Benelux's children (Belgium highlighted). Main tiles show Belgium's children (Wallonia and siblings).

Each layer highlights its corresponding ancestor with `highlightId`, producing visual "you are here" breadcrumbs across the map. Layer source IDs are `context-0-vt`, `context-1-vt`, etc., ordered root-to-leaf.

**Context layer paint values:**

| State | Fill opacity | Outline width | Outline opacity |
|-------|-------------|---------------|-----------------|
| **Highlighted ancestor** | 0.10 (ink wash) | 1.5px | 0.5 |
| **Hovered sibling** | 0.08 | 1.5px | 0.5 |
| **Default sibling** | 0.03 | 0.5px | 0.2 |

Context sources are rendered **before** the main `regions-vt` source (below in z-order). Each has fill and outline layers (`context-N-fill`, `context-N-outline`). Fill layers are interactive (clickable and hoverable).

**Click and hover handling**: `event.features` may contain matches from both main tiles and context layers at the same click point (context layers cover entire ancestor areas). Both click and hover handlers prefer main tile features (`region-fill`, `region-hull`) over context features, falling back to context only when no main tile feature exists at the event point. Without this preference, hovering or clicking a child region would resolve to the ancestor's `region_id` from the overlapping context layer.

When a context feature is clicked, `parentRegionId` is taken from the feature's `parent_region_id` property (not `viewingRegionId`, which points to the current selected region — wrong parent for ancestors).

**Focus data enrichment**: Tile functions don't include `focus_bbox` or `anchor_point` in MVT properties, so clicking a context layer feature creates a `selectedRegion` without focus data. The click handler skips immediate fly-to for context clicks (no imprecise tile-geometry flight). Instead, `useNavigation.tsx` enriches `selectedRegion` when the `regionAncestors` API response arrives — the last breadcrumb entry is the selected region itself, returned with full data including `focusBbox` and `anchorPoint`. This triggers the fly-to effect in `useMapInteractions.ts` with accurate bounds.

**From the whole world, no flight**: the fly-to effects for a region or division selection frame it at once when the map shows the whole world (`selectionDuration` in `useMapInteractions.ts`). That is `WORLD_ZOOM`, the zoom the map opens on and returns to at a world view's root, or more on a container taller than the world at that zoom, since MapLibre zooms in until the world fills the height. A flight from the whole world crosses every zoom on the way, and the map fetches the vector tiles of each level the animation happens to render, so what a page opened on a region fetched depended on the frames it got: 71 to 122 requests across CI's Lighthouse runs of one build before #1842. The flight showed nothing but those tiles loading. From a region the selection still flies, since the movement says where the next region lies. A click on the map still flies too: it starts from the shape the reader clicked.

**Hover name fallback**: `metadataById` only contains current-level children. For ancestor/sibling regions, `hoveredRegionName` falls back to querying tile feature properties (`name` field) from context sources.

Context layers are hidden during exploration mode (added to the visibility toggle list in `useMapFeatureState.ts`).

### Stale hover clearing

A native `mouseleave` listener is attached to the map container in `useMapInteractions.ts` to reliably clear hover state when the cursor exits the map box. react-map-gl's `onMouseLeave` only fires when leaving interactive layers, which leaves hover stuck when the cursor exits through empty space.

### Region outline during exploration

When exploring a region (viewing experience markers), fill layers, island layers, and context layers are hidden, but the `region-outline` and `hull-outline` layers remain visible in a neutral slate color (`#475569`) for geographic context:

- **Leaf region** (no subregions): only the selected region's outline is visible (2.5px, 0.85 opacity); sibling outlines are hidden (width 0)
- **Non-leaf region** (has subregions): all children outlines are shown (1.5px, 0.6 opacity), collectively tracing the parent boundary

Style configuration lives in `layerStyles.ts` — `regionOutlinePaint()` and `hullOutlinePaint()` both delegate to a shared `outlinePaint()` function that accepts an optional `ExploringParams` object. Visibility toggling lives in `useMapFeatureState.ts`.
