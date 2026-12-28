# The privacy page and the legal notice

`/privacy` says what the product records about a person, why, for how long, who else sees it and
what the person can do about it. `/legal-notice` says who runs the deployment (#1177). Both are
public. The page says what the code does. It claims no law is met by it, and asks for no consent,
since nothing in the product waits for one.

## Who runs the site is the deployment's

Anyone may run this product, so the repository names no operator. Four settings do, read by
`backend/src/config/site.ts`:

| Setting | What it is for | Rule | Unset |
|---|---|---|---|
| `OPERATOR_NAME` | The person or body that runs the site. It makes the legal notice exist. | any text | no legal notice, and no link to one |
| `OPERATOR_ADDRESS` | Their postal address, on the legal notice. One line, in quotes. | needs `OPERATOR_NAME` beside it | the notice has no address |
| `OPERATOR_EMAIL` | Where a visitor writes about their data, on both pages. | one email address | "write to the operator of this site" |
| `HOST_LOG_DAYS` | How many days the host or the web server keeps its log of requests, which holds IP addresses. | a whole number of days up to 9999, 0 for no log | the page says that the operator has not said |

- **At startup** `validateEnv` refuses a value its rule does not take: in production the server does
  not start, in development it warns and the page shows the setting as unset. A production server
  with neither a name nor an email starts and warns once. A public deployment usually needs both, and
  some countries require an operator to publish a name and a postal address. Which ones apply is the
  operator's to find out.
- **To the web** `GET /api/site` answers these four and nothing else (`SiteDetails`, a strict schema).
  The web reads it once a tab (`useSiteDetails`) and draws every value as text.
- The product itself keeps no log of requests. `HOST_LOG_DAYS` states what the operator's own host or
  proxy is set to: it sets nothing.

## What the page says, and where each statement comes from

The rows are in `frontend/src/components/site/privacyFacts.tsx`. A change that adds, drops or keeps
longer a piece of personal data changes its row in the same pull request.

| On the page | Read from |
|---|---|
| Request counts, two hours at most | `middleware/rateLimiter.ts`: windows up to an hour, in the memory store of `express-rate-limit`, which drops an address one window after its last |
| Error log | `middleware/errorHandler.ts` and the auth controllers print a caught error through `loggedError` (`middleware/loggedError.ts`), which masks every email address and leaves out the row a database error quotes; an account is named by its number |
| Name, email, password, Google or Apple account, dates | `users` in `db/init/01-schema.sql`; `services/authService.ts`; `services/passwordHash.ts`; `auth/strategies/` |
| Visits and trips; the copy a merge keeps | `user_visits`, `user_visit_trips`; `merges_forget_account()` in `db/init/12-visits.sql` |
| New places | `user_new_badge_views`, `experienceNewBadge.ts` |
| Browsers signed in | `refresh_tokens` and `cleanup_refresh_tokens()`, run every six hours |
| Asking to sign up | `sign_up_links` and `services/signUpLinks.ts`: 24 hours, and up to six more until the next cleanup |
| Forgotten password | `password_reset_links` and `services/accountPassword.ts`: 1 hour, and up to six more until the next cleanup |
| Erased after 14 days | `ACCOUNT_DELETION_DAYS` (`@tyr/shared/auth`), [authentication.md](authentication.md) § Deleting an account |
| A curator's acts, and the number that stays | [SECURITY.md](../security/SECURITY.md) § Data Classification |
| Who sees it | `/api/users/me` for the owner; `userSearchController.ts` and `curatorController.ts` for an admin |
| The cookie | `controllers/auth/sessionTokens.ts` |
| What the browser keeps | the keys listed in `docs/security/asvs-checklist.yaml`, V14.3.3 |
| Who else the browser contacts | `frontend/src/constants/thirdPartyHosts.ts`, below |
| What the site passes on | [external-services.md](external-services.md); [llm-threat-model.md](../security/llm-threat-model.md) for the model calls |

## The servers a browser contacts

`THIRD_PARTIES` lists every host that is not the deployment's and that the browser loads from by
itself: who runs it, what for and when. The page draws the list. `thirdPartyHosts.test.ts` reads every
module of the web and of `packages/shared`, the document and the stylesheets, and fails on:

- a host in a string that is neither on the list nor in the spec's `ONLY_LINKED`;
- a host that stands where the browser loads it (`tiles`, `glyphs`, `src`, `fetch(…)` and the like)
  and is not on the list, whatever `ONLY_LINKED` says;
- a host of `PICTURE_HOSTS` the list leaves out;
- an entry of either list that nothing in the sources backs any more.

A host the sources do not spell stands in the spec's `LED_TO` with the line that leads there: the
redirect of a sized Commons picture, the two sign-in pages, and a
Google account's picture. No test can see a redirect change, so whoever changes such a line opens a
page and reads the browser's network log.

Two more hosts hear from a browser only when a load fails. Wikimedia and Cloudflare, which delivers
OpenFreeMap's maps, answer with the headers `Report-To` and `NEL` (Network Error Logging), and a
browser that supports them then sends its report to `intake-logging.wikimedia.org` or
`a.nel.cloudflare.com`. They were seen on 2026-12-22 in the answers to `curl -sIL` for a sized Commons
picture, at each of its redirects, and on 2026-12-28 for OpenFreeMap's style. The page says this in a
sentence under the table, since nothing is fetched from either host.

A deployment that draws its maps on a basemap of its own choosing (`BASEMAP_STYLE_URL`, ADR-0343) has the
host of that address added to the table by `chosenBasemap`, unless it is the site itself. A style can lead
to further hosts for its tiles and letters, which the page cannot know: an operator whose style does adds
them to the list.

## The line at the end of every page

`SiteFooter` is a caption-high line with *Privacy*, and *Legal notice* where the operator is named.
It lies over nothing:

| Screen | Where it stands |
|---|---|
| Map | the foot of the screen, under the part that scrolls, so the line stays where it is as the map arrives |
| Discover | a row under the three panels, at the left, where the open card does not cover it |
| Account, review, privacy, legal notice | the foot of the page |
| Admin panel | the foot of the section, beside the menu |
| The pages a sign-in or a letter's link lands on | the foot of the screen |

A dialog and a full-screen editor have none: the page under them does. The sign-up dialog says in one
sentence where the privacy page is, and opens it in a new tab, so what is typed stays.
