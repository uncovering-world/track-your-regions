# Addresses — a place a visitor can send

Every region, every experience card and every Discover list is a place, and a
place has an address. This is the grammar the app reads and writes, where it is
implemented, and the rules that keep it honest. The decision behind it is
[ADR-0034](../decisions/0034-a-place-has-an-address.md); the issue is #644.

## The grammar

| Address | What it names |
|---|---|
| `/` | Map, the default (GADM) world view, nothing selected |
| `/wv/5` | Map, world view 5 |
| `/wv/5/r/6737-europe` | Map, region 6737 selected |
| `/wv/5/r/6737-europe/e/1234-stonehenge` | Map, that region, card 1234 open in the explore panel |
| `/wv/2/r/7200-aargau/e/418-prehistoric-pile-dwellings-around-the-alps/p/35268-riesi` | …that object's part, Riesi, open on its own card in the object's place (#1271): `p` names the part's place, 35268 |
| `/wv/5?kind=5` | Map, no region: that kind's places across the whole world |
| `/discover` | Discover, the default world view — replaced at once by the first world view Discover can show, since the default owns no regions (#466) |
| `/discover/wv/5` | Discover, world view 5, the tree at its root |
| `/discover/wv/5/r/7100-malta` | Discover, the tree standing at Malta |
| `/discover/wv/5/r/7100-malta?kind=1` | Discover, Malta's UNESCO list open, the tree at Malta's parent |
| `/discover/wv/5/r/7100-malta/e/1234-stonehenge?kind=1` | …that list, with the card open |
| `/?wv=5`, `/discover?wv=5` | The form links carried before #644 — honoured, then rewritten in place |
| `/review` | The curator's review feed, nothing narrowed — a page rather than a place; see § The review page |
| `/review?sort=question&q=cologne&source=1,3&kind=held&region=6737&run=98&aside=show&row=waiting:126` | …that feed's whole working set: the order, the search, the `source`, `kind`, `region` and `run` filters, the set-aside batches shown, and the question open on the right — on the catalogue of 2026-09-07, Cologne Cathedral's held proposal from run 98 |
| `/review?region=6737&row=waiting:126&view=map` | The same questions on a map instead of listed (#2477), framed on the region, with the card of the question open beside it — see § The review page |
| `/review?view=crowded&crowd=7-9-square` | The review page's *Crowded cities* tab, open on Berlin's squares as Berlin's page shows them, in the crowded city's window; `&place=4412` opens one of them in its own circle — see § The review page |
| `/privacy`, `/legal-notice` | What the site records about a person, and who runs it (#1177): pages, not places, with nothing in the address |
| `/account#your-data`, `/account#delete-account` | The Account page, scrolled to that section once the account is read (`AccountPage`), where the privacy page leads |

Two rules decide where a piece of state goes:

- **Navigational identity is a path segment** — the world view, the region, the
  open card. Each names a resource, and a path is what a copied link is expected
  to mean.
- **View state the visitor set deliberately is a query parameter** — today the
  kind, `?kind=` (spelled `?cat=` until #819; the old spelling is still read, never written,
  and only in Discover, which is the only surface that ever wrote it). A filter does not
  identify a resource.

**The two modes ask for the kind at opposite ends of the tree**, and `namesAKind` in
`appUrl.ts` is the one rule both the parse and the build read. A Discover card opens inside
its kind's list, and that list is a list *of a region*, so the kind is meaningful exactly
where a region is named. On the map the kind names what the **world layer** draws (#910) —
every place of one kind across the whole world — and that layer exists only while no region
is selected: choosing one hands the map back to that region's own markers. So
`/discover/wv/5/r/7100-malta?kind=1` and `/wv/5?kind=5` are both canonical, and
`/wv/5/r/6737-europe?kind=5` is not: the kind is dropped there, in both directions.

**A part belongs to its card** (#1271). `p` is read only under an `e`, and `go` drops it from any write that changes the card without naming a part — opening another card, closing one, a folded card moving to its survivor — so one object's part is never named under another's address. Opening and closing a part's card are pushes. `p` is the part's place id, the id its pin carries (ADR-0232 decision 3), never a stored point's. A link written while `p` named a point's id is read as a place id like any other (`PointCard`): it is dropped like any other part the object does not show, unless the object shows a place under that number, whose card it then opens, since points and places are counted apart and the address cannot tell which was meant. A part the object's own pins do not hold (withdrawn, unread, or another object's) is dropped with a replace once that read has answered, in silence like a missing card.

`r` is *the region in question*. In Discover with a kind's list open it is the
region whose list it is, and the tree stands at its parent — which is exactly
the state a chip click produces, since chips sit on the rows of a level. Without
a list open, the tree stands at the region itself.

The default world view writes no segment: `/` and `/discover` are its addresses.
Discover cannot show it — it lists a world view's regions, and the default is
GADM's division tree, which owns none — so on Discover the reconciliation in
`useNavigation` picks, follows and keeps a selection only among the custom world
views while one exists (`worldViewsShownOn`, #466), and Discover's picker offers the same list (`worldViewsHere`): an admin opening `/discover`, or
carrying the default in from the map, lands on `/discover/wv/5` with a
`replace`, and `/discover/wv/1` reads as a world view the page cannot show. The
map is unchanged — the default stays an admin's first pick there — and the
place stays shared, so the map then shows the world view Discover chose.
GADM administrative divisions are **not** addressed at all — the built-in
administrative hierarchy is admin-only and appears in no visitor surface (see
ADR-0034 § Alternatives).

## Ids decide, slugs decorate

`6737-europe` is read as `6737`. The slug is for the person receiving the link,
and nothing rests on it:

- A segment is read as digits followed by either `-` or the end of the segment:
  `6737`, `6737-europe`. Everything after that first `-` is ignored. Anything
  else does not parse — `europe-6737`, `6737europe`, `abc`, `0`, `-3` — and is
  treated as absent, along with everything after it. The delimiter is what makes
  the rule strict rather than lenient: a bare `parseInt` would read `6737europe`
  as 6737 and quietly accept a segment nothing in the app ever wrote.
- When the object's name is known and the slug differs, the address is rewritten
  with `replace`. A link made before a rename still opens the object, and the
  address bar corrects itself with no round trip and no 404. The correction is
  written on the latest address `go` knows, and only while that address still
  names the object (`useAddressedRegion`, a function target that answers null
  otherwise, #2257): a name arriving after the reader's next step would
  otherwise put back the address they just left, a closed Discover list among
  them. The same hook's other two writes, a region selected in the app and an
  address degraded when its region is not there, build on the latest address
  too, and the degradation writes only while the address still names the
  region it asked for. The latest address is one for the whole app, not one
  per instance of the hook (`AppAddressProvider`, mounted inside the router in
  `App.tsx`, #2308): the header's switch to Discover and the navigation
  provider's slug correction write through two instances, and the second
  builds on the first even before React has rendered it. A card's slug is
  corrected the same way, on the latest address and only while it still names
  the card (`useExperienceContext`, `useDiscoverExperiences`): a part's card
  drops a part its object does not hold from an effect that runs before the
  correction's, in the commit that brings the list, and a correction built on
  the address that render held would write the dropped part back.
- `slugify` is NFD, combining marks stripped, lowercase, non-alphanumerics
  collapsed to `-`, trimmed, capped at 60 characters. A name with no Latin
  letters or digits (`Москва`, `東京`) slugs to nothing, and the id stands alone.

## History: push what the visitor did, replace what the app corrected

- **`push`** — selecting a region (from the list, the map, search, a breadcrumb),
  opening or closing a card, opening or closing a Discover kind list,
  switching world view from a picker, Map ↔ Discover in the header. Back undoes
  each of them.
- **`replace`** — the legacy `?wv=` redirect, slug canonicalisation, and every
  degradation below. None of these is a step the visitor took.
- **Nothing on hover**, and nothing on a map movement (the viewport is not in the
  address; see § What is not addressed).
- Writing the address the page is already at is a no-op, so a canonical rewrite
  is idempotent and a follow-effect that answers its own write cannot loop.

## Degradation is silent

A URL naming something the visitor may not see degrades to the nearest thing they
may, in place, with no error surface — the same 404-shaped silence a route's
world view `scope` gives. The address must not become a way to enumerate
what exists, and nothing personal goes in a URL.

| The address names | What happens |
|---|---|
| A world view that is hidden or gone | The existing world-view reconciliation replaces it; the region and card go with it |
| A region that 404s, or belongs to another world view | → the world view alone (`/wv/5`) |
| A card the region's list does not hold — hidden, rejected, elsewhere, of another kind | The `e` segment is dropped, once the list has answered and no tail holds it, once the tail has answered: a place a crowded city leaves out of the list is kept and opens in its kind's tail (`experience-map-ui.md` § A crowded city's tail, #2224, #2236) |
| A part its card's object does not hold — withdrawn, unread, another object's, or a stored point's id from before `p` named a place (#1271, #2652) | The `p` segment is dropped, once the object's own pins have answered (`PointCard`'s `onPointGone`) |
| A Discover card with no `?kind=` | `kind` is written in place from the place's own read, and that kind's list, section or tail opens the card or drops it (`useKindlessCard`) |
| A card a merge folded into another place (#1247, ADR-0086) | The `e` segment moves to the surviving place, in place — once the list has answered without it and the by-id read has named the survivor |
| A card that is a part of a serial site (ADR-0100, #1425) | The `e` segment moves to the site and `p` names the part, in place — the same read, answering `part_of`; a part that holds a kind of its own keeps its card (#1250) |
| A kind nobody knows | `?kind=` is dropped, once the kinds have answered — in Discover by `useDiscoverExperiences`, on the map by `useWorldLayer` |
| A segment that does not parse | Read as absent, and canonicalised away |

"Once the list has answered" is load-bearing in both rows, and it means a
*successful* answer: neither the empty list that stands in while the real one
loads nor a failed read is an answer about what a region holds, and treating
either as one would spend a shared link on a hiccup — and not give it back,
since the retry would read an address the card had already been taken out of.

**One asymmetry is a known consequence rather than a visibility rule.** Discover
reads a region *and its descendants* (`includeChildren: true`); map mode reads
the region alone (`docs/tech/experience-map-ui.md` § Shared state model). So a
card opened in Discover on an object that belongs to a descendant region, carried
to map mode by the header, is not in that region's list and is dropped by the row
above. The card closes and the region stays. Carrying it is still the right
default — it is the common case that works — and the alternative, dropping the
card on every mode switch, would lose the card that *would* have opened.

**A folded card is asked about, not dropped.** A link shared before a merge
names the place that was folded, and that place is in no list. So before the
`e` segment is dropped, the card the list answered without is read by id —
`useFoldedCard` (`hooks/useFoldedCard.ts`), from map mode's
`useExperienceContext` and Discover's `useDiscoverExperiences` alike — and
`GET /api/experiences/:id` follows `merged_into_id` to the place that stands:
an answer under another id moves the address there, with that place's slug; an
answer that names the site the card is a part of (`part_of`) moves it to the
site's card opened at the part's pin, so a link to the Temple of Karnak opens
Ancient Thebes at the temple — unless the place that stands holds a kind of its
own, which keeps its own card: once the Temple of Karnak is folded into the
Karnak Temple Complex of Places of worship, the link opens the complex, a part
of Ancient Thebes with a card of its own; a 404 drops the card as before; a read that failed leaves the address alone, for
the reason above. A card the list holds is never asked about, so the read costs
only a miss.

Every id in an address reaches only reads that are already bounded by
visibility, so the client learns nothing the API would not have said.

## The review page

`/review` is the curator's review feed, and it is a page rather than a place:
`review` is in `NOT_A_PLACE`, so `parseAppUrl` answers `null` for it and none of
the rules above about world views, regions and cards applies to it. What it does
have is a working set — the order, the search, the `source`, `kind`, `region`
and `run` filters, whether
set-aside batches are shown, and the question open on the right — and that is
view state a curator set deliberately, so it goes in query parameters by the same
rule Discover's `?kind=` does: [ADR-0034](../decisions/0034-a-place-has-an-address.md)
applied, by [ADR-0051](../decisions/0051-the-review-queue-is-one-list-of-dated-questions.md)
decision 5.

| Parameter | What it names |
|---|---|
| `sort=question` | The class-first order. `date` is the default and writes nothing |
| `q=cologne` | The search, trimmed and capped at 100 characters — the API's own limit for it |
| `source=1,3` | The sources, by id |
| `kind=arrival,refused` | The questions, in the API's words: every kind of the queue's schema (`QueueKind`, read from the generated client, so `held-periods` and `time-proposals` among them) but `waiting`, whose three gated kinds `arrival`, `held` and `contents` stand in its place, as the Question chip offers them |
| `region=6737`, `region=none` | A region and everything under it, or the objects in no region at all |
| `run=98` | The run that asked |
| `aside=show` | Show the batches this curator has set aside, which are otherwise out of the list. Picking a set-aside run in the Run chip turns it on with the filter, in one write: that chip counts its runs before the set-aside rows are dropped, so the batch it offers would otherwise be filtered to a list the page hides |
| `row=waiting:126` | The question open on the right, by the list's own key: a kind of `ROW_KINDS` (`components/curation/queueRowTypes.ts`, the list `RowKind` is read from) and the id |
| `view=map` | The queue's questions on a map instead of listed (#2477), written after `row`. `questions`, the list, is the default and writes nothing |
| `view=crowded` | The *Crowded cities* tab (#2282). `questions`, the queue, is the default and writes nothing; any other value reads as it |
| `crowd=7-9-square` | The crowded city's group open on that tab: its leaf region (`none` for places no world view places), its kind and its type where it has one (`crowdKeyOf`), so `none-4` and `12-7-bell-tower` read too. A type's words are separated by one space, written `+` as the search's are: Places of worship's holy sites in a region read `crowd=21-4-holy+site`. Read and written only with `view=crowded` |
| `place=4412` | The place of that group open in its own circle (#2358), by its membership in the group's kind: the circle a curator answers one place in. Read and written only with `view=crowded`. Alone, without a `crowd`, it is how a review card's *Squares around* and a curation dialog's kind open the tab (`crowdedPlaceUrl`, #2487): the tab reads the place's group and writes it in beside the place |

**The tab is a parameter, and keeps the queue's** (#2282). Opening *Crowded cities*
is a push, and the filters, the order and the open `row` stay in the address beside
it, so Back returns to the question the curator had open; the queue's read and its
selection are not keyed by the tab (`useReviewQueue`'s `filterKey`), so switching
reads nothing again, and the page writes no `row` while the other tab is open.
Picking a group is a push, and opens its region's list without a `place`; opening a
place in its circle, and returning to the list from it, are pushes too, so Back
steps from a church to Lazio's churches. A group the address names opens whether or
not the list of groups holds it (#2358): a group whose last arrival was answered
still has its region's list, and a link opens any group. The tab opening its first
group by itself, where `crowd` names none, is a replace, as `row` is; so is writing in
the group of a place a way in named alone, which keeps the place open, so Back from the
tab returns to the card the curator followed. Opening
*Questions* drops `crowd` and `place`. The tab's Region and Kind chips are not parameters: they
narrow a list of a few groups for the curator at the screen, and the group open is
what a link has to reopen.

**The map is the queue drawn another way, and keeps the queue's** (#2477). The
toolbar's *List / Map* switch writes `view=map` as a push, so Back returns to the
list, and the filters, the search, the order and the open `row` stay in the address
beside it. It is not a filter: the page takes it apart from the chips (`onShow`, not
`onChange`), so switching keeps the open row, and the queue's read is not keyed by
it (`useReviewQueue`'s `filterKey`), so switching reads no list again. A marker
opens its question by writing its `row`, as a click on a row does, and a question
past the loaded pages is read the way a link to it is (below). After an answer on the
map the selection moves on to the nearest open question rather than the list's next row,
still as a replace (`experience-map-ui.md` § The review queue on a map). A card's *Not sure*
on the map opens the nearest question not yet passed over, as a push, since the curator moved it. The camera is not a
parameter: a region chip frames the region by its stored `focusBbox` and
`anchorPoint`, and without one the map frames every point it draws, so a link to
`region=…&view=map` opens on that region. A crowded city's group is never read or
written beside `view=map`.

**The ticks are not a parameter** (#852). A curator can tick many rows and answer them
at once, and the ticks are deliberately transient — component state, cleared when a
filter or the search changes, never written to the address. The filters, the order and
the open row name a *list* and a *question*, which a link should reopen; a set of ticks
names work in progress, which a link must not replay onto whoever follows it, and Back
through forty ticks would be forty steps. They survive *Show more* (the rows stay, the
ticks stay) and a reorder, and go with a notice when the list they were made against is
replaced. "All N matching these filters" is the one selection the address *does* describe,
because it is exactly the filtered list — and it is walked through the queue's own
filtered read — the first page after every answer, and past a page holding nothing
untried by the queue's own cursor — rather than sent as keys.

The address in the table at the top of this page is a real one as of
2026-09-07: `waiting:126` is Cologne Cathedral, which run 98 asked about by
proposing its inscription criteria, and `q=cologne` and `kind=held` are two of
the ways a curator reaches it.

`parseReviewUrl` and `buildReviewUrl` sit in `appUrl.ts` beside
`parseAppUrl`/`buildAppUrl` — a sibling grammar rather than an extension of it:
no path segments, and every word is one `GET /api/experiences/review/queue`
already reads. `row` is read too, once: the first page of a list the address opens
asks for the page that holds it (below).
They are in the same module for the same reason the first pair is, with a
round-trip test of their own.

**`row` carries the list's word, not the API's**, and the two differ in exactly
one: a conflict row's key is `conflicts:88`, while the filter for that same
question is `kind=conflict`. They name different things — a row on the page, and
a kind to filter by — and matching the API's word in `row` would write an address
the page can never find.

**The second door.** `useReviewAddress` is to this grammar what `useAppAddress`
is to the other: `{ address, go }`, `go` merging `next` over the current address
and doing nothing when the result is the address the page is already at. It reads
that current address through a ref, for the reason `useAppAddress` reads through
one — `navigate` puts the new URL in the address bar at once while React
re-renders through a transition, so two writes made in one gesture (setting the
search text and clearing the selected row) would otherwise both merge onto the
URL of the render before either, and the second would undo the first. Only a
navigation from *outside* — Back, a fresh entry, the page loading at a new
address — overrides what `go` last wrote.

**`next` may also be a function of the current address**, and for the same
reason: the ref fixes what a patch is merged *onto*, not what it is computed
*from*. A filter chip toggles one id out of the list the address holds and its
menu stays open, so a second tick reported before React has re-rendered — the
location update lands in a transition — computes its array from an address that
never saw the first, and `source=2` replaces the `source=1` the curator had just
asked for. A function is resolved against the same current address the result is
merged onto, so a relative write always builds on the write before it. Absolute
patches stay the common form; only a change that reads the address to compute
itself needs the function.

**Push what the curator did, replace what the page corrected**, as everywhere
else here. A question opened from the list, a filter, a search, the order and
showing the set-aside batches are pushes. A change that names a different list
clears `row` with it — the question was chosen out of a list that no longer
exists — while the order and showing the set-aside batches keep it, because the
question stays in the list either way. The selection moving on by itself once
a question is answered is a replace: Back must not have to step through a
correction the page made for itself. Setting a batch aside writes no address
at all — it is work put down rather than a view of it, and the filter stays
where the curator left it.

**Degradation is silent here too.** A value that does not parse — `region=europe`,
`row=conflict:88`, `kind=nonsense`, `crowd=berlin-9`, `place=rome` — reads as absent and the rest
of the address still applies; `view=crowds` opens *Questions* as a list. The leniency runs on into the endpoint the address is asked with:
a filter word the server's vocabulary does not know is dropped rather than
answered 400, and a `cursor` it cannot read opens the first page.

**A `row` opens the page it is on** (#843). The first read of a list the address
opens sends the row as the queue's `row` parameter, in the server's words
(`serverRowOf`: the page's `conflicts:88` is the server's `conflict:88`), and the
keys phase opens that page one key before the row — the row on screen with the
one above it for context, *Show more* paging on from there. A link into run 98's
batch of 1 255 lands on Cologne Cathedral wherever in it the cathedral sits. Only
the first read carries it: a curator clicking another row re-reads nothing. The
page that answered says where it began (`paging.from`, the exact key of its first
row when anything listed comes before it), and a refetch after an answer reads
the list again from that key rather than from the row — the row the link named is
usually the one just answered, and read again at it the list would open at its
top, away from the question after it. Once every question from that key down is
answered, the page read there holds nothing and the list is read from its top
instead, rather than calling the queue empty. While the list starts past its
top, a day heading counts nothing, since the rows above are not loaded, and a
*Show the questions above* line over the first row reads the list from its top.
A link followed into the open page names a row the list may not hold: a row it
does not hold opens the list there the same way (the row the list was opened at
is part of its query key, `useReviewQueue`), while a row it holds is a click and
reads nothing. A row the
filters leave out — answered by somebody else, outside a chip — anchors nothing:
the list opens at its top, and the row in the address is replaced by the first
row of the list, which is how the address bar says so.

**An answer that moves its row keeps the card** (#1779). A row is dated by its
newest question, so answering that one can sort a place that still holds an older
question past the pages loaded: the Hermitage's Art Museums question from run 177
put it under today, and its Archaeology question from run 169 dated it 16 October
once the first was answered. The re-read then no longer holds the selected row, and
the list alone cannot tell answered from moved. One read anchored at the row asks
the server (`useReviewQueue`'s probe). If the row is still there, the list is read
again starting at it, the way a link opens one, and the card stays in front of the
curator. If it is not, it was answered, and the page moves to the question that took
its place, as before. While that read is out (`settling`), the page holds the
selection and keeps the card mounted under its key, so what the curator typed into
it survives. Only a first page read *at* the row answers the question by itself. A
linked list re-reads from the key it began at, which a re-dated row can have left,
so it asks too, and is re-read at the row when the row is still there. A probe that
answers after the curator moved to another row or filter is dropped, and *Show the
questions above* does not ask: the curator asked for the top.

## Where it lives

| File | What it holds |
|---|---|
| `frontend/src/utils/appUrl.ts` | The grammar: `parseAppUrl`, `buildAppUrl`, `legacyRedirect`, `slugify`, `slugsOf`. Parse and build side by side — and the review page's sibling pair, `parseReviewUrl`/`buildReviewUrl`, with `isFilteredReview` for the one list of narrowing parameters |
| `frontend/src/utils/appUrl.test.ts` | Its tests, including the **round trip** — state → URL → state for every shape, both grammars |
| `frontend/src/hooks/useAppAddress.ts` | The one door: `{ address, go }`. `go` builds, no-ops on the current address and on a function target that answers null, pushes by default and replaces when asked; keeps the slugs already in the address for ids a write leaves alone; performs the legacy redirect. `AppAddressProvider` keeps the latest address `go` wrote once for every instance under the router; a hook outside it keeps its own |
| `frontend/src/hooks/useReviewAddress.ts` | The second door, for `/review`: the same `{ address, go }` over the review grammar, with the same ref discipline, pushing what the curator did and replacing what the page corrected |
| `frontend/src/hooks/useAddressedRegion.ts` | The selected region: the object, the ancestors read that restores and completes it, the follow, the degradation, the canonical rewrite |
| `frontend/src/hooks/useNavigation.tsx` | The world view: reads it from the address, writes it with `push` / `replace` / `none` per case |
| `frontend/src/hooks/useExperienceContext.tsx` | Map mode's open card and open part, derived from the address, and the arrival the list focuses |
| `frontend/src/hooks/useDiscoverExperiences.ts` | Discover's level, kind, card and part, all derived from the shared region and the address |
| `frontend/src/components/regionMap/useWorldLayer.ts` | The map's world layer: whether it is drawn, and the kind it draws (from the address, degraded there) |
| `frontend/src/components/Header.tsx` | Carries the place across Map ↔ Discover |

Nothing else reads `useSearchParams` or calls `navigate` for app state. The
review feed's own state goes through the second door above, which reads
`useLocation` and writes through the same `navigate`; the remaining
exceptions are not app state at all: `AuthCallbackHandler` (`code`, `error`) and
`LetterLink`, the page of a letter's link at `/verify-email` and `/reset-password`. It
reads the letter's `token` from after the `#` (or the `?` of an earlier letter) and takes
it out of the address at once.

**Adding a parameter**: add it to `AppAddress`, to `parseAppUrl` and to
`buildAppUrl`, and to the round-trip list in the test — or, for the review feed,
to `ReviewAddress`, `parseReviewUrl`, `buildReviewUrl` and that pair's own
round trip. The test is what stops a parameter being added in one direction only
— the failure mode a single module exists to prevent.

## What the address enables

- The document `<title>` names the place — `useDocumentTitle`, wired by
  `MainDisplay` and `DiscoverPage` — so share previews and history entries read
  it. (Open Graph tags need a server-rendered head and are not here.)
- A card offers its own address to send (#1192): *Share* on Map mode's card (`ShareButton`, `components/shared/`) hands `navigator.share` the address and the place's name, or copies the address and says "Link copied" where the browser has no share sheet. The address is built by `cardUrl` in `utils/appUrl.ts` — the page's region, the card's id and slug, no part, never the viewport or anything personal (§ What is not addressed) — and the button is not offered where the page names no region of a world view, since no address there could name the card. A cancelled share says nothing; one that fails otherwise says "Could not share" and offers *Copy link* as a fresh click, because the sheet has spent the click's activation that Safari's clipboard asks for.
- Focus lands in the card a link named, once it opens: `ExperienceList` focuses
  the arriving row, so a keyboard or screen-reader visitor is put in what the
  link named rather than at the top of the page. The group holding that card
  opens for it, too, where the reader had folded it — a card inside a folded
  kind is not open, whatever the address says (`expansionForSelection`, #592). And the row
  is brought into the list's window even when it sits far down that group: the
  list is windowed, so a row outside the first screen is not mounted and cannot
  open until it is scrolled to, which the list does once the row's index is
  known (`useListScrollAnchor.ts`, #917).
- A name typed in the navigation pane is a way *into* the grammar: a search
  result writes the whole address in one `go()` — world view, region, card —
  and the region it names is the smallest one holding the object in the world
  view already open. The search never writes another world view's address; see
  [ADR-0042](../decisions/0042-a-search-answers-about-the-catalogue-and-opens-where-the-reader-is.md).
- The smoke specs open the fixture region directly (`/wv/9001/r/9001`), and
  `addresses.smoke.spec.ts` covers the deep link, the canonical rewrite, Back,
  the legacy form and the silent degradation; `places.smoke.spec.ts` opens a
  part of the fixture's Testland Walls under its place's address, steps to the
  next place, and drops a `p` naming no place of the site.
- The performance lane loads a region page and a card page as well as the map view and
  Discover shells (#669, `docs/tech/performance.md` § The region and card pages); #646 and
  #647 build on the same addresses.

## What is not addressed

- **The map's viewport.** `?map=zoom/lat/lng` (the OSM and OpenLayers
  convention), written with a debounced `replace` after a deliberate pan or
  zoom, is the intended shape and is deliberately a separate change: it is
  transient view state with its own write path, and it belongs in the query
  string rather than the path. A deep link with no viewport lands on the
  object's own `focus_bbox`/`anchor_point`, exactly as a click does.
- **GADM administrative divisions**, per ADR-0034.
- **Anything personal** — visited state, user ids, the year the lists are read
  as of (#2653: a trip's date, held in the tab's memory by `pastYear.ts`, so a
  link to Peru opened from a traveller's trip to 1980 opens today's Peru).
  URLs travel through referers, logs and chat. The one exception is `q` on the review page: it is the sole
  free-text parameter the app writes to an address, but it is a curator's
  search over the catalogue's object names, on a curator-only page, capped at
  100 characters and trimmed — view state by this rule, not personal data, since
  a name a curator types is a name the catalogue already publishes.
