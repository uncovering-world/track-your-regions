#!/usr/bin/env node
/**
 * Latency probe for the reads the map depends on: the by-region experience
 * reads, the search box's read and the Martin tile functions. Sequential requests against a
 * running stack, wall-clock p50/p95/max per endpoint, plus the bytes that
 * crossed the wire and the encoding they crossed it in.
 *
 * The bytes are counted off the socket, which is why this uses node:http
 * rather than fetch: fetch decodes a compressed body transparently and
 * reports the decoded length, so it measures the size of a download nobody
 * makes. That is not hypothetical - Martin has always gzipped its tiles,
 * and the first baseline recorded its z3 tile at 3.7 kB where 3.2 kB went
 * over the wire. The request asks for the encodings a browser asks for, so
 * the number is the one a visitor pays.
 *
 * A measurement, not a gate: the numbers depend on the rows in the database
 * and on the machine, so they are recorded in docs/tech/performance.md with
 * both named, and compared by hand. Run it against the dev stack, whose
 * database holds the real catalogue; the isolated test stack's fixture has
 * three experiences and one region, which measures nothing.
 *
 *   node scripts/perf-api.mjs [--api URL] [--martin URL] [--world-view ID]
 *                             [--region ID] [--runs N] [--json]
 *
 * Defaults name the dev stack's ports and the pages the baseline in
 * docs/tech/performance.md was measured on, under the dev database's ids:
 * world view 2 ("Administrative", the base-layer mirror every experience is
 * placed in) and its region 2428 (Europe, the heaviest read a click on a
 * continent makes). The probe is anonymous, as a
 * visitor is, so the world view has to be public for the run (a world view
 * that is not answers 404 through requireVisibleWorldView, which the probe
 * reports as a failure rather than a number); override both flags when the
 * database differs. The four grounds-in-view rows hold boxes on the ground:
 * Europe's frame, Potsdam and Barcelona's centre are Europe's, so they read
 * --region, which has to name the database's Europe: another region answers
 * them 200 with no ground, and the probe fails such a row rather than time an
 * empty answer. Asia's frame names Asia (903 of world view 2) whatever the
 * flags, and fails on another database. Only the origin of --api and
 * --martin is used, so nothing else typed into them reaches the output.
 *
 * The backend limits each read per address: the public reads under
 * publicReadLimiter's 60 a minute, search under searchLimiter's 30. Each
 * target is paced just under its own limiter's rate - a 429 timed as an
 * answer would read as the fastest endpoint in the table. Tile requests
 * are not limited and run back to back. Every request has a deadline; one
 * that misses it, or answers anything but 200, is counted as a failure and
 * kept out of the timings, and the probe exits non-zero, naming why each
 * failed endpoint did.
 *
 * Before measuring, the probe reads the world view's root regions and fails
 * naming any that has no geometry, the way the Lighthouse runner fails naming
 * a world view that did not answer: such a region leaves the root-regions
 * tiles drawing less than the baseline did (#834).
 */

import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import http from 'node:http';
import https from 'node:https';
import {
  NO_GROUND, failureLines, groundFailure, originOf, parseArgs, percentile, rootsWithoutGeometry,
  rootsWithoutGeometrySentence,
} from './perf-api-report.mjs';

/** The arguments, or the sentence that says which one is wrong, then out. */
function orFail(read) {
  try {
    return read();
  } catch (error) {
    return fail(error.message);
  }
}

const options = orFail(() => parseArgs(process.argv.slice(2)));
const API = orFail(() => originOf(options.api ?? 'http://localhost:3001', '--api'));
const MARTIN = orFail(() => originOf(options.martin ?? 'http://localhost:3000', '--martin'));
const WORLD_VIEW = options['world-view'] ?? '2';
const REGION = options.region ?? '2428';
const RUNS = Number(options.runs ?? 30);
const RATE_LIMIT_PER_MINUTE = 60;
// One request every 1.1 s keeps a rolling minute under the limiter with
// room for the warm-up and for the previous endpoint's tail.
const BACKEND_PACE_MS = Math.ceil(60_000 / RATE_LIMIT_PER_MINUTE) + 100;
// Search answers under its own limiter, half the public read's: 30 a minute
// per address (searchLimiter, RATE_LIMIT_SEARCH_MAX's default). One request
// every 2.2 s keeps a minute under it with the same room, so no 429 is
// counted as a failed sample. Its targets take about twice as long.
const SEARCH_LIMIT_PER_MINUTE = 30;
const SEARCH_PACE_MS = Math.ceil(60_000 / SEARCH_LIMIT_PER_MINUTE) + 200;
const REQUEST_TIMEOUT_MS = 30_000;
// What a browser offers, minus the zstd no server in this stack speaks.
const ACCEPT_ENCODING = 'gzip, deflate, br';
// Distinguishes this run's tile requests from every earlier run's; see
// requestUrl below for why the sample index alone is not enough.
const RUN_TOKEN = `${process.pid}-${Date.now().toString(36)}`;
// Keep-alive, so the table times the endpoint rather than a TCP handshake
// per sample; destroyed before the summary so the process can exit.
const AGENTS = {
  'http:': new http.Agent({ keepAlive: true }),
  'https:': new https.Agent({ keepAlive: true }),
};

const BACKEND_TARGETS = [
  {
    name: 'experiences by region (whole region, as the map reads it)',
    url: `${API}/api/experiences/by-region/${REGION}?includeChildren=false&limit=5000`,
  },
  {
    name: 'experience locations by region',
    url: `${API}/api/experiences/by-region/${REGION}/locations?includeChildren=false`,
  },
  {
    name: 'experience counts per region',
    url: `${API}/api/experiences/region-counts?worldViewId=${WORLD_VIEW}`,
  },
  // The map's world layer (#910, ADR-0061). Two reads, because what each
  // costs is decided by something different, and the first of the two is the
  // one on the first screen a visitor ever sees.
  {
    name: 'world points: overview, every kind (the map\'s first screen)',
    url: `${API}/api/experiences/points`,
  },
  // A box the size of the fade band's own viewport over the densest part of the
  // catalogue -- western and central Europe. The heaviest marker-tier read the
  // layer asks for in practice, since every deeper zoom asks for less.
  {
    name: 'world points: markers, Europe at the fade band',
    url: `${API}/api/experiences/points?detail=markers&bbox=-10,35,30,60`,
  },
  // A region's outlines and lines in view (ADR-0241), asked on every pan or
  // zoom that leaves the held view, at four views. Europe's frame at the zoom
  // it opens at is the widest read a region asks. Asia's frame is the box that
  // crosses the antimeridian, which the read splits in two. Potsdam at 12 is a
  // city where outlines draw, and Barcelona's centre at 15 is a dense view.
  // Each box belongs to its region: the three in Europe read --region, which
  // defaults to Europe, and Asia's names Asia, which no flag carries. A region
  // the box is not in answers 200 with no ground, which times nothing, so
  // these rows expect a ground and fail without one.
  {
    name: 'grounds in view: Europe\'s frame, zoom 3',
    url: `${API}/api/experiences/by-region/${REGION}/grounds?bbox=-31.27,32.40,69.07,82.54&zoom=3`,
    expectsGround: true,
  },
  {
    name: 'grounds in view: Asia\'s frame across the antimeridian, zoom 3',
    url: `${API}/api/experiences/by-region/903/grounds?bbox=25.96,-12.21,-166.04,81.28&zoom=3`,
    expectsGround: true,
  },
  {
    name: 'grounds in view: Potsdam, zoom 12',
    url: `${API}/api/experiences/by-region/${REGION}/grounds?bbox=12.84,52.32,13.28,52.48&zoom=12`,
    expectsGround: true,
  },
  {
    name: 'grounds in view: Barcelona\'s centre, zoom 15',
    url: `${API}/api/experiences/by-region/${REGION}/grounds?bbox=2.143,41.374,2.197,41.406&zoom=15`,
    expectsGround: true,
  },
].map((target) => ({ ...target, paceMs: BACKEND_PACE_MS }));

// The search box's read, which a visitor sends on every query typed (#2950).
// Three row shapes: a word many names hold, matched by contains and by
// trigram both, the heaviest answer; one place found by its name; and a work
// whose casts stand in several regions, so its region list is the long one.
const SEARCH_TARGETS = [
  { name: 'search: "castle" (many rows)', url: `${API}/api/experiences/search?q=castle` },
  { name: 'search: "Louvre" (one place)', url: `${API}/api/experiences/search?q=Louvre` },
  { name: 'search: "Maman" (a work and its casts\' regions)', url: `${API}/api/experiences/search?q=Maman` },
].map((target) => ({ ...target, paceMs: SEARCH_PACE_MS }));

// The z3 tile over Europe (3/4/2) is the one #551 measured at 676 ms of
// Postgres time; the rest cover the other functions the map draws from.
const TILE_TARGETS = [
  { name: 'tile: world view root regions z3', url: `${MARTIN}/tile_world_view_root_regions/3/4/2?world_view_id=${WORLD_VIEW}` },
  { name: 'tile: world view root regions z5', url: `${MARTIN}/tile_world_view_root_regions/5/16/10?world_view_id=${WORLD_VIEW}` },
  { name: 'tile: region subregions z5', url: `${MARTIN}/tile_region_subregions/5/16/10?parent_id=${REGION}` },
  { name: 'tile: all leaf regions z3', url: `${MARTIN}/tile_world_view_all_leaf_regions/3/4/2?world_view_id=${WORLD_VIEW}` },
  { name: 'tile: base-layer root divisions z3', url: `${MARTIN}/tile_root_divisions/3/4/2` },
].map((target) => ({ ...target, bustCache: true }));

if (!Number.isInteger(RUNS) || RUNS < 1) {
  fail('--runs must be a positive integer');
}

const roots = await readRoots();
const emptyRoots = roots.ok ? rootsWithoutGeometry(roots.regions) : [];
const results = [];
for (const target of [...BACKEND_TARGETS, ...SEARCH_TARGETS, ...TILE_TARGETS]) {
  results.push(await probe(target));
}
for (const agent of Object.values(AGENTS)) {
  agent.destroy();
}

const failed = failureLines(results);
if (options.json) {
  const precondition = roots.ok ? { rootsWithoutGeometry: emptyRoots } : { rootsUnread: roots.status };
  process.stdout.write(`${JSON.stringify({ api: API, martin: MARTIN, worldView: WORLD_VIEW, region: REGION, runs: RUNS, precondition, results }, null, 2)}\n`);
} else {
  printTable(results);
  if (!roots.ok) {
    const answer = roots.status === 0 ? 'no answer' : 'answered ' + roots.status;
    process.stdout.write(`\nThe root regions of world view ${WORLD_VIEW} could not be read (${answer}), so whether each has a geometry was not checked.\n`);
  } else if (emptyRoots.length > 0) {
    process.stdout.write(`\n${rootsWithoutGeometrySentence(WORLD_VIEW, emptyRoots)}\n`);
  }
  if (failed.length > 0) {
    process.stdout.write(`\n${failed.length} endpoint(s) failed; their failed samples are excluded from the timings above:\n${failed.join('\n')}\n`);
  }
}
if (failed.length > 0 || !roots.ok || emptyRoots.length > 0) {
  process.exitCode = 1;
}

/**
 * The world view's root regions, read as a visitor reads them. fetch rather
 * than fetchOnce, since this reads the body rather than counting it; paced
 * like any backend request, since it spends the same limiter's budget.
 */
async function readRoots() {
  try {
    const response = await fetch(`${API}/api/world-views/${WORLD_VIEW}/regions/root`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    const answer = response.ok ? { ok: true, regions: await response.json() } : { ok: false, status: response.status };
    await sleep(BACKEND_PACE_MS);
    return answer;
  } catch {
    return { ok: false, status: 0 };
  }
}

/**
 * A grounds row's answer, read once and untimed after its warm-up, for
 * groundFailure to judge: `{ status }`, with `answer` when the body decoded.
 * fetch rather than fetchOnce, since this decodes the body rather than
 * counting it; paced like the samples, since it spends the same limiter's
 * budget.
 */
async function readGround(target) {
  await sleep(target.paceMs);
  let response;
  try {
    response = await fetch(target.url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch {
    return { status: 0 };
  }
  if (response.status !== 200) {
    await response.body?.cancel();
    return { status: response.status };
  }
  try {
    return { status: 200, answer: await response.json() };
  } catch {
    return { status: 200 };
  }
}

async function probe(target) {
  // One untimed request first: connection setup and any cold cache belong
  // to the first visitor, not to the endpoint's steady state. Untimed is
  // not unjudged - a warm-up that times out or errors is a failure like
  // any other sample, or the first visitor's experience would be the one
  // the probe never mentions.
  const samples = [];
  let failures = 0;
  let status = 200;
  let bytes = 0;
  let encoding = '-';
  const warmUp = await fetchOnce(requestUrl(target, -1));
  if (warmUp.status !== 200) {
    failures += 1;
    status = warmUp.status;
  }
  // A row whose answer decoded to no ground is not timed at all: its samples
  // would time an empty answer, and the table shows it as 0 of the runs, like
  // a row that failed. A read that went wrong fails the row but leaves its
  // samples, as a failed warm-up does.
  const groundFailed = target.expectsGround && warmUp.status === 200 ? groundFailure(await readGround(target)) : null;
  for (let i = 0; i < (groundFailed === NO_GROUND ? 0 : RUNS); i += 1) {
    if (target.paceMs) {
      await sleep(target.paceMs);
    }
    const sample = await fetchOnce(requestUrl(target, i));
    if (sample.status === 200) {
      samples.push(sample.ms);
      bytes = sample.bytes;
      encoding = sample.encoding;
    } else {
      failures += 1;
      // The first thing that went wrong is what the table shows; 0 means
      // the request never got an answer (timeout, connection refused).
      if (status === 200) status = sample.status;
    }
  }
  samples.sort((a, b) => a - b);
  return {
    name: target.name,
    url: target.url,
    status,
    samples: samples.length,
    failures,
    groundFailure: groundFailed,
    bytes,
    encoding,
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
    max: samples.length > 0 ? samples[samples.length - 1] : null,
  };
}

/**
 * Martin keeps generated tiles in memory, keyed by the full request URL, so
 * repeating one URL times the cache (about 2 ms) rather than the tile
 * function - which is the cost #551 is about. A query parameter no function
 * reads makes every request a fresh generation; the map does the same with
 * its `_v` cache-buster. Backend reads are not cached and are left as they
 * are.
 *
 * The parameter carries a token of the run and not just the sample's index,
 * because Martin's cache outlives the probe: the index alone repeats from
 * run to run, so a second run against a Martin still holding the first
 * run's tiles timed its cache and reported a z3 tile at one millisecond
 * where generating it costs twenty-five.
 */
function requestUrl(target, index) {
  if (!target.bustCache) {
    return target.url;
  }
  const separator = target.url.includes('?') ? '&' : '?';
  return `${target.url}${separator}_probe=${RUN_TOKEN}-${index}`;
}

/**
 * One request, counted as it arrives. The body is read and discarded rather
 * than decoded: what is being measured is the transfer, and decoding it
 * would put the client's CPU inside the timing.
 */
function fetchOnce(url) {
  return new Promise((resolve) => {
    const started = performance.now();
    const target = new URL(url);
    const transport = target.protocol === 'https:' ? https : http;
    let settled = false;
    let deadline;
    const settle = (result) => {
      if (settled) return;
      settled = true;
      // Clearing matters twice over: an uncleared timer both fires into a
      // finished request and holds the event loop open after the last sample.
      clearTimeout(deadline);
      resolve({ ms: performance.now() - started, ...result });
    };
    const request = transport.request(
      target,
      { agent: AGENTS[target.protocol], headers: { 'accept-encoding': ACCEPT_ENCODING } },
      (response) => {
        let bytes = 0;
        response.on('data', (chunk) => { bytes += chunk.length; });
        response.on('end', () => settle({
          bytes,
          status: response.statusCode ?? 0,
          encoding: response.headers['content-encoding'] ?? 'identity',
        }));
        // Both, because a destroyed socket reaches one or the other
        // depending on how far the response had got, and a probe that
        // hangs is worse than a probe that reports a failure.
        response.on('error', () => settle({ bytes: 0, status: 0, encoding: '-' }));
        response.on('aborted', () => settle({ bytes: 0, status: 0, encoding: '-' }));
      },
    );
    // A sample that misses its deadline is a failure, not a slow number:
    // destroying the request makes the handlers above report it as one.
    // The deadline is the whole request's, not the socket's: an endpoint
    // that trickles a chunk every few seconds resets `request.setTimeout`
    // forever and would hold up every remaining sample behind it.
    deadline = setTimeout(() => request.destroy(), REQUEST_TIMEOUT_MS);
    request.on('error', () => settle({ bytes: 0, status: 0, encoding: '-' }));
    request.end();
  });
}

function printTable(rows) {
  const header = ['endpoint', 'ok', 'status', 'wire bytes', 'enc', 'p50 ms', 'p95 ms', 'max ms'];
  const ms = (value) => (value === null ? '-' : value.toFixed(0));
  const table = rows.map((r) => [
    r.name,
    `${r.samples}/${RUNS}`,
    String(r.status),
    String(r.bytes),
    r.encoding,
    ms(r.p50),
    ms(r.p95),
    ms(r.max),
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...table.map((row) => row[i].length)));
  const line = (cells) => cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ');
  process.stdout.write(`runs=${RUNS} api=${API} martin=${MARTIN} worldView=${WORLD_VIEW} region=${REGION}\n`);
  process.stdout.write(`${line(header)}\n`);
  for (const row of table) {
    process.stdout.write(`${line(row)}\n`);
  }
}

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
