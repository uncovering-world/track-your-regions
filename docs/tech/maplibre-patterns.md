# MapLibre + react-map-gl Patterns and Pitfalls

Patterns, gotchas, and hard-won lessons from working with MapLibre GL, react-map-gl, and Martin vector tiles in this project. Consult this before writing new map interaction code.

## Overlapping interactive layers

### The problem

When multiple `<Source>` components render interactive layers that spatially overlap (e.g., ancestor context layers behind children tiles), MapLibre's `event.features` array may contain features from ANY interactive layer at the event point. **The first element is NOT guaranteed to be from the topmost visible layer.**

This causes subtle bugs where hovering or clicking a child region resolves to the ancestor's ID from a context layer underneath.

### The fix

In EVERY handler that reads `event.features`, explicitly prefer features from the "main" source and fall back to overlay features:

```ts
// Both click and hover handlers need this — not just one of them
const preferred = features.find(f => !f.layer?.id?.startsWith('context-')) ?? features[0];
const id = preferred.properties?.region_id;
```

### The rule

**When you fix a feature-preference bug in one event handler, apply the same fix to ALL handlers that consume `event.features`.** Click, hover, and any future handler (e.g., right-click context menu) all share the same feature-ordering problem.

This applies beyond context layers — any time two interactive fill layers overlap (e.g., island fills over region fills, or root overlay over leaf tiles), the handlers must establish a preference order.

The experience markers are the point-layer case of the same rule, settled the other way round: a pin answers a little beyond its dot, so several may answer at one point, and the one whose middle is nearest wins (`nearestPin`); a highlight dot of the selected object, drawn over the pins, wins over them all, since the reader sees it. What went wrong was two gestures asking differently: the hover queried pins and dots together and took the top, the click queried the pins first and fell back to the dots, so over an overlapping pair the hover card named one place and the click opened the other (#1916). `markerUnderPointer()` (`frontend/src/components/experienceMarkers/markerUnderPointer.ts`) is the one function both read, and a gesture added later reads it too rather than querying the layers itself.

## One listener per registration, not per handler

### The problem

`map.on(type, layerId, fn)` creates an **independent delegated listener** for each call. Registering the same handler over three overlapping layers gives three listeners, each of which queries its own layer and calls `fn` — so a click that lands on two of them runs the body **twice**.

Overlap is easy to build without noticing. The open place's dots are a layer over the pins: where a dot lies on another place's pin, a click hits both layers.

### The consequence

A handler that is not idempotent undoes itself. `onMarkerClick` toggles the selection, so a click on such an overlap would select and deselect in the same gesture — while a click on a pin by itself, which hits one layer only, works. Nothing throws, nothing logs, and the affordance simply does not respond.

### The fix

Register once on the map and let the handler decide, since it already asks which layers were hit:

```ts
// One listener; returns early when the query yields nothing
map.on('click', onMarkerClick);
map.off('click', onMarkerClick);   // cleanup takes the same shape
```

### The rule

**One handler, one registration.** Registering the same handler across layers that can overlap is what runs it twice — a single-layer registration is one listener whatever the handler does, which is why a click handler that navigates on its own layer is fine. Where layers do overlap, only idempotent handlers may stay per layer: `mousemove` may, because painting the same ring twice is painting it once. Anything that toggles, counts, navigates or mutates must be registered once, on the map.

`mouseleave` is not one of them, and idempotency is not what makes it safe. Over overlapping layers it fires a *spurious* leave: moving from one layer onto another drawn over it can leave the first while the pointer is still on something that answers, and clearing there — once is already too many — takes the card and the hover ring off something the reader is still pointing at. A per-layer `mouseleave` over layers that overlap needs a condition of its own: that the thing under the point is not the thing the hover is already on. That means one leave handler across every overlapping layer, reading one key space — not one per layer, each blind to the others. `useMarkerInteractions.ts` carries that check for `MARKER_LAYERS` (the pins) and `LAYER_HIGHLIGHT_POINT` (the open place's dots), every layer it registers `onHoverLayerLeave` on: a leave arriving *after* a sibling layer's `mousemove` has set the hover would otherwise clear what the reader has just arrived at, and within one DOM move the handlers run in registration order.

Two trackers over one visual, each deduping on its own key, need a hand-over: a leave that ends one of them must draw what the other still holds, since a ring left alone stays where the pointer no longer is. Hand over the visual only, never the other tracker's key: its own `mousemove` runs later in the same DOM move, and a key already set makes it dedupe, so the callback that tells the rest of the app never fires.

A visual set from a one-shot `mouseenter` cannot be reset by another layer's leave, because nothing will put it back: `mouseenter` fires once while the pointer stays on the layer. Before resetting the cursor, ask whether the point is still over the layer that set it.

Test it against both paths. MapLibre's delegated `mouseleave` fires from a `mousemove` that no longer hits the layer *and* from a `mouseout` when the pointer leaves the canvas — and only the first guarantees the point is off the feature. A `mouseout` carries the point the pointer left *from*, which is still on the pin whenever it left onto an overlay drawn above the map, and after it `mousein` is false, so no further leave arrives until a feature is entered again. A same-target check that trusts that point leaves the hover lit for good; check `e.originalEvent.type` before trusting it.

A global registration gives up one thing the delegated form did for free: MapLibre checks `getLayer(layerId)` before querying, so a click while those layers are absent did nothing. Naming a missing layer in `queryRenderedFeatures` fires an `ErrorEvent` and logs — and layers do go absent, since a component that returns `null` while its data loads unmounts its `<Source>`/`<Layer>` tree while the handler effect stays attached. The check belongs where the query is made: `markerUnderPointer()` (`experienceMarkers/markerUnderPointer.ts`) names only the layers `map.getLayer()` answers for and asks nothing when none is there, so every handler that reads it — the click and the move in `useMarkerInteractions.ts` — is covered without a guard of its own. A handler that queries a layer itself opens with the same test:

```ts
if (!map.getLayer(LAYER_MARKERS)) return;
```

## MVT tiles expose a column subset

### The problem

Martin tile functions (`tile_world_view_root_regions`, `tile_region_subregions`, etc.) SELECT specific columns for rendering performance. They do NOT include every column from the `regions` table. In particular:

**Included:** `id`, `region_id`, `name`, `parent_region_id`, `color`, `uses_hull`, `has_subregions`, `using_hull`

**NOT included:** `focus_bbox`, `anchor_point`, `description`, `area_km2`, and most other metadata

### The consequence

When a user clicks a tile feature (especially from a context layer showing a different hierarchy level), the `newRegion` object constructed from tile properties will be **missing** fields like `focusBbox` and `anchorPoint`. If you immediately fly-to using imprecise tile geometry (which can be very rough at low zoom levels), the camera position will be wrong.

### The fix pattern

1. **Don't fly immediately** when you know the data is incomplete (e.g., context layer clicks where `metadataById` won't have the region).
2. **Let an API response enrich the state.** In our case, `useNavigation` fetches `regionAncestors` which returns full `Region` objects including `focusBbox`. When the response arrives, the enrichment effect updates `selectedRegion` with the missing data.
3. **React to the enriched state.** The fly-to effect sees `selectedRegion.focusBbox` is now populated and performs an accurate fly-to.

```ts
// In useNavigation.tsx — enrich selectedRegion when ancestors API responds
const lastAncestor = regionAncestors[regionAncestors.length - 1];
if (lastAncestor?.id === selectedRegion?.id && !selectedRegion.focusBbox && lastAncestor.focusBbox) {
  setSelectedRegion({ ...selectedRegion, focusBbox: lastAncestor.focusBbox, anchorPoint: lastAncestor.anchorPoint });
}
```

### When to add columns to tile functions

Only add columns to Martin tile functions if they're needed for **rendering** (paint expressions, filters) or **interaction** (click handlers that can't wait for an API call). `focus_bbox` is NOT needed for rendering — it's only used for fly-to, which can wait 100-200ms for the API.

## Feature ID expressions

### The problem

PostGIS `ST_AsMVT(row, 'geom', 4096, 'id')` uses the `id` column as the MVT feature ID (`feature_id_name` parameter). When this happens, MapLibre **strips** the `id` column from the feature's `properties` object — it's accessible only via the feature ID.

### The consequence

`['get', 'id']` in paint expressions returns `null` for every feature. The selected/hover styles silently break — nothing gets highlighted, no errors in console.

### The fix

Use `['id']` (the MVT feature ID expression) instead of `['get', 'id']` (property lookup):

```ts
// CORRECT — reads the MVT feature ID
['==', ['id'], selectedId ?? -1]

// WRONG — 'id' was stripped from properties, always returns null
['==', ['get', 'id'], selectedId ?? -1]
```

This applies to ALL paint expressions that match by region/division ID. The pattern is consistent across `regionFillPaint`, `hullFillPaint`, `contextFillPaint`, `outlinePaint`, etc.

Note: `region_id` and `division_id` are separate properties (not used as `feature_id_name`) and ARE available via `['get', 'region_id']`.

## A layer in the style costs what the viewport costs, not what the source holds

A layer put in the style before its data is not free, and a heatmap is the
expensive case: its blur passes are sized by the **viewport**, not by how many
features are in the source, so an empty heatmap costs what a full one does.
Adding a layer to a live style is a synchronous style update and a repaint, and
react-map-gl adds them one at a time.

Measured on a world view holding **three** experiences (#910, CI's fixture lane):
mounting `WorldExperiencePoints`'s `geojson` sources and their layers on the
component's first render and filling them when the read landed put the shell's total blocking time at 320 ms
against a 300 ms budget calibrated at 0–128 ms. Mounting nothing until there is
something to draw brought it to **162 ms**. Three points cannot cost 158 ms;
carrying the layers can.

Two consequences worth keeping:

- **Return `null` until the source has features**, rather than mounting over an
  empty collection. That also unmounts the layers when an answer comes back
  empty, which is the same statement rather than an exception.
- **Deferring does not help — only drawing less does.** Total blocking time is
  measured from first paint to interactive, so work moved to an idle callback
  inside that window still counts. What helped was removing a pass that drew
  nothing, not moving one that drew something.

## A filter sees the tile's whole zoom, and a global state sees more

`['zoom']` in a filter is the zoom of the tile, a whole number, so nothing switched by a filter changes between two whole zooms. A
number of the map's own does: `map.setGlobalStateProperty(name, value)`, read in the filter as `['global-state', name]`. MapLibre then
hands it to the worker and lays out again **every tile of every source** one of whose filters, layouts or data-driven paints reads it.
A value in place of the filter is no cheaper where it also reads the feature.

What that costs is the features of the source, not the ones that change. With the three layers of the pins, over Germany's 1,634 pins at
zoom 5 it was 20 ms of the worker, and over Europe's 13,658 it was 132 ms (6.23.0, the worker's own tile code run in Node, 2026-12-30).
So the features the number is about are a source of their own (`exp-turning`, 3 ms and 23 ms), and the number is written only when it
changes (`useDrawnZoom`). A feature belongs to that source by something that does not change as the map moves, or it is missing for the
time between the two sources' layouts.

A map takes no state before its style is read (`setGlobalStateProperty` throws), and a style read anew starts without it. An expression
reads a state nobody set as `null`: give it a fallback, `['number', ['global-state', name], ['zoom']]`.

## A drawing program is prepared for each pattern of paint, not for each look

MapLibre compiles a WebGL program per kind of layer **and** per way its paint is said: a value from the
style, one read from each feature, one read from each feature at each zoom. Two layers of names that look
alike but say their halo differently need two programs. Without a video card each costs over a tenth of a
second of the main thread before the first full picture. It is the opening that pays: where the globe turns into
a flat map, between zooms 11 and 12, every one in use is compiled once more, and that takes a tenth of a second in all.

So the names of the regions, of the seas and of the towns say their paint one way, and are drawn with one
program. The fills of the regions, their neighbours and the outlines of places keep to one pattern too, and so
do their lines (`ofEach` in `paintPattern.ts` writes a constant as if each feature had its own;
`paintPatterns.test.ts` holds them all to it). A new layer of one of these kinds follows them.

A fill smooths its edge with a program of its own, `fillOutline`. Where a line is drawn along that edge, or the
tone is too faint for the edge to be seen, the fill says `BARE_EDGE` and does without.

A picture beside a name is a program of its own whatever its paint, a single-colour (SDF) one included:
MapLibre keys an icon's paint and a text's apart.

## A layer is checked against the whole style each time it is added

`addLayer`, `setPaintProperty` and `setFilter` hold what they are given against the
style specification, and for a layer they first write the whole style out to do it.
The map screen adds its layers one by one, so on a cheap phone that takes some 40 ms
while the page opens. In the production build the main map therefore takes them
unchecked (`MAP_LIBRARY` in `utils/mapLibrary.ts`, passed as `mapLib`). The dev server
still checks them: a refused layer is reported there, never on the site. Another map
that adds many layers takes the same library.

## Where a feature's id comes from, and the two ways it goes wrong

`map.setFeatureState` and `['feature-state', …]` are keyed on the feature's
**own** id — `feature.id`. A `geojson` feature can carry a top-level `id`, as
the world layer's builder in `api/worldPoints.ts` sets for markers. Both
`geojson` and `vector` sources can use `promoteId` to lift a named property
into that id: every source using it in `RegionMapVT.tsx` is a `vector`
source, and the one `geojson` source using it is the outlines and lines of
a region's places (`exp-ground`, `GROUND_PROMOTE_ID` in
`experienceMarkers/groundLayers.ts`), which holds one feature per place, so
the place's id is unique there. The markers' source
omits `promoteId`, because the object-id property of its points repeats
across places.

The two failures are opposite and are easy to mix up:

- **No id at all** — `['feature-state', …]` reads `null` for every feature and
  `setFeatureState` with an undefined id errors. Nothing highlights, everywhere.
- **An id that repeats** — every feature carrying it keys the same state, so one
  write highlights all of them. Measured on a map that took `promoteId` from the
  object's id property: once a place became a feature that id repeated across every
  place of an object, so the first feature-state written was shared by forty pins.
- **A string id is the second kind in disguise.** A `geojson` feature's string
  `id` is parsed to its leading integer, so the markers' place keys
  (`${experienceId}-${locationId}`, set by `buildMarkerFeatures` in
  `experienceMarkers/scene.ts`) all come out as the object's id. Nothing reads
  feature-state on either marker source; a layer that starts to needs a
  numeric id of the place's own first.

So a symptom scoped to one object is a repeating id, not a missing one. Reach for
`promoteId` only where the property it lifts is unique per feature, which after
#558 means the *place's* id rather than the object's.

Vector tiles can also carry an id assigned by the server. See § Feature ID
expressions above: `ST_AsMVT`'s `feature_id_name` *removes* the named column
from `properties`. This differs from the client-side promotion used by the
four vector sources in `RegionMapVT.tsx`.

## What may claim a pointer, and what may only be listed

`queryRenderedFeatures` answers with whatever the named layers drew, and it knows
nothing about whether the caller can *use* those features. Where two handlers ask
about the same layers — one deciding the gesture belongs to this source, another
deciding it can build something from the feature — they have to ask the **same**
question of a feature, or the first claims a gesture the second cannot answer.

The failure has a shape worth recognising (#910): a tier that carries coordinates
and no properties drew pins through a layer listed as interactive, so the click
was claimed and suppressed the region underneath while nothing answered it — a
dead click that also blocked what was behind it. The fix is one predicate both
sides read, in the module that builds the features, rather than the same test
spelled in each handler.

Related: § Overlapping interactive layers for which layers to name at all, and
§ One listener per registration for the `getLayer` check that makes naming a
sometimes-absent layer safe.

## Feature state and multiple sources

### The pattern

When hover state needs to highlight a region across multiple tile sources (main tiles, root overlay, context layers), you must set `featureState` on EVERY source that renders the region:

```ts
const overlaySources = [
  'root-regions-vt',
  ...Array.from({ length: contextLayerCount }, (_, i) => `context-${i}-vt`),
];

// Set hover on main source
map.setFeatureState(
  { source: 'regions-vt', sourceLayer: sourceLayerName, id: hoveredId },
  { hovered: true }
);

// Also set on every overlay source (they may have the same region)
for (const overlaySource of overlaySources) {
  if (map.getSource(overlaySource)) {
    map.setFeatureState(
      { source: overlaySource, sourceLayer: 'regions', id: hoveredId },
      { hovered: true }
    );
  }
}
```

Always clear the previous hover state before setting new state. Use a ref to track the previously hovered ID.

## react-map-gl onMouseLeave limitation

### The problem

react-map-gl's `onMouseLeave` callback only fires when the cursor **leaves an interactive layer** — not when it exits the map container through empty space (ocean, areas between polygons). This means hover state gets "stuck" when the user moves the cursor off the map.

### The fix

Attach a native `mouseout` listener to the map container element, and act only when the pointer goes outside it:

```ts
useEffect(() => {
  if (!mapLoaded || !mapRef.current) return;
  const container = mapRef.current.getMap().getContainer();
  const onOut = ({ relatedTarget }: MouseEvent) => {
    if (!(relatedTarget instanceof Node && container.contains(relatedTarget))) setHoveredRegionId(null);
  };
  container.addEventListener('mouseout', onOut);
  return () => container.removeEventListener('mouseout', onOut);
}, [mapLoaded, setHoveredRegionId, mapRef]);
```

Not `mouseleave`: the browser sends `mouseout` first, React calls the `onMouseEnter` of what the pointer went to on that same event, and `mouseleave` comes last. Clearing on it takes away the mark a list's row has just set.

## Source key stability in react-map-gl

### The problem

react-map-gl uses the React `key` prop on `<Source>` components to track source identity. If two `<Source>` components in the same render share a key, or if a key suddenly maps to a different source ID, react-map-gl throws a "source id changed" error.

### When this happens

When different navigation states produce tile URLs from the same endpoint (e.g., `tile_world_view_root_regions` used for both `rootRegionsBorderUrl` at root level and `contextLayers[0].url` when a root-level region is selected), the raw URLs collide.

### The fix

Prefix Source keys with the source role to guarantee uniqueness:

```tsx
// Root overlay
<Source key={`root-regions:${rootRegionsBorderUrl}`} id="root-regions-vt" ...>

// Context layers
<Source key={`context-${i}:${layer.url}`} id={`context-${i}-vt`} ...>
```

The `useTileUrls.test.ts` has a "Source key uniqueness" test suite that verifies keys don't collide across representative navigation states.

## Glyph and font gotchas

### The basemap and our own layers over it

Every map but the traveller's (`constants/atlasStyle.ts`) and the satellite view lies on one basemap,
OpenFreeMap's Positron unless the deployment names another (ADR-0343). `constants/mapStyles.ts` holds its
address and credit, and a map takes it as two props:

```tsx
<GuardedMap mapStyle={BASEMAP_STYLE} attributionControl={BASEMAP_ATTRIBUTION_CONTROL} … />
```

- **No map names a tile host or a style address itself** (`mapStyles.test.ts`).
- `BASEMAP_STYLE` is an address of our own scheme, answered by `utils/basemap.ts`. Given the real address,
  MapLibre has no style at all when the server is down: no layer can be added and `load` never fires. Ours
  always answers, with a plain ground at worst, so `load` fires and a `Source` or a `Layer` is drawn.
- **`BASEMAP_NAMING_BUILDINGS`** is the same basemap with the names of churches, museums and shops, for a map
  on which a curator judges a point. Positron leaves them out.
- **The style arrives after the map exists.** Add layers on `load`, or as react-map-gl children. A DOM
  marker and the camera need no style: do not make them wait for `load`, which fires once and only after
  the first tiles, nor ask `map.loaded()`, which is false again whenever a tile is on its way.
- **The basemap has layers of its own**, `water`, `building` and `background` among them. A layer of ours
  takes an id of its own, and `queryRenderedFeatures` names its layers, or it answers with streets.
- A map whose shapes streets would only confuse is drawn on `PLAIN_MAP_STYLE` (the colour matching of an
  import).

### Label fonts

A label over the basemap takes `LABEL_FONT` (`constants/mapStyles.ts`), Noto Sans Bold. OpenFreeMap serves
Noto Sans in Regular, Bold and Italic; Open Sans answers 404. Where a style names no `glyphs`, or a file of
letters fails, MapLibre draws them from the reader's own fonts, in the weight the first name says.

### Letters that never arrive

A symbol layer waits for its letters, and a tile is drawn only once all its layers are ready. A glyph server
that fails costs a request and the letters are drawn locally; one that accepts the request and never answers
holds back every layer of that GeoJSON source, with no error.

## Paint expression priority

### The rule

In `case` expressions that check multiple feature states, **selected must be checked FIRST**. If hover is checked before selected, a selected region that also has `hovered: true` (from a stale feature-state) will show hover styling instead of selected styling.

```ts
// CORRECT — selected always wins
'fill-opacity': [
  'case',
  ['==', ['id'], selectedId ?? -1], 0.22,       // selected (strongest)
  ['boolean', ['feature-state', 'hovered'], false], 0.16,  // hovered
  ['==', ['feature-state', 'visited'], 'counted'], 0.20,   // counted visit
  0.08,                                                     // default
]

// WRONG — hover overrides selected
'fill-opacity': [
  'case',
  ['boolean', ['feature-state', 'hovered'], false], 0.45,  // hover checked first!
  ['==', ['feature-state', 'visited'], 'counted'], 0.35,
  0.2,
]
```

## Graduated visual hierarchy with context layers

The ancestor context layer system naturally produces a graduated visual hierarchy:

| Layer type | Example | Fill opacity | Outline |
|---|---|---|---|
| **Main tiles — selected** | Germany (selected) | 0.22 (ink) | 2px, 0.7 |
| **Main tiles — siblings** | Poland, Czechia | 0.08 | 0.6px, 0.28 |
| **Context — highlighted ancestor** | Central Europe (ancestor) | 0.10 (ink wash) | 1.5px, 0.5 |
| **Context — ancestor's siblings** | Western Europe, Nordic | 0.03 | 0.5px, 0.2 |

This creates a clear "focus funnel" — the selected region is most prominent, its siblings provide local context, the highlighted ancestor shows "where am I in the hierarchy," and distant ancestors are barely visible background.

## WebGL is a hard requirement, and it throws

### The problem

MapLibre draws **every** map through WebGL. That includes the surfaces whose
tiles are plain raster images, the satellite view's among them, so "our tiles
are raster" buys nothing.
When no context can be created, `Map._setupPainter` **throws**:

```js
const gl = this._canvas.getContext('webgl2', attrs);
if (!gl) throw new GPUInitializationError(attrs, creationEvent);   // maplibre-gl 6.8
```

### WebGL 2, since maplibre-gl 6

That request is for `webgl2` and nothing else. maplibre-gl 6 dropped WebGL 1
support outright, where 4.x asked for `webgl2` and settled for `webgl`
(`… || canvas.getContext('webgl', attrs)`), so a browser that offers only
WebGL 1 was drawn maps until the 6.x bump and is refused one after it.

`isWebGLAvailable()` follows the library rather than leading it — it probes
`webgl2` alone, which is what keeps it from answering yes where the constructor
would still throw, and `webgl.test.ts` asserts both the verdict and that no
second context is asked for. `MapUnavailable` says the requirement in the same
words a visitor can act on ("Maps here are drawn with WebGL 2, which this
browser is not offering") and offers hardware acceleration as what *usually*
brings it back: for a WebGL-1-only browser no setting will, and a remedy
promised to someone it cannot help costs the rest of the sentence its credit.

### The consequence

The throw lands inside whatever effect constructed the map — a `useEffect` for
the imperative surfaces, react-map-gl's own effect for the declarative ones.
There is no error boundary in the app, so it does not degrade the map: it
unmounts the tree containing it, list and all.

The main map failed differently and worse. Its tile-state hook never saw a
`sourcedata` event, so `tilesReady` stayed false, the stall timer elapsed, and
the UI settled into "Some map areas are still loading — panning and zooming
still work". Nothing was loading and nothing would pan. A permanent failure that
renders as a temporary one is the expensive kind: the user waits.

### The fix pattern

Ask before constructing. `isWebGLAvailable()` (`utils/webgl.ts`) probes the same context MapLibre asks
for — `webgl2`, and only that, since 6.x asks for nothing else — so it cannot
answer yes where the library would fail, and caches, since the answer cannot
change without a page reload.

Three shapes, and the choice between them is not stylistic:

- **`GuardedMap`** — `react-map-gl`'s `<Map>` with the check already inside.
  Alias it to whatever local name the file uses
  (`import { GuardedMap as MapGL } from '…/GuardedMap'`) and nothing else in
  the file changes. Children (`Source`, `Layer`, `NavigationControl`) still come
  from `react-map-gl/maplibre` — they only render inside a map, so they go with
  it. This is the default; it arrives by import rather than by remembering.
- **An early return** in the component. Use where overlays, hover cards,
  legends or toolbars are positioned *over* the map — they describe or drive it,
  so they have to disappear with it rather than float above an explanation.
  `CvMatchMap` and `GapContextMap` take this shape, and `LocationPicker`
  does the equivalent for its imperative map.
- **The map's own failure**, on the main map only (`useDrawingFailure`, `regionMap/`).
  react-map-gl catches what the constructor throws and hands it to `onError` with no map as
  its `target`, and that puts up the same explanation, as an early return: MapLibre throws a
  `GPUInitializationError` where the context is refused, and passes on what a browser throws. Asking
  first opens a second context and closes it, which takes a cheap phone 40 ms of the
  time the page opens in. `onError` also receives every other error of the map, so the
  handler writes those to the console, as react-map-gl does without one.

The same reasoning covers overlays that are *about* the map without driving it.
The image dialog's "Upload an image to see preview" is absolutely positioned over
its pane and is the default state, so ungated it lands on top of the
explanation and advertises a map that is not there. It is gated on
`isWebGLAvailable()`.

### Why the guard lives in the component and not at the call sites

The first pass at this wrapped each map by hand, and enumerated the surfaces by
grepping for `maplibre-gl`. That found only a minority of the files that mount
a map and missed the rest, because a component importing only from
`react-map-gl/maplibre` never contains the string `maplibre-gl`. The real set is
what `grep -rE "<(Map|MapGL)( |$|>)"` prints; use it if you ever need to audit
it again — but the
point of `GuardedMap` is that you should not have to.

### Testing it

happy-dom has no WebGL, so the unavailable branch is the default in unit tests —
which is exactly why this went unnoticed: the surfaces that would have thrown
were mocked out of every suite (`App.test.tsx` mocks `MainDisplay` for this
reason). A guard test asserts *both* that the explanation renders and that
rendering does not throw, since those were the same bug.

For the opposite direction, Playwright's headless Chromium ships WebGL via
SwiftShader with **no launch flags** (verified: ANGLE / Vulkan / SwiftShader
driver), so an e2e spec can assert a real `canvas.maplibregl-canvas` exists at
non-zero size — and that the fallback text is absent, or it would pass against
the very state we now render on purpose.

### What this is not

A fallback renderer. Issue #477 tracks that, and it is a larger question than it
looks: what would have to change is the
painting engine, not only the data — and `RegionMapVT`'s data-driven paint, LOD
levels, heatmap shader and `feature-state` hover have no raster equivalent.

## The tile worker is a URL the bundler has to emit

### The problem

maplibre-gl 6 parses vector tiles in a worker it loads as a real URL —
`new URL('./maplibre-gl-worker.mjs', import.meta.url)` — where 4.x inlined
the worker's source as a blob. After `vite build`, `import.meta.url` is the
entry chunk's, so the default resolves to `/assets/maplibre-gl-worker.mjs`, a
file the build never emits: the library computes the URL inside a function,
which Vite cannot see through to emit the worker as it would for a literal
`new Worker(new URL(...))`. The dev server is unaffected — there
`import.meta.url` is the real module path — so only the production build
shows it.

### The consequence

The worker dies on its first `import`, and every vector source waits on it for
good. Raster tiles need no worker, so the map paints the ground
and not one region, mounts a canvas, clears the WebGL guard, fires no error
in the main thread (the failed import is inside the worker), and reads as a
loaded page to every timing in the performance lane. On the first
production build of 6.8.0 (#849) the map root made **zero** requests to
Martin while the dispatcher held 11 messages the worker never answered.

### The fix

`main.tsx` imports the worker through Vite's `?worker&url`, which builds it
as an entry of its own, and hands the emitted chunk's URL to `setWorkerUrl()`
before any map is built (the pool is acquired by the first `Map`
constructor). The 6.8 worker imported `./maplibre-gl-shared.mjs`, which a
plain `?url` would have copied it without, leaving that relative import to
404 inside the worker. From 6.13 that file is empty and the worker imports
nothing, so the form now decides how the chunk is built, not whether it loads.
The chunk is one more request on every page that draws a map, and its size
is budgeted in `performance.md` § Budgets and the ratchet rule; the entry
chunk does not move, since 4.x carried the same code as a string inside it.

### The guard

Nothing in the unit suites can see this (happy-dom has neither WebGL nor
workers). CI's smoke lane loads the production build (#654), but it asserts a
painted canvas, which a dead tile worker still paints; the performance lane
asserts the tile request, so that is where it is guarded: the map view's `urls` entry in both budgets files expects a 2xx
request to a Martin tile function (`/tile_`)
(`docs/tech/performance.md` § The local run, and `perf/assertions.mjs` §
`pageExpectations`). A worker that dies again fails that lane by name.
