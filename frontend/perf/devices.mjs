#!/usr/bin/env node
/**
 * Measures the lane's pages as three devices: the fast desktop of the page
 * lane, an inexpensive phone on a slow connection and an inexpensive laptop
 * (docs/tech/performance.md § A slow phone and a slow laptop, played).
 *
 *   npm run perf:devices -- [--profiles phone,laptop] [--page /wv/2]...
 *     [--runs 5] [--method devtools|simulate]
 *     [--new http://localhost:5181 [--old http://localhost:5182]]
 *     [--world-view 2] [--region 2428] [--experience 21796]
 *
 * With --old and --new it compares two versions of every page, in alternating
 * runs. With neither it measures the dev stack's frontend. It changes nothing
 * it measures: the address has to serve the production build already.
 *
 * Its figures warn and never fail: the exit code is 1 only when something
 * asked for was not measured. The budgets stay the page lane's
 * (`lighthouse.mjs`). The pages, their expected requests and the browser's
 * flags are read from lighthouse-budgets.local.json.
 *
 * CHROME_PATH names the browser; unset, chrome-launcher looks for one.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import lighthouse from 'lighthouse';
import { pageFunctions } from 'lighthouse/core/lib/page-functions.js';
import { launch } from 'chrome-launcher';
import { withoutUnservedBasemap } from '../tests/unservedBasemap.mjs';
import { gotRateLimited, gotSuccessfulRequestMatching, pageExpectations } from './assertions.mjs';
import { orderOfRound, readOptions } from './deviceOptions.mjs';
import { configFor, describeProfile, isAsFastAs, methodOf, slowdownFor } from './deviceProfiles.mjs';
import { measuresOf, renderTable, spreadOf } from './deviceTable.mjs';
import { assertProductionBuild, describe, pathOf, placeholders, resetOutputDir, slugOf } from './pages.mjs';
import { evaluateInTab } from './tab.mjs';
import { offersWebGL } from './webgl.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The dev stack's port as compose reads it from the root `.env`, which may map it anywhere. */
function stackPort() {
  const file = path.resolve(here, '..', '..', '.env');
  const port = fs.existsSync(file) ? parseEnv(fs.readFileSync(file, 'utf8')).FRONTEND_PORT : undefined;
  return port ? { FRONTEND_PORT: port } : {};
}

const budgets = JSON.parse(fs.readFileSync(path.join(here, 'lighthouse-budgets.local.json'), 'utf8'));
const options = readOptions(process.argv.slice(2));
const { fill, port } = placeholders(budgets, { ...stackPort(), ...process.env, ...options.env });
const sides = options.sides ?? [{ name: 'measured', address: `http://localhost:${port}` }];
const rounds = options.runs ?? budgets.runs;
const outputDir = path.resolve(here, '..', 'lighthouse-report', 'devices');

const lanePages = pageExpectations(budgets, fill).map(({ url, expects }) => ({ page: pathOf(url), expects }));
const stranger = options.pages?.find((asked) => !lanePages.some(({ page }) => page === asked));
if (stranger !== undefined) {
  throw new Error(`the lane has no page ${stranger}; it has ${lanePages.map(({ page }) => page).join(', ')}`);
}
const pages = lanePages.filter(({ page }) => !options.pages || options.pages.includes(page));

for (const { address } of sides) await assertProductionBuild(`${address}${pages[0].page}`);
resetOutputDir(outputDir);

const runs = [];
const missed = [];

// No run asks the basemap's servers (#2351, `tests/unservedBasemap.mjs`).
const chrome = await launch({
  chromeFlags: withoutUnservedBasemap(budgets.chromeFlags),
  chromePath: process.env.CHROME_PATH,
});
try {
  if (!(await offersWebGL(chrome.port))) {
    throw new Error('This Chrome offers no WebGL, so no page would draw its map (docs/tech/performance.md § The local run: the developer\'s own data)');
  }
  // The first reading is of code the browser has not compiled yet.
  await readBenchmarkIndex();
  const hostIndex = await medianBenchmarkIndex();
  log(`This machine: benchmarkIndex ${hostIndex}`);
  for (const profile of options.profiles) {
    log(`\n${describeProfile(profile, options.method)}`);
    for (const target of pages) {
      for (let round = 1; round <= rounds; round += 1) await measureRound(profile, target, round, hostIndex);
    }
  }
} finally {
  await chrome.kill();
  fs.writeFileSync(path.join(outputDir, 'runs.json'), JSON.stringify(runs, null, 2));
}

printTables();
if (missed.length > 0) {
  log('\nNot measured:');
  for (const line of missed) log(`  ${line}`);
  process.exit(1);
}

/**
 * One run of each version. Every run of one command is slowed by the same
 * factor, worked out from the speed the processor had at its start, or five runs
 * would measure five different phones. A run begins only while the machine is
 * still that fast.
 */
async function measureRound(profile, { page, expects }, round, hostIndex) {
  const now = await indexOnceAsFastAs(hostIndex);
  if (!isAsFastAs(hostIndex, now)) {
    miss(`${profile.name} ${page} run ${round}: the machine is busy (benchmarkIndex ${now}, ${hostIndex} at the start)`);
    return;
  }
  const slowdown = slowdownFor(profile, hostIndex);
  if (slowdown === null) {
    miss(`${profile.name} ${page} run ${round}: this machine (benchmarkIndex ${hostIndex}) is slower than the device it should play`);
    return;
  }
  const config = configFor(profile, slowdown, methodOf(profile, options.method));
  for (const side of orderOfRound(sides, round)) {
    const name = `${profile.name} ${page} ${side.name} run ${round}/${rounds}`;
    try {
      const { lhr, file } = await measure(`${side.address}${page}`, config, `${profile.name}-${side.name}`, round);
      const problem = problemOf(lhr, expects);
      if (problem !== undefined) {
        miss(`${name}: ${problem}`);
        continue;
      }
      const measures = measuresOf(lhr, slowdown);
      runs.push({
        profile: profile.name,
        device: describeProfile(profile, options.method),
        page,
        side: side.name,
        address: side.address,
        round,
        hostIndex,
        measures,
        warnings: lhr.runWarnings,
        report: file,
      });
      log(`${name}: ${describe(lhr)} | benchmarkIndex ${lhr.environment.benchmarkIndex}, slowed ${slowdown}x`);
      for (const warning of lhr.runWarnings) log(`  Lighthouse warns: ${warning}`);
    } catch (error) {
      miss(`${name}: ${error.message}`);
    }
  }
}

async function measure(url, config, prefix, round) {
  const { lhr, report } = await lighthouse(
    url,
    { port: chrome.port, output: ['json', 'html'], onlyCategories: ['performance'], logLevel: 'error' },
    config,
  );
  const file = path.join(outputDir, `${prefix}-${slugOf(url)}-run${round}.report`);
  fs.writeFileSync(`${file}.json`, report[0]);
  fs.writeFileSync(`${file}.html`, report[1]);
  return { lhr, file: `${file}.html` };
}

/**
 * Why a run is no measurement of its page, if it is none. A request the lane
 * expects is missing when the page fell back to another one or its map died.
 */
function problemOf(lhr, expects) {
  if (lhr.runtimeError) return lhr.runtimeError.message;
  if (gotRateLimited(lhr)) return 'the backend turned a request away for asking too often (429)';
  const fragment = expects.find((expected) => !gotSuccessfulRequestMatching(lhr, expected));
  return fragment === undefined ? undefined : `no successful request for "${fragment}"`;
}

function readBenchmarkIndex() {
  return evaluateInTab(chrome.port, `(${pageFunctions.computeBenchmarkIndex.toString()})()`);
}

/** Lighthouse's own benchmark three times, a second each: one reading can meet another process's work. */
async function medianBenchmarkIndex() {
  const readings = [];
  for (let i = 0; i < 3; i += 1) readings.push(await readBenchmarkIndex());
  return spreadOf(readings).median;
}

/** Reads the speed again for up to a minute, until other work leaves the machine as fast as it was. */
async function indexOnceAsFastAs(hostIndex) {
  let now = await medianBenchmarkIndex();
  for (let tries = 0; tries < 4 && !isAsFastAs(hostIndex, now); tries += 1) {
    await new Promise((resolve) => { setTimeout(resolve, 10_000); });
    now = await medianBenchmarkIndex();
  }
  return now;
}

function printTables() {
  for (const profile of options.profiles) {
    const own = runs.filter((run) => run.profile === profile.name);
    log(`\n${describeProfile(profile, options.method)}`);
    log(own.length > 0 ? renderTable(own, sides.map((side) => side.name)) : 'not measured');
  }
  log('\n(!) is over the value published as good. Nothing here fails a run.');
  log('The map is drawn by the processor, without a graphics chip, so a page with a map blocks longer than on a device that has one.');
  if (sides.length === 2) {
    log('"apart": every run of one version is above every run of the other. "overlap": the runs mix, and do not tell the versions apart.');
  }
  log(`Every run: ${path.join(outputDir, 'runs.json')}`);
}

function miss(line) {
  missed.push(line);
  log(`not measured: ${line}`);
}

function log(message) {
  process.stdout.write(`${message}\n`);
}
