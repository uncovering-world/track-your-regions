# `@tyr/shared` — the rules both sides apply

The pure rules the backend and the frontend both apply, declared once and imported by both (ADR-0065, #789). Before this package the same rule was written twice — once per side, because no import crossed `backend/` and `frontend/` — and a backend test read the frontend's copy as text to hold the two equal. Each module here replaces one such pair.

## What belongs here

A module belongs here when **both sides apply it and the browser must already know it**: a list a card is drawn from and a run writes by, a fold a form and an endpoint both compare names with, a threshold the map and the database both measure by, a vocabulary the schema constrains and a screen labels. Everything in the bundle is something the frontend already shipped; nothing here is a secret, and nothing here authorises anything — that is decided on the server, per route.

A module does **not** belong here when it needs a runtime: anything that imports Express, React, `pg`, Zod, MapLibre or reads `import.meta.env` stays on its side. The compiler says so — `tsconfig.json` has `"types": []` and `lib: ["ES2022"]`, so neither Node's nor the DOM's globals resolve — and the manifest has no `dependencies`. A rule that is SQL text (`tidyLabelSql`) or a fetch address (`pictureFetchUrl`) stays on the backend beside the shared rule it spells.

Where the schema is a third statement of a rule (a `CHECK` list, an enum), the shared declaration is pinned to it **by a type**, in `backend/src/db/curationLogActions.test.ts`, never by reading a file: `CheckValue<…>` from the generated row types (ADR-0064) and the union here have to be the same type, or the typecheck fails.

## The lint of the text on screen

`lint/screenText.mjs` is the one file outside `src/`: the ESLint rule that holds the text a person reads to the measurable rules of `docs/tech/interface-writing.md` (#2433). Both packages' linters apply it, the web app's strings and the backend's screen texts alike, so it is stated here once. It is plain ESM with no imports, since Node loads it from `frontend/eslint.config.mjs` and `backend/eslint.config.mjs` as it stands, and no code imports it. A change to it runs both packages' lint and unit lanes, as any change here does; its specs are `frontend/src/utils/screenTextLint.test.ts` and `backend/src/services/screenTextLint.test.ts`.

## The generated files

`src/openapi.generated.json`, exported as `@tyr/shared/openapi`, is the API's OpenAPI 3.1 document, the contract every client is generated from: the web's (`frontend/src/api/client.generated.ts`, `curatorClient.generated.ts` for the operations only a curator may call and `adminClient.generated.ts` for the `admin` ones, ADR-0073) and a native one. `npm --prefix backend run api:openapi` renders it from the route declarations and the response schemas in `backend/src/api/responses/` (ADR-0072), and `backend/src/api/openApi.test.ts` fails while it lags them. `npm run lint:openapi` lints it with the rules in `redocly.yaml`. It is not written by hand: to change a response shape, change its schema. No module imports it.

## How it is consumed

Both packages depend on it as `"@tyr/shared": "file:../packages/shared"`, which npm links into `node_modules` and records in each lockfile. The package ships **TypeScript source**: `exports` point at `src/*.ts`, there is no build, and each consumer's own `tsc`, `tsx`, Vite and vitest read the source directly — so a type error here fails `typecheck:backend` and `typecheck:frontend` as well as `typecheck:shared`.

Two rules follow from shipping source:

- **One module, one concern, no relative import of a sibling.** Node's own type stripping runs the backend's emitted `dist/` against this source, and `./labels.js` would not exist on disk. A spec imports its module with the `.js` extension, which only vitest resolves.
- **Subpath exports only, no barrel.** `import { foldLabel } from '@tyr/shared/labels'`; a consumer bundles only the modules it imports (`"sideEffects": false`).

In Docker, `docker-compose.yml` hands this directory to each image as a named build context and the Dockerfiles copy it to `/packages/shared`, where `../packages/shared` from `/app` finds it exactly as on a checkout; the dev stack bind-mounts the whole directory there too, read-only, so a new module and its line in `exports` reach the running containers without an image rebuild (#1706). The dev server restarts when this `package.json` changes, since it reads the map only at start (`docs/tech/development-guide.md` § A rule both sides apply).

## Gates

`npm run check` runs `lint:shared`, `typecheck:shared` and `knip:shared` for any change under `packages/` (`scripts/gates.mjs`); the specs beside each module run in the backend's unit lane, the way `scripts/*.test.mjs` do. A one-time `npm install` here (or `npm ci --prefix packages/shared`) provides the lint and typecheck tooling; the consumers need no install here at all — the link target only has to exist.
