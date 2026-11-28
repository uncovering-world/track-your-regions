import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { backendSrc } from '../repo-root.mjs';

/**
 * libpg_query, PostgreSQL's own parser compiled to WebAssembly (#2654): the SQL gates read
 * the schema through the trees and tokens the server itself would produce, never a pattern.
 *
 * It is installed with the backend, pinned in backend/package.json, because the gates'
 * specs run in the backend unit lane, also inside the backend container, where the backend's
 * node_modules is the only install there is; the scripts resolve it from there, as
 * `npm run lint:scripts` runs the backend's eslint.
 */
const pg = createRequire(join(dirname(backendSrc), 'package.json'))('libpg-query');
await pg.loadModule();

export const { parseSync, parsePlPgSQLSync, scanSync } = pg;
