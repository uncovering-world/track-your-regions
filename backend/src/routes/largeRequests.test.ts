/**
 * The routes whose request asks more of the server than the rest (ADR-0296):
 * a body over a megabyte, and a read past the time limit of a request's reads.
 * The lists are written out, so a route joins one in the change that needs it,
 * with its reason, and none of them is open to a stranger.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { Route } from '../api/route.js';
import { OVERLAY_IMAGE_MAX_BYTES } from '../types/index.js';

const LARGE_BODIES = {
  'POST /api/admin/wv-import/import': 50,
  'POST /api/world-views/:worldViewId/regions': 50,
  'POST /api/world-views/regions/:regionId/hull/preview': 50,
  'POST /api/world-views/regions/:regionId/members': 50,
  'PUT /api/world-views/regions/:regionId/geometry': 50,
  'PUT /api/world-views/regions/:regionId/image-overlay': 15,
};

const LONG_READS = [
  'GET /api/admin/data-assertions',
  'GET /api/admin/wv-import/matches/:worldViewId/children-coverage',
  'GET /api/admin/wv-import/matches/:worldViewId/coverage',
];

let routes: Array<[string, Route]>;

// Every route module is imported, which takes longer than the default ten seconds on a busy machine.
beforeAll(async () => {
  const { MOUNTS } = await import('./mounts.js');
  routes = MOUNTS.flatMap(({ prefix, routes: mounted }) => mounted
    .map((route): [string, Route] => [`${route.method.toUpperCase()} ${prefix}${route.path}`, route]));
}, 30000);

describe('a request that asks more than the rest', () => {
  it('may hold more than a megabyte on these routes alone, all of them an admin\'s', () => {
    const large = routes.filter(([, route]) => route.bodyLimit);
    expect(Object.fromEntries(large.map(([name, route]) => [name, route.bodyLimit?.megabytes]))).toEqual(LARGE_BODIES);
    expect(new Set(large.map(([, route]) => route.access))).toEqual(new Set(['admin']));
  });

  it('may read past the time limit on these routes alone', () => {
    expect(routes.filter(([, route]) => route.longRead).map(([name]) => name).sort()).toEqual(LONG_READS);
  });

  it('takes a reference map of the largest size the editor sends, as text', () => {
    const asText = Math.ceil(OVERLAY_IMAGE_MAX_BYTES / 3) * 4;
    expect(LARGE_BODIES['PUT /api/world-views/regions/:regionId/image-overlay'] * 1024 * 1024).toBeGreaterThan(asText + 100_000);
  });
});
