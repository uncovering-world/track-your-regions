/**
 * What the two Lighthouse runners share: the page lane (`lighthouse.mjs`) and
 * the played devices (`devices.mjs`).
 */
import fs from 'node:fs';
import path from 'node:path';

/**
 * Puts the ids and the port a budgets file's pages are asked with into its
 * strings. The file carries the ones its baseline was measured on;
 * PERF_WORLD_VIEW, PERF_REGION and PERF_EXPERIENCE (set by
 * scripts/perf-local.sh from --world-view, --region and --experience) name
 * another database's. Substituted into every `{worldView}`, `{region}` and
 * `{experience}` in the URLs and in expectRequestMatching.
 *
 * Likewise the port: the dev stack maps the frontend wherever .env says
 * (scripts/perf-local.sh exports FRONTEND_PORT from it). The CI budgets name
 * the in-network port, which no .env moves, and use no placeholder.
 */
export function placeholders(budgets, env) {
  const values = {
    worldView: String(env.PERF_WORLD_VIEW ?? budgets.worldView ?? ''),
    region: String(env.PERF_REGION ?? budgets.region ?? ''),
    experience: String(env.PERF_EXPERIENCE ?? budgets.experience ?? ''),
    port: String(env.FRONTEND_PORT ?? budgets.port ?? '5173'),
  };
  const fill = (text) => Object.entries(values).reduce((filled, [name, value]) => filled.replaceAll(`{${name}}`, value), text);
  return { ...values, fill };
}

/**
 * The lane measures the production build and nothing else, and the dev
 * server answers on the same origin when the frontend container is up in
 * its other shape - the first run of this runner did exactly that and
 * reported 370 script requests, 19.7 MB and a 17 s LCP as if they were the
 * bundle's. Vite's dev server injects its client into every document, so
 * its presence is the tell; a built index.html references hashed assets.
 */
export async function assertProductionBuild(url) {
  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error(`${url} did not answer (${error.cause?.code ?? error.message}); is the stack up on that port?`);
  }
  const html = await response.text();
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}; is the stack up?`);
  }
  if (html.includes('/@vite/client')) {
    throw new Error(
      `${url} is served by Vite's dev server; the performance lane measures the production build. ` +
        'Start the stack with FRONTEND_MODE=preview (scripts/test-stack.sh run-perf does).',
    );
  }
  if (!/\/assets\/[^"']+\.js/.test(html)) {
    throw new Error(`${url} does not look like a built index.html (no /assets/*.js reference)`);
  }
}

/**
 * Only this runner's own files are removed, so a stale representative run
 * from last time cannot be read as this time's; anything else in the
 * directory is left alone.
 */
export function resetOutputDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) {
    if (/\.report\.(json|html)$/.test(name) || name === 'manifest.json' || name === 'assertion-results.json') {
      fs.rmSync(path.join(dir, name));
    }
  }
}

export function describe(lhr) {
  const a = lhr.audits;
  const ms = (id) => (Number.isFinite(a[id]?.numericValue) ? `${Math.round(a[id].numericValue)} ms` : 'n/a');
  const score = lhr.categories.performance?.score;
  const cls = a['cumulative-layout-shift']?.numericValue;
  return [
    `perf ${Number.isFinite(score) ? Math.round(score * 100) : '?'}`,
    `LCP ${ms('largest-contentful-paint')}`,
    `TBT ${ms('total-blocking-time')}`,
    `CLS ${Number.isFinite(cls) ? cls.toFixed(3) : 'n/a'}`,
    `TTI ${ms('interactive')}`,
  ].join(' | ');
}

/** `/wv/9001` becomes `wv-9001`, `/discover/wv/9001` becomes `discover-wv-9001`. */
export function slugOf(url) {
  const { pathname, search } = new URL(url);
  const route = pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'root';
  const query = search.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  return query ? `${route}-${query}` : route;
}

export function pathOf(url) {
  const { pathname, search } = new URL(url);
  return `${pathname}${search}`;
}
