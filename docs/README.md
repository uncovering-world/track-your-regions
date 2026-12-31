# Documentation

## Structure

```
docs/
├── README.md              ← this file
├── decisions/             ← Architecture Decision Records (immutable once Accepted)
├── research/              ← dated research reports an issue or ADR cites (immutable)
├── security/              ← OWASP ASVS security profile, checklist, audit reports
├── sources/               ← the register of sources looked at for filling a kind (one record each)
├── tech/                  ← technical docs of what exists
├── vision/                ← non-technical vision and user stories
│   ├── vision.md          ← root vision document (start here)
│   └── ...                ← feature-specific vision docs
└── local/                 ← gitignored: plans, drafts, session state, inbox, archive
```

Everything above `local/` is published: English, final, and describing what exists or what was
decided. § Where things live says what goes where.

## Tech — Implemented Features

| Document | Topic |
|----------|-------|
| [authentication.md](tech/authentication.md) | JWT, OAuth 2.0, access levels, token lifecycle, signing up by email |
| [privacy-page.md](tech/privacy-page.md) | The privacy page and the legal notice — the operator's settings, where each statement is read from, the list of servers a browser contacts, the line at the end of every page |
| [data-export.md](tech/data-export.md) | What a traveller downloads of their own data — every field of the JSON file, the CSV for a spreadsheet, and what is left out |
| [first-run-setup.md](tech/first-run-setup.md) | First-run setup wizard, `.env` generation, admin bootstrap, optional integrations, clean-slate reset |
| [email-setup.md](tech/email-setup.md) | Email infrastructure setup (dev console, production SMTP) |
| [domain-model.md](tech/domain-model.md) | The words of the product, the three divisions of the land among them (base substrate, political territory set, travel canon), and its core entities, aggregates and relationships |
| [ddd-overview.md](tech/ddd-overview.md) | Domain-Driven Design concepts used in the project |
| [experiences.md](tech/experiences.md) | Experience sources, sync, region assignment, API |
| [filling-a-kind.md](tech/filling-a-kind.md) | How a kind is filled in three tiers — what a source of each tier must provide, how a candidate is found, judged (the scorecard, the terms) and kept, the source families' verdicts, the rules tried on known places (ADR-0048, ADR-0178), and Wikipedia readership measured as a second world-tier door and a signal for the surroundings tier's cut (ADR-0055 and ADR-0056; ADR-0057 in draft) |
| [dumps.md](tech/dumps.md) | Public dumps — the shared pipeline bulk reads go through: the catalog of dumps, how the newest complete file is found and verified, stream or local copy, the host's rules, the build ledger and the admin panel (ADR-0101) |
| [external-services.md](tech/external-services.md) | Outside services: every service the backend, the browser or a script calls, its operator's rules, the code that calls it, whether it complies and the open issues (#1308, ADR-0148) |
| [experience-map-ui.md](tech/experience-map-ui.md) | The map screen: marker layers, hover and selection sync, places of several points |
| [addresses.md](tech/addresses.md) | The URL grammar — what a link carries, ids vs slugs, push vs replace, silent degradation, where it is implemented |
| [world-views.md](tech/world-views.md) | Custom regional hierarchies, geometry computation |
| [custom-subdivision-map-tools.md](tech/custom-subdivision-map-tools.md) | Create Subregions map tab internals (`assign/split/cut`), geometry loading, pagination |
| [geometry-columns.md](tech/geometry-columns.md) | Geometry system reference — pipeline rules, columns, triggers, functions, tile cache |
| [hull-geometry.md](tech/hull-geometry.md) | Hull visualization for scattered regions, concave hull generation |
| [gadm-mapping.md](tech/gadm-mapping.md) | GADM database structure and integration |
| [STATE-MANAGEMENT.md](tech/STATE-MANAGEMENT.md) | Where the Create Subregions dialog keeps its state: the database, the browser |
| [rate-limiting.md](tech/rate-limiting.md) | Rate limiting tiers, per-endpoint strategy, adding limiters to new routes |
| [hacking.md](tech/hacking.md) | Practical engineering guide for local debugging and safe changes |
| [development-guide.md](tech/development-guide.md) | Code organization conventions, splitting patterns, commit hygiene |
| [agent-roles.md](tech/agent-roles.md) | Which role a session gives a helper, the model and effort of each role and of a skill, and when they are looked at again |
| [gates.md](tech/gates.md) | Which gates a change asks for — the map from each gate to its inputs, how to read a run of it, how CI applies it, and what it does not reach |
| [data-assertions.md](tech/data-assertions.md) | Catalogue Checks — invariants over the live catalogue's rows, and the debt it carries |
| [catalogue-coverage.md](tech/catalogue-coverage.md) | Catalogue coverage — the register of kinds of experience, live and proposed, the lists of what a traveller expects in each surveyed region, each kind's calibration list (a proposed kind's before its first run) of the tops a traveller expects of it, their file formats and what the reader refuses, the tables they load into, and the report of what the catalogue holds of them, which proposed kind they ask for most and how each kind stands to its own list (ADR-0081, #1864) |
| [gold-standard.md](tech/gold-standard.md) | The gold standard of the reference cities — one YAML file per place or work in the catalogue model's shape, its classes of field, the gate that checks it and the annotation guidelines (ADR-0270, #3175) |
| [performance.md](tech/performance.md) | Performance lane — what is measured, the baseline, the budgets and their ratchet rule, known breaches |
| [review-surface.md](tech/review-surface.md) | How much review a branch asks for — the baseline over merged PRs, the budget it sets and the rule for moving it |
| [work-tracking.md](tech/work-tracking.md) | How work is tracked — the board and the metadata an issue carries, picking work, the queues, triage and how an issue is written |
| [shared-frontend-patterns.md](tech/shared-frontend-patterns.md) | Shared UI components and utilities — full inventory with "use this, not that" reference |
| [design-system.md](tech/design-system.md) | How a screen is built: the meaning of each colour, text sizes, spaces, corners, when a tile, a row, a card, the panel or a dialog, pictures, and what not to do |
| [interface-writing.md](tech/interface-writing.md) | How the text on screen is written: sentence length, figures, dates, the source named, what a card asks first, each role's words |
| [maplibre-patterns.md](tech/maplibre-patterns.md) | MapLibre + react-map-gl patterns and pitfalls — overlapping layers, MVT properties, feature IDs, fonts, paint priority |
| [world-view-import.md](tech/world-view-import.md) | WorldView Import — matching algorithm, API endpoints, admin UI |
| [world-view-import-format.md](tech/world-view-import-format.md) | WorldView Import JSON format specification for source-agnostic imports |

## Sources — the register

| Document | Topic |
|----------|-------|
| [sources/README.md](sources/README.md) | The source register: one record per source looked at for filling a kind — its schema, the status vocabulary, what reads it |
| [sources/museums/](sources/museums/) | Registers and lists that enumerate museums, one record each (Muséofile, Poland's state register, Italy's Luoghi della cultura, Peru's ministry directory, Museumsportal Berlin) |
| [sources/global/](sources/global/) | Sources that enumerate any kind, read per unit (Wikidata, Wikivoyage, OpenStreetMap) and the commercial ones refused on terms (Google Places, Tripadvisor) |

## Vision

| Document | Topic |
|----------|-------|
| [vision.md](vision/vision.md) | **Root vision** — project idea, user roles, design principles |
| [political-territory-set.md](vision/political-territory-set.md) | What the product needs from the political territory set: three requirements, when a release is ready, what comes first and what is not needed |
| [base-substrate.md](vision/base-substrate.md) | What the product needs from the base substrate, the ground at its finest: five requirements, which set each is needed for, and what is not needed |
| [EXPERIENCES-OVERVIEW.md](vision/EXPERIENCES-OVERVIEW.md) | **Experiences master overview** — kinds and sources, venues & treasures, type & significance, tracking, gamification, phases (start here for experiences) |
| [QUIZ-SYSTEM.md](vision/QUIZ-SYSTEM.md) | Quiz design: card types, rounds, adaptiveness, data import |
| [CONNECTION-LEVEL-CHECKLIST.md](vision/CONNECTION-LEVEL-CHECKLIST.md) | Depth-of-connection criteria and mechanics |
| [PROPOSED-EXPERIENCE-CATEGORIES.md](vision/PROPOSED-EXPERIENCE-CATEGORIES.md) | Detailed proposals for 25+ kinds of experience with their data sources (the file keeps its older name) |
| [EXPERIENCE-TYPE-AND-SIGNIFICANCE.md](vision/EXPERIENCE-TYPE-AND-SIGNIFICANCE.md) | Kinds and the closed type vocabulary a kind may have inside it (ADR-0045), and binary significance (Iconic or default) |
| [REGIONAL-PROFILE.md](vision/REGIONAL-PROFILE.md) | Region snapshot cards, "changes since your visit" |
| [LOCALS-PERSPECTIVE.md](vision/LOCALS-PERSPECTIVE.md) | User-generated local knowledge content |
| [user-stories-general.md](vision/user-stories-general.md) | Core user stories (registration, tracking, social) |
| [user-stories-regions-listing.md](vision/user-stories-regions-listing.md) | Browse and search regions |
| [user-stories-journey-planning.md](vision/user-stories-journey-planning.md) | Trip planning and journey creation |
| [user-stories-ai-interview.md](vision/user-stories-ai-interview.md) | AI-assisted travel reflection |

## Decisions

| Document | Topic |
|----------|-------|
| [README.md](decisions/README.md) | ADR index, process guide, and template |

## Research

| Document | Topic |
|----------|-------|
| [README.md](research/README.md) | What a research report is, when one is published, and how a draft becomes one |

## Security

| Document | Topic |
|----------|-------|
| [SECURITY.md](security/SECURITY.md) | Application security profile, OWASP ASVS target level, known gaps |
| [asvs-checklist.yaml](security/asvs-checklist.yaml) | OWASP ASVS 5.0 verification checklist (machine-readable) |
| [standards-register.md](security/standards-register.md) | Which OWASP standards beside ASVS the product and its delivery are held to, at which level, and why the others are not |
| [agentic-checklist.yaml](security/agentic-checklist.yaml) | OWASP Top 10 for Agentic Applications checklist of the agents that work on the repository (machine-readable, ADR-0249) |
| [llm-threat-model.md](security/llm-threat-model.md) | Every language-model call the product makes: what enters the prompt and who controls it, the tools, where the answer goes and who acts on it |
| [llm-checklist.yaml](security/llm-checklist.yaml) | OWASP Top 10 for LLM Applications 2026 checklist of those calls (machine-readable, #1059) |
| [api-checklist.yaml](security/api-checklist.yaml) | OWASP API Security Top 10 2023 checklist of the REST API, the tile server and the CV service, with the list of every door a request can knock on (machine-readable, #3011) |
| [container-checklist.yaml](security/container-checklist.yaml) | OWASP Docker Security Cheat Sheet checklist of every image the stack builds or pulls (machine-readable, #3013) |
| [cicd-checklist.yaml](security/cicd-checklist.yaml) | OWASP Top 10 CI/CD Security Risks checklist of how a change is built, checked and merged, GitHub's settings included (machine-readable, #3012) |
| [scvs-checklist.yaml](security/scvs-checklist.yaml) | OWASP SCVS 1.0 checklist of the third-party components: what they are, where they come from and how they are checked (machine-readable, #3014) |

Security audits are run via Claude Code slash commands (`/security-audit`, `/security-check`, `/security-review`).
Audit reports are saved to `docs/security/audit-YYYY-MM-DD.md`, or `audit-YYYY-MM-DD-<name>.md` for an audit of one checklist (`/security-audit` step 4).

Local security scanning:
- `npm run security:scan` — Semgrep SAST (OWASP Top 10, Node.js, React, secrets detection)
- `npm run security:deps` — the npm trees: known vulnerabilities, signatures, install scripts and licences
- `npm run security:py:deps` — cv-python's lockfiles and known vulnerabilities in what they name
- `npm run deps:age` — what is behind its latest version, and until when each runtime is supported
- `npm run security:all` — the fast gates plus the slow scans, each one run only
  if the change touched what it reads (`docs/tech/gates.md`)

## Where things live

Each kind of information has one home
([ADR-0079](decisions/0079-each-kind-of-project-information-has-one-home.md)). This section is
the one statement of the rule; `CLAUDE.md`, the development guide and the commands point here.

| What | Home | Lifetime |
|------|------|----------|
| **Intent**: what to do, why, its priority and order | GitHub issues. The roadmap is the open milestones (each with an exit criterion), a theme is an Epic, a far-off idea is a Low Epic with no milestone. The order of the kinds the catalogue lacks is computed: `db/catalogue-coverage/missing-kinds.md` ([ADR-0307](decisions/0307-the-kinds-the-catalogue-lacks-stand-in-one-order-the-survey-lists-give.md)) | until done |
| **The order of the work toward a goal**: its items, their reasons, who holds it, what it claims, and how the order changed | a queue: one issue labelled `queue`, with its journal in the comments ([ADR-0114](decisions/0114-work-is-held-in-queues-one-issue-per-goal.md), `/queue`) | until its *Done when* holds |
| **What exists** | `docs/tech/`, `docs/security/`, `docs/sources/` | updated with the code that changes it |
| **The product, as it is and where it is heading** | `docs/vision/` (the direction in words; each step of it is an issue) | updated with every user-facing change |
| **Decisions** | `docs/decisions/` (an ADR is a Draft inside its pull request, then Accepted). An ADR names the issues built to it and each names it back, so intent and decision are read together ([README](decisions/README.md) § An ADR names the issues built to it) | immutable once Accepted |
| **Research a decision rests on** | `docs/research/YYYY-MM-DD-slug.md`, only when an issue or ADR cites it ([README](research/README.md)) | immutable |
| **The working plan of issue N** | `docs/local/plans/<N>-slug.md` | from the start of the work to its merge: then what was not built is filed as issues, and the plan is deleted or archived |
| **A research draft** | `docs/local/research/<topic>/` | until it is published or dropped |
| **One session's state**: its scratch, never the order of the work, which is its queue's | `docs/local/sessions/YYYY-MM-DD.md` | the session |
| **The coordinating session's**: where the dev stack runs and how it is reached, and what is running and owed | `docs/local/syncer/` (`setup.json`, `setup.md`, `state.md`), written by `/syncer` | living: the setup while the machine holds it, the state from one Syncer session to the next |
| **The sweep of open issues**: what each issue was judged to be, at which commit, and how far the last full sweep came | `docs/local/issues-sweep/`, written by `/issues-sweep` | living: losing it costs a full pass, since each close carries its proof on the issue |
| **What Wikidata lacks or has wrong**, as any work here meets it | `docs/local/wikidata-findings.jsonl`, written by `scripts/wikidata-finding.mjs` | living: a finding stays, marked once Wikidata is corrected (`docs/tech/work-tracking.md` § What Wikidata lacks or has wrong) |
| **An unsorted note** | `docs/local/inbox/` | until `/issue-upload` turns it into issues or a document |
| **Finished or stale local files** | `docs/local/archive/` | until `/docs-sweep` deletes them |
| **How an agent should work** (feedback, gotchas, references) | the agent's own memory | living; never project status |

The rules that follow from it:

- **Published means English and final.** Nothing under `docs/` outside `docs/local/` is a draft.
  A draft in any language stays in `docs/local/` until it is finished.
- **A plan has an issue number.** A plan without one does not exist: file the issue first, or it
  is session scratch.
- **No roadmap, strategy or "next session" document** sits beside the issues. Their content is a
  milestone description, an Epic, or an issue.
- **A change to what exists updates its doc in the same pull request.** A user-facing change also
  updates `docs/vision/vision.md`. A planned change touches no published doc.
- **`/docs-sweep`** lists what has drifted:
  - local plans whose issue is closed;
  - local files with no issue number;
  - stale drafts and session files;
  - memory that holds project status.

`docs/tech/planning` and `docs/inbox` are symlinks into `docs/local/` while sessions still use the
old paths.
