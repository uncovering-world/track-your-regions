# Experience Map UI and Marker Behavior

This document describes how a region's places are drawn on the map and listed beside it:

- The world layer: `frontend/src/components/WorldExperiencePoints.tsx` — what the map draws
  before a region is chosen, read from the catalogue's own endpoint rather than from a
  region's read (§ The world layer, below)
- A region's map: `frontend/src/components/RegionMapVT.tsx` + `frontend/src/components/ExperienceMarkers.tsx`
  (the sources, the layers and the list→map hover), with every MapLibre listener on the markers —
  the hover ring, the click that selects — in
  `frontend/src/components/experienceMarkers/useMarkerInteractions.ts`, and what a place's
  outline or line does under the pointer in `experienceMarkers/groundPointer.ts` and
  `experienceMarkers/GroundChooser.tsx` (§ An outline or a line answers the pointer)
- The scene: `frontend/src/components/experienceMarkers/scene.ts` — the pin,
  the highlight and the hover ring, with the data they are drawn from (§ The scene)
- Shared interaction state: `frontend/src/hooks/useExperienceContext.tsx`, and hover alone in
  `frontend/src/hooks/useHoverContext.tsx` — see § What a hover is allowed to re-render.
  `ExperienceProvider` mounts its provider. Region hover has the same shape in its own store,
  `frontend/src/hooks/useRegionHover.tsx`, mounted by `NavigationProvider` — as context state it
  re-rendered every `useNavigation` consumer, the region map among them, on each mouse move

## Shared state model

`ExperienceProvider` is the source of truth for region exploration state:

- Fetches region experiences with `limit=WHOLE_REGION_LIMIT` — a region is read whole, never paged. "Whole" is bounded: `WHOLE_REGION_LIMIT` is 5000, equal to the route's ceiling, so a region holding more than that is returned incompletely and there is no paging path to fetch the rest. Europe on the Administrative world view holds more than `WHOLE_REGION_LIMIT` places, so its list holds the 5 000 best known; read whole, even with the rows cut to what the list draws (#657), its page would pass its byte budget, so the ceiling stands (`docs/tech/performance.md` § Known breaches and gaps). `total` is a real count, and a list that holds fewer says so above its rows (`CutListLine`): "These are the best known 5,000 of 9,818 
places. Zoom in or choose one kind to see the rest." With one kind chosen, that kind is read for itself (`kindId`) and joined to the cut list (`useRegionList`), so every place of worship of Europe is there to scroll to. Zoomed in, the map screen reads the rest: from `MARKER_FADE_START`, where pins begin, the rows of the places in view are asked (`useRowsInView`, `bbox`) and join the list and the map, so Moldova shows its churches in Europe's list too. The view is snapped outward, a nearer one asks nothing, the rows of the last six views stay, so somebody reading Moldova's keeps them when the map moves on, and the line goes away while every place in view is here; the count beside the list then names the places on the map and not a total, since how many are read changes with the view. A past year's list is not read this way. Every kind of Europe fits under the ceiling. The server takes the best known first, whatever the kind (`standingSql`), so what the cut leaves out is the least known. The menu of kinds then takes its numbers from the region's own counts (`useKindsOfRegion`), read as the menu first opens, since the list holds 805 of Europe's 4,176 places of worship. Europe's holds Stonehenge, the Parthenon and the Prado and leaves out village churches. The markers are built from this same array, so from afar the cut removes pins as well as rows. An address that names a place past the cut still opens it: its row is read from its own kind's list and joins the region's while its card is open (`useCardPastTheCut`). The list then puts the best known first (§ The region's list)
- **Derives** the selection (`selectedExperienceId`) from the address rather than storing it: a
  card is a place, so `/wv/5/r/6737-europe/e/1234-stonehenge` is what says which one is open
  (#644, [addresses.md](addresses.md)). Opening and closing write the address, pushed, so Back
  undoes them; a card the region's list turns out not to hold is dropped from the address once
  that list has answered, in place and in silence. Read only while the provider is on the region
  the address names — during a restore the region arrives after the address, and the previous
  region's list must not be asked about the next region's card. A card in the address means the
  region's places are listed, which is why a link lands on the card
- Stores the map's one trigger, `flyToExperienceId`. Closing a place moves no camera the
  reader has moved since they opened it (§ Interaction behavior, `useWayBack`)
- Holds what the reader asked to see of the region: `placeFilter` (one kind or every one, only what
  they have not been to, only what is new, a name) and what each kind is narrowed to
  (`kindNarrowings`), for the region they were chosen in. The kind alone is the address's and goes
  with the reader from region to region. A type goes when its kind is left.
  `useShownPlaces` applies them, and the list and the map both read its answer
- Holds the region's **tail** (`tail`, `hooks/useRegionTail.ts`): what a crowded city leaves out
  of the list (ADR-0172), which kinds' tails are open and their places, and the open card where
  only a tail holds it — see § A crowded city's tail. `getExperienceById` finds a place in the list
  first and in a tail read second, so the map can fly to and highlight a tail's place without it
  ever joining the list or a count

Whose places the map shows together is held beside it, in a context of its own (`ShownPersonProvider`,
§ One person's places together), so a press redraws only what shows it.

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

These rules follow, and each is load-bearing:

- **Read the one value you draw with.** `useHoverSelector(s => …)` must return a primitive or a
  reference the store holds — `useSyncExternalStore` compares with `Object.is`, so a selector that
  builds an object re-renders on every read. `LocationRow` selects "am I the hovered place";
  `HoverPreviewCard` selects the preview.
- **React in an effect where you do not draw.** `ExperienceMarkers` and the open place
  (`usePartUnderPointer` in `place/OpenPlace.tsx`, which scrolls a part's row into view) subscribe
  rather than render: the first reconciles every `<Source>` and `<Layer>` when it renders, and the
  second would render the whole page of the place.
- **Where a hover changes one CSS property, do not render at all.** Two of them do. The map's
  hover ring is written straight to its source (`getSource(SOURCE_HOVER).setData()`) — as React state it re-rendered the component that *is* the
  map's sources, and an object rings all of its places where a place rings one. And a place
  of the list carries `data-hovered`, written on its element by its own subscription
  (`usePlaceHover` in `ExperienceList/PlaceTile.tsx`) and styled beside `&:hover`, so a pin under the
  pointer marks its photograph without a render.
- **A finger hovers nothing.** A browser follows a tap with a mouse's events and no leave, so the
  tapped place's card would stay over the map. `isFingerTouch()` (`frontend/src/utils/finger.ts`) says
  what the last pointer was. The store refuses a hover a finger made, and so do the map's own move
  handlers, which draw the ring.
- **The map is still while the list scrolls.** Rows pass under a resting pointer, and each would light
  its place and show its card. `ExperienceList` holds the list's hover for as long as it scrolls
  (`holdListHover`), and the row the pointer stands on at the end is the one lit (#3692).
- **A listener that answers a hover by writing must not listen to what it writes.**
  `ExperienceMarkers` answers a hover by setting the preview, so subscribed to the whole state it
  woke itself — the first hover of a place recursed until the stack ran out and every marker on the
  map went dark. `subscribeToHoverTarget()` is the narrow subscription that fixes it, and
  `hooks/hoverStore.test.tsx` pins all of the above by counting renders.

The memos are the other half: `PlaceTile`, `PlaceRow` and `LocationRow` are each wrapped in `memo`,
and the handlers they are given keep one identity, so a render of the list or of the open place does
not reach rows that did not change.

## Batch location data

`ExperienceMarkers`, `ExperienceList` and the open place (`usePartsOf`, `place/usePartsOf.ts`) consume `useRegionLocations(regionId)` — a shared React Query hook that fetches all locations for all experiences in the region via a single `GET /api/experiences/by-region/:regionId/locations` call (5-min staleTime). This replaces the previous N+1 pattern where each component individually fetched `GET /api/experiences/:id/locations` per experience. Each row is a pin, keyed by the place it is the pin of (ADR-0232 decision 3): an object's own pin (`own_pin`) and each pin of its offered places, never a stored point, so a place two sources placed is one row. The batch holds the region alone, without its descendants, as the list does. A row of the batch carries what a pin is drawn, keyed and hovered by, and nothing only a card reads (#657): its place (`id`) and object (`experience_id`), its coordinate, how roughly its source placed it (`approximate`, which the map draws as a ring), `in_region`, `own_pin`, and the name, component reference and a part's own picture with its credit, which the pin's hover card shows. An object's own pin leaves out what its row in the list says, its name, and its reference and picture where it has none, and every reader of the batch joins each object's pins to its row first (`listedPinsBy` in `api/experiences.ts`), so the hover card names and pictures an own pin as the row does. A crowded-out place's pins come from its own read, which sends every key. What a card's list of places writes beside each pin — the region path under a place outside the region, the fields a curator has claimed on the place, so a row says *pin corrected* rather than showing a moved pin as the source's (#583), and a part's own article — comes with the object's own read of its places, asked about the region on screen (`cardPlacesQuery` in `api/experienceCardQueries.ts`, `GET /api/experiences/:id/locations?regionId=`), which the card waits for (§ A place's page opens whole) and joins to the batch's pins by id.

A row's visited state is the place's own, from one read for the whole list, `useVisitedExperiences().visitedStatusOf(id)` (#2120, `docs/tech/experiences.md` § User visits). A whole is visited once one place of it is visited or the whole was ticked (ADR-0206). A place of no parts carries its tick, a ring or a green circle, and a whole carries the green circle once it is visited and nothing before (`PlaceTick`): a whole's circle is not a control, so it takes no pointer and no focus, and is read out as *Visited*. A serial site visited at one station is visited in every region's list it is in, and how much of it is left is its count. Its pins' boxes read the same visit read, `usePinVisits().isPinTicked(placeId)`: a pin's box is a tick on its place (`pinTickedIds`), so a whole visited only through one of its places is visited and its own pin unticked, the City of Graz after one house.

A row carries one count, the same in every region's list it is in (ADR-0206). A whole's is over the places its list names among its offered leaves, each listed place once (`whole_counted_places`, `docs/tech/experiences.md` § User visits), and a whole whose parts are only claimed reads none; it comes from `wholeCountLabel` (`visitWords.ts`): the traveller's own entry (`useVisitedExperiences().progressOf(id)`, `wholeProgress` of the visited-ids read) where they have been, and the row's `leaf_count` where they have not. The Struve Geodetic Arc reads "1 of 34" in Moldova's list after a station in Finland, "Some of 34 places" ticked without naming a station (ADR-0338), "0 of 34" before any visit, and "34 places" to a visitor who is not signed in. A whole of one offered leaf, as the Historic Centre of Prague, shows none. A work cast more than once (`cast_group`, ADR-0232 decision 4) says how many places it stands in, "4 places" for *Maman*, and never a visit count, since every cast is the work (`castGroupCount`). Any other place is one pin and shows no count. How many of a place's pins lie in the region is the open card's to say (*1 of its 34 places is in this region*), never the row's. A pin is in the region where its place is placed there (`in_region`, ADR-0232 decision 5): a part's pin by the part, and a place's own pin by the place. On the open card the visit chip (`VisitedStatusButton`, "1 of 34 visited") reads the same count through `cardVisitCount`, never its own rows of points; a work cast more than once shows none there, its chip reading *You have seen Maman* once one cast is ticked (`visitedLabel`).

A place of no parts is ticked and unticked where it is listed: by the ring on its photograph or in its row, whose accessible name is "I was here: Karlskirche". Its open card holds the same tick as a button, *I was here*, which reads *Been here* once it is given (`VISIT_BUTTON_LABEL`). On a whole's open card (`CardLocationList`), beside *In this region: k/n visited*, *Mark all in region* shows while a place of it in the region is unticked and *Unmark all in region* while one is ticked, as text buttons whose accessible names start with those words and name the place; both send the region and leave the places outside it alone, so the Struve Arc in Moldova's list offers only its point in Moldova. Its parts are ticked one by one on the card. A work cast more than once (ADR-0232 decision 4) is such a whole, and its card says so: under its makers, "Louise Bourgeois · stands in 4 places" (`CastGroupLine`, `CastGroupNote.tsx`), to a visitor who is not signed in too; its list of places is *Where it stands*: every cast a row to tick, in the region or not, one outside it saying where it stands (Ottawa's cast on Spain's list), with no fold of the places outside, no *Mark all*, no *k/n visited* and no line of how many of its places are in the region (`PlacePage`), since every cast is the work, and a line under it says *Seeing any one cast is seeing the work. Tick the one you stood under.*, its second sentence gone once the work is seen (`CastGroupHint`). Each cast's pin carries the work's name with the place it stands at under it, opens the work's card, and on the map's hover card reads *You have seen it* once any cast is ticked (`HoverPreviewCard`); the pins themselves carry no visited state, as no pin on the map does. On a whole that shows no pin of its own (`offersWholeTick`), the card also holds the whole's own tick, *Visited, not sure which part* (`WholeVisitButton`): one visit on the whole that names no part, and taking it back leaves the parts. Pressing it opens one line, *Which places were you at?* (`WholeVisitAsk`), with *Mark them in the list* and *I don't remember*; the card's own list of places is the picker, with no dialog and no second list. *Mark them in the list* brings `CardLocationList` into view and takes the keyboard to it, leaving its caps as they are; *I don't remember* closes the line and leaves the whole at "Some of N places", and that whole is not asked again until the tab is closed or another traveller signs in (`wholeAsk.ts`, memory only). The line goes once a place is named, "Some of 34 places" turning into "1 of 34", and when the tick is taken back. A later open does not ask again: until a place is named it only offers *Mark the places you saw*, which leads to the same list (ADR-0338). It stands under the card's actions, below the line offering a date for that tick (`LazyVisitDateLine`). Once a place is named the button is no longer offered, unless the whole's own tick stands, which stays to be taken back. On a whole that shows one, such as the City of Graz, that pin's checkbox is the whole's own tick. Every control here that writes a visit waits while any visit write of the traveller is on its way (`useVisitWritePending`). Below the card's actions, a signed-in traveller sees *Your trips*, the trips of their own visit to the place, and a part's own card (`PointCard`) shows the part's (`LazyTripsSection`, `docs/tech/experiences.md` § User visits), and an untick that removed trips leaves one line with an Undo under the list (`LazyVisitRemovedLine`).

### The date offered after a tick

A tick by a signed-in traveller opens one line beside what made it, never a dialog, and the tick
never waits for it (#2120; the rules are `docs/tech/experiences.md` § User visits). A tick
given in the list opens it under the list, where it moves no row (`ExperienceList`) and is put away while a
place is open, one given on the
place's card under the card's actions (`PlacePage`), and a part's under its row in the open card
(`LocationRow`) or on its own card (`PointCard`); a region's tick opens it under the region's row (`RegionList`), and a work
seen inside the opened work (`WorkDialog`, #2653). The shell's store
holds which row it stands under (`visitRemovals.ts`, a `RowKey`: a place's id, or one of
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
screen, and the box stays as it was (#2856). The tick and untick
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
section is open and not before (`useNoLonger().shown`, read by `ExperienceMarkers`). The batch holds the sections' pins with the list's, so opening a section
asks for nothing new, and a place the list shows always has its pins. See `docs/tech/experiences.md` § The section of what no longer stands for the
rule itself.

**As of a past year** (#2653, mock V4). A moved place's card offers a year of its own, the last year the place stood at its old site all year ("See it in 2009", `PastSitesLine`, #3044), which sets the same setting and flies to the old site, only where the open region's list as of that year still draws the place (`useSeeInYear`). A signed-in traveller sets *Places as of: Today ▾* above
the list of places, where *More choices* → *As of a past year* opens it and a year set keeps it, as does *Back to today* after it
(`PlaceFilters`): `PastYearControl` (`components/shared/`) over one setting for
the tab (`pastYear.ts`, a module store read with `usePastYear`). The list, its counts,
the counts on the region rows (`useKindCounts`) and the map follow it, and the visits do not change. Its menu holds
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
`regions.placeCounts`), so going back to today reads today's cached
answer. Each kind's sections follow its list in the order *No longer there* or *No longer
listed*, then *Not yet listed*, each folded and opened by its own key (`sectionKey`,
`components/shared/sectionMarks.ts`: a kind and a section); a not-yet place's chip reads
"Inscribed in 1983" (`noLongerWords`), and a kind that listed none of its places in the year
says so above its sections ("None was listed here in 1980. Those listed later are below.",
`sectionsLead`), asked of the kind's places in the whole region (`kindTypeIndex`), not of those the
reader's choices leave. The locations batch stays today's: it holds every past screen's pins already,
since what a past list or section offers is offered today or in today's sections, and neither
the past list nor its sections hold a place a crowded city crowds out today, whose pins the
batch leaves to its tail. A whole's row names the places that joined it later than the year (`later_parts`,
#3775), and `listedPinsBy` leaves their pins out of it, so the list, the map, the outlines and the page of
Works of Antoni Gaudí as of 1995 hold 3 places and the Church of Colònia Güell keeps its own pin. Its count
over them is `progressInRow` (`visitWords.ts`), and its page offers no *Mark all in region*, which would
write a visit to today's places. The tail, and what a page reads of the place itself (*Part of Works of
Antoni Gaudí*), stay today's. The year is
in no address and no browser storage, and a change of who is signed in forgets it
(`forgetPastYear`, from `forgetTraveller`).

## Marker model

**Every place, not one of them** ([#558](https://github.com/uncovering-world/track-your-regions/issues/558), ADR-0028 decision 1). A serial nomination *is* its parts, and the map used to draw one of them: Gondwana Rainforests was a single dot 171 km from any component, and the Rock Art of the Mediterranean Basin one dot for 734 rock shelters. `buildExperienceMarkers()` emits a marker per place a reader may go to. Measured on Europe's World Heritage kind: its **467 objects drew 467 markers and now draw 3463**. The whole region holds 661 offered objects over 3725 visible places in the database (3531 of them under UNESCO); the app draws fewer than the raw count because an object with any in-region place draws only those. The Rock Art of the Mediterranean Basin contributes 734 of the 3463, the Frontiers of the Roman Empire 420 and Aalto Works 13. Panning at marker zoom holds a **59.9 FPS median** (p95 50 ms, worst frame 83 ms) with 1698 of them drawn.

**An object made of parts has no pin of its own** (#2122). Seville's World Heritage site is its three places — the cathedral, the Alcázar, the Archivo de Indias — and nothing is drawn for the site itself: not a pin at a coordinate of its own, not a pin standing in for its parts before the region's batch has loaded them, not a dot for it on selection. A place that is not made of parts keeps its own coordinate as the pin while the batch holds none of its pins (`standInMarkers`). The reads say which is which: a whole's row carries no coordinate, `latitude` and `longitude` null, and `focus` instead, the frame of its places the server measured (`docs/tech/experiences.md` § Where a reader is told an object is), and every surface asks `ownPoint()` (`utils/placePosition.ts`) rather than reading the two fields, so a whole falls through to its places or to its `focus` and never to a dot. A whole that shows no place has neither, and its card says *None of its places is on the map yet.* (`NoPlaceShownNote`).

**One place is one pin** (#2122, ADR-0232 decision 3). A place is one pin whatever number of points its sources gave it: the Monastery of Saint John of Rila, two points 131 m apart, is one. The batch lists a place's pin under every object that shows it: Seville Cathedral, a place of worship of its own, is also a part of Seville's site, so its pin arrives under both, keyed by the cathedral. `buildExperienceMarkers()` draws it once, opening the place itself — the row the batch sends with `own_pin`, where the other row lists the pin for a place below it (#2534): with Oshino Hakkai a whole inside Fujisan, a pin at Oshino Hakkai's own pin opens Oshino Hakkai, though both are made of parts, and a pond listed under both opens the row drawn first. `MarkerData.experienceIds` names every object the pin is a place of: a row's hover rings it (`updateHoverFromList`), selecting either row takes it off the marker source for the highlight. The world layer answers one row per place on the server (below).

**An area is its outline, a line is its line, from the zoom it is as long as its dot** ([ADR-0330](../decisions/0330-a-place-turns-into-its-outline-when-its-shape-is-as-long-as-its-dot.md), [ADR-0218](../decisions/0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md) decision 5, [ADR-0233](../decisions/0233-an-outline-from-the-layer-is-read-only-from-an-area-object.md), [ADR-0239](../decisions/0239-a-place-holding-an-outline-of-a-hectare-or-more-is-an-area.md), #2652). A place standing on its own outline or line (`extent` set, `docs/tech/experiences.md` § A record's shape and its ground) is a pin while it is smaller than the pin and itself from `shape_min_zoom`, the zoom at which its frame's longer side is 14 pixels long, or for an outline of several pieces the largest piece's: Naqsh-e Jahan Square, 560 m from end to end, is a pin at zoom 10.75 and its outline from zoom 11; the Øresund Bridge is its 8 km line from zoom 6.5; Siemensstadt in Berlin is its three blocks from zoom 10.25.

**The two change places at a quarter of a zoom, during the movement.** A place doubles in length within one zoom, and MapLibre reads a zoom in a filter at the tile's whole zoom, so a change at whole zooms left a quarter of Berlin a dot at 28 pixels. The map holds one number instead, the camera's zoom down to a quarter (`drawnZoom`, `@tyr/shared/drawnZoom`), as MapLibre's `global-state`: `useDrawnZoom` writes it on `zoom`, only when it changes, and again to a style read anew, and every filter that tells a pin from its ground compares with it (`UNTIL_ITS_GROUND` and the ground's layers, `groundLayers.ts`). So the two are never drawn together and never both missing, and a view is the same whichever way it was reached. The database holds the exact zoom; the server sends the first quarter from it (`drawnFrom`), which the map, the list (`isDrawnAsItself`) and the folds' counts compare with the view's. MapLibre lays out a whole source again when a `global-state` its filters read changes, so the pins that have a ground to turn into are a source of their own (`exp-turning`, `sceneTurningLayers`), whether or not the outline is in hand yet, and the thousands of other pins read no such number. The small pins of that source lie under every other pin and the full ones over (ADR-0353). The change is clean, with no fade: a dot at half strength reads as one of another kind, or as visited. The ground arrives in two halves ([ADR-0241](../decisions/0241-the-map-reads-a-regions-outlines-and-lines-for-its-view.md), #2786). The region's locations batch carries where it stands: its `shape`, `pin`, `extent` and `shape_min_zoom` (`groundsByExperience`, `groundsOf` in `controllers/experience/placeGrounds.ts`), which every pin, ring, hover and fly-to reads. The outline or line itself is read for the view: `useGroundsInView` asks `GET /api/experiences/by-region/:regionId/grounds` for the places the same batch answers for (`regionPlaces.ts`), drawn by the zoom asked and meeting its viewport, snapped outward by a quarter of its span (`groundsView.ts`, the world layer's `boxForViewport`), on `moveend` after 150 ms. The zoom asked is one to two zooms past the view, so that an outline is in hand when its dot gives way to it. The view a map opens on asks only for what is drawn in it, since the outlines two zooms into a continent are weight that a reader who only reads its list needs nothing of; the first zoom asks ahead as it starts (`zoomstart`, `askAhead`). Each is cut by half a pixel at the zoom asked as well as by the cut a card's is sent at (the outline or line without the vertices that move it by less than half a pixel at zoom 18, or of a 1,024-pixel frame where that is coarser, the cut doubled until it leaves 800 vertices at most, and with six decimals, #2762, ADR-0239: the Okavango Delta's outline says where the site is, and the basemap's water draws its channels). The snapped question is the cache key, under the batch's; a view the question held covers, the same whole zoom inside its box, asks nothing (`askForView`), so neither a pan nor a zoom-in within a zoom asks again, a write that refetches the batch refetches the grounds, and the previous answer stays drawn while the next is in flight. `withShapes()` (`api/experiences.ts`) joins the two halves; a place whose outline or line is not in hand yet is its pin at every zoom (no `untilZoom` on the pin or on its selection's dot), so the hand-off is never neither. A crowded-out place's ground, outline included, rides on its own locations read once its card is opened (`ground`, `drawnGroundsOf`, `useTailLocations`). `buildExperienceMarkers()` draws such a place as one pin at its `pin` — the point the database put on the outline's surface or on the line, never the coordinate it gave up — carrying `untilZoom`; the scene's pin layers keep a feature only below it (`UNTIL_ITS_GROUND`), and the ground's layers only from its `fromZoom`. Both compare with the map's one number, so both switch at the same step. `buildGroundedPlaces()` picks the grounds under the pins' kind rule, `buildGroundFeatures()` gives each its colour (below), and `groundLayers.ts` declares how they are drawn (§ How an outline and a line are drawn), with no name on either (#2776): the hover card names the place, and the open card a selected one. They are added before every pin, so the Shah Mosque on the square's southern edge keeps its pin over the outline. A whole made of parts that holds an outline of its own is drawn as its outline with its parts' pins over it. A serial object (shape `none`) holds no ground and is framed and marked by its parts, each of which stands on its own outline like any place ([ADR-0242](../decisions/0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md)): the batch keys a ground by the place its pin is, and `buildGroundedPlaces()` reads a part's ground from the object's locations, carrying the object (`experienceId`) and the part (`locationId`) on the feature keyed by the part (`placeId`); a place shown by its own row as well owns its ground there, whichever row comes first, and the object that lists it keeps it among its own (`alsoOf`), so selecting the Berlin estates still marks Britz's outline. An unnamed part's outline is named by its reference (`locationLabel`). A serial object's row is in view where one of its parts' outlines meets the view (`experienceIdsInView`), and its hover marks every part drawn as its own ground. A part row's hover rings the part at its own pin while that pin is drawn, and marks its outline from its zoom; a row still hovered when an outline arrives is drawn once more over it. A serial object's own read draws no extent (`useExtentLayer`), whatever outline another source left on it. The Berlin Modernism Housing Estates are seven estates, each its pin and then its own area, Britz's horseshoe included; the smaller outline is drawn above a larger one it lies in (`SMALLER_ABOVE`), so the Villa dei Misteri stays under the pointer inside Pompeii. The outline or line answers the pointer as the place's pin does, its hover and its click (§ An outline or a line answers the pointer). Selecting the place marks it at its pin while its pin is drawn, and on its own outline or line from its zoom (#2763): the selected place's ground features carry `selected` (`buildGroundFeatures`), which draws them as the open place, over its neighbours, and the highlight's dot at its pin carries the pin's `untilZoom` (`groundPinPlace`, `scene.ts`), so the highlight layers stop where the pin stops (`UNTIL_ITS_GROUND`) and no ring stands in the middle of Meidan Emam at zoom 16. The list's fly-to frames its `extent` through `smartFitBounds` with the pin as anchor, never a box re-derived from the geometry (§ Antimeridian Handling in `CLAUDE.md`). Every outline or line drawn carries its credit: `GroundCredit` asks the map what it draws each time it comes to rest and writes "Outline © OpenStreetMap contributors" (or "Line", "Outlines and line") as a control of the map's bottom-right corner, over the basemap's attribution so the two stack on a phone, while one is on screen, nothing otherwise, the rule `ExtentLine` follows on a card. The world layer reads `pin` for a place's own row, so the Øresund Bridge's pin stands on the bridge rather than at the coordinate a source gave; it draws no outline, since below a region it shows pins only.

**Every place is drawn alike, and green says the traveller has been there** ([ADR-0314](../decisions/0314-a-travellers-screen-is-the-map-and-one-still-panel-and-green-says-only-i-was-here.md)). A pin is ink (`PIN.place`) or green (`PIN.been`, `theme/tokens.ts`). An outline or a line is brown, ochre or green (`GROUND`, a set for each theme), since it has no white ring to stand on. The colour is asked of the place the mark stands for (`usePinVisits().isPinTicked`), carried on the feature, and given by `buildMarkerFeatures` and `buildGroundFeatures` on a region's map and by `worldPointsCollection` on the world map. A pin of a place they have been to lies over the others (`circle-sort-key`), so a crowded centre does not bury it. The open place alone is red (`OPEN_PLACE`), its dots, its ring and its ground. No mark says its kind: the list, the hover card and the open card do. A pin is drawn while one of its place's kinds is on show, the one the reader chose or any, and is not narrowed to what the place is not (`isPlaceShown`). It is small over a country and grows to its full size at a city's zoom (`sceneMarkerLayer`).

**The best known have the full dots, the rest small ones** (`leadingPins`, `experienceMarkers/leadingPins.ts`, [ADR-0353](../decisions/0353-the-map-shows-towns-from-afar-dots-in-a-town-and-photographs-by-the-streets.md)). Every pin has a zoom it is a full dot from (`leads` on its feature): at each whole zoom the pins take their room in the order the list has (`bestFirst`), 17 pixels from one full dot to the next, and one that has it keeps it closer by. So in Rome's centre the Pantheon is a full dot and its neighbours small ones, none is left out, and by the streets nearly all are full. In a region of more than a hundred pins (`isCrowd`) the full dots stand 28 pixels apart up to zoom 8, so Italy opens on places that stand apart and Sardinia still has its own. A small dot is grey over a country and ink from zoom 10, and one put only roughly (#1853) is a small ring. From afar, up to zoom 4 (`HEAT_STANDS_TO`), the heat stands for a crowd's small dots (§ Density instead of clusters): they have no size there, while a short list shows them. Where towns carry the places the heat ends at zoom 4, and the dots show from it. A place the traveller has been to is a full green dot, unless its town's circle stands for it, which fills with green as its places are visited. Whatever its size, a dot answers the pointer within 12 pixels of its middle (`sceneReachLayer`, which draws nothing), and of several the nearest answers (`nearestPin`), on the world's map too. The curator's queue map keeps larger pins, since a click there is read off the pin.

**Over a country the towns carry the places** (`experienceMarkers/townMarks.ts`, ADR-0353 decision 1). In a region of more than a hundred pins, at every whole zoom from 4 to 10, the places within 15 km of a town are its circle: at most 30 pixels on the screen, and never less than 16. A circle is 8, 11, 15 or 21 pixels wide, for 1, 6, 18 and 50 places, and bears its town's name. The towns with the most places are named first, each in the first free one of the places round its circle (`placesRound`), and no name lies over a circle. It stands on the town, not on the middle of its places, and one place alone gets none: Rome has some 140 and Assisi some 20, while a nuraghe far from every town stays a dot. Of towns side by side the one with the most places nearest to it has the circle, and rather the larger town, so it is Rome before Vatican City. Two circles never touch, and a place belongs to the nearest one. A town with no room for its own keeps its places from lesser ones close by: Potsdam's never go to Werder. As the map comes closer the towns part (Potsdam from Berlin) and places leave the circles one by one, until at zoom 11 each stands for itself. A pin in a circle is not drawn (`inside` on its feature, `STANDS_FOR_ITSELF`, a filter that changes at the same zoom the circle does), and takes from the full dots only the room it needs once it leaves the circle. The heat gives way to the circles at zoom 4, all at once (`heatBeforeTowns`), and not between 4.5 and 5 as it does to the pins of a region with no such town, so that Japan or Mexico opens on its towns. Between the circles the best known places are full dots and the others grey specks, from zoom 4 too (`heated`). Green fills a circle from its middle by the share of its places the traveller has been to. A pointer over one says how many places it holds, and a press flies to the town at zoom 12, where it fills the map (`TownCircles.tsx`). A circle answers before an outline under it, and the open place's dot before a circle (`townUnderPointer`). The code of all this is fetched with the first crowd seen from below zoom 11 (`useTownRule`), or, with a place open, once the map stands still there: that page passes the country on its way to the streets. Until it is here, every place is a dot. The towns come from the names' tiles (`useGreatTowns`), which hold every town from zoom 5 and those of some 30,000 people from zoom 4. The other names of towns leave out the ones a circle names, within a degree of their own circle, so that the Rome of Georgia keeps its name, and those whose ring lies under another's circle: beside Manila's, Quezon City read as a second name of it (`covers`, `circledTowns.ts`). Every circle has its room before any name is placed (`exp-towns-rooms`, the topmost layer), so no name lies on one. The name stands beside its circle, or at a corner, over or under it where that is the first free place (`placesRound`). A circle with no free place round it goes without its name.

**By the streets a place shows its photograph** (`experienceMarkers/PlacePhotos.tsx`, ADR-0353 decision 4). From zoom 16, once the map is still (`idle`), the places in view ask for room in the list's order (`placePhotos`, `photoRoom.ts`): over the dot, under it, right or left of it, 92 by 70 pixels and 4 more round it. A side is free where no name on the map, no other place's dot, line or outline and no photograph lies in it, and nothing of the page lies over it (`isBareMap`: the buttons, the credits, a phone's sheet). A corner of another place's ground wider than 170 pixels may be covered, since that hides nothing of it. A place whose own ground is that large has its photograph on it. A house drawn as itself has it beside its walls. A photograph keeps its side while that is free, and all of them go while the zoom changes.

A place has none where its picture is on the map already (the Hofburg and Heldenplatz share one), where its point is only rough, and where a part has only its whole site's picture. The open place has none either: its card shows it. The pointer or the keyboard on a photograph does what the pointer on the dot does (`PhotosOnMap`), with the hover card clear of the photograph too (`besideCard`), a press opens the place, and the map hears neither. The picture is an `<img>` in a `Marker`, not a picture of the map's own, because Wikimedia's redirect to a thumbnail lets no page read its pixels. Its credit is the © badge. The code is fetched when the map first stands still at zoom 16 or nearer (`usePhotos`, `laterCode.ts`).

**A pin the source placed only roughly is a ring** (#1912). `buildMarkerFeatures` carries `approximate` on a pin whose point the World Heritage list gave only to the whole minute or on a point several components share (`pointRoughSql`, read off the line's record, #1853, #2123), and the scene's pin layer (`sceneMarkerLayer`) draws it white with a thicker ring in its own colour rather than a disc: "about here", so a traveller does not navigate to the Longmen Grottoes' point, 10 km from the caves, as if it were exact. The world layer rings its pins too: its markers read carries `approximate` (#1912). The rows and cards say why (`ApproximateLocationNote`, `utils/approximateLocation.ts`): the point's own card and a place of one point in full, a row of a card listing many with the focusable word *approximate location* beside whatever the row says already (a claim, or where a place outside the region lies), its reason in the tooltip, unless a curator placed the point. A curator's placement clears the mark and the ring with it.

The world layer's markers read carries `kinds` — every kind of a place offered in more than one, null for the rest, so the column costs next to nothing (163 bytes gzipped over 5 580 points of Europe on 2026-10-05) — and `worldPointsCollection` turns them into the point's `kindIds` property, as text since `queryRenderedFeatures` hands properties back as scalars. The hover card names every kind of the place on both layers — "Art Museums · Archaeology" (`placeKindNames`, `utils/placeKinds.ts`; the world layer's hover reads the names of `kindIds` through `kindNameOf`) — whichever kind the map is showing.

A marker feature's handlers resolve the object through `properties.experienceId` and the pin through `properties.locationId`, the place it is the pin of; the features are built by `buildMarkerFeatures`. Its top-level `id` is the pin's key, `${experienceId}-${locationId}`, and nothing reads it back — MapLibre parses a string id to its leading integer, so for MapLibre every place of an object carries the object's id, and nothing reads feature-state on the marker source (`maplibre-patterns.md` § Where a feature's id comes from). The source promotes no id either: `properties.experienceId` is the experience, so promoting it would key every place of an object the same. The hover dedupe is keyed by place for the same reason: keyed by object, the ring and card stayed on the first part the pointer touched while it crossed the other thirty-nine. A row's hover rings **every** place of its object.

**Which places an object draws is one rule.** `representablePlaces()` in `buildMarkers.ts` answers it — the places in this region, or all of them when none is — and the builder, the highlight, the list-click fly-to and the list's view filter ask it rather than re-deriving the in-region preference.

A region's map uses these GeoJSON sources:

- `exp-extent`: the outline of one place — whichever is hovered, else whichever is selected — where the catalogue holds one, which today means an Archaeology site's excavation boundary as OpenStreetMap drew it (ADR-0059). Mounted **first**, so it lies under every marker and hides nothing the reader clicks. It is drawn as an open place's own outline is (`OPEN_TONE`, `OPEN_EDGE`, `OPEN_EDGE_CASING`, `groundLayers.ts`); it takes the open place's red or the hover ring's blue (`OPEN_PLACE`, `HOVERED_PLACE`), whichever it is drawn for, carried on the feature. Set on selection, and on a hover that has *rested* — 150 ms, and only for a place whose kind can have an outline at all (`hasExtent`), since the only way to find one is the single-experience read and that route sits under `publicReadLimiter`. Cleared when the pointer leaves and when the selection goes; a place with no boundary draws nothing. The card carries the same fact in words, with the credit ODbL asks for (`ExtentLine`)
- `exp-ground`: the outlines and lines of the places standing on their own, an object's or one of its places', drawn from their zoom (above), under every pin, keyed by the place (`promoteId`, `GROUND_PROMOTE_ID`, `placeId`) for the hover's feature state, the smaller outline over the larger (`fill-sort-key`, `line-sort-key`)
- `exp-markers`: the in-region places, unclustered — one marker each, one for a place two listed objects show, or one at a place's own coordinate while the batch holds none of its pins (never for an object made of parts). Drawn as individual markers from `HEATMAP_MAX_ZOOM` (5); below it the heat is drawn from a source of its own (`exp-heat`, § What the heat counts), and only below zoom 4 where towns carry the places (`heatBeforeTowns`)
- `exp-turning`: of those, the markers of places standing on an outline or a line, which leave as the ground is drawn (`sceneTurningLayers`, ADR-0330)
- `exp-highlight`: the places the selected experience *shows* — `shownPlacesFor()`: its in-region places or all of them when none is in region, matching the marker fallback below, so a hand-assigned experience does not vanish the moment it is selected — or the experience's own coordinate when no pins have loaded for it at all, which is common, since a region is fetched without its descendants; nothing for an object made of parts then. Selecting removes the marker from `exp-markers`, so without that last case the act of selecting made the experience disappear
- `exp-chosen`: the places of the person the map shows together, taken out of the two sources of pins; empty at other times (§ One person's places together)
- `exp-hover`: hover ring/glow

For an experience with no in-region place at all, every place it has is drawn instead. That state is what a curator's manual assignment produces: `assignExperienceToRegion` writes `experience_regions` alone, and the reason to assign by hand is that spatial containment missed the point. Skipping those left the row without a marker, so hovering it painted nothing and left the previously hovered row's ring standing in for it — `updateHoverFromList` now clears the ring when it finds no marker rather than returning bare. `representablePlaces()` is that rule, and every reader asks it through that one function rather than re-deriving it. Selected experience markers are removed from `exp-markers` and rendered via `exp-highlight` instead.

The map builds a marker for every place the reader asked to see (`useShownPlaces`), in `buildExperienceMarkers()` of `components/experienceMarkers/buildMarkers.ts`, a pure function of the places, their pins, the kind chosen and what each kind is narrowed to. The set has no cap: the list→map hover resolves a place through the marker set, so a place left out of it would answer no hover.

Europe has some ten thousand dots, so what they are built on keeps its identity until it changes (#3692): `getExperienceById` while the list holds the same places, `usePassesFilter` and `useShownPlaces` while the open place would be shown anyway, and the pins (`buildExperienceMarkers`) while a view only brings outlines, which `withOutlines` puts on them. A value made anew at each render among these works every dot out again at each press. The dots also follow the list: they are built on a deferred copy of what is shown, so a press on a tab or a kind is answered by the list first.

### How an outline and a line are drawn

They are drawn as an atlas draws them, in the colours of the ground under them (#3738, `groundLayers.ts`). A city is read street by street from zoom 14 (`NEAR`); what is said *from afar* holds below it.

| | A street | A square, a building, an excavation |
|---|---|---|
| From afar | a soft pale brown band, 4 px | a light brown tone inside a 1 px edge; while it is under 64 px long, a deeper tone and no edge |
| From close by | a quiet ochre band, 8 px at zoom 14, 10 at 15 and 12 from 16 | a light brown tone inside a 1 px edge |
| The traveller has been there | the band is green, with a green line along its middle from afar and along both its sides from close by, where the street's name lies in the middle | the tone and the edge are green, the edge 2 px at every zoom |
| The pointer is on it | the band is less see-through | the tone is deeper and the edge 1 px thicker |
| It is open | a red band between two pale lines, strong from afar and see-through from close by | a red tone and a 2 px red edge between two pale lines |

- **No state is told by its colour alone.** Brown and green are near in lightness, and red and green are one colour to many readers. So a visited place has a line of its own, and the open one two pale lines, as a pin has a white ring.
- **A small square is soft from afar, as a street is.** It is under about 60 px long for the two zooms after its first, where it is 14 px, and a fine edge round so few pixels reads as a scribble. A larger one, Schönbrunn's park or Pompeii, has its edge at every zoom.
- **An outline is sent without its teeth.** A surveyor traces every buttress and doorway, and a fine line round them looks ragged. The read that sends the outline (`withoutTeethSql`, `controllers/experience/placeGrounds.ts`) takes off a spur and fills a notch narrower than twice a step, the step a share of the piece's area over its perimeter and 12 m at most. Right angles stay: Schönbrunn is a palace and not a cloud. A piece that would split, or lose a courtyard or an arm, takes a smaller step or stays as it was read. It is done from about zoom 11 on, where half a pixel is less than the widest step: farther out no tooth shows, and the read answers sooner. The database keeps the outline whole, and so does everything that measures by it; the extent of a place drawn as a pin, and a curator's previews, show it whole. A line is sent as it is.
- **A street's pieces end square**, not round: round ends over one another are a dark blot where a street forks. Two carriageways drawn over each other from afar are a darker stripe, as wide as they are apart.
- **The names under them are read through them**: no tone at rest is over 28 % but a small square's from afar, 33 % of a shape too small to hold a name, and from close by, where streets are named, no band is over half.
- **A region's border is another thing**: a line in the map's ink with nothing inside.

### An outline or a line answers the pointer

From its zoom a place standing on its outline or line has no pin: the ground is the place (#2776). It answers the pointer the way the pin it replaces does, through one module (`groundPointer.ts`) and one component (`GroundChooser.tsx`). Where outlines overlap the design follows what mature map interfaces do: ArcGIS's popup over several features, QGIS's list of identified features, Google Maps' chooser between overlapping places. Every place under the pointer answers, and a click asks which.

| The pointer | What answers |
|---|---|
| over one ground | the pin's hover card (`HoverPreviewCard`: name, subtitle, kinds, picture and credit), which stands aside when the pointer goes under it |
| over two or more | one card: the smallest place's picture, then every place, smallest first, each with the colour it is drawn in, its name and its kinds, five at most and "and N more", then "Click to choose one" (`GroundPlacesList`) |
| click on one | selects the place, as its pin's click, and toggles it as the pin does |
| click on two or more | a menu at the pointer (`GroundChooser`, MUI `Menu`: `role="menu"`, labelled *Places here*, the keyboard on its first item, Escape or a click outside closes it and selects nothing), the same places as buttons; picking one selects it |
| over a pin or a dot drawn over a ground | the pin or the dot answers for itself |

**Which places are under the pointer** is `groundsUnderPointer()`: `queryRenderedFeatures` at the point over the fill and the line layers (`GROUND_LAYERS`), after asking whether a pin or a dot is there first (`pinOver`). A place is one feature in the ground source, but an outline cut by a tile edge, or a line drawn by its plain and its selected stroke, comes back more than once, so the answer is de-duplicated by the place's id. **A ground answers 5 pixels beyond its edge too** (`REACH`), asked only where no ground is right under the pointer: a place is drawn as its outline from 14 pixels on, and with that reach it is the target of 24 a dot is (ADR-0330). A pin, a town's circle and a ground the pointer is on all answer before it. It is ordered by the place's `size`, which `buildGroundFeatures` writes on each feature (`groundSize`: square degrees with the longitude scaled at the latitude, which ranks outlines that overlap; a line covers none). On the dev catalogue, Red Square (0.032 km²) is listed before the Kremlin and Red Square (0.398 km²) it lies in. The card is the first place's: its pin's card, the object's own or the pin of the one of its places the ground is, which names that place (`groundPreview`, ADR-0242): over the object's own outline the object's pin, never one of its places' pins or another object's sharing its point; the row's own card where no pin of it is at hand. A click on one of an object's places opens that place's card with its object's, as its pin's does (`openGround`).

**The hover is imperative**, as § What a hover is allowed to re-render requires. `wireGroundHover()` listens to the map's `mousemove` and `mouseout` and reports *over* (the places and the point) on every move and *off* once. `useMarkerInteractions` answers it in the key space the pins dedupe in: a ground's key is `ground:` and the places' ids (`groundHoverKey`), so moving between two places, or from one place onto an overlap, writes the card again, and moving within one writes nothing. Moving from a pin onto a ground and back hands the hover over within one move, as a pin and a dot do. The pins' leave asks the ground as well (`hoverKeyAt`). A ground hover writes no ring (`EMPTY_FC`). It marks the places on their ground through feature state (`markHoveredGround`: `hovered` on `exp-ground`, keyed by the place), which draws its tone and its edge or band stronger, and never as an open place is drawn (§ How an outline and a line are drawn). The hover writes flags and rebuilds no source. A flag written before the view's read brings the outline is kept for it.

**A row's hover marks the ground too** (#2772). Hovering a row of the list marks the place's outline or line the same way, from its zoom. The ring at its pin carries the pin's `untilZoom` (`RingPoint`, `buildPointsHoverData`), and the hover layers keep a feature only below it (`UNTIL_ITS_GROUND`, the pins' and the selection's filter), so the ring stands at the pin while the pin is drawn and never at the centre of the outline. The map marks a row's place only where it holds its outline (`groundsRef`); a part's row names a point and marks nothing.

### Density instead of clusters

Every map of the map screen, and the curator's queue map, shows a heatmap at overview zoom rather than clustered counts, and individual markers from `HEATMAP_MAX_ZOOM`; a region's shows its best known places over the heat already, and where towns carry its places the heat ends at zoom 4 (`heatBeforeTowns`) and the markers inside a circle wait for it to go. It replaces clustering rather than sitting beside it: a clustered source cannot drive a heatmap, because MapLibre substitutes aggregates for the points and the heat would be computed from cluster centroids. On a region's map the heat reads a source of its own (`SOURCE_HEAT`).

Three paint properties carry the design, and each is set against a specific failure:

- `heatmap-color` is **six steps with an edge between them** (`HEAT_STEPS`), as an atlas prints how many people live where, in madder, from sand to a deep red on the light ground and from a dim olive to amber on the dark one ([ADR-0333](../decisions/0333-the-heat-is-stepped-and-madder.md)). A step starts at 0.8, 2, 4, 8, 16 and 32 places standing on one spot, each about twice the one before, so a lone chapel, a town and Rome stand on different steps. `onGround(layer, mode)` in `layers.ts` gives a heat layer the steps of its theme and hands every other layer back as it is.
- `heatmap-intensity` makes a step mean what it says from zoom 3.6 on: at that value 32 places on one spot fill the last step. Farther out it is thinned by the ground a pixel holds, four times as much a level, or a whole continent stands on the last step. How far goes by how many places the heat holds (`placesInHeat`): up to 1,250 of them each counts in full at every zoom, or the world's art museums, a hundred of them, would leave an empty map.
- `heatmap-radius` grows with zoom, but slower than the ground does (10 px at zoom 1, 21 at 3.6, 33 at 5), so a spot still splits into what it is made of on the way in.

**What the heat counts** is a source of its own (`SOURCE_HEAT`, `heatFeatures`). Every place weighs one, and each of its pins its share: counted by its towers, the Roman frontier on the Rhine was the densest spot of Europe. A place of a region too large for one list has its points and no row (§ The region's list), and it counts too while the reader has narrowed nothing; once they have, nobody knows whether it passes, and only the places with a row are counted. A part of a listed site that is such a place past the cut counts as itself and not in the site's share, as it does once its row is here. In a region whose list is whole, a place without a row is one the list leaves out on purpose, and it does not count.

The handover is a cross-fade, not a threshold. `minzoom` cannot express one — MapLibre applies no fade to circle or symbol layers at a zoom bound, so markers bound to `HEATMAP_MAX_ZOOM` appeared at exactly z5 while the heat had already ramped to nothing just below it, leaving a band around z4.9 with faint heat and no markers. Both now span `MARKER_FADE_START` → `HEATMAP_MAX_ZOOM` and ramp opacity across it in opposite directions.

Removing clustering removed the only asynchronous path in the hover: `getClusterLeaves` was what made an answer arrive after the pointer had moved on, and the ownership-token machinery existed solely to discard those stale answers. A list hover now paints the ring on the marker's own point directly — `updateHoverFromList` takes no map handle at all, which also removed a guard that had started skipping the "clear the ring" branch whenever the map was not ready yet.

### The scene

What a region's map draws over its regions is one declaration (#1132): `components/experienceMarkers/scene.ts`. It holds the source ids (`SCENE_SOURCES`: `exp-markers`, `exp-turning`, `exp-chosen`, `exp-highlight`, `exp-hover`), the layer ids (`LAYER_MARKERS`, `MARKER_LAYERS`, `LAYER_HIGHLIGHT_POINT` and the rest) and the layers with their paint: the pin, the highlight's red ring and dot, the hover's blue glow and ring. It also holds the builders of what those sources carry: `buildMarkerFeatures` for the markers, `buildHighlightData` for the selection (a dot that names no one place carries a null `locationId`), `buildPointHoverData` / `buildPointsHoverData` for the rings, and `EMPTY_FC` to clear.

A region's map draws the scene's pin layer as it stands, whose small dots have no size up to zoom 4 in a crowd (`HEAT_STANDS_TO`), or below it where towns carry the places (`heated`). For the world map `layers.ts` spreads that layer and adds its cross-fade with the heatmap: a `minzoom` at `MARKER_FADE_START` and the opacity ramp across the band (§ Density instead of clusters). The selection and hover layers it takes as they stand, and `worldPointLayers.ts` spreads `layers.ts` in turn.

The grounds are a declaration of their own beside the scene (`groundLayers.ts`: `SOURCE_GROUND`, `GROUND_ORDER`, `buildGroundFeatures`), mounted second, after the hovered extent and under every pin.

The listeners name layers and sources by these constants rather than by string literals. `scene.test.ts` holds the world map's layers to the scene with only the cross-fade added, and `ExperienceMarkers.order.test.tsx` holds the order a region's map mounts them in: the pins, then the selection, then the hover. A change to the ring's size or the highlight's red is therefore made once, in `scene.ts`.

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
and in the overview it is one place in its cell's weight. A site seen by its places counts once too:
its own pin, where it has one, and each place that is none of a kind of its own weigh a share, as on a region's map (§ What the heat counts), so a Roman
frontier of hundreds of towers is no hotspot. A pin of the marker tier weighs one, since the heat fades out there. A place holding two points is one pin too, the Monastery of Saint
John of Rila among them, since a place holds one pin whatever number of points its sources gave. `worldPointsView.ts` decides which tier and how much world: the
overview is always the whole world, so panning there is one cache entry and no request, while
the marker tier is boxed to the viewport snapped outward to a quarter of its span, which is
both the cache key and the margin. The body is columnar, one array per field — 125 kB against
267 kB as GeoJSON over the whole catalogue — and `worldPointsCollection` is the one place it
becomes the `FeatureCollection` MapLibre is handed.

| | a region's markers | the world layer |
|---|---|---|
| where the features come from | `useRegionLocations`, one batch per region | `GET /api/experiences/points`, one read per kind, tier and box |
| what gives a pin its colour | `buildMarkerFeatures`, by the visit on its place | `worldPointsCollection`, by the same visit |
| the hover card | name, its subtitle (`PlaceSubtitle`, #1795), place, every kind, picture and credit — a part's own picture where it has one, else its site's, said beside the credit (`pointPicture`, #1270); the marks of its list row, "Closed until 2027", "In ruins since 1943", "Not in worship since 1958" (`HoverMarks`, #3309) | name, place, every kind; the picture and its credit once the pointer rests on the pin (`PICTURE_REST_MS`), from `GET /api/experiences/:id/picture?placeId=` — the same choice as a region's card, a part's own picture where it has one, else its site's, said beside the credit (`pointPicture`), cached per place; no subtitle and no marks, which the world points read does not carry |
| a click | selects the object in the list | opens it where this world view holds it (ADR-0042) |

**What is shared is the paint**, spread from `layers.ts` rather than restated
(`worldPointLayers.ts`), whose pins are themselves the scene's (§ The scene): the
heatmap's radius and palette, the marker's size, and the
cross-fade between them at `MARKER_FADE_START` → `HEATMAP_MAX_ZOOM`. Two point layers on one
map that disagreed about any of those would read as two different things being shown.

The heat's intensity is shared with the rest. It is thinned with the zoom, and the farther
out the more by how many places the heat holds, so a whole catalogue at zoom 2 and a region
at zoom 4 stand on the same steps, and a kind of a hundred places is still seen.

**The heat lies on the relief, under the regions** (`HEAT_SLOT`, `constants/atlasStyle.ts`), a layer
that draws nothing and holds the place in the order. The regions a traveller has been to are drawn
over it, so the first thing the world map says is where they have been, and the steps beside the green
say where there is much more to see. Over the regions (`PLACES_SLOT`) go the names of seas, streets
and towns (`NAMES_SLOT`), and over those the world's points (`PINS_SLOT`), since a pin is pressed and
a name under it is read beside it. Last come the names of the regions (`REGION_NAMES_SLOT`), with the towns under them, or, with a region's places
open, its pins: the two are never on the map together (`RegionMapVT`).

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
heat's kernel of some 28 px, and a place alone in its cell keeps its own coordinate. Its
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
`WorldLayerControls`, one menu at the top left (`ChoiceMenu`): *All kinds of places*, then each kind with how
many places the catalogue holds of it, and *No places* under them.

**No places leaves the regions alone on the map** (#3101), so the visited ones read without the heat
over them, and the points are not read at all. The choice is kept in this browser (`tyr.worldPlaces`)
and not in the address, since it says how one traveller reads their own map; an address that names a
kind shows that kind whatever is kept. Inside a region the panel's tab is the same choice: *Regions*
draws the regions, *Places* the places. A region that holds no regions, Vienna, has no *Regions* tab
and opens on its places (`hasRegions`, `panelTabs.ts`); the reader's own tab is kept, so a step up to
Austria lists the regions again.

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

- Hover map marker -> card + hover ring + list highlight
- Hover an outline or a line, from its zoom -> the pin's hover card and list highlight, the ground drawn stronger in place of the ring; every place listed where outlines overlap (§ An outline or a line answers the pointer)
- Click an outline or a line -> selects the place, or asks which where outlines overlap
- **Hover and click answer the same feature** (#1916): both read `markerUnderPointer()` (`experienceMarkers/markerUnderPointer.ts`), the highlight dot under the pointer, else the nearest pin that answers there, among the layers the style holds, and `hoverKeyOf()` is the one key space the hover dedupes in. The selected object's dots are drawn over the other objects' pins, so where the two overlap — the Serapeum of Alexandria's dot over Pompey's Pillar's pin at city zoom — the hover card names the dot's place and a click opens it, rather than the click asking the pins first and opening the place the card did not name. One `mousemove` handler serves the pin layers and the dot layer alike, so the order the layers' handlers were registered in no longer decides what the card says
- Hover list card -> hover ring on the marker's own point, whether or not it is currently drawn. In the list the hover renders nothing (§ What a hover is allowed to re-render)
- Click a **part's** pin, or a dot of the open object's places -> that part's own card (#1271), opened with its object's card in one write (`openPart` in `ExperienceMarkers`). A part is one of several places of its object; the one pin of a museum is the museum and keeps the rule below
- Click marker -> toggle the selected experience, which opens it over the region (§ The screen's frame), and **keep the view**: the pin is one named place, so framing all of the object's places would take the one the reader clicked off the screen
- Multi-location selected **from the list** -> fit bounds to all its shown points, or to all of them when none is in region — the same qualifier the marker and highlight rules carry. A list click means "take me to it" and a map click means "this one, here", which is why only one of them re-frames
- A **part** opened from the list under its whole, or by a link that names it -> gone to by itself, as near as it takes to tell it from its neighbours, the whole's other places among them (`flyToPointId`).
- A **whole** selected from the list while the batch holds none of its places -> framed by its row's `focus` (`frameFocus`, `mapUtils.ts`), through its anchor where its places lie either side of the antimeridian: the Struve Geodetic Arc from Hammerfest to the Danube, the works of Le Corbusier from La Plata to Tokyo in one view. Never a fly-to a coordinate, which a whole has none of (#2122); a whole that shows no place moves no camera. A place of its own whose dot is in view and that far from the rest already moves no camera (`canBeTold`); any other flies to its point, close enough to stand 40 px clear of the nearest other pin and no closer than zoom 15 (`zoomToTellApart`, `experienceMarkers/useTakeToPlace.ts`), so the Kunsthistorisches Museum is not one of thirty dots on central Vienna
- A page opened on a place (a link somebody sent) -> the map is built on it and draws nothing of its region first (`useMapStart`, `regionMap/openingPlace.ts`): where the place stands is a read of its own, a few hundred bytes for one of one point, back long before the region's list. A place of one point opens at zoom 14, since its neighbours are not read yet; an area, a line or a site of several is framed whole. Closing it goes to the region's frame. A link to one part of a site frames that part, by its outline where it has one. Closing a part, however it was opened, returns the map to the view it was opened from, and closing its site then to the one before (`useWayBack`). Where that read fails or is later than the map's start, the map opens on the region and flies as below
- A place the address names on a map already up (a search, Back) -> the map goes to it as it does from the list, once the region is framed and the region's points are read (`ExperienceProvider` asks for it: the open card is one neither the list nor the map opened)
- Press the map button on a person's head -> fly once to all of their places, theirs larger and the rest paler (§ One person's places together)
- Closing a place the map went to -> the map goes back to the view it left (`useWayBack`), from place to place the first one, even where it was still on its way. A map moved by hand since stays where it is, and so does one on its way to another region
- Curator on a place's row (`LocationRow`) -> a button named for the place, shown only for the row under the pointer, the one holding keyboard focus or the one lit from the map — and on every row of a device that cannot hover (`@media (hover: none)`), where the row's actions, the copy and maps controls with it, stay shown (opacity, not display, so it stays in the tab order — thirty rows do not carry thirty pencils), opens `PointPreviewDialog` on `PointCorrection` — the same dialog the review page and the object screen open, because a place is corrected wherever a curator whose scope reaches it is looking at one (#583, #613). The way in is one function per object, bound in `OpenPlace` (`place/OpenPlace.tsx`) and handed down unchanged, since the row is memoised (§ What a hover is allowed to re-render); the closure over the row is made inside the row, where it costs that row's render alone. A save invalidates the region batch, so the marker moves. A place outside the region gets the button too. The single place has no row on a card and is reached through the object screen (`CurationPlaces`)
- A card's pages are words on a line of their own under the description — "Wikipedia", "Official website", "UNESCO page" (`PlaceLinks`). Its actions stand under its name, *Share* beside *I was here* (`PlaceActions`; `ShareButton`, #1192): the card's own address, from `cardUrl`, to the system share sheet or the clipboard. *Open in* offers a point to the visitor's maps apps — the device's own first, then OpenStreetMap and Google Maps (`OpenInMapsLink`, `mapsTargets`, ADR-0115, #1194), or, once the visitor has chosen one on the Account page, that one alone with the others behind an *Other maps* menu (`useMapsApp`, #1604: a signed-in choice is `users.maps_app`, read and saved through `/api/users/me/preferences`; a signed-out one is this browser's `tyr.mapsApp`; a choice of the device's own app on a device with none shows them all; the line and every maps menu end with *Choose a maps app for every place*, a link to the Account page, which is how a signed-out visitor, whose menu holds only *Sign In*, reaches the setting): side by side on the line of links for a place of one point, as one map icon with a menu of them on each place's row for a place of several, so a site's row sends that place rather than one point standing for all of them, and on a part's own card (`PointCard`) for that part.

## One person's places together

In the list of *Famous people's places* the head of a person with several places in the region has a map button beside the fold (`PersonHeader`, #3462): *Show Mary, Queen of Scots's places on the map*. The map flies once to all seven of hers in Scotland, draws their pins larger and everything else paler.

**Which places they are** is one pure answer, `peopleOfSeveralPlaces()` (`utils/personRows.ts`): each person's places in the region's whole list, as the reader narrowed it, wherever the map stands. So a head that lists one place in view has the button too where the region holds others. A person with one place has none, since their row takes the map there. Where the region's list is cut, the kind's own rows are read beside it (`useRegionList`); the flight waits for them, and a press asks again for rows that did not load.

**What is held is the press** (`useShownPerson`). It ends with a second press, with Escape, as the person is folded, as a place that is not theirs is opened, and as the region, the year, the kind or a filter leaves them fewer than two places. Another person's button passes it on, and a place of theirs may be opened under it. An ending is taken during the render that finds it, and a person who comes back to the list comes back unpressed. The press is no part of the address, as a fold is not.

**There is always a way back on screen.** The line over the list says *Showing the 7 places of Mary, Queen of Scots* with *Show all places* (`ListScope`), in place of *The map has moved*. Where the list is out of sight, behind an open place or under a phone's lowered sheet, the same stands on the map (`ShownPersonNote`).

**Their pins are a source of their own** (`exp-chosen`, `sceneChosenLayers`), full dots at every zoom, so they stand over the heat from afar and over the towns' circles, whose layers are added under them by name whenever their code comes. A pin keeps its colour: a visited one is green. One that has a ground to turn into still turns into it.

**The rest is paler and never hidden** (`onePerson.ts`): the heat, the circles, the other pins and the photographs at `PALE` of their opacity, and each outline or line that is not theirs and not under the pointer, which `buildGroundFeatures` says of each (`chosen`). MapLibre finds what is under the pointer by its shape and not by its opacity, so a pale pin answers a hover and a click as before.

**The flight** (`ExperienceMarkers`) goes once for each press, through `frameGeoJson`, so places either side of the antimeridian are one window, and none is left out as too far off. It comes no closer than zoom 15. An ending moves no camera. On a phone the press lowers the sheet in the same render (`MapFrame`), so the flight finds the map already moving and waits for it (`afterTheFrame`).

**The list holds still meanwhile**, as it does for a reader at a place, and keeps their places wherever the map goes (`keptIds`, `useInViewFilter`).

## The screen's frame

The page is one panel and the map in all the height of the window ([ADR-0314](../decisions/0314-a-travellers-screen-is-the-map-and-one-still-panel-and-green-says-only-i-was-here.md)). `MainDisplay` places the two, and `MapPanel` is the panel: its bar, the way up (`BreadcrumbNavigation`), the region's name with the traveller's own tick on it (`RegionVisitButton`: *I was here*, *Been here* once given), the date that tick asks for (`LazyVisitDateLine`) and how much of it they saw ("You saw 3 of 130 places", 
said only where the list holds the whole region and once their visits are read), 
its two tabs, the list, and a foot with the site's own pages. At the top of the world the foot holds the *World View* select too (`HierarchySwitcher`); a region's way up leads there.

**A region is ticked by the ring its places are ticked by** (`TickButton`, `ExperienceList/PlaceTick.tsx`), 44 px to press and named for the region, "I was here: Lazio". The row of `RegionList` opens the region, and the tick and the trips stand beside that button rather than in it, since a screen reader cannot tell a control inside another from it.

**A map that could not be read says so.** Where the world views do not arrive, `MainDisplay` draws `RegionsFailedNote` under the header; the setup steps are for a server that answered with none.

**The site's bar is the panel's** (`PanelBar`): the search, the theme and the traveller's account. A curator has a menu before the search instead of the theme's button, with the review page and the theme in it. The bar stays over an open place. The other pages, and the map screen of a catalogue with no world view (`SetupInstructions`), have `Header` across the window.

**The two tabs are the region's two lists**, *Regions* (`RegionList`) and *Places* (`PlacesTab`), in one place. A card in the address opens on *Places*, and so does a link that names a kind. With one kind chosen, each row of *Regions* says how many places of it the region holds (`useKindCounts`); with every kind there is no number, since a place of two kinds is counted in each. The tab is the reader's: it stays as they go from Italy to Toscana, and the whole world lists its regions only. The map draws the regions under *Regions* and the places under *Places* (`isExploring`).

**The third tab is the region's works** (`WorksTab`, `components/works/`): every work a place of the region shows, each once, by the same pictures as a museum's own page. The tab says how many there are before it is opened, from the region's list (`worksTotal`). The famous works (`is_iconic`) stand first under "Famous works (40)", the rest under "More works (66)", the best known of each first; where all are of one sort there is no heading. Under each stands the place that shows it, as the way there; a work several places show says "In 4 places here" and names them once opened. A search reads the titles and the makers, and a menu narrows the wall to one place. The works follow the map as the places do, with the same line and buttons (`ListScope`), and wait for their reader the same way (`useWorksInView`): a work is listed while one place that shows it is in view, and the server answers that, since a page holds 60 works. The places are asked for by where they stand, not by the dots drawn. A tick at a work several places show asks where it was seen, since seeing a work writes a visit to its place. A work pointed at, by the pointer or the keyboard, marks its place on the map as that place's row would; where several places show it each is ringed and no card opens, since no one of them is meant (`setHoveredTogether`). While the tab is open the map draws the places that show a work and no others (`useWorkVenueIds`, read by `usePassesFilter`), and what was chosen among the places, the kind in the address included, says nothing of the works. The map draws from the region's list, which is cut where the region is as large as Europe and leaves out what a crowded city crowds out, so the tab says how many of the places are not drawn. A place opened from the works goes back to them.

**The list is the one thing in the panel that scrolls**, so nothing in the panel moves when the map does, and the page itself never scrolls.

**An open place takes the panel under its bar** (`PlaceView`, `components/place/`). What it shows (`OpenPlace`) is code of its own, which the map of the world does not load; it is fetched ahead once a region is open (`usePlacePageAhead`), so a press on a place does not wait for it. It lies over the region, which stays mounted under it with its scroll, hidden and `inert`, so neither the pointer nor the keyboard reaches it. A list nobody has looked at yet, as under a place opened by a link, works out and draws no rows, so nothing is ordered behind the place and none of the photographs load (`useHasBeenSeen` in `ExperienceList`). The bar's first button names the region and closes the place: the list is where it was left, and the keyboard is back on the place's own tile where that is mounted, or on the list itself where it is not (`useFocusBack` in `ExperienceList`). The *Undo* of an untick that took trips with it stands under that button too, since the list's own is hidden. Opening another place, or a part of this one, starts at the top. A place opens the same way from the list, its pin or its address, and the focus lands on its name, so a reader who followed a link with a keyboard or a screen reader is put in what the link named. The list does not move to a place opened from the map.

**While the addressed region loads**, the panel holds the height of its way up, name and tabs (`RegionOnItsWay`) and shows no list of the whole world, so the region's arrival moves nothing (#1639).

**From the phone breakpoint up** (MUI's `sm`, 600 px) the panel stands beside the map: 320 px, and from `md` 42% of the window between 400 and 640 px. The panel is first in the document at every width, so the keyboard meets the list before the map.

**Below it the map has the whole screen and the panel is a sheet over it** (`PanelSheet`), at one of three heights (`sheetStops.ts`): low, where the search, the region's name and its tick stand under the map; half, where a visit opens; and full. The sheet is dragged by its grip or by the bar with the search, and settles on the nearest height, a flick carrying it on. The grip is a button as well, and the arrow keys move it, so dragging is never the only way (WCAG 2.5.7). A place chosen on the map raises a low sheet to half, typing takes the full height, and a region chosen lowers a full sheet to half.

A region is framed by its main land where far islands would push the map away (`landBbox`, through `openingBox` in `mapUtils.ts`; [geometry-columns.md](geometry-columns.md) has the rule), and by its whole box otherwise. The editors frame the whole.

A continent is framed as a globe shows it (`onAGlobe`, `mapUtils.ts`), on the traveller's map only: its page and its row in the list, never an editor. Its Arctic islands are left above the frame: a box more than 40 degrees tall that passes the 72nd parallel is framed up to it, since the projection stretches what lies beyond past the size of the rest. And its empty corners are left out: MapLibre fits a box by its corners, and on a globe the southern corners of Europe's stand far out at sea, which left Europe half the map. A box over 30 degrees wide is narrowed until its corner stands where the land may still reach. A land of the north alone, Greenland, keeps its height, and Africa, widest at the equator, keeps its box.

The map is told how much of its foot the sheet covers (`RegionMapVT`'s `covered`) and holds it as MapLibre's camera padding, so a region is framed in the part left in view, and stands there again when the sheet moves. A full sheet keeps the padding of half. The attribution corner stands above the sheet (`--map-covered`), since OpenStreetMap's credit has to be in view wherever the map is. `MainDisplay.phone.test.tsx` holds the frame to the breakpoint, `PanelSheet.test.tsx` the heights, and `map-mode-phone.smoke.spec.ts` holds a 390 px and a 360 px page to no sideways scroll.

**A map that did not load says so** (#3697). The borders, the relief, the names and the streets come in pieces from more than one server, and a piece that failed leaves a gap that reads as an empty map. `MapFailure` hears each failure and says *Part of the map did not load*, with *Try again*, which asks for the failed pieces alone. It asks by itself once the device is back on the network. A piece the traveller moved away from is missed no longer. A piece a server holds nothing for is no failure. Where nothing has failed and the borders are only slow, the line about areas still loading stands as before; where the browser cannot draw a map at all, `MapUnavailable` says so.

**A map turned or tilted has a way back** (#3701). A drag with the right button, two fingers or Shift with the arrow keys turn and tilt the map, and stay on: a tilted relief is worth seeing. While it is not straight, `NorthUpButton` stands under the button that goes one region up, a needle with an N that shows where north is, and a press puts north up and lays the map flat over the same middle. Every flight to a region or a place ends straight (`NORTH_UP`, `utils/mapUtils.ts`), since the frame it goes to is worked out for a straight map.

**In the dark theme** (#2774) the panel and the boxes over the map read the theme's surface and text tokens. The bands a step off the paper — the strip under the list, the bands of a card's places — are `background.shade50` / `shade100` / `shade200`, the theme's `wash` and `washStrong` tokens (`theme/tokens.ts`), steps off the paper in both themes; `grey.*` itself is the same light grey in both modes and put the dark theme's light text on it. The boxes over the map (the go-to-parent button, the loading notes, the world layer's kind menu, and the outline's credit, `GroundCredit`) are `mapOverlaySurface()`, the theme's paper a little see-through. MapLibre's attribution corner, which its own stylesheet draws half-white with the page's text colour inside, takes the theme's paper and text from the theme's `MuiCssBaseline` override, on every map. The map's ground is drawn for each theme (`ATLAS_MAP_STYLES`). `darkSurfaces.test.tsx` renders a folded row of the list, the outline's credit and the attribution in both themes, with MapLibre's stylesheet loaded, and holds their words to 4.5:1 against the ground computed under them.

## A part's own card

A serial object's part has a card of its own (#1271, the product decision on that issue): `PointCard` (`components/shared/`) takes the object's card's place in the same panel, over the region (`OpenPlace` in `place/OpenPlace.tsx`, in place of `PlacePage`), and the address names it (`…/e/<object>/p/<part>`, `docs/tech/addresses.md`). It is opened from the part's row (`LocationRow`: a click anywhere on the row but on its copy, correction or visited controls, and from the keyboard Enter or Space on the place's name, which is the button) and from the part's pin or dot (§ Interaction behavior). It shows the part's picture with its credit, or the object's, said to be the whole site's (`pointPicture`); its name and component reference with the full name to copy; its Wikidata description as it is; when it joined the World Heritage List, off the same read as its pin (`InscribedLine`, #3560); its dates, off that read too (`DatesLine`, "Built in 1954."); links to its Wikidata item and article and to the object's own page; and whether the visitor has been there, recorded on the place. Back goes to the object's card, and the steps go through the parts a visitor sees in the source's order, those of the part's own group: the region on screen for a part in it (`usePartsOf`, `place/usePartsOf.ts`: "‹ 1 of 2 in Aargau ›"), so a step does not take the card to Lake Geneva while the map stays on Aargau, and the part's group for one outside it where the list draws groups (below). A part only a curator is served (unread under a gated source) opens for them, marked as not published, with no step from it and no visit to record. On a cast of a work cast more than once the card says "One of 5 casts of The Burghers of Calais" in place of *Part of*, counting the museums that hold one (ADR-0355), and that the photograph is of the work (`castOfWords`, `pictureOfObjectWords`).

**A long list of parts is browsed in groups** (#1271, the product decision on that issue). Above ten places the card (`CardLocationList`) offers a search by name or reference, a "With a photo · N" filter (the parts with a picture of their own), and groups: the parts in the region come first and open — what the map is showing — and the rest fold by the first level of their region path at which they part ways (`groupParts`, `utils/partGroups.ts`): the countries of Prehistoric Pile Dwellings around the Alps, the autonomous communities of Rock Art of the Mediterranean Basin on the Iberian Peninsula, whatever the world view names its levels, with the unplaced last. Each group says how many parts it holds and how many have a photo. A search or the filter opens every group. The card reads the region path off the object's own read of its places, asked about the region on screen (`cardPlacesQuery`, #657) and joins it to the batch's pins by id, and a part's card steps by it (`pointSteps`). A part's card steps within its group: in the region, or "in Italy" for one opened from the Italian group — the group of every part, not of what a search left, and only where the list draws groups; a shorter list's part outside the region steps through every part. The part is read from the object's own points (`fetchExperienceLocations`, the read `CurationPlaces` caches), which carry the description and the Wikidata item the region feed leaves out.

## What a place stands in, on its card

Under the dates line the page says what stands where the place stood, and what stood where it stands (`ReplacementLines`, `components/shared/`, from the detail read's `replaced_by` and `replaces`, `docs/tech/experiences.md` § What replaced a place): "Replaced by Spire of Dublin (2003)", "Stands where Nelson's Pillar stood (1809–1966)", "Stood where …" on a place gone in its turn, each a `PlaceLink`. The brackets hold years alone, as precisely as they are known (`stoodYears`, `sinceYear`, `noLongerWords.ts`), and nothing where none is.

The place's page (`PlacePage`) draws what lies within what under the place's *Part of* line (`LiesWithinLines`, `components/shared/`, from the detail read's `lies_within`, `holds_within` and `square`, `docs/tech/experiences.md` § What lies within what): the smallest place the place lies within, "Stands on Palace Square" for a square and "Within …" for anything else, and the places within it, "On the square: …" or "Within it: …", each a `PlaceLink`. The *Part of* line counts a whole's places only where its list names them in full (`part_of.listed`): "Part of Town Hall and Roland on the Marketplace of Bremen" carries no "· 1 place". For a curator whose scope reaches both places (the entry's `may_refuse`, the endpoint's own rule, #2842), a caption under the line says how the place lies in the other ("Its point is inside the outline of Palace Square.") beside *Not on it* or *Not within it* (`NotWithinButton`, `components/shared/`, loaded lazily so a visitor's card, and a curator's outside that scope, carries none of it), which records the no and refreshes the card and the history. A place visited only through a place within it carries "Counted from your visit to …" under its own tick (`CountedFromCaption`, from `useVisitedExperiences().countedFromOf`), and that tick reads as not yet given: the place is visited on the map and in every list, and a click gives it its own tick rather than an untick that would take nothing back.

## The other regions a place lies in

The open place names the other regions it lies in under its address (`OtherRegionsLine`, `components/shared/`, #3691): the smallest ones of the open world view, from `regions[]` of the detail read, each with the region above it where the reader is not in that one already, and never one a curator rejected the place from. *Also in* where the open region is one of them, *Lies in* from a region above them all. A press opens the place in that region. A whole has no such line, since its list of places says each one's region.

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
label, keeps its legend. The basemap is the pale one every curator's map lies on
(`BASEMAP_STYLE`, ADR-0343): its streets and squares stay readable, and it draws no crosses and
no café icons to compete with the pins.

**The ground can be seen from above** (#2204, ADR-0186). A *Map / Satellite* switch over the map
(top left, shown as soon as the map exists, without waiting for its tiles) swaps the map's style for `SATELLITE_MAP_STYLE`
(`constants/mapStyles.ts`): EOX's cloudless Sentinel-2 mosaic of 2025, about 10 m a pixel, tiles
to zoom 14 and drawn larger beyond it. It is a style swap on the one map, not a second map: the
dialog still holds one WebGL context, the camera stays where the curator left it, and react-map-gl
draws the outlines, the arrow and the pins again on top once the new style has loaded. The dialog
opens on the streets every time, so no imagery tile is asked for until the switch is pressed. The
imagery's credit (`EOX_ATTRIBUTION`: EOX, the Copernicus Sentinel data, CC BY-NC-SA 4.0) is on its
source, so MapLibre's control shows it while the imagery is drawn; the control is built once with
the map, so the basemap's credit stays in the corner beside it; that line runs the map's whole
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
(`extentFillLayer`, `extentCasingLayer`, `extentLineLayer`), so a curator judging whether a point is inside a site sees
the site: Bisotun's outline beside its caravanserai's pin. The card names the places
(`placesOf`): the near-places pair names both, the sources card and the object's own map name the
place, and a move's row names the place that moves. Each is read the way the place's card reads it
(`experienceDetailsQuery`, the same cache entry), once the dialog opens, never on hover
(`PointPreviewOutlines.tsx`). Under the map each drawn outline gets its extent and
"© OpenStreetMap contributors", or the credit of the Commons file a curator took it from (ADR-0354), through `ExtentLine`, named by place where there are several, visible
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
- **What it draws** (`queueMapLayers.ts`). The world map's layers over two sources of its own:
  `heatmapLayer` below `HEATMAP_MAX_ZOOM` and `markerLayer` fading in across the same band,
  each spread with only its id and its source changed (§ Density instead of clusters,
  § The scene), and a badge of its own counting a place's questions where it has several,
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
while the map is shown) and keeps the open question's point across the refresh that takes its place off the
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

## The region's list

The panel lists a region's places as one list, the best known first, and draws it by its photographs ([ADR-0314](../decisions/0314-a-travellers-screen-is-the-map-and-one-still-panel-and-green-says-only-i-was-here.md) decisions 1 and 3). `ExperienceList` puts it together, and `listRows()` (`ExperienceList/wallRows.ts`), a pure function, says which rows it has. The list holds what the map shows (§ The list holds what is on the map).

- **The wall.** Places with a photograph the product may draw stand as tiles (`PlaceTile`) in rows that fill the width, the photographs of a row one height and each as wide as its own shape asks (#3700), so a tower and a panorama are both seen whole. `photoRows()` (`components/shared/photoRows.ts`), which a museum's works use too, puts as many in a row as bring its height nearest the one asked for, `ROW_HEIGHT` here, and a list of `WIDE_LIST` pixels or more opens on a higher row. A shape is held between `TALLEST` and `LONGEST`, past which a photograph is trimmed, its upper part kept. The shape comes with the list (`image_shape`), so nothing moves when a photograph loads, and one nobody has read is drawn four wide by three high. The places without one follow as rows (`PlaceRow`), under the heading *Without a photo* where there are photographs above.
- **The order** is `bestFirst()`. The best known come first, whatever their kind, by one number for all of them: a place's readers a year, the Wikivoyage editions that use it and its Wikipedia editions, multiplied (`listFameSql`). A whole is as well known as the best known of its parts in the region, which the list folds under it, and a World Heritage Site stands above what few people know. By whose readers such a site is counted is [experiences.md § What a crowded city shows](experiences.md#what-a-crowded-city-shows-adr-0172-2201). Vienna opens on Schönbrunn, St. Stephen's Cathedral and the Hofburg. A place in several kinds stands once, by the kind it is best known in, under its own name; with one kind chosen it stands by that one. A place nobody has measured follows the others, by name.
- **What a place says.** Its name, one line under it (`subtitleOf`), and its marks (`PlaceMarks`): new, closed or in ruins, no longer there, in danger, how many works or finds it has, and how many parts. Its kind is not on it: the open card says it in words. The photograph carries its credit as a badge.
- **A part is read under its whole** (#3268, `partsUnderWholes()` in `utils/partsUnderWholes.ts`). Where the list holds both, the part has no row beside it: the four towers of *Seven Sisters* that are skyscrapers by themselves are read under the group, which is one place. Each row names the wholes that draw its pin in `part_of`, so a count of the region's places loads no pins. A part whose whole is not listed keeps its row, and over every kind so does a part that is a sight of a kind its whole is not in: Seville Cathedral is a place of worship. The counts of the region, of its kinds and of what the traveller saw take a part in with its whole (`usePlacesUnderOthers`). Where the region's list is cut only some of its places are known, so the region's total (`usePlacesHere`) leaves out none. The menu of kinds takes its numbers from the region's own counts and leaves out the loaded parts alone, so a kind with parts past the cut can say fewer once it is chosen and read whole. The counts of types are of the loaded places. Where the points did not load, a part keeps its own row, since its whole has nothing to unfold.
- **A whole unfolds** by the button that says how many parts it has (`PlaceMarks`, `useUnfoldedWholes`). Its parts in the region follow the row it stands in (`PartRows.tsx`), the first `PARTS_INITIAL` until all are asked for, under a line that says how many of them are here: "192 of the 420 places of Frontiers of the Roman Empire are here". A part's row marks its dot, opens the page its dot opens and has a tick of its own. A dot pointed at marks the part's row and the whole's tile.
- **The tick** stands on the photograph or at the end of the row (`PlaceTick`), beside the button that opens the place. A place that ended before visits can be recorded shows none.
- **Famous people's places, chosen as the one kind, are by the person** (#3462, `byPerson`): each person heads the places of theirs (`PersonHeader`), and a place of two people is a row under each. `docs/tech/experiences.md` § Famous people's places has the words.

**What to list is chosen above it** (`PlaceFilters`): the kind, one or all of them, each with its count, the kind the traveller came with standing there at 0 where the region holds none of it; a type of the chosen kind, where it has more than one; people known worldwide, which is on when a region opens (`AS_OPENED`); *Not seen yet* for a signed-in traveller; and behind the *More choices* button, *Only what is new* where something is, *Find by name*, *As of a past year* for a signed-in traveller, and *Add a place* for a curator of the region. `useShownPlaces` applies them and the map draws its answer, so a pin that is not chosen is not drawn either. Under the choices one line says how much of the region is listed (`ListScope`, § The list holds what is on the map). The open place stays whatever is chosen. On a phone the choices stay on one line that scrolls sideways. Where the choices leave nothing, the list says so and offers *Show every place*; where the region's list did not load, it says that instead, with *Try again*. Another kind, or another region, starts the list at its top.

**What is kept out of the list ends it, folded** (`useFolds`, drawn by `FoldRow`): a crowded city's lesser-known places by kind (§ A crowded city's tail), what no longer stands or was not yet listed in the year read (§ Lifecycle and what the map draws), and, for a curator of the region, what was rejected from it. Opened, each says what its places are and lists them as the list does, photographs first. What the reader asked for apart from the kind, *Not seen yet*, *Only what is new* and a name, holds in an opened fold and for its pins (`usePassesFilter`), while the label counts what the fold keeps back. A fold of the chosen kind alone is shown, and over every kind its label names the kind: "Monuments & memorials: no longer there (1)".

## The list holds what is on the map

The list holds the places the map shows (#553), and says so over them: *82 of 1,179 places on the map*, with *List all 1,179* beside it, or *All 1,179 places on the map* for the region a reader has just opened. A region with far islands opens on its main land (`openingBox`), and while the map shows all of that land the list holds the whole region (`viewWithFarIslands`), under *All 178 places*: Portugal's list has Angra do Heroísmo in the Azores and the Laurisilva of Madeira though they are off the map. While far islands are listed so, no words of the line call the places *on the map*, and the way back from the whole region reads *Follow the map*. Closer in, or out at the islands, it is the map's again. Where the places stand at more points than there are places, it says at how many: *All 3 places on the map, at 9 points* (`pointCount()`), for a place of parts is marked at each of them. Under the heat, below `MARKER_FADE_START`, no point is marked and none are counted. Where only folded places lie outside the map, which that count leaves out, the button reads *List the whole region*. The whole region stays listed until the reader takes that back with *Only those on the map*; `useInViewFilter` holds the choice as the region it was made in, so it does not follow them into the next one. A name typed is looked for in the whole region, wherever the map stands. The line stands whatever it says, so nothing under it moves.

**A list somebody is reading waits** (#3637). A traveller who reads Albert Einstein's two places in Berlin and zooms in on one of them still has both. `useReading` tells a reader as far as a page can: the list is scrolled, the pointer rested on it (`LINGER_MS`), or they pressed in it or came to it with the keyboard; an open place counts too, since closing it returns to the list, unless a link or the search opened it before the list was ever seen (`useHasBeenSeen`). While one of these holds, `useKeptView` keeps the view the list was made for, and the line over the list says what happened, on a ground of its own with its answers as buttons. A list that is not scrolled is its reader's while the pointer is on it and ten seconds after (`AWAY_MS`), the time to find on the map what they read. After that the next movement of the map makes it again. Only time can end its reading, since a list too short to scroll never comes back to its top (#3697). The first view of a region never waits, since there is no list before it to keep. The line:

- while one person's places are shown, whose they are and the way back (§ One person's places together), and nothing of the rest below;
- *The map has moved*, with *List the 64 on the map*, where some of the places on screen are still on the map;
- *These places are off the map*, where none is, with *Go back to them* beside it, which takes the map to the view the list was made for (`showView`);
- nothing new where the map holds the same places as the list, however it moved.

*List the 64 on the map*, another kind, or scrolling back to the top makes the list the map's again. A list nobody looks at follows the map at once. Keeping the read row in its place while the others came and went was tried on the same case and dropped: on the way in it takes Einstein's second house out from under his name, and among photographs in rows of three every new place moves its neighbours. A region's places are in one response and their points in one batch (`useRegionLocations`), so this is a pass over memory rather than a read for each movement.

- **`RegionMapVT` publishes the view on `moveend`**, into `viewBounds` on the experience context, and once on `load`. Never on `move`: re-sorting during a pan rearranges what the reader is in the middle of reading.
- **`experienceIdsInView()` (`ExperienceList/inView.ts`) asks the same points the map draws**, in the builder's own branches: each of `representablePlaces()`, and the place's own coordinate when the batch holds none of its points. A place standing on its own outline or line is asked where the map draws it (#2782): at its `pin` below its `shape_min_zoom`, and from that zoom, read as the map's filters read it (`isDrawnAsItself`), where its outline or line meets the view (`shapeMeetsView`: a segment crosses or lies in the view, or the view lies wholly inside an outline, in the box's own frame). Zoomed to 12 near Maun, the Okavango Delta's south-eastern edge crosses the map while its pin stands 100 km away, and the list names it. Inside Babelsberg Park, one of the Palaces and Parks of Potsdam's six, the list names the place whose pin is in Sanssouci. The view the map publishes carries its zoom (`MapView`), and `useInViewFilter` reads the outlines and lines through `useGroundShapes`, asking by the rule the map's own read asks by: once the view has settled (`GROUNDS_SETTLE_MS`), and the question held while it covers the view, a fresh one otherwise (`askForView`). The list hears of a view only once it rests, and comes to the question the map asked as the zoom started, so the cache answers both with one request. An object made of parts is asked at its parts' pins, each of them standing on its own outline at its `pin`. Anything else would let the list hide a row whose pin the reader can see, or keep a row whose pin is elsewhere. An object is in view when **any** of its places is, which is what a planner looking at a city means by "here" — the Rock Art of the Mediterranean Basin as soon as one of its shelters is on screen. An object made of parts with none of them at hand has no pin to be out of view, and is kept (#2122).
- **The longitude test works in the box's own frame**, because MapLibre's boxes are not shaped like this repository's. `LngLatBounds.extend` assigns `Math.min`/`Math.max` on longitude, so `getBounds()` always answers `west <= east`, and the corners come from `pointLocation` unwrapped around the transform's centre — a view straddling the dateline is `{west: 175, east: 185}`, and panning on past it gives `{west: 170, east: 210}`. Meanwhile the API returns places in `[-180, 180]`, and MapLibre draws world copies, so a place at `-179` has a pin on that screen. `pointInView` therefore measures the width from `west` eastwards and shifts the point into `[west, west + 360)` before comparing — which also answers the `west > east` form `focus_bbox` and the `bbox` parameter use, so one of those can be passed straight in. A literal `west <= lng && lng <= east` empties the list beside a screen full of pins, which is the failure this feature exists to remove.
- **The open place stays listed** wherever the camera goes, so the way back from its page lands on it.
- **The folds answer the same view.** `useListInView` passes today's places, the loaded open tails and the no-longer sections through one `useInViewFilter`, with the batch's points and grounds beside those of opened tail cards. A tail's folded label is counted for the exact view by `GET /by-region/:regionId/tail-counts`, before any tail opens: kind and type counts and matching place ids, without cards. `useTailCountsInView` asks only while the list follows the map, waits 150 ms after a view changes, keys the answer by region, exact canonical box and the quarter of a zoom the map draws at (`drawnZoom`) under the region's invalidation prefix, and shows a counting or failed message rather than the previous view's number. The server composes the tail's admission, gate, placement and rejection predicates, and counts a place once per kind: a pin, an outline or line from its drawing zoom, or any of its representative published points (in-region points first, all when none are in-region). Crossing boxes use the shared two-envelope predicate; world copies are normalized without snapping or widening. Matching ids also filter loaded tail rows, so a folded count and the opened rows answer one set; an open place outside that set stays.
- **Null bounds means the whole region**, not an empty list — a surface with no map, WebGL missing, or the render before the first `moveend`.

## The list renders the rows in view

`useVirtualizer` from `@tanstack/react-virtual` mounts only the rows the scroll window covers and a few beyond it; a row of tiles is one row. `rowHeight()` (`wallRows.ts`) estimates a row from the list's width, `measureElement` corrects it, and `getItemKey` keys the measurements by the row's identity, so a fold opened above a row does not hand its height to another. Nothing in the list opens in place, so a row's height changes only with the panel's width and its own words. The region is still read up to `WHOLE_REGION_LIMIT` (§ Shared state model), and every marker of what was read is still built: windowing is about what the DOM holds.

**A long list comes without what its rows are drawn with** (#3718, [ADR-0342](../decisions/0342-a-long-list-comes-without-what-its-rows-are-drawn-with.md)). The lines, the pictures' addresses and their credits are almost half of Europe's list, and a screen shows some twenty places. So the list of today asks for them with `CARDS_WITH_LIST` places, the best known of those with a picture, which it opens on; every other row with a picture says only `has_picture`, which is what the wall is laid out by. A row drawn by its words alone, without a picture or of a person's place, keeps its line, since its height follows it (`withoutCard`). `useCardsOfRows` tells `useCardsAhead` which rows are on screen, and it reads the rest from `GET /api/experiences/cards` in portions of the list's own order, the portion on screen and the next as the rows near its end, and `usePlaceCard` gives a row its card: a tile, a row, the open place. The hover card reads its place's by `apart` (`useWholePreview`), so a dot far down the list is named at once and pictured a moment later. What several rows ask for within a moment goes out as one request (`api/placeCards.ts`). While a tile or the hover card waits it keeps its frame and the room of its line, so nothing moves when they come. A section's rows, a tail's and a past year's list come whole.

**A row that moves to another index is measured again, before paint** (`VirtualRow`, #1914). The virtualiser files a height under the key of whatever row holds the element's `data-index` at the moment it reads it, and `useVirtualizer` hands it the new row order during render, before the commit writes the new `data-index`. A render the router's `startTransition` lets yield leaves a window in which a `ResizeObserver` report for one row is filed under its neighbour's key, and nothing later corrects either, so one row is drawn across the next. `VirtualRow` re-measures in a layout effect on a change of its `index` only, so a hover's re-render still forces no layout; `VirtualRow.test.tsx` holds both halves.

**A New-badge impression reports what the viewport intersects.** `ExperienceList` reads `virtualizer.range`, not the mounted rows, because the overscan rows are mounted precisely while they are not in view, and the server keeps the first impression. The reports are flushed on a timer (`SEEN_FLUSH_MS` in `useSeenWindowIds`), because the seen-set changes as the reader scrolls and `authenticatedLimiter` allows 60 requests a minute per IP across every authenticated call; ids accumulate between flushes, so this bounds how often places are reported, never which of them are.

`experience-list-layout.smoke.spec.ts` checks that no row is drawn over the next, and that closing a place lands on the tile it was opened from, where it stood.

## A place's page opens whole

`PlacePage` draws its head at once, from the row the list holds: the name, the line under it, its marks and its actions. The rest waits for the reads that decide its height and arrives in one piece, with a skeleton in its place meanwhile, so nothing on the page moves after it.

**What it waits for** is `useExperienceCardReady()`: the details query, the contents query, the picture and the region's locations batch, with a site's finds (`cardAsksFinds`) and, for a place that lists its places (`cardListsPlaces`), the object's own read of them (`cardPlacesQuery`, #657), each decided off the loaded row. The description is the details query's, and the region paths, claims and articles of the list of places are the places read's: the region's list and its batch carry neither. Settled, not succeeded: a place with no picture answers as fast as one whose picture loads. The wait is capped at `READY_CAP_MS`, because a hung request must not leave a page that never fills; past the cap it is drawn with what it has, and the rest appends as it lands. A picture still on its way then keeps its room, of its own shape where that is known (`image_shape`) and four by three where it is not, and so does the line under the name, so the text does not move when they arrive (`PlacePicture`). A picture whose bytes are here keeps its room as well until the browser has drawn it (`preloadedSize`, `utils/imagePreload.ts`): out of the cache an `img` has no height for a frame or more (#3692).

**A read that failed is said** where its lines would stand, with *Try again* (`ReadFailedNote`, #657): the place's details, missing its paragraph, dates and links, or its read of its places, whose list then stands from the region's batch with each place outside the region in a group of its own, *Outside this region* (`UNREAD_GROUP` in `utils/partGroups.ts`), never under *Not placed in a region*. An open part's steps outside the region wait for the paths in the same way (`pointStepsOf`, `ExperienceList/pointSteps.ts`): none until the places read has answered.

**The picture is fetched while the pointer rests on the tile** (`HOVER_INTENT_MS`, `preloadCardImage` in `utils/imagePreload.ts`), because it is the slow part and comes from Wikimedia's CDN. The queries are not warmed: they sit under `publicReadLimiter` alongside the reads that draw the list itself, so two requests per rested tile is how a list starves itself. The picture stands at its own shape with its credit under it, and a picture that fails to load takes its credit with it (`PlacePicture`).

**Its kind is said in words** (`kindWordsOf` in `place/kindWords.ts`): every kind it is offered in, each with its type there, "Places of worship (temple), Archaeology (site)" for the Serapeum of Alexandria. A place in several kinds is headed by its own name, since it stands under none of them. The page reads what any of its kinds brings, the finds of a site among them.

**It caps its in-region places at `IN_REGION_INITIAL`, and a marker hover lifts the cap.** A serial site would mount every one of its places, 112 for the Historic Centre of Saint Petersburg, so `CardLocationList` shows the first of them with a "Show all N places" control. A hover from the map names a place whose row is what draws it, so the list unfolds itself when that row is past the cap (`hoverRevealsCappedPlace`), and the page scrolls to the row (`usePartUnderPointer`). A hover from the list can only have come from a row already on the page.

**A dot says what it stands on, then what that is a part of** (#3684). `dotWords()` (`experienceMarkers/dotWords.ts`) is the one rule for the label at a dot and the card in the corner, in a region and on the map of the world: *Kudrinskaya Square Building*, and under it "Part of Seven Sisters", with the World Heritage reference where the part has one. The whole leads in two cases: over a part with no name of its own, or only the whole's, which its reference or its coordinate tells apart underneath, and for a cast of a work, since each is the work (ADR-0232 decision 4). The world's points name their casts in `casts` and carry no reference, so there the coordinate does it. Nor do they carry the whole of a place listed by itself: Seville Cathedral's dot is "Seville Cathedral" on the map of the world, and says the site it is a part of in a region.

**A point is named for itself, and its full name for its object too** (#1268). Every place row, pin and hover card names a point through `utils/locationLabel.ts`: its own name, else its UNESCO component reference — the Via Appia's parts, which the source leaves unnamed, read "1708-003" — else its coordinate, so two points of one object never read alike. What tells a dot from its neighbours adds the reference ("Villa Mairea, Pori (1752-013)", `locationLabelWithRef`); the one point of a museum stays unnamed there so the card reads the museum, and so does an object's own row among its places, which carries the object's name — on the selected object's highlight dot as on its pin (`HighlightPlace.name` is null for it, #1917), so the hover card of a one-point place names no part and claims no "whole site's picture"; the card falls back to the object's name. Each place row on the card offers `CopyNameButton`, which copies the full name — "Aalto Works — Villa Mairea, Pori (1752-013)" (`pointFullName`) — since a part's own name means nothing once pasted elsewhere. The hover card takes no pointer and closes as the pointer leaves the pin, so it shows the name and offers no control; a click on the pin opens the card holding the row.

**A place's works are a wall of pictures** (ADR-0314, `ArtworksList`). The best known come first, on a higher row, each picture whole (`PictureWall`, by the rows of `photoRows()` the list of places has), then the works without a picture by name; the first fourteen, and the rest behind "Show all 42 works". The page scrolls and the wall does not. A wall often starts low on the page, so only its first two rows ask for their pictures until a row past the first is on screen; the frames of the rest stand from the start (`useHasCome`). A work opens large in `WorkDialog`, which holds everything the catalogue says of it: whose photograph it is, its makers, date and type, where a find comes from, its Wikipedia article, the traveller's trips to it, and for a curator "Correct this work". "Previous", "Next" and the arrow keys walk through the museum in the wall's order. The tick on the picture and "I saw it" in the opened work are the same tick; it waits while a visit is on its way to the server, since seeing a work writes its venue's visit. A site's finds are the same wall (`SiteFinds`), each naming the museum that shows it.

**A picture of another copy says so** (#1733). A museum that holds an impression of a print, or a cast, and has no picture of its own shows the one every museum shares, with "Pictured: another impression" under the work's name on the wall and a whole sentence under the large picture (`otherCopyWords` in `WorkTile.tsx`): *The Great Wave* at the MAK in Vienna. A bronze's copy is "another cast". A museum with its own picture shows that one and says nothing. The curator's form holds both pictures (#3823): "Picture of this museum's own impression", which only that museum shows, and "Shared picture", which every museum with no picture of its own shows. While the first is empty, the museum shows the shared picture. A choice of a curator's is marked in the opened work: "picture of this copy corrected".

**A place's works are listed once, chosen by kind** (#1263). Over the works of a place in several kinds stands a chip per kind (`WorkKindChips`): a chosen kind says how many works it holds, another how many it would add — a merged museum opened from Art Museums tells how many of its finds are not already among its works of art. A card opens with every kind chosen, and the choice is reset whenever it is opened anew (`useWorkKinds`); the last chosen kind stays chosen, and a work no kind holds is listed whichever is. The rule is `utils/worksByKind.ts`, which `ArtworksList` reads, its noun included: "finds" while only Archaeology is chosen (`holdingsNounFor`). A place in one kind draws no chip.

**A place's works that left are folded after its works** (#2622, mock V1). A work the source dates a departure for is not among the works there today and not counted by the heading: it is listed under a folded row at the end of the list, "No longer here (2)" at the Isabella Stewart Gardner Museum, which opens *The Concert* and *The Storm on the Sea of Galilee*, each with its mark ("Missing since 1990", whole to the day on hover; `workLeftWords` in `components/shared/noLongerWords.ts`). `NoLongerWorks` draws it after `ArtworksList`'s wall, from the works read's `noLonger`. A traveller who saw one of them there may tick it, unless it left before 1900. One they ticked already, at the venue it went to, shows its tick here too, and can be taken back from here. A work its source merely stopped placing is not listed: only a dated departure is (`docs/tech/experiences.md` § When a work was at a place).

**A work names its Wikipedia article** (#1191, #1608, #2717). The opened work (`WorkDialog`) carries a Wikipedia link. It goes to the article the works runs stored on the work (`treasures.wikipedia_url`, `wikipedia_url` on the works read), which they chose in this order (`museum/workArticles.ts`, `docs/tech/experiences.md` § A written work's article): the English article; else the one read most. The reader's own languages come first (`useReaderEdition`), so the link opens the stored article only where the item has none of them. The words name the language it opens in, in its own name: "Wikipedia" for English, "Wikipedia (Italiano)" for Bruegel's *Head of an Old Peasant Woman* in the Alte Pinakothek, which has no English article and is read most in Italian (`wikipediaWords`). A work with no article at all, as the Pfirtscher Altarpiece's Saint Erasmus panel, or one no run has read, or one a curator created, shows no link: a link resolved from the item alone at the click led to Wikidata's "no page found" form for an item with no English article.

**A part names its own Wikipedia article** (#1963). A part of a serial site resolved to its own Wikidata item carries that item's article: its English one, else the one in another language the chooser keeps (#1964) (`wikipedia_url` on the object's own read of its points, which the card's list of places reads, #657), and its row in the site's list (`LocationRow`) shows a "Wikipedia" link named for the part (`PointArticleLink`), as a work's row does; the part's card (`PointCard`) links the same stored article. Neuschwanstein Castle, a part of the Palaces of King Ludwig II of Bavaria, links its own article, never the site's. A part with no stored article shows no link: a link resolved from the item alone at the click led to Wikidata's "no page found" for an item with no English article. The row's actions (the link, the copy and maps controls, the curator's correction and the visited box) sit in the row's line with their own width (`INLINE_ACTIONS` in `LocationRow.tsx`), so a long name wraps beside them. At 1440 px "Großsiedlung Siemensstadt (Ringsiedlung)" of the Berlin Modernism Housing Estates ran under its Wikipedia link while MUI's `secondaryAction` kept 48 px for them (#2840). A button shown only under the pointer still holds its width, so the row does not reflow as the pointer moves.

## A crowded city's tail

A crowded city shows the ten best-known places of a kind and type within 10 km, and the region's
list leaves the rest out (ADR-0172, `docs/tech/experiences.md` § What a crowded city shows). The
list answers how many it left out per kind and type (`crowdedOut`), and the list offers them as a
second-order list of their own, never mixed into the region's list (#2201).

- **The line at the end of the list.** `useFolds` gives each kind that leaves places out a folded
  line, from `tailSections()` (`ExperienceList/tailRows.ts`), worded by `tailLabel()`
  (`shared/tailNotice.ts`): "51 shadowed churches" for one type, "40 shadowed places of worship:
  37 churches, 2 chapels, 1 temple" for several, the type's word from its
  kind's vocabulary (`typeLabelFor`). With one kind chosen only its line stands, and a kind
  narrowed to a type counts only that type. A crowded kind has its line even where none of its
  places is in the list.
- **Opening it.** A click opens the kind's tail under the line: what "shadowed" means
  (`TAIL_ROW_REASON`), then its places, the best known first across the kind's types, drawn as the
  list's own places are. A second click folds it. A kind's tail is read only when it is opened
  (`GET /by-region/:regionId/tail?kindId=`, `fetchRegionTail`), cached under the list's own query
  prefix (`queryKeys.experiences.tail`), so a write that refetches the list refetches it. Which
  tails are open is held per region, as a kind's type is.
- **A card the list lacks.** Search finds a crowded-out place and lands in its region with its card
  in the address. Before the provider drops a card the list does not hold, `useRegionTail` asks the
  open tails, then every kind's tail at once (`kindId` absent), and only in a region whose list
  left something out. A place found there is `tail.card`: its page opens over the region, and its
  kind's tail is opened for it once per card, so a reader who folds it afterwards is not overruled.
- **Its points.** The region's batch of points answers for the shown places only, so a tail's card
  reads its own (`useTailLocations`, held by the experience provider as `tailPoints`, which the list
  and the map both read): the place's own read with `in_region` asked of the region, once its card
  opens, never one per place, since every such read is under the limiter the list's own reads share. A
  card opened once keeps its points for as long as the cache does. A visit marked from a tail's card is recorded and counts toward nothing (ADR-0172
  decision 5).
- **The map.** While a tail is open, `ExperienceMarkers` draws its places
  (`tailPins`, `hooks/useRegionTail.ts`) beside the list's, with the points of the tail's opened
  cards beside the batch's. A place whose card was never opened is one pin at the point its row
  carries, since the batch holds none of its points; a place made of parts has no such point
  (#2122), so it is drawn by its parts once its card has been opened and by nothing before. A
  place the list already holds is not drawn twice. The selected tail place is resolved through
  `getExperienceById` and highlighted by the same rule: at its points once they are in hand, at
  its own point before that, and not at all while a place made of parts has none in hand.

## Hover preview card placement

The map's hover card (`regionMap/HoverPreviewCard.tsx`) is a React `<Box>` positioned absolutely over the map container, not a MapLibre native popup, so its styling, picture and animation are the app's own. It draws the marks of the place's list row under its name (`HoverMarks`, handed over as the preview's `marks`), so a list read as of a past year and its pins say the same; a card listing overlapping outlines names the places alone.

The card keeps the bottom left corner of the map, beside the list (#3722), so the eye knows where to look and the map's buttons stay clear. The dot has its ring and nothing else: a name or a card at the dot covers the places round it, which are what the traveller is comparing. While the pointer, or the place of the list's row under it, lies there, the card stands aside (`useStand`): to the top of the same edge, or across the map where a long card would reach the place from there too. Escape puts it away until the pointer moves to another place. The name is its first line below the picture, and the picture's credit its last. The picture is drawn with `objectFit: 'contain'` and a `maxHeight`, so a portrait one is not cropped. On a famous person's place the card has two pictures in a row of one height, the person's portrait and the photo of the place, each with its credit (`HoverPictures`), and the frame of a photo on its way is kept. The card appears a tenth of a second late, so a pointer crossing a crowd of dots flashes nothing. It is its own component and its own subscriber to the hover store, so the map is not one: read inside `RegionMapVT`, the preview would re-render the whole map on every place the pointer crosses. It still needs the map — only the map can say whether the described point lies in the card's corner — and takes `mapRef`/`mapLoaded` as props for that.

## What the map reads at each level

The polygons come from Martin (`useTileUrls`). Everything the map says *about*
them — the name in the tooltip, the box a click flies to — comes from the reads
below, and each is scoped to the level on screen (`useRegionMetadata`):

| Level | Drawn from | Metadata read |
|-------|-----------|---------------|
| World-view root | `tile_world_view_all_leaf_regions`, with the root-region borders overlaid | none — the root regions are already in hand, from `useNavigation` |
| A region with subregions | `tile_region_subregions` | its children, `GET /api/world-views/regions/:id/subregions` |
| A leaf region | `tile_region_subregions` of its parent | its siblings, `GET /api/world-views/regions/:id/subregions` of its parent |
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
  completion fills it in; without it the map would stay at the level above.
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
| **Selected** | 0 | 2px | 0.75 |
| **Counted** | the watercolour (`countedWashPaint`) | 1.2px (green) | 0.5 |
| **Hovered sibling** | 0.16 | 1.5px | 0.8 |
| **Somewhere in it** | a faint even green (`visitFill`) | 1.2px (green) | 0.5 |
| **Default sibling** | 0 | 1.5px (0.6px over the whole world) | 0.36 (over the whole world 0 up to zoom 3, then 0.35) |

A visit is filled alike at every zoom, since the name written on it has to read, and more strongly with no region open. An unvisited region and the open one have no fill, so the relief under them is seen as it is. The regions round the open one (`contextFillPaint`) are paled instead. A visited region among them still wears its watercolour over that (`CountedRegions`), so with Italy open Provence shows that the traveller was there.

**Borders and fills are an atlas's** (#3702). A border is a soft line, blurred by half a pixel. Two neighbours each draw the one between them, so a land border reads stronger than a coast, which the relief draws already. A visited region has a band of deeper green along its border (`visitedBandPaint`, layer `region-band`), so its fill stays light and the relief shows through. On the map of the world, with no region open, the fill is stronger: the heat of the places lies under it, and its reds turn a light green to brown (Bavaria, a visit there). What the open region lies in has a wider, faint line under its regions' own, so Germany's border stands out from Bavaria's. No other region has a band: on a fjord coast or an archipelago the bands run together into blots.

The `case` expression in paint functions checks selected FIRST, so even if a selected region also has `hovered` feature-state, it keeps its selected styling. A counted region's fill is checked before the hover, so a hover does not change it; the hover shows in its outline.

The colours are the map's tokens (`MAP` in `frontend/src/theme/tokens.ts`), one set for each theme's ground: green for where the traveller has been, ink for the region on screen and the one under the pointer, and a quiet border for the rest. No region wears the colour its world view gave it in the editor ([ADR-0314](../decisions/0314-a-travellers-screen-is-the-map-and-one-still-panel-and-green-says-only-i-was-here.md) decision 5). The ground under them is `ATLAS_MAP_STYLES[mode]` (`constants/atlasStyle.ts`).

**The ground is our own relief, on a globe** ([ADR-0315](../decisions/0315-the-travellers-map-is-a-relief-globe-of-our-own-and-streets-come-in-near.md)). Heights and sea depths are tiles Martin serves as `/ground-light` and `/ground-dark`, zooms 0 to 7, drawn by `martin/ground/draw.py`. From zoom 6 the picture holds no line: the coasts, the lakes' edges and the rivers are lines of the map's own (`waterLines`, `regionMap/ShapeNames.tsx`), sharp however far a tile is enlarged, and give way to the streets' own water just past `STREETS_FROM` ([ADR-0346](../decisions/0346-the-relief-is-drawn-a-zoom-nearer-and-the-waters-edges-are-lines.md)). From zoom `STREETS_FROM` the woods, waters, streets and buildings of OpenFreeMap's vector tiles come in over it in the map's own colours, and the relief fades out as they fill the screen. Their source is added when the map first comes near (`AtlasStreets`): MapLibre asks a source of the style for its description as the map is made, at any zoom, and nobody outside is to be asked for anything before that. `STREETS_SLOT` keeps the streets under the regions, and `NAMES_SLOT` their names under the pins, whenever they arrive. The credit of both is in the corner from the map's creation (`ATLAS_ATTRIBUTION_CONTROL`). The globe opens at `wholeWorldZoom`, as large as the shorter side of the map lets it be, turned to `WORLD_MIDDLE`.

**The regions of the open list are named on the map** (`regionMap/RegionNames.tsx`, beside `AtlasLayers.tsx`). With Europe open its countries are named, each inside its own land; over the whole world the names are those under each top region. A name is set in capitals spread over its land, runs along the parallel or along the land, and lies on the globe (`text-pitch-alignment: map`), so it narrows with the land towards the rim. Letters that face the reader instead look stuck on. The letters grow with the land between two bounds that are near each other, since names of one rank in many sizes read as a cloud of tags. Past the upper bound the letters stand further apart instead. Where the land is still small they are held at the lower bound and stand closer, and a name with no room even then waits: France is named from afar and Liechtenstein from close by. Lands near the rim are not named, since they are seen from the side. A visited region's name is a dark green, which reads on its green. A name is not pressed: the land under it is. While a region's places are drawn the names on the map are theirs.

**So are the water and the shapes of the land** (`regionMap/ShapeNames.tsx`): seas, lakes and rivers in blue italics, mountain ranges, deserts, plains and peninsulas in brown ones. Each lies along what it names: a range along its ridge, a river's beside its course, again on each stretch of a long one. They are tiles of our own, `/ground-names`, which `martin/names/` works out from Natural Earth, and which hold the water's lines beside them: a name's line is found by the regions' own `nameSpots`, and a tile holds each name whole. The larger the thing, the sooner it is named, and which names a view has room for hangs on where the globe is turned to, so the layer's filter is set anew as the map's middle moves (`middle.ts`). They lie under the regions' names and give way to them. From zoom 8 on the towns, quarters, streets and waters are named from the street tiles (the towns before that: below). From zoom 14 those tiles name every fountain and pond as they name a lake, with nothing to tell one from the other. So waters go unnamed there until zoom 15.5, where all of them are named, small and after every other name (`nearNames`).

The spot is `nameSpot` of the subregions read: `point`, `size` (the size of the letters, in metres of Web Mercator), `spacing` (the gap between them, beside their size) and `rows`, the one to three rows of the name, each with the line it runs along. `nameSpots` (`backend/src/services/regions/nameSpot.ts`) finds it in the region's largest land: it measures how far every part of the land is from its edge, and looks for the line, level or on an arc of less than 60°, on which the spread name can stand tallest. An arc is taken where it lets the name be larger, by the more the steeper it runs, and by far less in a long land than in a round one (`worthIt`, `longOf`): along a long land a name shows how far it reaches, so Tirol's and Norway's names bend and Bavaria's stays level. These are the rules Ahn and Freeman set down after Eduard Imhof (*A Program for Automatic Name Placement*, Auto-Carto 6, 1983): a name spans its area and follows its shape, level wherever that is about as good, and never straight where it is not level. The spots found are kept in the process under the name and the outline they were found for. `anchor_point` is the middle of the region's frame and may stand abroad, as Croatia's does in Bosnia.

MapLibre sets text along a line it is given and knows nothing of the land round it, which leaves three things to `setAtEachZoom`. It leaves out a name whose line is shorter than the name at its largest, so each whole zoom has a line of its own, long enough for that. It cuts a line at a tile's edge, so the source has the widest `buffer`. And it reads a filter and a `step` at whole zooms only, so a name that fits between two of them comes in at the lower one and fades in (`dawn`).

**Towns are named from afar too** (`regionMap/FarTowns.tsx`), so a traveller sees where a country's cities are before the streets come. They are points of the same `/ground-names`, the larger the city the sooner, a capital or a town that stands alone sooner than its size asks (`beside_a_greater`: Nancy, beside Metz, waits its turn), so they ask for no request of their own, and are spelled as the street tiles spell them. A name past plain Latin, Łódź, is marked `rare` in its tile and waits for its 29 kB font file, asked for once the map has been at zoom 3 (`RARE_FROM`): the whole world is drawn without it. A town is a small open ring with its name beside it: a place's dot is filled. Its name stands up and to the right of the ring first, then at the other corners, and level with it last (`besideRing`), the order the cartography courses teach. A port's name tries the water first, at the corner `sea` its tile states (`seaward` in `martin/names/names.py`): Porto's to the left, Barcelona's to the right. Where that corner is taken it stands at another, on land if need be.

**A region's name makes room for a city, and neither hides the other** (`greatTowns.ts`), as in an atlas. The name moves whole off the rings of the towns under it, of 300,000 people and more and of smaller ones that stand alone, the largest first, by as little as clears them (`clearOf`): "Île-de-France" stands under Paris on both its rows. Its middle line stays in its land while it moves, or at most three pixels past the edge (`OVER`; a letter may reach over the border, as on a printed map: held whole inside, "Occitanie" could not step off Toulouse), by the `room` the server measured beside its spot (`nameSpot.ts`). Where there is no such place and the town is a great one (some 560,000 people, or a capital: `order` in its tile, since a small town that stands alone is named as soon), a name of one row is spread instead, letter by letter along its land, so that the town stands between two of them (`spreadRound`): "LAZIO" runs past Rome. A name of several rows, or a land too short even for that, waits for a nearer zoom. A name that has room a zoom nearer comes in over the last part of the way there, in a layer that takes no room from the towns before it is seen (`region-names-coming`): held in its place sooner, "LAZIO" lay on Rome and hid it. MapLibre can do none of it: it leaves out the one row that meets a town and draws the other. The towns' own names are placed after the regions' and take the free side. The names of the seas and the lakes take their room before the towns (`water-names`), since a sea's name can stand nowhere else; then come the great towns (`great-towns`), the mountains and the rivers (`land-names`), and the smaller towns (`small-towns`). At the zoom a town first comes in at it is the town that gives way, so Europe names Italy before Rome. A town near the edge of the globe is not named, since its name would hang over the edge. A region that is itself a city stands for the town at each zoom its name is on the map at, its letters in (`namedFrom`, `useWrittenRegions`), so Berlin is not written twice, while São Paulo is named beside the state of São Paulo. With a region's places drawn the ring gives way to a dot, and the name stands beside the dot. The names are laid out once the first tiles of the towns are in, or two seconds after the map opens without them, in pieces of 8 ms with room for a press in between (`useInPieces`, `inPieces.ts`), and stand all at once: laid out sooner they would jump off the towns, and each time costs a cheap phone some 40 ms.

**A city's name stands beside its dots, not under them** (`STEPS_ASIDE`, `constants/atlasStyle.ts`; `DotRoom`, `experienceMarkers/DotRoom.tsx`). A name of a town or a quarter stands on its own spot, and where a dot or another name is there it takes the nearest free place round it, at most two letters away: "Vienna" stands to the right of the sights of its centre. MapLibre moves a name aside only from another name or picture, never from a circle, so an empty picture of a dot's size stands at every dot (before `STREETS_FROM` only at the full ones: a small dot is read through a name), the open place's (with its ring) and the world map's too, until the place is drawn as its outline or streets are named (zoom 15): a street's name cannot step aside. Nor can a lake's or a river's, so one that meets a dot is left out; a river's stands elsewhere along it. The names lie on the ground (`text-pitch-alignment: map`): one placed on the screen is up to 27 pixels off its spot between zooms 8 and 12, since MapLibre 6 reckons that place without the globe's passage to the flat map. A name that finds no place is left out until the map comes closer. One that has stepped aside stays on that side while it has room there, though its own spot be free again, and only comes nearer: MapLibre keeps the side, so names do not jump across as the map moves.

**A name waits for its typeface** (`useNameFont`): MapLibre draws the letters from the page's own fonts and keeps the first drawing of each, so a name drawn too early would keep a fallback's letters. The names of the streets' tiles wait for the files their own letters are in: a map standing where its page opened asks for no others (Madrid needs one file of each face, Prague two), and as it first moves it asks for all of them (`useNearLetters`, `AtlasLayers.tsx`) and draws the letters anew once they are in, since a tile may come before its letters.

### How a traveller's visits paint the regions

Each region of the view on screen that the traveller's visits reach carries a `visited` feature state, `counted`, `holds` or `somewhere` (`useMapFeatureState`, `visitPaint.ts`, ADR-0350, from `useVisitedRegions().visitStates`, the read of `docs/tech/experiences.md` § A region's visited state, ADR-0219 decisions 3 to 5 and 9). That is every region the read answers, ticked or not, in every view of regions. The default view draws divisions, which hold no visit. Europe in the Administrative view after Toscana, France and the Øresund Bridge were ticked:

- **Counted**, a pale watercolour with a deeper band along the border: Toscana. On a continent and on the globe the band is a thin sharp line of the deepest green, since a small region is little but its border there: Île-de-France on the map of Europe. On the map of the world, where the shading of the places lies under it, the line stands on an edge of bare land (`visitedEdgePaint`, layer `region-edge`), as the names do. A region drawn as a hull has neither, near or far. Only a region of the counting layer is coloured so, on every level of the map. The colour is a small picture the map repeats (`washTile`), uneven as a pigment is, so the relief shows through. It is laid thicker on the map of the world, over the shading of the places. MapLibre cannot drive `fill-pattern` from a feature state, so `CountedWash` names the regions in its filter. Where the open level draws no shape for it, as Europe draws countries, it comes from the tiles of the smallest regions (`CountedRegions`), which are asked for only when there is such a region.
- **Holds one**, no fill, a muted green border and a green name: Italy, holding Toscana. A trip to Moscow never fills Russia. Over the whole world, where only the smallest regions are drawn, the green name alone says it.
- **Somewhere in it**, a faint even green with the same green outline, so it reads as "been here" and not as unvisited: France, ticked as a whole. A place in two counted regions paints neither of them and paints the region holding both as somewhere. The Øresund Bridge paints neither Denmark nor Sweden; at the world's level it paints Europe, which Toscana counts already.
- **Not visited**: Denmark and Sweden keep the quiet border of every other region.

Counted and somewhere are told apart by how much colour is laid, about three times as much, not by a hatch. No legend is needed, since the words say the same. A region's row in the list says "Visited" or "Somewhere in France" under its name and is tinted in the same moss. A region with visited parts names them instead, "Toscana, Umbria" under Italy with "2 of 20" at the row's end (`useVisitedRegions().insideOf`, from the same read, which carries each region's name, parent and number of parts), and offers no tick of its own, since one would say less than they do. With a kind chosen the row's end is that kind's count. The world's own panel is headed *My map* for a signed-in traveller and by the product's name for anybody else, with one line on what the site is for while nothing is marked. The map's hover box says it too (`HoveredRegionTooltip`, `regionVisitWords` in `visitWords.ts`). Above the list, one line counts the level on screen: "Visited 2 of 48 · 1 not yet placed" in Europe, and "Visited 1 of 20" in Italy, where its second part is 0 and not said (`regionVisitCount`, ADR-0219 decision 3).

**A lighter tick waits.** A tick of the traveller's own on a region they are only somewhere in waits to be narrowed (`useVisitedRegions().waits`). Its row asks "Where in France were you?" with *Choose a region*, a pop-up list of the regions under it that the traveller may tick (`RegionNarrowLine`). Picking Provence ticks it (`narrowTo`), with the date offer under France's row, where the traveller is, and France's question goes once a region under it reads visited. Where Provence is on the counting layer, France then holds a counted region. In a view that goes deeper, Provence's own tick is lighter in turn, and the question moves to Provence's row. The tick on France stays, with its trips. While France itself is open the same line stands under its name in the panel (`OpenRegionAsksWhere`), beside the button that gives the tick. A tick shows at once, while how a region reads waits for the server's answer: Toscana ticked reads neither counted nor "somewhere" until the read comes back, and an untick keeps the region's reading until then (`useVisitedRegions`).

**A place in two regions asks which side** (#2892, ADR-0219 decision 5). A place the traveller ticked whose ground lies on two or more regions of the view paints only the smallest region holding all of them, lighter, and that region's row asks which side, one line per place in the form of the line above: "Øresund Bridge: Hovedstaden or Skåne?" on Europe's row, with *Choose a region*, a pop-up list of the regions the place lies in (`PlaceSideLine`, from `usePlaceSides`). A place in more than three names the count, "Great Barrier Reef: which of its 10 regions were you in?", and lists all ten. Picking Skåne ticks Skåne (`answerSides`), which counts Skåne and Sweden, and the line goes. The list ends with *Both*, or *All 10* for the reef, which ticks every side not yet said in one step, one region after another, for a traveller who drove across (#3041); it offers no date, since the place's own trips say when. The place's card asks the same without the name, "Which region were you in: Hovedstaden or Skåne?", and once a side is said reads "You were in Skåne." with *Change*, whose list marks the sides said: picking another adds it, as a traveller who drove across the bridge does, and picking a side said unticks its region, with the Undo of any untick (`PlaceSidesOnCard`). A serial site's part is a place of its own, and its card asks the same of the part: a ticked part whose ground lies on two regions asks it on the part's card as well as on the region's row. A side said by a tick on a region under it, or in another view, is taken back there and is not offered on the card. Every tick, untick and answer reads every view's visited state and sides again (`queryKeys.visited.regionsAll`), since a tick in one view counts in another through its cover: Skåne taken back in the Administrative view brings the bridge's question back in the Wikivoyage view.

**Important**: Paint expressions use `['id']` (MapLibre feature ID expression), NOT `['get', 'id']` (property lookup). PostGIS `ST_AsMVT(..., 'id')` strips the `id` column from MVT properties when it's used as the feature ID — so `['get', 'id']` returns nothing. The `['id']` expression reads the MVT feature ID directly.

A hull is filled evenly and lighter than a region (`hullFillPaint`, `HULL_SHARE`), a visited one in green, since it covers the water between the islands too. It has the same outline, no watercolour and no band. Where a visited one comes from the tiles of the smallest regions, it is that fill alone (`countedHullPaint`).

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
| **Highlighted ancestor** | 0 | 2.2px, under its regions' own borders | 0.28 |
| **Hovered sibling** | 0.2 (land) | 1.5px | 0.5 |
| **Default sibling** | 0.5 (land) | 0.8px | 0.3 |

Context sources are rendered **before** the main `regions-vt` source (below in z-order). Each has fill and outline layers (`context-N-fill`, `context-N-outline`). Fill layers are interactive (clickable and hoverable).

**Click and hover handling**: `event.features` may contain matches from both main tiles and context layers at the same click point (context layers cover entire ancestor areas). Both click and hover handlers prefer main tile features (`region-fill`, `region-hull`) over context features, falling back to context only when no main tile feature exists at the event point. Without this preference, hovering or clicking a child region would resolve to the ancestor's `region_id` from the overlapping context layer.

When a context feature is clicked, `parentRegionId` is taken from the feature's `parent_region_id` property (not `viewingRegionId`, which points to the current selected region — wrong parent for ancestors).

**Focus data enrichment**: Tile functions don't include `focus_bbox` or `anchor_point` in MVT properties, so clicking a context layer feature creates a `selectedRegion` without focus data. The click handler skips immediate fly-to for context clicks (no imprecise tile-geometry flight). Instead, `useNavigation.tsx` enriches `selectedRegion` when the `regionAncestors` API response arrives — the last breadcrumb entry is the selected region itself, returned with full data including `focusBbox` and `anchorPoint`. This triggers the fly-to effect in `useMapInteractions.ts` with accurate bounds.

**A page opened on a region starts there**, and one opened on a place starts on the place (§ Interaction behavior): the map is built over the middle of the addressed region (`unframedView`), and `OpeningFrame` fits the region's box the moment the style is read, before a tile is asked for or a frame drawn, so the first tiles it asks for are the region's. Fitted sooner, the box would be reckoned on a flat map, since the style is what makes it a globe. The framing at `load` finds the map standing and leaves it, and a region returned to from a place of it is fitted from the same start (`regionView`), so both ways show one view. A page opened on a place is built with the place's own frame (`openingView`). Settled at `load` alone, Asia went nine degrees south under the reader, and Europe asked for its relief at two zooms, 430 kB in place of 140. Framed at `load` alone, the map drew the whole world first, and a wide window then asked for both zooms' tiles: 80 requests on Europe's page where the budget allows 58.

**The borders of the topmost regions stop at zoom 9** (`ROOT_BORDER_TO`, `useTileUrls.ts`): they answer a pointer over the world, and a map opened on a place asks for none of their tiles.

**From the whole world, no flight**: the fly-to effects for a region or division selection frame it at once when the map shows the whole world (`selectionDuration` in `useMapInteractions.ts`). That is `wholeWorldZoom`, the zoom the map opens on and returns to at a world view's root: 1, or more on a container wider or taller than the world at that zoom, so a wide screen shows no continent twice. A flight from the whole world crosses every zoom on the way, and the map fetches the vector tiles of each level the animation happens to render, so what a page opened on a region fetched depended on the frames it got: 71 to 122 requests across CI's Lighthouse runs of one build before #1842. The flight showed nothing but those tiles loading. From a region the selection still flies, since the movement says where the next region lies. A click on the map still flies too: it starts from the shape the reader clicked.

**Hover name fallback**: `metadataById` only contains current-level children. For ancestor/sibling regions, `hoveredRegionName` falls back to querying tile feature properties (`name` field) from context sources.

Context layers are hidden while the places have the map (`areRegionsHidden`, `RegionMapVT.tsx`; the toggle list is in `useMapFeatureState.ts`).

### Stale hover clearing

A native `mouseout` listener on the map container (`useMapInteractions.ts`) clears the hover when the cursor exits the map box. It runs before the row of the list the cursor went to is marked, as `mouseleave` would not (`maplibre-patterns.md` § react-map-gl onMouseLeave limitation). react-map-gl's `onMouseLeave` only fires when leaving interactive layers, which leaves hover stuck when the cursor exits through empty space.

### Region outline during exploration

A region that holds no regions has no *Regions* tab, so its map keeps the regions round it beside its places while none of them is open: Lower Austria lies round Vienna, is named under the pointer and is gone to by a press. A dot or a place's own outline answers before the region under it (`onAPlace`), and the open region itself answers nothing, so a dot just missed opens nothing. Its own outline is the open region's, as on the *Regions* tab.

Everywhere else, when exploring a region (viewing experience markers), fill layers, island layers, and context layers are hidden, but the `region-outline` and `hull-outline` layers remain visible in the map's ink for geographic context:

- **Leaf region** (no subregions), with a place open: only the selected region's outline is visible (1.8px, 0.75 opacity); sibling outlines are hidden (width 0)
- **Non-leaf region** (has subregions): all children outlines are shown (1.5px, 0.6 opacity), collectively tracing the parent boundary

Style configuration lives in `layerStyles.ts` — `regionOutlinePaint()` and `hullOutlinePaint()` both delegate to a shared `outlinePaint()` function that accepts an optional `ExploringParams` object. Visibility toggling lives in `useMapFeatureState.ts`.
