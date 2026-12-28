#!/usr/bin/env node
/**
 * The performance lane's runner: Lighthouse against each page in
 * lighthouse-budgets.json, several runs per page, the median run kept and
 * judged against the budgets there. Started by scripts/test-stack.sh inside
 * the e2e container (`npm run lighthouse`), where the pages, the backend and
 * the tile server all answer on the compose network.
 *
 * Lighthouse is driven through its Node API rather than Lighthouse CI: the
 * CI package pins a year-old Lighthouse whose dependency tree carried nine
 * high-severity advisories at the time of writing, for a feature set this
 * lane needs a small part of - N runs, a median, a handful of assertions,
 * reports on disk. What it writes keeps Lighthouse CI's shapes
 * (manifest.json, assertion-results.json) so the summary printer and anyone
 * used to that tool read it unchanged.
 *
 *   node perf/lighthouse.mjs [budgets.json]
 *
 * CHROME_PATH names the browser; unset, chrome-launcher looks for one.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import lighthouse, { desktopConfig } from 'lighthouse';
import { computeMedianRun, filterToValidRuns } from 'lighthouse/core/lib/median-run.js';
import { launch } from 'chrome-launcher';
import { withoutUnservedBasemap } from '../tests/unservedBasemap.mjs';
import {
  evaluateAssertions, gotSuccessfulRequestMatching, hasFailures, pageExpectations, validateAssertions,
} from './assertions.mjs';
import { offersWebGL } from './webgl.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const budgetsPath = path.resolve(process.argv[2] ?? path.join(here, 'lighthouse-budgets.json'));
const budgets = JSON.parse(fs.readFileSync(budgetsPath, 'utf8'));
const outputDir = path.resolve(here, '..', budgets.outputDir ?? 'lighthouse-report');
const runsPerUrl = Number(budgets.runs ?? 3);
// The world view, region and experience the pages name. The budgets file
// carries the ones its baseline was measured on; PERF_WORLD_VIEW,
// PERF_REGION and PERF_EXPERIENCE (set by scripts/perf-local.sh from
// --world-view, --region and --experience) name another database's.
// Substituted into every `{worldView}`, `{region}` and `{experience}` in the
// URLs and in expectRequestMatching.
const worldView = String(process.env.PERF_WORLD_VIEW ?? budgets.worldView ?? '');
const region = String(process.env.PERF_REGION ?? budgets.region ?? '');
const experience = String(process.env.PERF_EXPERIENCE ?? budgets.experience ?? '');
// Likewise the port: the dev stack maps the frontend wherever .env says
// (scripts/perf-local.sh exports FRONTEND_PORT from it); the budgets file
// carries the default. The CI budgets name the in-network port, which no
// .env moves, and use no placeholder.
const port = String(process.env.FRONTEND_PORT ?? budgets.port ?? '5173');
const fill = (text) => text
  .replaceAll('{worldView}', worldView)
  .replaceAll('{region}', region)
  .replaceAll('{experience}', experience)
  .replaceAll('{port}', port);
// A page can load and still not be the page the budgets were set on: an id
// the visitor cannot see falls back to the default world view without a
// word - after one request for it that answers 404. So the representative
// run must have made every request the file expects of the page, answered
// 2xx; a request alone proves nothing. The map view expects one more than
// the rest - a region tile - since a map whose worker died still paints its
// basemap and reads as loaded (pageExpectations says why).
const pages = pageExpectations(budgets, fill);
const urls = pages.map((page) => page.url);
// A lane that could not gate must not run, let alone pass: no budgets (the
// likely cause is a file shaped like a real lighthouserc, whose assertions
// sit under `ci.assert.assertions` - this runner reads them at the root), a
// mistyped level, a threshold that is not a number. Each page's own set is
// read, since a page may carry budgets of its own over the shared ones.
for (const page of pages) {
  try {
    validateAssertions(page.assertions);
  } catch (error) {
    throw new Error(`${path.relative(process.cwd(), budgetsPath)} (${pathOf(page.url)}): ${error.message}`);
  }
}

resetOutputDir(outputDir);
await assertProductionBuild(urls[0]);

const manifest = [];
const assertionResults = [];

// No run asks the basemap's servers (#2351, `tests/unservedBasemap.mjs`): the basemap's requests fail
// on the machine, so every count and byte line below reads a page without them.
const chrome = await launch({
  chromeFlags: withoutUnservedBasemap(budgets.chromeFlags ?? ['--headless=new']),
  chromePath: process.env.CHROME_PATH,
});
try {
  if (!(await offersWebGL(chrome.port))) {
    throw new Error(`This Chrome offers no WebGL, so no page would draw its map: give it a renderer in chromeFlags of ${path.relative(process.cwd(), budgetsPath)} (docs/tech/performance.md § The local run: the developer's own data)`);
  }
  for (const { url, expects, assertions } of pages) {
    const runs = [];
    for (let i = 1; i <= runsPerUrl; i += 1) {
      const result = await lighthouse(
        url,
        { port: chrome.port, output: ['json', 'html'], onlyCategories: ['performance'], logLevel: 'error' },
        desktopConfig,
      );
      const base = path.join(outputDir, `${slugOf(url)}-run${i}`);
      fs.writeFileSync(`${base}.report.json`, result.report[0]);
      fs.writeFileSync(`${base}.report.html`, result.report[1]);
      runs.push({ lhr: result.lhr, jsonPath: `${base}.report.json`, htmlPath: `${base}.report.html` });
      log(`${pathOf(url)} run ${i}/${runsPerUrl}: ${describe(result.lhr)}`);
    }

    // Lighthouse's own notion of the representative run (closest to the
    // median of its key timings), so what is judged is one real report,
    // not a metric-by-metric composite that no single run produced.
    const valid = filterToValidRuns(runs.map((r) => r.lhr));
    if (valid.length === 0) {
      throw new Error(`No valid Lighthouse run for ${url} - every run errored on a key metric`);
    }
    const median = computeMedianRun(valid);
    const missed = expects.find((fragment) => !gotSuccessfulRequestMatching(median, fragment));
    if (missed !== undefined) {
      throw new Error(
        `${pathOf(url)} got no successful request for "${missed}" - the page did not load world view ${worldView} (is it public on this database?), the region or experience it names, or the map never asked for its tiles`,
      );
    }
    for (const run of runs) {
      manifest.push({
        url,
        isRepresentativeRun: run.lhr === median,
        jsonPath: run.jsonPath,
        htmlPath: run.htmlPath,
        summary: { performance: run.lhr.categories.performance?.score ?? null },
      });
    }
    assertionResults.push(...evaluateAssertions(median, assertions, url));
    log(`${pathOf(url)} median: ${describe(median)}`);
  }
} finally {
  await chrome.kill();
}

fs.writeFileSync(path.join(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(outputDir, 'assertion-results.json'), JSON.stringify(assertionResults, null, 2));

// Every budget "off" is the other way to judge nothing; the summary refuses
// an empty results file too, but the runner should not exit 0 on it.
if (assertionResults.length === 0) {
  log('No budget was judged: every assertion is "off".');
  process.exit(1);
}

const spoke = assertionResults.filter((r) => !r.passed);
for (const r of spoke) {
  const property = r.auditProperty ? `:${r.auditProperty}` : '';
  const why = r.message ? ` (${r.message})` : '';
  log(`[${r.level}] ${r.auditId}${property} on ${pathOf(r.url)}: ${r.actual} ${r.operator} ${r.expected} failed${why}`);
}
if (hasFailures(assertionResults)) {
  log(`${spoke.filter((r) => r.level === 'error').length} budget(s) over: see ${path.relative(process.cwd(), budgetsPath)}`);
  process.exit(1);
}
log(`All budgets met (${assertionResults.length} assertions over ${urls.length} pages, ${runsPerUrl} runs each).`);

/**
 * The lane measures the production build and nothing else, and the dev
 * server answers on the same origin when the frontend container is up in
 * its other shape - the first run of this runner did exactly that and
 * reported 370 script requests, 19.7 MB and a 17 s LCP as if they were the
 * bundle's. Vite's dev server injects its client into every document, so
 * its presence is the tell; a built index.html references hashed assets.
 */
async function assertProductionBuild(url) {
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
function resetOutputDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) {
    if (/\.report\.(json|html)$/.test(name) || name === 'manifest.json' || name === 'assertion-results.json') {
      fs.rmSync(path.join(dir, name));
    }
  }
}

function describe(lhr) {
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
function slugOf(url) {
  const { pathname, search } = new URL(url);
  const route = pathname.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'root';
  const query = search.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  return query ? `${route}-${query}` : route;
}

function pathOf(url) {
  const { pathname, search } = new URL(url);
  return `${pathname}${search}`;
}

function log(message) {
  process.stdout.write(`${message}\n`);
}
