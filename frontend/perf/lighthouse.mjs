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
  evaluateAssertions, gotRateLimited, gotSuccessfulRequestMatching, hasFailures, pageExpectations, validateAssertions,
} from './assertions.mjs';
import { askUntilAnswered } from './pace.mjs';
import { assertProductionBuild, describe, pathOf, placeholders, resetOutputDir, slugOf } from './pages.mjs';
import { offersWebGL } from './webgl.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const budgetsPath = path.resolve(process.argv[2] ?? path.join(here, 'lighthouse-budgets.json'));
const budgets = JSON.parse(fs.readFileSync(budgetsPath, 'utf8'));
const outputDir = path.resolve(here, '..', budgets.outputDir ?? 'lighthouse-report');
const runsPerUrl = Number(budgets.runs ?? 3);
const { worldView, fill } = placeholders(budgets, process.env);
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
      const result = await askUntilAnswered(`${pathOf(url)} run ${i}/${runsPerUrl}`, () => load(url), { log });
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

/** One load of a page, or null where the backend refused part of it: such a load is not among the runs. */
async function load(url) {
  const result = await lighthouse(
    url,
    { port: chrome.port, output: ['json', 'html'], onlyCategories: ['performance'], logLevel: 'error' },
    desktopConfig,
  );
  return gotRateLimited(result.lhr) ? null : result;
}

function log(message) {
  process.stdout.write(`${message}\n`);
}
