#!/usr/bin/env node
/**
 * Uses the map screen as a traveller does and measures how it answers: clicks,
 * the pointer over the lists and the dots, a long list scrolled, the map
 * dragged and zoomed (docs/tech/performance.md § The map screen while it is used).
 *
 *   npm run perf:use -- [--pages world,region,city] [--runs 5]
 *     [--profile desktop|laptop]
 *     [--new http://localhost:5181 [--old http://localhost:5182]]
 *     [--connect 9222]
 *     [--world-view 2] [--region 2428] [--city 2459] [--dots 12,48]
 *
 * With --old and --new it compares two versions in alternating runs. With
 * neither it uses the dev stack's frontend. It changes nothing it measures: the
 * address has to serve the production build already.
 *
 * The browser it starts itself has no window and no graphics chip, so of an
 * action the map draws in it prints the script's part only. --connect uses a
 * browser somebody has started on this computer with --remote-debugging-port,
 * which may have a chip.
 *
 * Its figures warn and never fail: the exit code is 1 only when something
 * asked for was not measured. CHROME_PATH names the browser; unset,
 * chrome-launcher looks for one.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from 'chrome-launcher';
import { chromium } from 'playwright';
import { withoutUnservedBasemap } from '../tests/unservedBasemap.mjs';
import { orderOfRound } from './deviceOptions.mjs';
import { isAsFastAs, slowdownFor } from './deviceProfiles.mjs';
import { indexOnceAsFastAs, measureHost } from './hostSpeed.mjs';
import { instrument } from './instrument.mjs';
import { answerOutside, serveStreets } from './outside.mjs';
import { createPace } from './pace.mjs';
import { assertProductionBuild } from './pages.mjs';
import { createPlayer } from './player.mjs';
import { createScriptNames } from './scriptNames.mjs';
import { readOptions } from './useOptions.mjs';
import { pathOfPage, playPage } from './useScenarios.mjs';
import { renderBlame, renderUse } from './useTable.mjs';
import { stackPort } from './stackPort.mjs';
import { offersWebGL, rendererOf } from './webgl.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const budgets = JSON.parse(fs.readFileSync(path.join(here, 'lighthouse-budgets.local.json'), 'utf8'));
const options = readOptions(process.argv.slice(2));
const sides = options.sides ?? [{ name: 'measured', address: `http://localhost:${process.env.FRONTEND_PORT ?? stackPort().FRONTEND_PORT ?? budgets.port}` }];
const output = path.resolve(here, '..', 'lighthouse-report', 'use', 'runs.json');
/** The screen both Lighthouse lanes measure a desktop on. */
const SCREEN = { width: 1350, height: 940 };
/** How often a run the backend turned away for asking too often is played again. */
const TRIES = 3;

for (const { address } of sides) await assertProductionBuild(`${address}${pathOfPage(options.pages[0], options.ids)}`);

const runs = [];
const missed = [];
const pace = createPace();
const named = createScriptNames();
const streets = await serveStreets();
// No run asks the basemap's servers (#2351): what a page asks of them is answered here (`outside.mjs`).
const chrome = options.connect === undefined
  ? await launch({ chromeFlags: withoutUnservedBasemap(budgets.chromeFlags), chromePath: process.env.CHROME_PATH })
  : null;
// Stopped halfway, the runner takes its browser with it: one left behind holds up whoever measures next.
process.once('SIGTERM', () => { chrome?.kill(); process.exit(1); });
const port = chrome?.port ?? options.connect;
let browser;
let hostIndex;
let hasChip = false;
try {
  if (!(await offersWebGL(port))) {
    throw new Error('This browser offers no WebGL, so no page would draw its map (docs/tech/performance.md § The local run: the developer\'s own data)');
  }
  const renderer = await rendererOf(port);
  hasChip = !renderer.isSoftware;
  hostIndex = await measureHost(port);
  const slowdown = slowdownFor(options.profile, hostIndex);
  if (slowdown === null) throw new Error(`this machine (benchmarkIndex ${hostIndex}) is slower than ${options.profile.machine}`);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  log(`This machine: benchmarkIndex ${hostIndex}, slowed ${slowdown}x, as ${options.profile.machine}`);
  log(`The map is drawn by ${hasChip ? 'a graphics chip' : 'the processor'}: ${renderer.name}, Chrome ${browser.version()}`);
  for (const name of options.pages) {
    for (let round = 1; round <= options.runs; round += 1) await playRound(name, round, slowdown);
  }
} finally {
  await browser?.close();
  await chrome?.kill();
  streets.close();
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify({ hostIndex, hasChip, runs }, null, 2));
}

printTables();
if (missed.length > 0) {
  log('\nNot measured:');
  for (const line of missed) log(`  ${line}`);
  process.exit(1);
}

/** What one action was asked to show and never did, or not every time: a line for each. */
function silenceOf({ shows, action, figures, asked = [], all = [] }) {
  return asked.flatMap((wait) => {
    const what = `${shows}, ${action}: "${wait}" never came`;
    if (figures[wait] === undefined) return [what];
    const silent = all.filter((answers) => answers[wait] === undefined).length;
    return silent > 0 ? [`${what} in ${silent} of ${all.length} moves, counted as the slowest`] : [];
  });
}

/** One run of each version, while the machine is as fast as it was at the start. */
async function playRound(name, round, slowdown) {
  const now = await indexOnceAsFastAs(port, hostIndex);
  if (!isAsFastAs(hostIndex, now)) {
    miss(`${name} run ${round}: the machine is not as fast as it was at the start (benchmarkIndex ${now}, then ${hostIndex})`);
    return;
  }
  for (const side of orderOfRound(sides, round)) {
    const words = `${name} ${side.name} run ${round}/${options.runs}`;
    try {
      const samples = await playUntilAnswered(name, side.address, slowdown);
      runs.push({ page: name, side: side.name, address: side.address, round, benchmarkIndex: now, samples });
      log(`${words}: ${samples.length} actions`);
      samples.flatMap(silenceOf).forEach((line) => miss(`${words}: ${line}`));
    } catch (error) {
      miss(`${words}: ${error.message.split('\n')[0]}`);
    }
  }
}

/** Plays a page again where the backend answered 429: what stood on the screen then was not the page. */
async function playUntilAnswered(name, address, slowdown) {
  for (let left = TRIES; left > 0; left -= 1) {
    await pace.untilThereIsRoom();
    const samples = await playOnce(`${address}${pathOfPage(name, options.ids)}`, name, slowdown);
    if (samples !== null) return samples;
    log(`${name}: the backend turned a request away for asking too often, waiting a minute`);
    await pace.aMinute();
  }
  throw new Error('the backend turned requests away for asking too often (429)');
}

async function playOnce(url, name, slowdown) {
  const context = await browser.newContext({ viewport: SCREEN });
  try {
    const page = await context.newPage();
    const session = await context.newCDPSession(page);
    await answerOutside(session, streets.address);
    await session.send('Performance.enable', { timeDomain: 'threadTicks' });
    if (slowdown > 1) await session.send('Emulation.setCPUThrottlingRate', { rate: slowdown });
    await page.addInitScript(instrument);
    const watched = pace.watch(page);
    const player = createPlayer({ page, session, named });
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
      await player.settle();
      await playPage(name, player, options.dots);
    } catch (error) {
      if (watched.isTurnedAway()) return null;
      throw error;
    }
    return watched.isTurnedAway() ? null : player.samples;
  } finally {
    await context.close();
  }
}

function printTables() {
  for (const name of options.pages) {
    const own = runs.filter((run) => run.page === name);
    log(`\n${name}: ${pathOfPage(name, options.ids)}, ${own.length} runs`);
    if (own.length === 0) continue;
    log(renderUse(own, sides.map((side) => side.name), hasChip));
    for (const side of sides) {
      const lines = renderBlame(own.filter((run) => run.side === side.name));
      if (lines.length > 0) log(['', `Long frames, ${side.name}:`, ...lines].join('\n  '));
    }
  }
  log('\n(!) is over the value published as good. Nothing here fails a run.');
  if (!hasChip) {
    log('This browser has no graphics chip. "script part only" is an action the map draws in: how evenly its frames come here says nothing of a traveller\'s screen, so that is not printed.');
  }
  if (sides.length === 1) {
    log('"can block": the runs leave so much room under the published value that an unchanged version would not go over it by chance. "warns": they do not, or it is over already.');
  }
  if (sides.length === 2) {
    log('"apart": every run of one version is above every run of the other. "overlap": the difference is within the spread.');
  }
  log(`Every run: ${output}`);
}

function miss(line) {
  missed.push(line);
  log(`not measured: ${line}`);
}

function log(message) {
  process.stdout.write(`${message}\n`);
}
