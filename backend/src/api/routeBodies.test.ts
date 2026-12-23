/**
 * A number in a JSON body arrives as a number, so no route's body coerces one.
 *
 * Path and query values arrive as text and are coerced on purpose
 * (`rowIdSchema`); a body's are already typed by JSON, and a `z.coerce.number()`
 * there would take `"7"`, `true` or `""` as a number while the OpenAPI document
 * promises an integer. `bodyRowIdSchema` is the body's id (`types/rowId.ts`).
 *
 * And a body that states a date of a place is `dated-facts`'s, or is named here
 * with its reason (#3353, ADR-0302).
 */

import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';

type Def = Record<string, unknown>;

/** Every schema under one that `found` names, by the path that reaches it; `key` is the field it is, empty where it is none. */
function pathsUnder(schema: unknown, found: (def: Def, key: string) => boolean, path: string, key = '', depth = 0): string[] {
  const def = (schema as { _zod?: { def?: Def } } | undefined)?._zod?.def;
  if (!def || depth > 16) return [];
  const paths: string[] = found(def, key) ? [path] : [];
  if (def.type === 'object') {
    for (const [name, field] of Object.entries(def.shape as Record<string, unknown>)) {
      paths.push(...pathsUnder(field, found, `${path}.${name}`, name, depth + 1));
    }
  }
  for (const wrapped of ['innerType', 'element', 'in', 'out', 'left', 'right', 'keyType', 'valueType']) {
    if (def[wrapped]) paths.push(...pathsUnder(def[wrapped], found, `${path}/${wrapped}`, '', depth + 1));
  }
  // A recursive body (`importTreeNodeSchema`) is a z.lazy; the depth cap ends its walk.
  if (def.type === 'lazy') paths.push(...pathsUnder((def.getter as () => unknown)(), found, `${path}/lazy`, '', depth + 1));
  for (const several of ['options', 'items']) {
    (def[several] as unknown[] | undefined)?.forEach((option, i) => {
      paths.push(...pathsUnder(option, found, `${path}[${i}]`, '', depth + 1));
    });
  }
  return paths;
}

/** Every coercing number or boolean under a schema, by the path that reaches it. */
const coercedUnder = (schema: unknown, path: string): string[] =>
  pathsUnder(schema, (def) => (def.type === 'number' || def.type === 'boolean') && def.coerce === true, path);

describe('route bodies', () => {
  it('coerce no number and no boolean', async () => {
    const { MOUNTS } = await import('../routes/mounts.js');
    const coerced = MOUNTS.flatMap(({ prefix, routes }) => routes.flatMap((route) => (
      route.body ? coercedUnder(route.body, `${route.method.toUpperCase()} ${prefix}${route.path}`) : []
    )));
    expect(coerced, 'a JSON body field is z.coerce: use z.number() (bodyRowIdSchema for an id)').toEqual([]);
  }, 30000);

  it('are walked through wrappers, arrays, tuples, records, unions and lazy schemas', () => {
    const coercing = z.coerce.number();
    const body = z.union([
      z.object({ ids: z.array(coercing).optional() }),
      z.object({ pair: z.tuple([z.number(), coercing]), byKey: z.record(z.string(), coercing).nullable() }),
      z.lazy(() => z.object({ depth: coercing })),
    ]);
    expect(coercedUnder(body, 'body')).toEqual([
      'body[0].ids/innerType/element',
      'body[1].pair[1]',
      'body[1].byKey/innerType/valueType',
      'body[2]/lazy.depth',
    ]);
  });
});

/**
 * The routes under a place, `dated-facts` aside, whose body states a year or a
 * month of it, each with why it is not that one path (ADR-0302). A route goes
 * from the list when its fact moves; a new one is a new fact of `DATED_FACTS`
 * unless a decision says otherwise.
 */
const DATED_APART: Readonly<Record<string, string>> = {
  'POST /:id/standing': 'Owed by #3353: the years a place, or its time in a kind, stood, and the start of a kind',
  'PUT /:id/heritage': 'Owed by #3353: the stays on the Danger List, beside criteria and an area, which are no dates',
  'PUT /:id/parts/listing': "Owed by #3353: a part's listing",
  'POST /:id/state': 'A review verdict that moves the admission (ADR-0217); the day it ends a listing on is owed by #3353',
  'POST /:id/held-periods': "A review card's answer to what a run held back (ADR-0217)",
  'POST /:id/time-proposals': "A review card's answer to a closure or a season OpenStreetMap proposes (ADR-0217)",
  'POST /:id/visit-question': "A review card's answer to whether there is anything to visit (#1770)",
  'POST /:id/closures': "A closure may end ahead, and keeps its row for the readers' notice (ADR-0217)",
  'POST /:id/seasons': 'A season is months of every year, not days (ADR-0217)',
  'POST /:id/past-positions': 'A past position is a point on the map with its days (#2893)',
  'PATCH /:id/edit': "A life at a place is saved with its marker's list as a whole, which names the place (#3325)",
  'PATCH /:id/works/:treasureId/edit': 'When a work was made is one date of the work, not periods of the place (#2651)',
};

/** The mutating routes under a place whose body states a year or a month, `dated-facts` aside. */
const datedRoutes = (routes: readonly { method: string; path: string; body?: unknown }[]): string[] => routes
  .filter(({ path, body }) => path.startsWith('/:id/') && path !== '/:id/dated-facts'
    && pathsUnder(body, (_def, key) => /(year|month)$/i.test(key), 'body').length > 0)
  .map(({ method, path }) => `${method.toUpperCase()} ${path}`);

describe('a dated fact of a place is corrected through one route (#3353, ADR-0302)', () => {
  it('and any other route that takes a date is named with its reason', async () => {
    const { MOUNTS } = await import('../routes/mounts.js');
    const routes = MOUNTS.filter(({ prefix }) => prefix === '/api/experiences').flatMap((mount) => mount.routes);
    expect(datedRoutes(routes).sort(), 'a new dated fact is an entry of DATED_FACTS and DATED_FACT_RULES, not a route of its own').toEqual(
      Object.keys(DATED_APART).sort(),
    );
    expect(Object.values(DATED_APART).filter((reason) => !/ADR-\d{4}|#\d+/.test(reason)), 'a reason cites its ADR or issue').toEqual([]);
  }, 30000);

  it('finds a route that corrects one dated fact alone', () => {
    const day = z.object({ year: z.number(), month: z.number().nullable() });
    const consecrated = z.discriminatedUnion('act', [z.object({ act: z.literal('add'), from: day.nullable() }), z.object({ act: z.literal('remove') })]);
    expect(datedRoutes([
      { method: 'post', path: '/:id/consecrations', body: consecrated },
      { method: 'post', path: '/:id/dated-facts', body: consecrated },
      { method: 'post', path: '/:id/reject', body: z.object({ regionId: z.number() }) },
      { method: 'get', path: '/:id/consecrations' },
    ])).toEqual(['POST /:id/consecrations']);
  });
});
