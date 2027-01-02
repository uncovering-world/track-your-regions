# Catalogue checks

**Admin panel → Catalogue Checks** asks the live database whether the catalogue
still means what the product says it means, and answers with a report a person
can act on. It is the only lane in the repository that looks at **rows** rather
than at code.

Everything else watches the source. `npm run check` reads it, Semgrep and Trivy
read it again, the schema specs read the SQL files as text, and the
E2E smoke drives a browser over a fixture. None of them can see a defect that
writes wrong rows into a database that is otherwise healthy — which is how the
catalogue held a withdrawn point for Bilbao Fine Arts Museum whose replacement
stood 1.2 cm away for nine days, with every sync run reporting `success`
(#543). A withdrawal plus an arrival is an ordinary outcome; only the two rows
together are wrong.

It is a **screen** and not a command, and ADR-0032 decision 6 says why: an
admin starts runs in the panel and reads their outcome there, and asking them to
open a terminal to learn what the catalogue holds would hand a product role a
developer's tool.

A check finds rows that contradict each other or the product's rules. A question
the catalogue already puts to a curator is the review queue's, never a check's:
a count of open questions would only repeat the queue, and on a database whose
curation starts from nothing it would turn the panel red for work that is not a
defect. So no check lists the near pairs nobody has answered, which the queue asks
as one card per group (`reviewQueueMergeProposals.ts`), nor a point near another
region, which the border ask asks (`borderAskPredicates.ts`, ADR-0254). A point
farther from the line than the ask reaches stands where GADM's line puts it, and
a line drawn off there is the extraction project's to redraw (ADR-0254 decision 6, #3045;
#3064).

## A rule is absolute; the catalogue is not

Each assertion is a claim that should hold — a place is not stored twice, an
object a reader is offered has somewhere to go. The catalogue does not hold all
of them today, and never will hold all of every rule added from here. Measured
on the dev catalogue on 2026-08-24: 28 objects a reader is offered sit in no
region at all, 173 offered places carry no region row, and 2911 pictures are
displayed with nobody credited — 407 by 2026-09-02, 330 objects and 77 works, once
ADR-0043 had replaced the World Heritage portal's photographs with credited Commons
files and museum runs had written the works' credits.

So the rule stays at zero and the debt is recorded separately (ADR-0032):

- **Accepting** a number records what that assertion returns *now* as the debt
  this catalogue carries, with who accepted it and when. The number is measured
  by the server as it records it — the browser sends an assertion's id and
  nothing else.
- A count that **stands still** is reported as carried and asks nothing of
  anybody.
- A count that has **grown** is what the page leads with: something is writing
  those rows now, rather than a backlog somebody already knows about.
- A count that has **fallen** says so, so work that fixed something is visible
  and the number can be accepted again lower.
- An **invariant** nobody has accepted a number for reports everything it finds
  and counts as needing a person. That is the honest state for a rule that has
  not been answered for, and the moment to choose between fixing it and carrying
  it. A `watch` never counts, accepted or not: its rows are legitimate, so there
  is nothing to answer for and no way to accept it.

One assertion is accepted at a time, on purpose: a single control that accepted
everything would make the run where somebody answers for a newly added rule also
the run that re-baselines a regression standing beside it.

The numbers live in `data_assertion_acceptances` in the database they describe,
as a ledger — one row per acceptance, never updated, the newest per assertion
being the number in force. A dump restored elsewhere therefore carries its own
accepted debt, and a fresh checkout of the code inherits none.

## What is asserted

| Area | Assertion | Kind |
|---|---|---|
| places | An object offered to readers with no place a reader can see | invariant |
| places | Visits recorded against a place no reader-facing read offers | watch |
| places | A closure with no end that nobody has checked for six months | invariant |
| places | A World Heritage site with an outline far larger than the property | invariant |
| places | A World Heritage site with an outline far smaller than the property | watch |
| places | Two sources whose outlines of one place disagree | watch |
| places | A World Heritage site OpenStreetMap only groups, with no outline | watch |
| regions | An object offered to readers that no region holds | invariant |
| regions | A place whose outline lies away from its point | invariant |
| regions | A place whose line lies away from its point | watch |
| regions | A place whose regions no longer match where it lies | invariant |
| regions | A region framed as the whole world while its geometry is not | invariant |
| regions | A region whose anchor point is more than 500 km from its own geometry | watch |
| regions | A parent region whose geometry covers less than nine tenths of what its children hold | invariant |
| regions | A region with no geometry, in a world view whose geometry has been computed | invariant |
| regions | A world view visible to everyone holds a region with neither divisions nor an outline | invariant |
| regions | A display rung drawing holes its source has not, or missing pieces its source has | invariant |
| boundaries | A division stored as a leaf while divisions hang beneath it | invariant |
| boundaries | A division holding a single source polygon while divisions hang beneath it | invariant |
| objects | A work names several makers in an order nobody has confirmed | watch |
| objects | A public-art row admitted with a class the rule refuses | invariant |
| objects | An archaeology site standing on the same ground as a World Heritage row | watch |
| objects | A work no place a reader is offered holds | watch |
| objects | Places no kind offers that hold a famous work no kind shows | watch |
| pictures | A stored picture on a host whose terms do not let us show it | invariant |
| pictures | A picture shown with nobody credited | invariant |
| coverage | A place or work travellers are sent to, well known by its kind's own rule, that the kind does not offer | invariant |
| coverage | A place a kind offers in a surveyed region that no guide names and a person judged not worth a visit | invariant |

**A work no place a reader is offered holds** (`workAssertions.ts`, #1444) is
what a refusal by one kind can take from every kind. A work is shown only on the
card of a place that holds it, so a museum its kind refuses takes its works with
it unless another kind holds the museum. On the development catalogue on
2026-10-13 that was the Venus of Willendorf and the Venus of Galgenberg, both at
the Natural History Museum, Vienna, which Art Museums refused as no art museum.
It also listed the Venus of Dolní Věstonice, the Shigir Idol and the East Side
Gallery mural. It is a watch rather than an invariant, because a work a museum
gave back is rightly on no card, and the Battle of Anghiari, lost since the
sixteenth century, is held by no place. A work waiting for a curator's read is
left out, and so is a work a reader reaches as a place of its own (an offered
membership under the same item). Each row names the venues that hold the work,
which is where the refusal that lost it is found. A work a kind refused as held at a place
another kind admits is taken by that kind's next run (ADR-0102), so it leaves
the list then; what stays is a work whose place no kind admits.

**Places no kind offers that hold a famous work no kind shows** (`workAssertions.ts`,
#1821) sees what the rule above cannot: a work no kind ever wrote. The place pass
reads the works of every works kind once (§ A works kind is a classifier over the
gather of works in `experiences.md`) and keeps where each work at 18 Wikipedia
editions or more lies, whatever any kind then shows of it
(`workbench.gathered_work_venues`, written by `places/gatheredWorkVenues.ts`, every
venue its collection and location statements name, replaced whole by each pass).
The check reads it at 22 editions, the Art Museums line, and lists one row per
place no kind offers, with the works it holds that no kind shows on a card and
that are no place of their own. A venue that is a town or an administrative area
(`Q486972`, `Q56061` in the subset's class closure) is where a statement put the
work, not a place to visit, and is left out: Munich for the Carmina Burana, France
for Monet's *Water Lilies*. Measured on the development subset on 2026-11-04, 22
places: the Beinecke Library (the Voynich manuscript), Trinity College Dublin's
library (the Book of Kells), the National Library of Sweden (the Codex Gigas), the
British Library (the Codex Sinaiticus, the Lindisfarne Gospels), Prague's Old Town
Hall (its astronomical clock), the Bavarian State Library (the Carmina Burana) and
the Courtauld (*The Card Players*) among them: libraries and a gallery no kind is
drawn to hold. A few rows are where a statement names something that is not a place to
visit (Mons Hadley for *Fallen Astronaut*, the old Cotton library for the
Lindisfarne Gospels). Each property is read by the placement's rule: its preferred
values where it has any, and nothing of a work whose current whereabouts are
unknown (#868), so a former holder is not named as holding a stolen work. A watch: a row is a kind's gap or a place a curator could add. Empty
until a place pass has read works.

**A stored picture the product may not show** is ADR-0043's own invariant over
live rows: every `image_url` names a Commons file or a file we host, because the
World Heritage Centre's terms do not let this product draw its photographs and
every writer refuses any other host since. What it catches is the past — 1260
rows carried `whc.unesco.org/document/<id>` on the day the rule landed, and a
database restored from before it carries them still. Such a row draws nothing
(the rendering side refuses the host), so nothing is shown wrongly; what is wrong
is an empty frame over a stored value nothing will ever draw, and the remedy is
one button, *Fix pictures* on the source's card in the sync panel, which the
sentence names rather than a run. It reads the host and file-type lists from
`urlSafety.ts` rather than spelling them twice, and asks all four arms of the
rule — host, Commons path on the upload host, not a `/wiki/File:` page, a
picture's extension — so that the two picture assertions partition the rows: a
Commons PDF is a picture the product may not show, not one nobody is credited
for. `picture-with-nobody-credited`
narrowed alongside it to pictures that are actually drawn — before that, every
row still carrying the portal's photograph read as a photograph on show needing
a photographer, and sent an admin to a run that could not have fetched one.

`work-makers-unconfirmed` is a watch and the first one whose *kind* is the whole
point. A work often has more than one maker and the catalogue now stores every one
(ADR-0040), but the source states who and not in what order: SPARQL exposes no statement
order, and the query the pool actually sends answers in reverse of Wikidata's own. So the
stored order is nobody's judgement, no screen claims one of them leads until a curator
makes it, and this is the count of decisions outstanding. It reads zero on a gated
catalogue that has never published one of these, which is not the same as nothing to do: a
run may not rewrite a visible work's attribution ([ADR-0037](../decisions/0037-a-part-field-readers-see-is-held-like-the-objects.md)),
so the second maker arrives as a held proposal and the row holds one name until somebody
publishes it — museum run 79 filed 22 such proposals and moved this count not at all. What
is waiting there is the queue's own question, counted on the gate's panel; this assertion
begins where that one ends. It is expected to rise as those are published and to come down
as attributions are read — a curator answers it through the work edit endpoint, whose claim on `artists` takes
the row out of the count and stops the next run reordering it. **One row per work**, not
per pair of makers — a work naming six of them is one decision, and `maker_count` says how
big a decision. A work naming two counts as much as one naming six: the question is whose
attribution a person has looked at, not whether a screen currently depends on the answer.
Works nobody has passed are left out, since a `pending` row is invisible and the first
thing a curator does with it is decide whether it belongs at all — their makers *are*
stored in full, the hold protecting a visible row and an arrival having nothing to
protect.

`archaeology-site-twin-of-a-world-heritage-row` is the second watch whose *kind* is the point.
A place two kinds hold is two rows and two pins today, which ADR-0058 decision 6 states
deliberately: nothing is refused for being in another kind, and what a traveller is owed is that
each list holds what its name says. 273 of the 1,130 sites the Archaeology world tier draws from
carry a World Heritage id of their own (measured 2026-09-13), so Troy, Petra, Chichen Itza and
Delphi are each two pins until #755 merges them into one place with two memberships. The number says how much that merge has in front
of it — and it says, before anything else would, when a run has started admitting rows it did
not: a site door that began taking the components of every serial World Heritage site would show
as a jump here. A hundred metres is the distance the places rules already call "the same spot"; the
kind is asked of the membership (#819), because Archaeology gains a second source the day its
regional tier lands. The distance is to the pins the World Heritage row shows, its leaves' included
(`whole_leaves.offered`), since a serial site has no pin of its own (ADR-0210), and a site already
the row's part is the merge done and not counted.

`listed-with-nowhere-to-go` is the failure ADR-0025 decision 5 exists to prevent: a list entry
with no pin, in a product where the list and the map are two views of one set. A place a reader is
shown is drawn at its pin, and a whole at its leaves' pins (`pinsShownSql`, `db/placePins.ts`), so
two routes reach it: a serial site, which has no pin of its own, whose parts are all unread or all
turned down while the site is published, and a place that holds no coordinate, outline or line at
all. Each row says how many places a curator in scope sees on it (the leaves `pinsShownSql`'s
`pinned` reading lists, unread ones included), so "publish what is waiting" reads apart from
"nothing is there".

`visits-on-places-no-reader-is-shown` is a **watch** rather than an invariant, and ADR-0022 is why: a
traveller who stood somewhere stood there, and the record cannot depend on a
source still listing the place. A row is a place ticked that a reader may not claim
(`placeOrPartOfferedSql`) or that shows no pin, its own or its leaves'. Those rows are legitimate, so the count is a
number to watch and the panel offers no way to accept it. It is grouped by place
and never reads the person — who went where is not an admin's business here.

The first region assertion, `held-by-no-region`, lists the places no region holds: such a place
cannot be browsed to at all. It is debt today, and reading the rows as a traveller says why —
Aldabra Atoll, the Great Barrier Reef, Cordouan Lighthouse in the Gironde estuary, four of the
D-Day beaches. Water. A boundary set built from land polygons has nowhere to put them (#470), and
a coordinate a few metres outside a coastline has the same problem for a different reason (#469).
A place is placed by its ground (ADR-0232 decision 5): a serial site's part is a place, and this
check asks it as one.

Placement now takes the nearest leaf itself where the call is easy: within
25 km of the place's ground, its coordinate, its own outline or its line, with no
other leaf within 1.5 times that distance (ADR-0207, ADR-0252,
`experiences.md` § Region assignment), so the Island of Gorée, 14 m from Dakar
with the next region 28 km away, is in Dakar. An outline mostly at sea is placed
by the land it covers, the Great Barrier Reef in the coastal leaves of Queensland,
and a line by its ends as well, Confederation Bridge in New Brunswick and Prince
Edward Island. What the first of the pair lists
is what that rule leaves, and it still says where a curator would put the object
(`unplacedAssertions.ts`, #469). For every world view some placement has
written into, its row names the nearest leaf within `SUGGEST_WITHIN_M` (30 km)
and the next leaf within it, each with its distance on the sphere, and the rows
come nearest first. The nearest region is a suggestion and decides nothing: a curator adds the
object to the right region by hand, and the row leaves the list. The next region is what left the row here: the
Øresund Bridge is 3.1 km from Copenhagen and 4.5 km from Skåne, and belongs to
both. Its line, read from OpenStreetMap at the next layer build, places it in
both (ADR-0212); a place with no line, such as the sunken city of Heracleion,
stays on the list, as do the Pylons of Messina, the Severn Tunnel's coordinate and
Nagore Dargah, each as near two leaves. A point
farther than 25 km from every leaf is the open ocean (#470): Malpelo's nearest leaf,
355 km off, is in Panama, and the island is Colombian. The row's suggestion is measured from the pin.
Measured on world view 5 on 2026-10-18: 33 objects in no region, 28 with a
suggestion, and the statement takes about 1.5 s; the rule places most of them.

`outline-away-from-its-place` (`outlineAssertions.ts`) lists every source's
outline of a place that lies more than 1 km from its point, the one the place
shows or not (`record_geometries`, ADR-0232 decision 2; `outline_reaches_place()`,
the test placement asks before an outline places anything). The point is the
place's coordinate, else the one it would take back (`place_reference_point()`).
A place whose outline a curator removed or replaced is answered, and no check
that asks whether an outline is right lists it, here or below (ADR-0354).
It places nothing, but it is drawn while it is the one shown. An outline whose object carries the
place's own name is not here: the place stands on it, at any distance
([ADR-0352](../decisions/0352-a-place-stands-on-the-outline-that-carries-its-name.md), `experiences.md` § A place's own outline).
What is left is an outline of another name or of none, one the place does not show, or one of a place
whose point a curator set. A row says that one of the two is wrong, not which:

| What is wrong | For example |
|---|---|
| The outline: one piece of a serial or long place, under the piece's own name | a tower of the Limes Tripolitanus; Sossusvlei for the Namib Sand Sea |
| The outline: another object under the place's item | a temple of Metaponto for the Tavole Palatine |
| The point; the object carries the place's name in a spelling the catalogue does not hold, or no name | El-Lahun as *El-Lahuun*; the tomb KV17 |

`line-away-from-its-place` (`outlineAssertions.ts`) is its sibling for lines,
and a number to watch. It lists every source's line of a place, shown or not,
that lies more than 1 km from the place's point (`LINE_AWAY_AT`), or more than
100 m (`SHORT_LINE_AWAY_AT`) and farther than the line spans end to end. The
point is the one the outline check measures from: the place's coordinate, else
its reference point. It is never the pin, which stands on the place's own line.
The distance is to the nearest piece of the whole line, on the spheroid. The
Moscow Ring Road's point is 1 m from the road and 14.9 km from its centre. The
Lake Pontchartrain Causeway's is 16 m from the deck and 20 km from its nearer
end. Neither is listed. The span names a short piece below 1 km: Bolshaya
Pokrovskaya Street's 123 m of street lies 774 m from its point, where the rest
of the street is missing from the source. A line spanning 1 km or more is named
only past 1 km. A place with no point is not measured.

A line within 5 km still stands for its place (`line_reaches_place()`, ADR-0218
decision 6), and the check moves nothing. Each row is a look at which of the two
is wrong: the point, or the line, which may be another object or only a piece
of the place. Pons Sublicius's line is the modern bridge, 639 m from the
ancient one. Measured on the development catalogue on 2026-12-20 (#3163):

| Lines | Over 100 m | Over 500 m | Over 1 km | Over 2 km | 99th percentile | Listed |
|---:|---:|---:|---:|---:|---:|---:|
| 1,790 | 80 | 23 | 7 | 3 | 628 m | 19 |

The seven over 1 km are Puclaro Dam, the Channel Tunnel, Vushtrri Stone Bridge,
Morbe Dam, Gangapur Dam, the Venetian Causeway and Idukki Dam. The twelve below
are each shorter than their distance, from Ipo Dam's 203 m line 905 m away to
Cedar Covered Bridge's 38 m line 122 m away. The statement takes under a second.

`outline-over-the-inscribed-area` (`outlineAssertions.ts`) lists every
source's outline of a World Heritage site, shown or not, that covers more than
three times the area the property was inscribed with
(`record_heritage_inscriptions.area_ha`, `outline_over_the_property()`): the outline
is then most likely a protected area, an island or the grounds around the property, which is
never a place's outline (ADR-0218 decision 6), and the same function keeps it
from making the site an area (ADR-0239). On the development catalogue
Archaeology's outline of Mount Carmel held 36.6 times its inscribed caves,
Bet She'arim's 6.2 times and Copan's 4.1 times: 3 of the 94 sites with an
outline then; the area OpenStreetMap tags with Mount Carmel's number is the
caves' 1.6 ha, which the site shows once the layer is read. A developer looks at
the object the outline was read from; no source gives a buffer zone apart yet.

Read by cause on 2026-12-26 (#2765), 21 rows, and none is the check's own fault:
14 are a protected area or an island larger than what was inscribed (Nahanni,
Simien, Anticosti), 4 the grounds or the town around a small property (Lumbini,
the Fagus Factory), 3 Archaeology's match of the park around the site (Mount
Carmel, Bet She'arim, Copan). OpenStreetMap maps no smaller object for the
property, or tags the larger one with its number, so a row leaves only as the
map there changes.

`outline-under-the-inscribed-area` (`outlineAssertions.ts`) is its mirror and a
number to watch. It lists every source's outline of a World Heritage site, shown
or not, that covers under a tenth of the inscribed area (`UNDER_THE_PROPERTY`).
The outline is then most likely one object of the property that carries the
property's number. The Saint Catherine Area, inscribed with 60,100 ha and Mount
Sinai, is outlined by its monastery's 0.3 ha. Pontcysyllte's aqueduct and 18 km
of canal are outlined by 0.1 ha. The outline stays the site's, since it is still
ground the property holds. A floor in the area rule would turn the historic
centre of Venice (45 ha of its lagoon's 70,176) into one arbitrary point (#3036).
The fix is the property's own boundary (#2814) or its parts. On the development
catalogue on 2026-12-14 the check lists 100 outlines of 81 sites.

Neither check reads a site whose own areas do not fit each other
(`areasAreYardstickSql`, #2811): an area with a slip in it proves nothing about
an outline. `world-heritage-areas-do-not-add-up` (`heritageAreaAssertions.ts`) is
the number to watch that lists those sites, one row each with its plainest cause:

- a part larger than the property: Monte Albán, given 400,000 ha of 4,375;
- a part given exactly the property's area: the Jesuit Block of Córdoba;
- parts that do not add up to the property within a tenth: the Rainforests of the
  Atsinanana, at 3.4 times it;
- parts with areas in a property that has none: the Works of Antoni Gaudí.

The parts' areas are Wikidata's, copied by hand from UNESCO's pages, so a slip is
corrected there and the next World Heritage run reads it. The rule is stated in
`docs/tech/experiences.md` § A site's history on the lists. On the development
catalogue on 2026-12-22 the figures the first run will write put 20 sites on it.

`outlines-disagree` (`outlineAssertions.ts`) is a number to watch: the pairs of
two sources' outlines of one place that share less than half of the land they
hold between them (`OUTLINES_AGREE_AT`, the intersection over the union on the
spheroid), as Copan's dig against its property once both are held. The place
shows one of them, the first source in display order unless a curator chose,
and no question asks about the other (ADR-0232 decision 2): how often this
happens once the outlines are refilled decides whether they need one.

`outline-only-in-a-site-relation` (`outlineAssertions.ts`) is a number to watch
too: the World Heritage sites that hold no outline while OpenStreetMap carries
their number only on a `type=site` relation, which groups the site's objects
and draws no area itself (ADR-0233 decision 2), and none of whose members is an
area. The layer keeps a site relation's area members whole, and a site with no
area of its own is outlined by them (#2742): Bremen's Town Hall and Roland by
the Town Hall's multipolygon and the Roland's way. What the check names is a
relation of lines and points only, as the Old Town of Galle's two ways or
Vieux-Québec's walls drawn as 36 ways: a mapper's to draw, not a rule's to
read. It named 180 sites on the development layer on 2026-12-02 and 49 on
2026-12-13, before the members were kept whole, and 8 on 2026-12-14 (layer
build 105): Tyre, the Statue of Liberty, Kulangsu, Stevns Klint, Meknès,
Vieux-Québec, Bat and Galle. Like the outline, it leaves out only a site the
list gives components to: a part by a Wikidata statement does not make a site
serial (ADR-0242 decision 1).

`part-outline-held` (`outlineAssertions.ts`) is a number to watch as well: the
parts of serial World Heritage sites that hold no outline because the area that
would be theirs is no single part's to take (ADR-0242 decision 4,
`PART_OUTLINES_HELD_SQL` in `services/sync/osm/partOutlines.ts`). Each row names
the part, the object and why: `several`, an area holding the pins of several
parts, as Pompeii's way 26707240 holds the Villa dei Misteri's, or naming the
part by two ids and holding another's, however far; or `far`, an area
carrying one of the part's two ids over 1 km from it, as way 169651622 carrying
one of Cité de Rimbert's; or `wide`, an area a rule would give the part but for
covering over fifteen times the area the part itself was inscribed with
([ADR-0288](../decisions/0288-an-object-over-fifteen-times-a-parts-own-inscribed-area-is-not-the-parts.md)),
as the lake around the Keutschacher See's pile dwelling. On a copy of the
development catalogue on 2026-12-22, 8 parts are `wide`: Keutschacher See, the
Imperial Steel Works, the University of Virginia, Ogimachi Village 2, Ghiffa's
Sacro Monte, the Maurel Frères Building, Kerkuane and Taliesin. A curator's card for answering them belongs to #2181;
until then the part stays a pin. On the development layer of build 85, 252 parts
of 58 sites on 2026-12-06: 186 `several`, 68 `far`; with the site relations'
rings read (ADR-0243), 241 parts of 59 sites, 181 `several` and 61 `far`, 11 of
them under a ring holding several parts' pins, as relation 8756343 rings the
Colline Saint-Nicaise with the Champagne houses' cellars under it. A site's polygon refused for
its size against the part's own item or the property (ADR-0242 decision 2) is not
listed, nor is a `place=region`: the part takes its item's area by itself where one is near. The check
names a third case with them, `far` too (`PART_POINTS_HELD_SQL`, #2816): a part
whose own outline, read from an area only one of its ids names, lies over 500 m
from its pin, so it keeps its pin rather than stand on the area unasked
(`place_stands_at()`). A part a kind offers is measured from the pin its kind's
run last wrote, so one whose run's own view lies on the area is named until that
run stands it there. The row gives the distance, the pin and a
point on the outline, the two places a curator chooses between: Susan-ri Tomb,
way 427835918, 981 m from the list's point. On the development layer of
build 90 on 2026-12-06 (an estimate before the kind runs of migration 293), 10
parts: Susan-ri, Anak Tomb No. 2 and No. 3 and Shuseikan by their reference;
Lestiny, the Rákóczi Wine Cellar and Binarowa by their site's number; Moers-Asberg,
Bijača and the Eglésia de la Nativitat by their item. The Rákóczi Wine Cellar
and Binarowa left the list with ADR-0286: the site's number and the part's item
name their object, so each stands on it.

`place-regions-out-of-step` (`unplacedAssertions.ts`) holds a place's
region rows to what its ground gives (ADR-0197, ADR-0207, ADR-0232 decision 5). Nothing writes a place's
automatic rows of `experience_regions` but `refresh_place_regions()`, which
placement and the triggers on a record's gate and on a whole's leaves call; a write
that skipped them (a trigger disabled for a bulk load) leaves a place listed where its
ground does not lie, missing from a region where it does, or offered to readers where only
a record no reader is shown puts it. Each table is derived from the one before it, so two that are
both stale agree, and the check starts from the ground. It names a difference in any of three readings:

- **where the place lies**: its coordinate, outline or line in every world view with geometry, read
  again (`place_shape_regions_expected()`), against `experience_shape_regions`, the `named` rows of a
  hand placement aside. A place moved with the triggers off shows here. So does every place of a region
  whose outline was redrawn or cleared, or that was moved under another region, until the backend places
  the world view again (`experiences.md` § Region assignment);
- **the borders near its point**: the regions the border ask offers
  (`place_border_leaves_expected()`) against `experience_border_leaves`. They are derived from the
  point rows the first reading checks, at the same moment, and settled by the same run, and a stale one
  asks a curator about a border the place is not at;
- **the regions it is listed in**: every held automatic row, and every row the function expects
  (`place_regions_expected()` over `places_with_regions()`), saying in words who finds the place there
  now and who where it lies says should; a curator's manual row is never out of step.

A row whose world view is marked (`region_change_marks`, ADR-0323) says that the place waits to be
placed again: a change of the regions is not wrong before its outlines stand, and it settles by
itself. The Region Assignment panel says what the world view waits for. Region Assignment for the
world view settles any other row, and the waiting ones at once. The first reading is the check's cost: the
ground of every place against every leaf, once for each world view, as long as Region Assignment
itself takes: about 20 s for the 23,499 places of a copy of the development catalogue (2026-12-24).

The third (`whole-leaves-out-of-step`, `unplacedAssertions.ts`) holds a whole's
leaves to its parts (ADR-0206). Nothing writes `whole_leaves` but
`refresh_whole_leaves()`, which the triggers on a part relation, a record in a
whole and a place's standing call; a write that skipped them (a trigger disabled for a bulk load) leaves a
whole counting a place no longer under it, missing one that is, or counting a
place as shown to readers that is not, so its "k of N" is wrong. The check
compares every held row with every row `whole_leaves_expected(NULL)` makes and
names each difference in words, the whole and the place;
`SELECT refresh_whole_leaves(ARRAY[id])` settles one whole, and with it the places its count
counts (`whole_counted_places`), which the same function writes and no check compares.

The five geometry rules exist because defects keep being found by a person
looking at a map and by nothing else in the repository (#668): three regions
framed as the whole world (#666), four continents holding a fraction of what
their countries hold (#667), and the rung the map serves drawing 66 holes over
north-eastern Thailand where the data has 8 (#685). Every run had reported
success.

**Framed as the whole world** asks whether a stored `focus_bbox` claiming every
longitude is telling the truth, and it asks in a way that is deliberately *not*
`geometry_focus()`'s: a second copy of the trigger's arithmetic would agree with
the trigger on every row the trigger got wrong. Instead the region's parts are
dumped, the 10° bands of longitude each part touches are collected, and the
widest run of empty bands round the circle is found; 20° or more with no part of
the region in them means a window of 340° or less existed. Nothing is excluded by
name: Antarctica is measured like every other row and comes out quiet because its
parts touch all 36 bands, which is the honest reason a continent round the pole
keeps a full-width box — an exclusion by id would also hide a real defect in that
row. It sweeps
`COALESCE(hull_geom, geom)` and takes the 350° threshold from `near_global_deg()`
— sharing the trigger's *input* and its constant is not sharing its arithmetic,
and sweeping the geometry alone would report a hull region whose box is right,
since a concave hull covers longitudes the parts it wraps do not. It reports
nothing today, since #671; Fiji's box forced back to
global answers "340° of longitude hold no part of it", which is what a
regression of the trigger would look like here.

**Anchor far from its region** is a watch, and reading its 18 rows as a
traveller says why. The United Kingdom's anchor is 2 932 km from its nearest
edge because the Falklands and Saint Helena are in the box and its centre is the
Atlantic; France's is 2 224 km out for Réunion and French Guiana; Japan's for
the Ogasawara islands; Antarctica's continent row because the centre of a box
round the pole is the Southern Ocean. Those anchors are right — a crossing box
is framed from its anchor, and the frame is right — so there is nothing to
answer for, and what carries meaning is a *mainland* name appearing: the Far
Eastern Federal District (off Shetland) and Fiji (off Namibia) were on this list
until #671. It is measured on the 3857 low rung with the tolerance scaled by
latitude, a quarter of a second where the exact distance on geography costs
sixteen; Mercator puts a row within a few kilometres of the line on either side
of it (Tasmania at 510 km, Portugal at 509), which a watch tolerates.

**Parent short of its children** reads from the stored `geom_area_km2` rather
than `ST_Area` on the fly — the stored area is stale exactly when the geometry
is, which is the question, and it costs milliseconds where the measurement costs
a minute. What it reports is #667's class — North America at 18.3 % of its
children on the dev catalogue, a continent whose stale outline survived while
the countries under it were recomputed. A parent whose geometry was *cleared*
rather than left stale is not here: the metadata trigger clears the stored area
with the geometry (#763), so such a row answers to **region without geometry**
below and to nothing else. Until migration 048 it answered to both — Europe read
as `NULL` and 4,095,971 km² at once, 41 % of its children here and absent there.
Nine tenths, because a parent's
union legitimately loses slivers and holes its children's outlines carry. A row
has a second possible cause, and the panel's own sentence says so: summing the
children double-counts a division two of them hold, nothing enforces a partition
within a world view, and the Wikivoyage import accepts a match its own coverage
check flagged as a conflict. That case wants the children checked for a shared
member rather than a recompute — the parent's own area is the union and is
right, so recomputing will not clear it. No such pair exists on the dev catalogue
today (measured: 0 sibling pairs share a division).

**Region without geometry** asks only of a world view *most* of which has been
computed — the qualifier is what separates a hole from an import that never ran,
and it has to measure the world view rather than ask for one computed
region: geometry is computed one region at a time on demand, so a curator's
first click on the in-flight Wikivoyage import (4 301 regions, none computed)
would otherwise turn this rule into four thousand rows of the wrong question. The
Administrative world view sits at 99.9 % and answers two rows of its 3 831:
Canada, a country whose union never finished inside the timeout (#667), and
Europe, a continent cleared by invalidation and waiting on #459 — the row that
used to answer to **parent short of its children** as well, until migration 048.
A region awaiting recompute appears here too, and should. Any write to
`regions.geom` nulls the derived ancestors above it — the database does that,
from `trg_regions_geom_invalidates_parent` ([ADR-0035](../decisions/0035-ancestor-geometry-invalidation-lives-in-the-database.md)),
since a parent is the union of children one of which has just changed — and
editing a region's members nulls that region's own geometry too, which is the
same kind of write and so reaches the same ancestors. So a continent parks on this
rule whenever anything under it is computed, and stays there until the next
world-view run takes it bottom-up. That is the design and not a defect: a region
with nothing on the map is exactly what the panel should say out loud, and the
count falls back on its own.

**A visible world view holding a region with nothing on the map**
(`public-view-region-without-geometry`, #2631) asks the question publishing asks:
a world view is made visible only once every region in it holds bricks or an
outline, `region_placeable()` (ADR-0219 decision 7), and the publish refuses
otherwise (`publishNeedsGeometry.ts`, [world-views.md](world-views.md) §
Visibility). Nothing stops a view losing that afterwards — an import adds regions,
an edit takes a region's divisions away — so this rule reads every visible view
and reports one row per view: how many of its regions have nothing on the map and
the ids of the first five by name. It composes the predicate rather than reading
`geom` and the members, so it cannot report clear while the publish would refuse.
The count is views, since what an admin decides is per view: give the regions
their ground, or hide the view until they have it. On the development catalogue
two public views answer it, Wikivoyage Regions with 4,000 of its 4,301 regions
and a second view with 2,757 of 3,234.

**A rung unlike its source** asks something exact rather than a proportion —
as `region-without-geometry` does, where the nine tenths is a scope and the
violation is `geom IS NULL` — and it can: simplification makes an outline coarser,
it does not add rings to it, and the rungs at 5 km and finer, the 250 m one
included, keep every part
(rule 12). The pass that #685 removed failed the same shape both ways — it
carried 1,933 interior rings across the eight root regions of the Administrative
world view where they hold 610, and it dropped 436 of Asia's 26,151 pieces at the
1 km rung — so the rule is asked twice, once for holes gained and once for pieces
lost. The two cheap rungs are asked only the first: dropping a piece below their
own scale is
[ADR-0031](../decisions/0031-a-display-rung-drops-what-a-reader-cannot-see.md)
decision 1, not a defect.

The pieces half is also what a *library* change would trip.
`ST_CoverageSimplify` drops neither a piece nor a hole on PostGIS 3.7.0 /
GEOS 3.15.1 — measured, a 100 m speck 50 km from a square and a 200 m lake inside
it both survive a 5 km pass — but that is a measurement rather than a documented
guarantee, and a new image in `docker-compose.yml` can bring a new GEOS. This rule is what notices the day it stops holding
([ADR-0036](../decisions/0036-a-rung-carries-the-holes-its-source-has.md)).

It counts rings and parts rather than re-deriving a rung, so it cannot agree with
a broken writer, and it compares each rung against the shape *that rung* is made
from: a hull region's low and medium rungs come from its hull, and a concave hull
can enclose a lagoon the geometry leaves open, so measuring them against
`geom_3857` would report every hull region whose rungs are right. Ten questions
off one bad pass are one defect, so the report names the worst rung of a region
rather than ten lines of it.

It is also the only rule that reads a full-resolution column for *every* row, and
that is the whole of its cost: one PostGIS call over `regions.geom_3857` detoasts
11.7 M points and takes 2.6 s, against 0.35 s for all six rungs together. Two of
the rules above read a geometry column as well — `framed-as-the-world` dumps
`COALESCE(hull_geom, geom)`, but only for the rows whose stored box is already
global, and `anchor-far-from-its-region` measures on the 5 km rung — so what
separates this one is not that it touches geometry but that nothing narrows it
first. And there is no stored ring count to read instead, the way
`parent-short-of-its-children` reads `geom_area_km2`, so what can be avoided is
reading it *again per rung*, which `MATERIALIZED` does: 8 s a run rather than 20.
Hoisting each column's two calls into a lateral so they might share one detoast
does not help (8.1 s against 8.4 s), because each call detoasts on its own. That is what this
rule adds to a report that answered in 2.5 s without it.
`administrative_divisions` is not covered and comes off the same function:
reading its full-resolution column would cost this report an order of magnitude
more than it answers in today, so what holds the rule there is `renderedRungTopology.test.ts` over the
schema text.

**The two boundary rules** watch the set everything else is built on.
`administrative_divisions` is GADM, loaded once, and a region's geometry is the
union of the divisions it holds — so a defect there is not one wrong row but a
hole in every polygon above it, in every world view built on it, at every zoom.
That is #665: the loader folded 2831 rows whose deepest name GADM left empty into
their parents, and 86 divisions ended up stored as leaves holding one tambon's
polygon while their real children hung beneath them, reaching no ancestor.
Thailand's country polygon carried 54 interior rings, 20 742 km² of them, and the
map showed white patches inside the region fill around Nakhon Ratchasima and
Surin. Every run had reported success; a person looking at the map found it.

They ask that defect two ways on purpose, and in a database loaded by name they
answer with the same rows. The first reads the **flag** — a division marked as having no children that
has them — and the second reads the **geometry**: a division still carrying the
`gadm_uid` of one source polygon while children hang beneath it, where a parent's
geometry is a union and has no source row of its own. The two come apart the
moment something repairs one half: a `has_children` corrected in place leaves the
polygon where it was, so the map keeps its hole while the first rule reports
clear. A database loaded by GADM's contract holds no `gadm_uid`, since its loader
gives a polygon to a leaf and to nothing else, so the second rule finds nothing there.

Neither compares areas, which is how the same question is asked of regions.
`administrative_divisions.geom_area_km2` is declared and never written — nothing
fills it — and measuring 392 112 polygons on the fly costs eight seconds, which is what one
rule reading a full-resolution column already costs this report. It would also
not fire: a country is
short by its holes, and Thailand's 20 742 km² are 4 % of it, well inside the nine
tenths the region rule allows. What separates these rows is exact and costs an
index lookup, so that is what is asked — about a second for the pair, measured.
The GADM loader (`db/init-db.py`) is what keeps both at zero: `read_units` gives every
polygon to a unit by its key, named or not, and the flag is written from the tree it
read (`docs/tech/gadm-mapping.md` § What a unit is). A row either rule finds is one the loader missed, and both
rules say to fix the loader and load the boundaries again.

**The public-art rule** (`public-art-row-typed-a-building`) asks the stored rows —
the memberships Public art and Monuments & memorials brought, whose classes
their runs wrote and whose admission is their rule's, once per place — the
question the public-art import asks every candidate (#754, #1807,
`docs/tech/experiences.md` § Public art and Monuments & memorials): is this admitted row
something a traveller stands in front of, or a building, a place of worship, a
camp, a stadium, an archaeological site, a tomb, an organisation, a settlement
that Wikidata also calls a monument? The rule refuses such a row on every run
it reaches and keeps what it read with the kind's membership (`record_rule_reads.wikidata_classes`, #2650), so
the rows the rule can miss are the ones it never reached: the 205 created
before it existed — eleven Spanish cathedrals among them, typed `Catholic
cathedral, monument` because "Monumento" is what Spain's heritage register
calls a listed building — and any a later path admits without running it. The
check composes the rule's own lists (`classes.ts`) rather than a second copy in
SQL, and that is the exception to the writer rule above turned the right way
round: what it can catch is a row the lists never met, and a wrong list is not
something a check reading the list's output could see. A lost or destroyed
work is no refusal of the rule's, so the check names none: the work keeps its
row and its standing ends (`workEnd` in `places/gone.ts`, `docs/tech/experiences.md`
§ A place's periods). It reads the lists a
constant can hold — the kill classes, the pinned worship floor, the buildings
and cemeteries of the veto list, the kills a commemorative class lifts for Monuments & memorials
(`MEMORIAL_LIFTED_KILLS`: an organisation, a hall of fame, a sculpture garden, the burial
classes, #1989), read against the same pinned floor the rule reads (`COMMEMORATIVE_FLOOR`), and
the burial classes (`BURIAL_CLASSES`), which Monuments & memorials lets a commemorative form lift
too, read from the genre (#1832) — and answers a
building class the way the rule does, by an artwork class, and a burial class by a
commemorative class, a commemorative form or English Wikipedia's monuments categories (#2171),
which only Monuments & memorials reads (a Public
art admission of a lifted kill is reported whatever stands with it, save a sculpture garden whose
stored artwork answer says Public art took it as one artist's work, #2037, with no other lifted
kill beside it): not approximated, but read from the
rule's own answer, which the run keeps beside the classes (`record_rule_reads.answered_artwork`, on each kind's
own membership; a place both kinds admit is named by the first of the two, Public art's
before Monuments & memorials', whose reading trips the check)
because the closures that answer — a holy well is in the fountain closure — are
walked from Wikidata each run and no constant could hold them. A membership whose
kind asks no such question holds no answer, which reads as none, the conservative reading.
A membership the run never wrote its reads for is one the rule never reached, and is not
asked here. The
museum classes, read from Wikidata each run (`fetchMuseumClasses`), are the rule's alone. The one row it leaves alone is the
one the writers leave alone: an admission a curator pinned by overriding the
refusal, since naming that row every run would be the rule arguing back. The
remedy is a live run of the source, which refuses the row with the reason and
puts it in front of a curator.

**A closure with no end** (`closure-with-no-end-unchecked`, `closureAssertions.ts`, #2649) lists
every closure of a place that has begun, has no end, and was confirmed by a curator more than six
months ago (`OPEN_CLOSURE_RECHECK`). A closure with an end stops showing the day after it, read at
the read (`docs/tech/experiences.md` § A place's closures and seasons); one with none reads
"Closed for now" on every list until a curator ends it. One of a named part of the place (ADR-0321)
is on no list: its line on the open place's card stays as long, and the check's line names the part
("Pyramid of Menkaure: the inside of the pyramid, closed with no end since …"). A museum closed for
renovation reopens without anyone telling the catalogue. The remedy is the curate dialog's Closures
and seasons: end it, or give it the end the place now announces.

**The membership rule** (`place-without-membership`) states what every reader rests on since
the place and its membership in a kind came apart (#822, ADR-0045 decision 4).
Every reader-facing read asks `admission`, `curation_state` and whether its source still lists it
of a place through its memberships (`db/membership.ts`; whether the place stands is read off its
own standing periods), so a row of `experiences` with no
membership at all is on no list, map, count or search and in no queue — not
refused, not unread, simply never asked — and nothing on any screen says why.
Migration 046 refuses to commit with such a row and every writer that
creates a place — the run's `experienceUpsert.ts`, a curator's
`insertManualExperience` and the `e2eFixture.ts` seed — writes the membership
with it; a row here came in by a path that did not. No run finds such a place either: a run finds
its places by the id its membership carries (ADR-0084), and a place holds no source's id of its
own. A place a merge folded into another, and a part, which is offered through its whole
(ADR-0100 decision 2), hold none by design and are not listed.

**The identifier rules** (`identifiers-on-several-places`, `place-identifiers-out-of-step`, `identifierAssertions.ts`) read the place identifier registry (ADR-0143, #1892). The first lists every Wikidata item or World Heritage reference two live places each claim to be, which the registry holds as referring on both and reports rather than merges: two sources that read one item read one place (ADR-0046 decision 2, ADR-0085), so such a pair is one place shown twice — two pins on one spot. A run finds the place an item names before it creates one (ADR-0143 decision 3), so what makes two places claim one item is an item recorded on a place that exists — a World Heritage run or the component-items card recording, on a list line's record (ADR-0200), the item another kind's place already is — and the Wikidata rows are joined without a question once the run is over and after the card's answer (`joinPlacesClaimingOneItem`, `controllers/experience/equalItemMerges.ts`), with the registry's own rows, so the check never counts a pair the join would not make, nor misses one it would; what the check then finds is a pair the join refused, both rows in one kind (ADR-0086 decision 4), which wants a person, and a World Heritage reference a site's own part carries, which a curator settles. On the development catalogue on 2026-10-23 it listed 18 items, mostly a component part of a serial site and the place a newer kind made for the same item (the Tower of Belem, the Belfry of Bruges, Kotor), and 2 references a site's own part carries (Baalbek, Wudang). A merge or the removal of the wrong claim settles a row. The second compares the registry with what its columns derive (`place_identifiers_expected()` over `place_identifier_values()`); a row there means a write skipped the triggers that keep it current. The third (`identifiers-redirected`) lists every registered item Wikidata has since redirected to another, with its target, read from the kept item redirects (`workbench.wikidata_redirects`, #1895): a Wikidata source's next run moves its own membership to the target, and a site's or a component's item waits for a curator. Empty until the keeper has built.

**A place shown only by its parts that another place was merged into** (`merge-onto-a-whole`, `identifierAssertions.ts`, #2119) lists every standing merge whose survivor or folded place is a serial object (`place_is_whole()`: parts and shape `none`, ADR-0218 decision 13; an area or a line with parts may be one place with another kind's record of it, #2934), save a merge of the same group (`reason` `same_group`, ADR-0218 decision 14), the one merge onto a whole that stands: a curator's *same group* answer, or the undo of a kind's separation from the whole (`undoSeparation`). A whole is otherwise never merged with anything (ADR-0203): the merge refuses it and the registry no longer makes a whole's item its own, so the rows are merges made before that rule, while the registry let a site of one point of its own claim its one item. On the development catalogue on 2026-11-13 it lists three, each the catalogue's join of another kind's place into the site: Baalbek and the Mausoleum of the First Qin Emperor (Archaeology), and the Rideau Canal (Bridges, whose record names the canal's own component). A curator settles a row with *Undo this merge* on the site's history: the merge's record moves the other place's kind and point back, and nothing joins the two again. An invariant, since every row asks for that one act.

**The part rules** (`parts-of-one-whole-at-one-spot`, `item-on-far-parts`, `partAssertions.ts`, #2119) read the parts' records in their whole (`partRecordSql`). The first lists two live parts of one whole under one reference from one source, standing within 10 m of each other by their pins, each part still standing and its record not turned down: one line of the list read twice. Hidden copies count, since a reference two places carry identifies neither in the registry and the run's lookup misses the real part. On the development catalogue on 2026-11-13 it listed 91 pairs, 75 of them in the Danube Limes (Bad Gögging, 1608ter-001, parts 38297 and 38374), every one a copy the World Heritage runs of early October left pending and then withdrew; migration 242 removed those copies, 92 with Herculaneum's 44 m from its part, and the rule stays at zero. A row now means a run wrote a line twice: a curator turns down the copy waiting unread on the site's card, and a copy no card shows goes to the admin who runs the source. The second lists a Wikidata item carried by parts of one whole more than a kilometre apart, among parts a reader is shown (an offered whole, a part with a pin whose record shows it, `partRecordShownSql`), and leaves out a part a curator has given a word on the item under *Identifiers* (`place_identifier_verdicts`): that it only refers to the part, or, said before the part's own editor existed, that it is taken off, which leaves the item on the record and its picture on the part until the part is given its own item or none there. A part given its own item or none no longer carries it. On 2026-11-13 it listed 10 items, Masoala National Park on six parcels of the Atsinanana rainforests 73 km apart and the Daursky reserve on both parts of the Landscapes of Dauria 78 km apart among them. The registry already holds such an item as referring on every part, so nothing is joined by it; what is wrong is the picture and article each part takes from it. A curator settles it on each other part's card: gives the part its own item or takes this one off, the picture following (#1944), or, where the item rightly covers the part, says under *Identifiers* that it only refers to it. Padyshata's item on a Chatkal part of the Western Tien-Shan, 152 km away, is not listed: that part is a renumbered line still waiting for a curator, which no reader sees.

**A part whose item holds another part of its site** (`item-holding-another-part`, a watch in `partAssertions.ts`, #1944) lists a shown part of an offered site whose one Wikidata item has another part of the same site as its part (`P527`), or is named as its whole by another part's item (`P361`). The other part is found by its own item, or by any item that carries its number (`P757`), since Wikidata puts a number on the item it takes the line to be. Such an item may name something wider than the part. Köln's Praetorium (`1631-076`) was bound to Q23048, the whole Roman city, which holds its neighbour `1631-077`. On the development catalogue on 2026-12-15 it listed 23 parts. #1944's measurement of the day before counted 25 by the same test, Herculaneum and the Kyiv Lavra among them, whose part or site no reader is shown, and Köln was the only wrong one. Most rows are a route holding its stages (the Camino Primitivo) or an ensemble holding its buildings (Pushkin's palaces, Pingyao's walled city), so the check is a watch and never refuses a binding (the maintainer's decision on #1944, 2026-12-14). A curator who finds the item wider names the part's own item on the part's card, and its picture, subtitle and article follow (#3047). A part drops off the list once a curator chooses its item there, the one it already holds included, or says under *Identifiers* that the item only refers to it, or, in a word given before the part's own editor existed, that it is taken off. The test is `partsAnItemHoldsSql` (`db/placeWholes.ts`), which also warns on a candidate item in the review queue and on the part's own item editor. It reads the local Wikidata subset (`workbench.wikidata_claims`), so it lists nothing before the first subset build.

**A component candidate the catalogue refused on Jev's reading** (`component-candidate-refused-on-reading`, a watch in `partAssertions.ts`, #3139, ADR-0271, ADR-0301) lists every candidate item of a serial site's component that the *Find component items* pass refused without a curator: Jev read it as another place at 0.9 or more, it stood 150 m or more from the component, and nothing on its card spoke for it (`sureAnswers` in `sureReadings.ts`). It also lists an item the component held by its own World Heritage number until Jev read it as another place (ADR-0301, `heldItemStep.ts`), marked *held by its number*, with *states no coordinate* where there is no distance. Each row names the site, the component's reference and name, the item, the distance and Jev's confidence while the reading still stands. It is where the catalogue's refusals are read back across every site; the History of the site's card names each one *The catalogue, on Jev's reading* and offers *Take back: … is not …*, which opens the candidate again for a curator and drops it from the list. A curator's own refusal is not listed. A watch, since every row is legitimate by the rule and the count is what says how much the pass refuses. On the development catalogue on 2026-12-19, before the first pass refused any, the rule would refuse four: Pöchlarn's east horseshoe tower → the Burgerturm (168 m), Regensburg's great cemetery → Schloss Emmeramsplatz 5 (497 m), Gerulata's vicus → Rusovce mansion (520 m), and San Pablo in Zaragoza → the Church of St James the Greater (390 m).

**Two near places the catalogue kept apart on Jev's reading** (`near-pair-answered-on-reading`, a watch in `nearPairAssertions.ts`, #3370, ADR-0291) lists every near pair the step after a run answered *two places* without a curator: Jev read it so at 0.9 or more, the two stood apart on the ground, and nothing on their card spoke for one place (`surePairs` in `sureNearPairs.ts`). Each row names both places, the distance the pair was answered at, Jev's confidence in the reading the answer rested on, and what let it through: 150 m or more between the two, or 5 m or more between one and the drawing of the square or street the other is. It is where these answers are read back across the catalogue. The History of the pair's first place names each one *The catalogue, on Jev's reading* and offers *Take back this answer*, which opens the pair again for a curator and drops it from the list. A curator's *two places* and the World Heritage list's (ADR-0272) are not listed. A watch, since every row is legitimate by the rule. On the development catalogue on 2026-12-22, before the first run answered any, the rule would answer 85 pairs, and the near-places cards would go from 260 to 197.

**A place that is a part of itself, or a chain of wholes nested too deep** (`parts-in-a-loop-or-too-deep`, `partAssertions.ts`, #2118) walks every part relation down from each whole and lists a loop once, from its least id, with the places it goes round (of two loops through the same least place the shorter, the other once that one is undone), and a chain of more than four places once, from its topmost whole, with its longest chain, how many places that is and the limit. The limit is stated once, in the database (`part_chain_most_levels()` in `db/init/01-schema.sql`, #2126), and the check reads it there. A curator's word and a Wikidata statement's record refuse both before they are written, by the same rule (`part_chain_refusal()`, read by `partRecordController.ts` and `statementPartWriter.ts`), and curators' words take one key in turn, so two of them cannot close one together (`db/locks.ts`). The other writers of part records do not ask: the World Heritage run makes a site's component its part whatever the site is a part of (`writeComponentLines`), so a site a curator made a part of a place the run then reads as its component closes a loop. A merge asks after its record moves and rolls them back where they take a chain past the limit that stood within it before (`TOO_DEEP_REFUSAL`, `placeMerge.ts`), so a chain the run made too long stays this check's to list. On the development catalogue on 2026-11-13 the longest chain held two places and no loop, so the rule is at zero. A curator settles a row by taking the wrong part out under *Parts* in the dialog *Curate* opens on a place it names. An invariant.

**A record's shape by its parts** (`whole-shape-drift`, `partAssertions.ts`, ADR-0210, ADR-0218) compares the `shape` of every place a reader is shown, offered in a kind of its own or as a part of a place that is (`placeOrPartOfferedSql`), with the one its parts, kind records and outline give it (`default_shape()`, `db/init/08-ground.sql`): a serial World Heritage site that is not `none`, a square that is not an `area`, a place with parts that is a `point`, a place holding an outline of its own of a hectare or more that is a `point` with no curator's pin (ADR-0239). `place_ground()` writes the column, so a row is a writer that went around it, or a record that lost its last part with no point to go back to. The shape follows what the place holds, never what it held (ADR-0255): a place with parts more than a kilometre apart and no line or outline of its own that is not `none` is listed, and so is a record of shape `none` whose parts now stand within a walk. A place every kind refused, and a part of no offered place, is read by nobody, so its shape is no reader's concern and it is not listed (Clinton Square, MG Road and both Grand Canal rows were among the 28 such places it named on 2026-12-02, #2652). After migration 244 it lists nothing on a copy of the development catalogue (2026-11-15).

**The item's coordinates** (`item-coordinates-disagree`, `coordinateAssertions.ts`, #2119, ADR-0204) is a computed check: for every place a reader is shown whose kind's item carries two or more best-rank coordinates in the local Wikidata copy, it asks the run's own choice (`chooseItemCoordinate`) and lists the places where nothing decides between coordinates more than a short move apart, leaving out a place whose coordinate a curator set and one whose move the run already proposed: a held `location` nobody has answered on the proposal a membership points at, which the review page asks about. It is unavailable while the copy is not built. On the development catalogue on 2026-11-13 it would list 23 places. The curator answers by correcting the pin on the card, which the run keeps. These coordinates are this check's alone: the series check asks no place whether it is a group of places by them (`experiences.md` § Review Queue, **One place, or a group of places?**, #3165).

**A source that puts a place far from where it stands** (`coordinate-disagrees-with-a-source`, `coordinateDisagreesWithASource` in `coordinateAssertions.ts`, #2652, #1246). A place holds one coordinate, and each source's view of it is its record's `reported_location`; where two sources disagree the place takes the one the coordinate's order puts first (ADR-0287: another source's within 3 km of the World Heritage list's point, else the list's) and no run asks about it. The check lists each record of a place in a kind (`kindRecordSql`, so never a serial site's part's record in its whole) whose source still lists the place (`viewStandsSql`) and whose kind admits it (`membershipAdmittedSql`), the views the sources card weighs (`placeViewsSql`, `db/sourceViews.ts`), when its coordinate stands more than `SHORT_MOVE_METERS` from the place's own, measured on the spheroid (`ST_DWithin` on geography, ADR-0140's line below which two views are one spot). A place merged into another, one whose coordinate a curator set (`claimedSql(e, 'location')`), one that stands on the outline carrying its name (`by_name` of `place_own_outline()`, ADR-0352) and a dispersed whole, which holds no coordinate (ADR-0210), are not listed. Nor is a record whose coordinate, as it stands now, is among the views a curator's choice of the place's coordinate recorded (`experience_view_choices`, field `location`): the curator saw it and chose another view or kept the place's. A record whose view changed since is listed again, as the sources card asks again (`openViewFieldsSql`). Each row names the place, the kind whose record disagrees and the distance: Virunga National Park's two views stand 114 km apart, Ustyurt's 188 km, the Cave of Altamira's 752 m. A `watch`: which coordinate is right differs place by place, and the count says whether the sources card should ask about such a coordinate on its own. A curator settles a row by correcting the pin on the card.

**The rough points** (`rough-points-with-a-hint`, `rough-points-with-no-hint`, `roughPointAssertions.ts`) count the World Heritage components the list placed only roughly and nobody has placed since (#1853, #1903), read off each line's record in its site (`recordRoughSql`, `db/placePins.ts`): those something says where they may stand, which the review page's *Where is it?* card asks about, and those nothing does, which it lists apart to be kept or placed by hand. Both are `watch`: the list gives these points, so the count is expected and its coming down is the news. On the development catalogue on 2026-10-23, after migration 162: 536 with a hint on 66 sites and 434 with none on 35.

**The listing rule** (`place-listing-disagrees-with-memberships`) states the
derivation ADR-0084 put on a place's own `missing_since` and
`source_membership` (#1251): whether a source still lists a place is each
membership's, and the place's copy is missing once every membership is — at
the latest of their flags — and `former` once every membership is, written by
the trigger `derive_place_listing()` and by nothing else. The review queue's
missing card and every `former` chip read the place's copy, so a place where
the two disagree is asked about, or labelled, by a state no source is in. A row
here means a write reached the place's columns past the trigger, or a database
is missing it, which re-applying the schema restores.

**The placement rule** (`link-placed-by-another-places-membership`) holds each
placement of a work link (`experience_treasure_placements`, #1252) to a
membership of its own place (ADR-0084). A run takes away only its own placement
and the link goes once none is left, so a placement naming another place's
membership is one no run of this place will ever take away: the work would stay
on show after every source of the place had dropped it. A merge that moved a
link without its placement, or a placement written by hand, is what leaves one. What placed a work
link (`evidence`: the work's own statement, the venue's side, English Wikipedia's list (`shelf`), or
a hand-over with the source that handed it, #2651) and where a find was dug up
(`found_at_item`, `found_at_label`) are columns the table's CHECKs hold, so no check
here reads them; a work's `metadata` holds its picture's credit and nothing else
(`treasures_metadata_is_credit`).

**The markup rule** (`name-carries-markup`, #1610) asks of a place's name, each
language of its local names and a work's title whether it holds
an HTML tag, which every screen shows as text. The World Heritage run reads its
feed's names as plain text (`feedText`), and migration 128 brought the stored
names to it, so a row here came in by a path that did not: a new source that
marks up its names, or a hand-run update.

**The name rule** (`name-carries-whitespace-nobody-typed`) asks of every column
a person types into a filter — a place's name, each language of its local
names, a place's makers (`experience_makers`, #2651), a work's title and its makers —
whether the stored value is what the writers would store: the name as a person
would type it, edges trimmed, a run of whitespace inside collapsed to one
space (`tidyLabel`, #835). Every source is a label service and passes runs
through, and HTML collapses them, so a reader who typed what the screen showed
found nothing and nothing said why. The writers tidy before their diff now and
migration 047 brought the rows to it — 121 on the development catalogue, the
two works of the report among them (*St. John  on Patmos*, *Portrait of a Man
(Self      Portrait?)*), eighteen World Heritage component names, 98 Arabic
local names and a no-break space in Getbol's — so a row here came in by a path
that did not tidy: a new source, or a hand-run update. It composes the rule's
SQL spelling (`tidyLabelSql`) and never the writers' code, by the second rule
below; the whitespace is spelled as an alternation rather than a bracket
expression because under `en_US.utf8` a bracket over the Unicode spaces also
matched the en dash of *MAK – Museum of Applied Arts*, and
`objectAssertions.test.ts` pins that spelling to the migration's.

**The credit rule** (`picture-with-nobody-credited`) is a licence obligation
rather than a consistency rule. Most Commons
files are CC BY or CC BY-SA, which of a page that merely shows a photograph ask
that its author be named wherever it appears — and every picture the product
draws is a Commons file (ADR-0043), so that is the only term in play.
`imageCredit.ts` captures the credit at sync time and `ImageCreditLine` renders
it, so a row holding a picture the product draws and no credit is a picture
displayed with nobody named. It asks every table that holds one — objects, works
and, since #1270, a component's own picture (holder `part`), which is its part's
row's (ADR-0156 decision 3) and whose held credit rides in its site's contents
record under its line's reference the way a work's does in its museum's. A
museum's own copy of a print (#1733, holder `copy`) has its picture and its
credit on the link between the two, and no gate holds that credit.
`picture-the-product-may-not-show` asks objects, works and the same copies, a
part's picture among the objects'. It asks nothing about lifecycle: the curation
screens show pending rows to curators, and working on the catalogue rather than
publishing it does not change whose photograph it is.

Its two halves got there differently, and the line says which a row is. When it
landed (2026-08-24) it counted 1590 of 1604 objects, and 1414 of those had a
`held` change naming `imageCredit` waiting in the queue — the portal's own
photographer, fetched for a photograph the product has since stopped drawing.
The World Heritage rows carry a Commons picture *with* its credit now, written by
the repair rather than proposed, so on the dev database the count fell to the 330
Commons pictures that really lack one (2026-09-02). What `credit_waiting` still
tells apart is a credit a run fetched and the gate is holding — publishing that
change names them — from one nobody has fetched. The arm reads the credit's own
entry (`metadata.imageCredit`, whose value is the credit, ADR-0039), and only
where it carries one: a run that removes a credit files the same name with no value. On the works nothing had fetched one when the check landed
(1321 of 1321): `treasureWriter` writes a work's credit straight into its row, a
museum run is what writes these, and the runs since have brought that to 77
(2026-09-02). The one case where a work's credit
*is* waiting is a held picture: since ADR-0037 the treasures upsert holds a visible
work's picture under a gated museum, and the credit the run fetched for it rides in
the museum's contents record beside the held `image_url` — so the work arm asks the
museum's pointer for a held `metadata.imageCredit` naming the work, through this
venue's link, and says "waiting" only there. A credit fetched for the picture the
row already shows is written, not held. "Publish what is waiting" and "go and
fetch it" are different afternoons.

Both arms ask for a held credit the curator has not **refused** since #722. A
refused credit is not waiting on anybody: the curator has said no to that value,
the queue has dropped the row, and nothing will come round to write it — so the
line has to stop saying "publish what is waiting" and let the row be reported as
the credit-less picture it is. A refused credit never puts a picture before a
reader without one: the credit is its own entry, and where the run holds both,
`partnerOf` refuses the picture along with the credit; where it holds the credit
alone there is no picture row to publish.

Since #2650 the object arm reads the change's field rows (`changeFieldEntriesSql`), and the work
arm a refusal keyed by the work (`treasure_id`). A refused credit stays refused whichever kind's
run holds it again, since an answer about a fact of the place or a work is about the value. A part entry naming no record or work is read as
refused: nothing on the catalogue could take its credit.

**A held proposal about a part that names no record or work** (`held-part-with-nothing-to-answer`,
`catalogueAssertions.ts`, #2650). A held field of a part is answered by what it is about: a line of
a serial site's list by its record in the site, a museum's work by the work (`partGoneSql`,
`heldDecisions.ts`). An entry that resolves to neither is not asked, since an answer
could be about nothing, and the queue counts it settled. The check lists each such entry still
waiting at a membership's pointer, with the place, the run, the part's reference and name as the
run sent them and the fields it holds, so the proposal does not drop out of sight. An invariant: a
row is a line the list renumbered since the run, a work the catalogue no longer holds, or a writer that filed a
part under the wrong kind.

Refused and not merely *answered*: a credit is published together with its
picture (`partnerOf`), so a published credit has landed and its row leaves the
check by itself, and only a refusal is left to say.

**A held proposal that does not say what it was read from** (`held-field-without-evidence`,
`heldFieldAssertions.ts`, #2695). Every field a run proposes names what it was read from and when
(`fieldEvidence.ts`), and the review card shows it beside the two values. The check lists each held
field of a place still waiting at a membership's pointer and not yet answered (`heldWaitingSql`,
`heldFieldAnsweredSql`) whose row carries none, with the place, the run and the field. An
invariant: a row is a run that did not say where it read a field, which the next run fixes once the
field's source is named in `fieldEvidence.ts`, not a curator's work.

### What travellers expect

Every other check asks whether the rows the catalogue holds mean what the product says. The
coverage check (`coverageAssertions.ts`, #1162) asks what it does not hold, over the survey
lists of `docs/tech/catalogue-coverage.md` once they are loaded: what two or more independent
guides recommend in each surveyed region. A row is an expected place or work that a live kind
does not offer although it is at or over that kind's own sitelinks line, or any one at all for
World Heritage and Art Museums, which draw none. It names the region, how many sources named
it, its sitelinks, and where it stands instead: not in the catalogue, held and seen by no
reader, something else at its spot, or offered under another kind. A place the kind admits and
crowds out of its city (`shadowed`) is the display's cost and never a row: the kind's line counts
it. An entry in a kind's tail, with ten better-named entries of its type within the kind's radius,
which a crowded city's map would not show either (`docs/tech/catalogue-coverage.md` § What a
survey demands), is never a row. Beside the rows,
one line per live kind says how many of the expected it offers, how many more are the lists'
tails, how many are shadowed in a crowded city, and how many it lacks under its line, which are the surroundings or the regional tier's and are counted
rather than listed.

A row is a gap nobody has answered for. Once a person has judged why it stands, in the
committed ledger `db/catalogue-coverage/judgements.jsonl` (`docs/tech/catalogue-coverage.md`
§ `judgements.jsonl`, ADR-0116), the row is gone and the kind's line counts it by its cause with
the issue that owns it: a defect of a rule that runs today, a door no rule has yet, a kind the
product does not have, a part of a place the catalogue offers, a reader finding it under
another kind, or not a must. A judgement is one entry under one kind, so an entry two kinds
lack is judged twice or listed under the kind nobody judged it for. A judgement whose kind
offers the entry now comes back as a row of its own, said as the line to remove from the
ledger, so the ledger never describes a catalogue that is gone; such a row is the third way the
count grows, beside a place lost and a list extended.

On the development catalogue on 2026-10-16 it found 156 before the ledger existed: the Museum of
Contemporary Art Australia, the Palacio de Bellas Artes and 125 more entries filed under Art
Museums, Ollantaytambo and Pisac among 16 archaeological sites, and Lucy among 4 works. The
ledger judged 152 of them the same day, 106 of them museums that wait on the regional tier
(#628) and 14 defects across six issues, corrected one list and left 3 that wait for a
curator. It is an invariant,
so its number can be accepted, and a run that loses a place every guide names makes it grow; so
does a list that was extended, which a person tells apart from a loss by reading the rows.

It decides nothing itself: its rows are the coverage report's `liveKinds`, so the command and
the panel cannot disagree. That makes it a computed check (`ComputedAssertion` in
`assertion.ts`) rather than a statement, because the rule of what a kind lacks is TypeScript
in `catalogueCoverage/report.ts`, and a copy of it in SQL would be a second rule. With the
tables empty it reports nothing as missing and is shown as *nothing to read yet* (`unavailable`),
with the sentence that the lists have not been loaded: neither clear, since nothing was read,
nor failed, since nothing is broken, and never counted as needing a person. It is not a CI lane,
since it reads a live catalogue and lists a developer loads.

The second coverage check (`coverageAssertions.ts`, #1601) asks the lists the opposite
question: what a kind offers within a surveyed region's reach that no guide names. A catalogue
padded with the Umbilicus urbis Romae, a stump of brick in the Forum, is as poor a guide as one
that misses the Colosseum, and only a person scrolling the map would find it. Its rows are the
report's `unnamed` regions' standing findings: a place a person judged, in the same ledger by
its Wikidata id, not worth a visit or a defect of the rule that admitted it, while a kind still
offers it. The kind's rule or a curator answers such a row with a refusal or a raised line, and
it leaves when the place is no longer offered. A row judgement no offered place within reach
carries any more is a row of its own, said as the line to remove. Beside the rows, one line per
region says how many offered places no guide names, how many are judged under each cause, how
many wait for a person and how many have no Wikidata id for the ledger to key on, which wait
for nobody; those that wait the coverage command lists least known first, since a person
reads them in order there and the panel is where the answered-for stand. On the development
catalogue on 2026-10-17 the regions offered 107 such places, 71 of them in Rome, before anyone
had judged one.

## Adding an assertion

Write a `CatalogueAssertion` — an id, an area, the sentence a person reads,
`invariant` or `watch`, what a matching row means and who has to do what about
it, the query, and how to say one of its rows out loud — and put it in the
`catalogueAssertions` array in
`backend/src/controllers/admin/dataAssertions/catalogueAssertions.ts`. Nothing
else needs touching: the panel groups by area on its own, and the new assertion
arrives with no accepted number, so its first appearance states the debt it
found.

A rule need not live in that file. Where a subject brings several at once, they
go in a file of their own beside it, exporting an array the registry imports and
spreads — `regionGeometryAssertions.ts` was the first: `region-without-geometry`,
`framed-as-the-world`, `anchor-far-from-its-region`,
`parent-short-of-its-children`, `public-view-region-without-geometry` and
`rung-unlike-its-source`, rules about a region's shape, its focus box, its
anchor, the rungs the map draws it from and whether a visible world view draws
every region it lists;
`divisionTreeAssertions.ts` and `objectAssertions.ts` (the
works' makers, the public-art row typed as a building, the place
no kind holds and the membership keyed on another source) take the same shape, and a rule about an
object as a row joins the last of those rather than the registry. Two things follow for that shape:
the type and the row helpers come from `assertion.ts` rather than from the
registry, so the two files do not import each other; and the tests live beside
the rules, with `catalogueAssertions.test.ts` keeping only what it asserts about
the set as a whole (unique ids, an area each, which rules are watches).

A check whose rule already has an owner in code rather than in SQL is a
`ComputedAssertion`: the same fields with `collect` in place of the query,
answering the rows and the lines said beside them (`context`). It goes in
`everyAssertion`, after the statements, and throws `AssertionUnavailable` with
the sentence an admin reads when it has nothing to read yet. The coverage check
is one.

Two rules about the SQL:

- **Compose the predicates the product already composes.** An assertion about
  what a reader sees imports the fragments from `db/readerPredicates.ts`; one
  about placement uses placement's own predicate; one about the curation queue
  composes `heldWaitingSql` — and, where it asks about one *field* rather than
  about the row, `heldDecisions.ts`'s own fragment, so a proposal a curator has
  already settled stops being reported as waiting on one (#722) — where "settled"
  is the *refused* fragment for the credit, since publishing a credit does not
  always write it.
  An assertion that asks a slightly different
  question than the read it guards is worse than no assertion, because it
  reports clear while the screens disagree. This is why the assertions live in
  the controller layer: the service layer may not import a controller, and these
  have to read the real predicates rather than copies of them. The one
  exception is deliberate and is the opposite rule: an assertion that exists to
  catch a *writer* being wrong must not compose that writer's own logic, or it
  agrees with it on every row it got wrong. The world-frame rule reads the
  geometry by its longitude bands rather than through `geometry_focus()` for
  exactly that reason, and its test pins that it never names the trigger.
- **Say the row the way a person would say it.** "Virunga National Park: the
  Places of worship record puts it 114 km from where the place stands", not a
  rule id and two primary keys. The sentence is built on the server, so there is one place that knows
  how to say a row out loud.

## Where it sits

Two endpoints, both admin-only, rate-limited apart from each other:

- `GET /api/admin/data-assertions` — every assertion, what it found, up to ten
  rows of it as sentences, and what was accepted. About 2.5 seconds over 1604
  objects, 6693 places and 8132 regions until the rung rule was added, and about
  11 with it — that rule alone is 8 s, because it reads a full-resolution
  geometry column for every row. `framed-as-the-world` reads one too, but only
  for the rows that already failed a cheap predicate on the stored box. Either
  way the panel reads it when somebody opens the section rather than polling.
- `POST /api/admin/data-assertions/accept` — record what one assertion currently
  finds. Refuses an unknown id, refuses a `watch`, and records nothing for an
  assertion whose query could not run.

Both answer through schemas in `backend/src/api/responses/dataAssertions.ts`
(ADR-0066): the report is `DataAssertionReport` and an assertion is
`DataAssertion`. The vocabulary an assertion is filed and judged by,
`AssertionArea`, `AssertionKind` and `AssertionStatus`, is declared there
as well. `dataAssertions/assertion.ts` and `runCatalogueAssertions.ts`
take their types from it, so a new area or status reaches the answer's
schema before it can reach the panel.

The report carries `expensiveAdminLimiter` (5/min), with the other expensive
admin work; the acceptance carries `authenticatedLimiter` (60/min) instead,
because the state this screen exists for is a database where nobody has
answered for anything — a press per invariant — and five a minute is
five for the whole address an admin works from. See
`docs/tech/rate-limiting.md`.

The ledger is created with the schema of `db/init/`, so only a database not
built from it lacks the table. The report says so in a sentence, reports every
check with no accepted number, and refuses an acceptance with the same sentence
— rather than answering the screen with a stack trace.

## What this is not

Two neighbouring lanes are tracked separately and neither is replaced by this
one. #522 is an executable SQL lane that would catch a predicate meaning the
wrong thing *before* it ships. #497 is a per-run anomaly report that would catch
a defect *as it happens*, per object, for a curator. This one watches the
resting state — what the database holds right now, whoever put it there and
whenever.
