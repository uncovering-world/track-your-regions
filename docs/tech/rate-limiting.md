# Rate Limiting Strategy

All rate limiters are defined in `backend/src/middleware/rateLimiter.ts`. Route files import from this shared module — no inline rate limiter definitions.

## Tiers

### 1. Auth (strict)

High-value targets for brute force and credential stuffing.

| Limiter | Window | Max | Applied to |
|---------|--------|-----|------------|
| `loginLimiter` | 15 min | 10 | `POST /api/auth/login`, `POST /api/auth/delete-account` (one bucket: both check a password, #1176) |
| `registerLimiter` | 1 hour | 5 | `POST /api/auth/register`: asking for a sign-up letter, the first or another (#3408) |
| `refreshLimiter` | 1 min | 30 | `POST /api/auth/refresh` |
| `signUpLinkLimiter` | 1 min | 10 | `POST /api/auth/sign-up-link`, `POST /api/auth/finish-sign-up` (one bucket: both take a link's token) |
| `forgotPasswordLimiter` | 1 hour | 5 | `POST /api/auth/forgot-password`: asking for a new password, the first letter or another (#640) |
| `passwordResetLinkLimiter` | 1 min | 10 | `POST /api/auth/password-reset-link`, `POST /api/auth/reset-password` (one bucket: both take a link's token) |
| `exchangeCodeLimiter` | 1 min | 10 | `POST /api/auth/exchange-code` |
| `deletionChoiceLimiter` | 1 min | 10 | `POST /api/auth/cancel-deletion`, `POST /api/auth/erase-account` (#1176) |

`registerLimiter` and `forgotPasswordLimiter` are also how many letters one IP address can have the server
send to others, since whoever asks names the mailbox: five an hour by each. That covers a letter that goes
astray. They are two buckets, so a person who spent the sign-up's can still get back into an account.

### 2. Search (moderate)

Endpoints that hit external APIs or perform text search.

| Limiter | Window | Max | Applied to |
|---------|--------|-----|------------|
| `searchLimiter` | 1 min | 30 | `GET /api/experiences/search`, `GET /api/geocode/search`, `GET /api/experiences/commemorates/search`, `GET /api/experiences/review/unplaced-works/venues` and `GET /api/experiences/:id/works/search` (#2144, #1751, #3741: asked as a curator types, after a pause, and two Wikidata requests each, the search for a work three or four), `GET /api/experiences/:id/works/items/:item` (#3741: two Wikidata requests and one to Commons) |

### 3. Public read (generous)

Unauthenticated endpoints serving the main UI. Applied to all `optionalAuth` and fully public GET routes.

| Limiter | Window | Max | Applied to |
|---------|--------|-----|------------|
| `publicReadLimiter` | 1 min | 60 | World view/region reads, experience browsing, kinds, treasures, geometries, `GET /api/site` |
| `pictureHoverLimiter` | 1 min | 120 | `GET /api/experiences/:id/picture` (#927) |
| `groundsInViewLimiter` | 1 min | 120 | `GET /api/experiences/by-region/:regionId/grounds` (#2786, ADR-0241), `…/tail-counts` and `…/works` (#3864) |
| `placeCardsLimiter` | 1 min | 120 | `GET /api/experiences/cards` (#3718) |

**Files using this limiter:**
- `siteRoutes.ts` — `GET /api/site`
- `worldViewRoutes.ts` — every `optional` read (the list, regions, geometries, members, hull params, and the `POST …/division-usage` read)
- `experienceRoutes.ts` — `GET /kinds`, `GET /region-counts`, `GET /by-region/:id`, `GET /`, `GET /:id`, `GET /:id/locations`, `GET /:id/treasures`, `GET /:id/finds`
- `experienceRegionRoutes.ts` — `GET /by-region/:id/tail`

`pictureHoverLimiter` is a public read with a budget of its own: the world map's
hover card asks for one place's picture each time the pointer rests on a pin
(`useWorldPointInteractions`), which a visitor exploring a city does dozens of
times a minute. Under `publicReadLimiter` those rests would spend the reads the
region lists and cards need — the reason `experienceCardQueries.ts` warms
nothing on hover. Each one reads one indexed row, so its ceiling is twice the
public read's, and it is fixed rather than read from the environment.

`placeCardsLimiter` is the same for a long list: it asks for the lines and
pictures of its rows a portion at a time as it is scrolled (`useCardsAhead`), and
a place a map's pin or a link opens asks for its own. A read is one statement over
at most `PLACE_CARDS_MAX` ids.

`groundsInViewLimiter` is the same for a region's map, which asks
for the outlines and lines in view as it comes to rest
(`useGroundsInView`) and as its first zoom starts, once per whole zoom and per pan past the box it holds,
and for the counts of the folded places and the works of that view: the reads in a region that moving the map drives. Under
`publicReadLimiter` a reader zooming and panning would spend the reads the
region's list and its cards need. Each answer is a statement of tens of
milliseconds, its ceiling is the hover picture's, and it is fixed too.

### 4. Authenticated user (generous)

Per-IP limiting for logged-in user actions (tracking visits, viewed treasures).

| Limiter | Window | Max | Applied to |
|---------|--------|-----|------------|
| `authenticatedLimiter` | 1 min | 60 | Every `userRoutes.ts` endpoint but the data export (the account, visited regions/experiences/locations, viewed treasures), plus `POST /api/experiences/new-badges/seen` |
| `dataExportLimiter` | 1 min | 6 | `GET /api/users/me/export` and `GET /api/users/me/export/csv` (#591): each reads the whole account in one transaction, a statement per world view, so a burst at the tick's budget could hold every database connection |

Declared on each of `userRoutes.ts`'s routes, since all of them require auth (a path under
`/api/users` that no route declares is a plain 404 that runs no handler). The badge-impression
endpoint carries it too: it lives in `experienceRoutes.ts` among the curation routes the section
below exempts, and it is not one of
them — it is an ordinary authenticated action, and the only endpoint there a client calls on its
own initiative rather than in response to a click.

### 5. Admin/curator (exempt by default, with named exceptions)

Routes behind `requireAuth` + `requireAdmin` or `requireCurator` are **not** rate limited by default. Rationale:

- These are inaccessible to unauthenticated users
- Admin operations include long-running batch tasks (geometry computation, sync) where rate limiting could cause failures
- The attack surface is negligible (requires compromised admin credentials)

**Exempt by default:** `adminDeclaredRoutes.ts`, `adminImportRoutes.ts`, `adminImportReviewRoutes.ts`, `divisionRoutes.ts` and `aiRoutes.ts` (every route declared `admin`; the ones that ask a paid model are in the table below), `viewRoutes.ts`, plus write operations in `worldViewRoutes.ts` and `experienceRoutes.ts` curation routes.

The exemption is about the *attack* surface, and it stops applying when a request
is expensive to the system regardless of who sends it. The exceptions are named here, and the
table is the list — deliberately without a count in front of it, because the count above a list is
what goes stale when a route is added to the row below (it has already happened twice here):

| Limiter | Window | Max | Applied to |
|---------|--------|-----|------------|
| `expensiveAdminLimiter` | 1 min | 5 | `POST /api/admin/wv-import/matches/:worldViewId/rematch` and its `…/rematch/cancel` (#1613), `GET /api/admin/data-assertions`, `POST /api/admin/sync/sources/:sourceId/fix-images`, `POST /api/admin/sync/sources/:sourceId/find-component-items`, `POST /api/admin/dumps/:dump/build`, `POST /api/admin/dumps/:dump/keep`, `POST /api/admin/dumps/:dump/rederive`, `POST /api/admin/dumps/:dump/sample`, `POST /api/admin/dumps/:dump/trial` |
| `modelCallLimiter` | 1 min | 20 | Every route whose request asks a paid model (#2929): `POST /api/geocode/ai`; `POST /api/ai/suggest-group`, `POST /api/ai/suggest-groups-batch`, `POST /api/ai/generate-group-descriptions`; `POST /api/admin/wv-import/matches/:worldViewId/ai-match`, `…/ai-match-one`, `…/ai-suggest-children`, `…/ai-suggest-clusters`, `…/vision-match`; `POST /api/admin/wv-extract/start`, and `POST /api/admin/wv-extract/answer` for its `answer` and `delete_rule` actions only (`extractionAnswerLimiter`: accepting or skipping a question, or saving or discarding a proposed rule, asks no model and spends no budget); `POST /api/admin/ai/rules/review`, `POST /api/admin/ai/hierarchy-review/:worldViewId` |
| `outlineReadLimiter` | 1 min | 20 | `POST /api/experiences/:id/outline/preview` and `PUT /api/experiences/:id/outline` (#2471): each may send one request to QLever or Commons, and repairs a shape of up to 250,000 points. Twenty is ten outlines looked at and saved |
| `authenticatedLimiter` | 1 min | 60 | `POST /api/admin/data-assertions/accept`, `DELETE /api/experiences/:id/outline`, `POST /api/experiences/:id/publish`, `POST /api/experiences/:id/admission`, `POST /api/experiences/:id/state`, `POST /api/experiences/sources/:sourceId/publish-waiting`, `POST /api/experiences/:id/part-records/:recordId/state`, `PATCH /api/experiences/:id/place`, `POST /api/experiences/:id/curation-log/:logId/take-back`, `POST /api/experiences/:id/accept-source`, `POST /api/experiences/:id/decline-held`, `PUT`/`DELETE /api/experiences/review/set-aside/:syncLogId`, `POST /api/experiences/review/answer`, `GET /api/experiences/review/crowding/group`, `GET /api/experiences/review/crowding/place/:membershipId`, `POST /api/experiences/review/crowding/answers`, `POST /api/experiences/:id/refuse-contents`, `POST /api/experiences/:id/unrefuse-contents`, `POST /api/experiences/:id/component-items`, `POST /api/experiences/:id/merge-proposals`, `GET /api/geocode/reverse`, `GET /api/geocode/article-point/:id` (#2206: a point dialog asks the first once per pin, which `searchLimiter`'s 30 would refuse within a few dialogs; Nominatim's one a second is the queue's in `services/nominatim.ts`) |

A model call is the plainest case of the criterion: every request spends on the
deployment's OpenAI key, so a repeat costs money whoever sends it, the curator's
AI geocode as much as the admin's import review. The routes take a limiter of
their own rather than `expensiveAdminLimiter`, for two reasons. Five a minute is
sized for one long, destructive operation, while a model route is asked one
division, region or interview question after another: the group-suggestion
dialog asks once per division a person clicks, the import tree once per region,
the extraction's interview once per answer. Five would refuse that work within a
minute. And a bucket is shared by every route that carries it, so on one bucket a
re-match or a dump build would spend the budget of a model call, and the reverse.
Twenty a minute is above a person who reads each answer, which takes seconds to
arrive (3.3 s on average for the children review in the development usage log of
2026-12-10), and holds a runaway client to 1,200 calls an hour. The starts carry it
too: `…/ai-match` and `wv-extract/start` answer 409 while one runs, but a
cancelled run started again pays for every call again: the extraction of
2026-10-16 asked a model 279 times (the usage log's extraction, classification
and interview rows of that day).
The routes bound how often a model is asked, not what it costs: a spending ceiling
is #2930's.

Three routes that reach OpenAI stay without it, checked rather than assumed.
`GET /api/ai/status` and `GET /api/ai/models` read OpenAI's list of models, which
is not billed. `POST /api/admin/sync/sources/:sourceId/start` reaches a model in
the pass that reads Public art and Monuments & memorials, which reads a
dedication from a place's Wikipedia lead (`leadDedication.ts`), but a start is
refused with 409 while any source of its pass runs, and a lead whose revision did
not change is not asked again, so a repeated run asks only what changed; the
run's own bound is #2930's.
`routes/modelCallRoutes.test.ts` holds the list, and a route that starts to ask a
model joins it in the same change.

The catalogue checks split across both buckets on the same rule, and the split is
the point. `GET /api/admin/data-assertions` runs a statement per assertion over
the whole catalogue — about 11 seconds, of which the rung rule is 8 because it
reads a full-resolution geometry column for every row — so it is expensive on its
own and takes the five-a-minute bucket. `POST …/accept` runs one of those statements and inserts
one row, and the state the screen exists for is a database where nobody has
answered for anything: a press per invariant. No count is written here, for the
reason the ASVS note gives: a number above a list is what goes stale when a rule
joins it, and a rule joining moves the statements and the invariants together.
The order the two buckets were in has since inverted, and the split survives it.
One statement now takes eight seconds on its own — the rung rule, which reads a
full-resolution geometry column (#685) — so the 60-a-minute bucket admits up to
eight minutes of database work per minute against the five-a-minute bucket's five
scans of about eleven seconds. What carries the split was never the ratio: it is
what each is a ceiling on. The report is a whole scan any caller can repeat at
will, while an accept is a person answering for one rule and runs out of rules to
answer for, and pressing the same one again records the same number. Every limiter here is keyed by IP,
so five a minute is five for the whole address that admin works from — on the
expensive bucket they would be refused halfway through their first pass, a minute
at a time, which is the failure the last row of "Adding rate limiting to new
endpoints" warns about.

A re-match deletes every `region_members` row for a world view and then spends
20–130s re-resolving them. The endpoint already answers 409 while one is running,
which stops concurrent runs but not a rapid succession of them — and each run
discards the previous one's output. Deliberately its own limiter rather than one
applied to the whole admin mount, because the bulk workflows above legitimately
issue many requests a minute and must not inherit a limit sized for this.

`/:id/publish` is here because of one branch, not the whole endpoint: where a
publication moves the place, its commit places it in every world view with
geometry (`settle_place_ground()`) — deleting and reinserting
region rows. That is expensive regardless of who sends it, which is the test this
section states.

It takes the 60/min limiter rather than the 5/min one deliberately. The expensive
branch fires only for a point that moved; an ordinary publish is a single
transaction, and a curator answers a queue in batches — the first gated round is
about 18 arrivals. Five a minute would answer 429 in the middle of exactly the
work the curation gate exists to make possible, to bound a branch most publishes
never reach. Sixty bounds a runaway client and is invisible to a person reading
cards.

`/:id/admission` carries the same limiter, because it is the same branch and not
merely a similar one. Overriding a refusal on a gated arrival publishes its
contents through the shared `publishContents`, and a kind put back can move the place
to its source's coordinate, which the commit places. The criterion decides per branch,
not per endpoint.

`/:id/decline-held` carries it as an ordinary authenticated curator answer: a refused
held value writes nothing a reader sees and moves no place.

`/:id/state` carries it because its answer decides which records count towards what the
place shows (`record_counts()`): a false alarm brings a record back, a verdict of former
takes one away, and the place then stands at another source's coordinate, which the commit
places.

The ones that remain — `/:id/decline-source`, `/:id/works/:treasureId/edit`,
`/:id/find-links/:treasureId`, `/:id/people/:item/portrait`, `/review/queue` — stay exempt, checked rather than assumed:
none of them moves a place, and nothing follows any of their `client.release()`.
`/:id/find-links/:treasureId` (#2242) writes one row of `find_site_links` and moves no
pin, since a link between a find and a site places nothing.
`/:id/people/:item/portrait` (ADR-0316) writes one row of `person_portraits` and an audit row under the place's
lock, and may ask Commons about one file first, as the works edit does.
`/:id/decline-source` is the plainest of
them: it writes one small row per field and does not touch the experience at all,
because the value it refuses had already won every run. `/:id/works/:treasureId/edit` (#720) is the newest and is the one worth reading
against its own sibling: `/:id/place` is in the table above
because a corrected coordinate always places the place again, and a work has no
coordinate — one locked object, one locked row and an audit row. Resemblance to a
limited route is not the criterion; moving a place is. A route leaves this list when
its handler starts to move one, as `/:id/accept-source` and `/:id/state` did, so the list is re-read
against the handlers rather than carried forward. `/review/queue` is the case that re-reading catches
in the other direction: #805 rebuilt it into one keys statement over the union of
the kinds — `missing`, `refused`, `conflicts`, `arrivals`, `held`, `contents` and
`withdrawn` — one hydrating statement per kind the page actually holds, and the
three answered lists — `keptOut`, `answeredWithdrawals` and `refusedParts`
(#859), which are outside the union and run on every request — so it is a
different handler under the same path.
Checked again, and cheaper than the nine statements it replaced (a page of 25 with
its facets in 296 ms cold and 148 ms warm against about 590 ms, on the development
catalogue of 2026-09-07), still with nothing after the read.
`/review/queue/map` (#2477) joins it on the same check: one statement over the same
union under the same chips, every question rather than a page, writing nothing and
with nothing after the read. The union held 15,709 open questions on the development
catalogue of 2026-11-13 and was read in 1.0 s, the same union the queue's facets count
on every request. `/review/queue/map/names` (#2501) is the same statement opening over at
most 100 asked ids, read when a short list on the map opens, writing nothing.

`POST /api/experiences/:id/part-records/:recordId/state` — a curator's verdict on
a part's line the list withdrew (ADR-0026, ADR-0216) — carries `authenticatedLimiter`,
and it is worth saying why the obvious reading is wrong. The endpoint looks like
`/:id/state`: one locked record, one write, one audit row, and an answer that leaves
the part where it was is exactly that. An answer that **changes what a reader sees**
is not, in either direction: a part shown or hidden rewrites its whole's rows in every
region that counts it, in the same transaction, or a region would go on counting a place
nobody is shown. The criterion decides per branch, again.

`PATCH /api/experiences/:id/place` — a curator's correction to one
place (ADR-0029, #2652) — carries the same limiter, and it is the plainest case of the
criterion because there is no branch to decide. Its sibling above has an answer that
costs one locked row; this one does not: a coordinate a curator moved may fall in a
different region, so every correction that touches the coordinate is placed by its
commit, the work `/:id/publish` is limited for. A correction that leaves the coordinate alone — a name,
a picture, a description (#1270) — places nothing, and it is not worth a second limiter
to separate them. A new picture costs one outbound request instead: the photographer is
asked of Commons with a five-second deadline before the transaction opens
(`creditForOneImage`), which the same limiter bounds. `POST
/:id/curation-log/:logId/take-back` (#958) carries it for both: it puts back any edit of a
place's history, a moved coordinate and a picture among them.

`POST /api/experiences/:id/accept-source` carries it because accepting a coordinate
writes it on the place at once, and the commit places a place that moves, exactly as
the correction above. The other fields it writes place nothing, and the endpoint asks the criterion per
request the way `/state` does; the limiter is on the route either way, because a route
is what a limiter can be attached to.

`PUT` and `DELETE /api/experiences/review/set-aside/:syncLogId` — a curator's "not
now" on a whole run's batch of open questions and the way back
([ADR-0051](../decisions/0051-the-review-queue-is-one-list-of-dated-questions.md)
decision 4) — are a pair in the table above that is **not** there by the
post-commit criterion. They are not the only entry in it that is not: the catalogue
checks' `POST …/accept` is limited on the cost of the statement it re-runs, as the
paragraph on that split says above. Neither of this pair reaches placement: setting
a batch aside is one
insert with `ON CONFLICT DO NOTHING`, bringing it back one delete of the caller's
own row, and nothing follows the commit in either. They carry
`authenticatedLimiter` as ordinary authenticated curator actions — a chip that can
be toggled, one small write per press — which is why the bucket is the
sixty-a-minute one rather than `expensiveAdminLimiter`'s five, and why sixty is
far above what answering a queue asks for.

`PUT /api/admin/sync/sources/:sourceId/curation-gate` — the switch that holds
a source's content for review — stays exempt too, and CodeQL flags it, so the
reason is here rather than only in a dismissal. It is one `UPDATE` of one row of
the source table, and it does no work itself: it changes what *future* runs do. A
flood of flips costs a flood of single-row updates, which is what the default
exemption on this router is for. The criterion above is about cost per request,
not about how much a request decides — and adding a limiter to satisfy an
analyser, against the rule this section states, would make the rule mean less
each time it is done.

`PUT /api/admin/sync/sources/:sourceId/line` — a source's fame line (ADR-0052
decision 6), the pair of sitelink counts a run reads at its start, and since #581 the
optional second pair for the finds a kind's museums hold (ADR-0058 decision 5) — stays exempt
beside it, and CodeQL flags it too. It runs one `SELECT` to decide 404 from 409
(the source must exist and keep a line for this route to move) and one `UPDATE`
of that same row's `api_config`, and nothing follows the commit: like the gate
switch, it changes only what a *future* run admits, never a row a reader sees
today. One admin sets one or two pairs of integers by hand from the source card — the same
shape as the gate switch, and the same reasoning: admin routes are unlimited by
design, and the attack surface here is a compromised admin account, not a client
hammering the endpoint. Its CodeQL alert is dismissed against this paragraph —
under a new number each time the line moves, since an alert's identity is its
location, so no number is written here.

`POST /api/experiences/sources/:sourceId/publish-waiting` carries
`authenticatedLimiter`, and it is the clearest case of the criterion rather than a
borderline one: it runs the publish transaction once per waiting object, so its
cost scales with the source's backlog instead of with the request, and any of
them can move its place. Named in full rather than as "the
same limiter" — the sentence used to sit at the end of the paragraph above, where
the nearest antecedent was the gate switch, a route that carries none.

`POST /api/experiences/review/answer` (#852) carries `authenticatedLimiter` on the
same criterion with the same force: it answers up to a page of review rows — the
queue's own maximum of 100 — each through the writer its single-row card calls,
one transaction per object, and five of those writers can write a place's region
rows: a publish, an overriding admission verdict or an accepted source coordinate
can move the place, and a verdict on a withdrawn row or a refused unread part
changes which regions count its whole.
Sixty a minute bounds a runaway client at 6 000 objects a minute and is invisible
to a curator, whose all-matching walk sends one request per hundred rows.
The crowding answers (#2282, ADR-0180) carry it on the same criterion: up to a
hundred places a request, each publishing or refusing through its card's writer
and recounting the crowding around it as it commits, about half a second in
Rome's centre. The crowding window's two reads carry it too, for a cost a reader
cannot bound: the region's list counts the rule for each place of its tail, up to a
thousand places, 317 ms for Lazio's 127 churches on the development catalogue, and
a place's circle lists up to 500 places around it, 4 ms around the Pantheon (#2358). The
two single-row refusals beside it (ADR-0053) part on the same check. `POST
/:id/refuse-arrival` joins the verified-exempt list: one membership row inside
one transaction, touching nothing a reader sees — the row was hidden already —
with nothing after its `client.release()`. `POST
/:id/refuse-contents` carries `authenticatedLimiter`, for the branch
`/:id/publish` is limited for: a refused point counts toward no region any more
(ADR-0053), so its whole's region rows are rewritten in every world view with
geometry, in the same transaction. `POST
/:id/unrefuse-contents` (#859) is limited for the same branch read backwards: a
point asked about again counts toward its regions once more, and its whole's rows are
rewritten exactly as its opposite's are.

CodeQL raises `js/missing-rate-limiting` on every route this section exempts, on
either router — the curator ones in `experienceRoutes.ts` and the admin ones in
`adminDeclaredRoutes.ts`, `adminImportRoutes.ts` and `adminImportReviewRoutes.ts` — and each such alert is dismissed against this section. The
count is deliberately not written down, because it has already been wrong twice:
once when a route was added to a row of this table, and once when this sentence
outlived the route it counted.

## Adding rate limiting to new endpoints

When adding a new route, choose the appropriate limiter:

| Endpoint type | Limiter to use | Import from |
|---------------|----------------|-------------|
| Public read (no auth) | `publicReadLimiter` | `middleware/rateLimiter.ts` |
| Public search / external API call | `searchLimiter` | `middleware/rateLimiter.ts` |
| Authenticated user action | `authenticatedLimiter` | `middleware/rateLimiter.ts` |
| A signed-in user's read of everything they own | `dataExportLimiter` | `middleware/rateLimiter.ts` |
| Auth flow (login, register, etc.) | Create dedicated limiter | `middleware/rateLimiter.ts` |
| Admin/curator only | None needed | — |
| Admin/curator, **and** long-running or destructive | `expensiveAdminLimiter` | `middleware/rateLimiter.ts` |
| Curator batch whose cost scales with a backlog | `authenticatedLimiter` | `middleware/rateLimiter.ts` |
| A curator's read of an outline from an outside service | `outlineReadLimiter` | `middleware/rateLimiter.ts` |
| Any route whose request asks a paid model | `modelCallLimiter` | `middleware/rateLimiter.ts` |

The criterion for the long-running row is not "is it admin-only" but "does a repeat
request cost more than the request": long-running, destructive, or discarding the
previous run's result. Being behind `requireAdmin` does not make a 130-second
destructive operation safe to fire six times a minute by accident.

The last row exists because those two answers pull apart for a curator working a
queue. `publish-waiting` qualifies as expensive — its cost is one transaction per
waiting object — but 5/min is a ceiling on *the person*, and a curator answering a
backlog in batches would hit it mid-work. So the rule is: bound the runaway client
at 60/min and leave the human alone, unless a single call is expensive on its own
(a re-match is 20–130s and discards its predecessor's output; a publish is one
transaction). § 5 above records which routes this has been applied to and why.

**Important:** A rate limiter runs **before** anything else a route does, the reading of its body included. A route (ADR-0071) names it in its declaration, and the registry puts it first in the chain. The one that has to read the body to decide, `extractionAnswerLimiter`, is declared as the route's `bodyLimiter` and runs once the caller is known and the body is read (ADR-0296):

```typescript
defineRoute({
  method: 'get', path: '/example', access: 'optional', cache: 'revalidate', limiter: publicReadLimiter,
  query: schema, response: Answer, handler,
});
```

## Technical details

- All limiters use `standardHeaders: 'draft-7'` (returns `RateLimit-*` headers per IETF draft)
- Legacy `X-RateLimit-*` headers are disabled
- Keying is IP-based (default `express-rate-limit` behavior via `req.ip`)
- In-memory store (default); consider Redis store for multi-instance deployments
- **Two read tiers take their ceiling from the environment**, because one IP is
  one visitor everywhere except the isolated E2E stack, where every request
  comes from a single browser container and the whole smoke suite shares one
  budget. `RATE_LIMIT_PUBLIC_READ_MAX` and `RATE_LIMIT_SEARCH_MAX` are read once
  at import by `readCeiling()`, and **only a positive integer moves them** —
  unset, empty, fractional, zero or unparseable is the production number, so an
  environment nobody configured is the strict one. `docker-compose.test.yml` is
  the only place that raises them, and it raises rather than removes them so a
  runaway loop is still stopped by something. `rateLimiter.test.ts` pins the
  fallbacks, the wiring, and that no auth or write tier reads the environment at
  all.

  Worth knowing for the next lane failure: exhausting this budget does not look
  like a rate-limit error anywhere. `GET /api/world-views` answers 429, the
  client reads the rejection as an empty list, and the app draws its "fresh
  installation" screen with no world view to adopt — which reads as a seeding
  problem. Suspect the budget when a whole suite's first navigation stops
  working and nothing in the failure names a limit (#592).
