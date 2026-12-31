/**
 * A keeping build of the OpenStreetMap layer (#1437, ADR-0134): the objects of
 * the planet the catalogue asks about, cut from the planet brought current by
 * its daily diffs, and swapped in whole.
 *
 * The planet is the current one where one is kept (`planetCurrent.ts`),
 * brought forward with the daily diffs since it was last; on a first build it
 * is the weekly planet file, held as a verified local copy
 * (`holdVerifiedCopy`), brought forward the same way, and removed once the
 * current planet replaces it. From the current planet the build:
 * 1. cuts the selected objects with `osmium tags-filter`, which also keeps
 *    the nodes and members they are drawn from (`layerSelection.ts`);
 * 2. cuts every object the catalogue names with `osmium getid -r`, with what
 *    it is drawn from, so a linked object is kept whatever its tags
 *    (decision 3), and the highway and place ways and relations near the
 *    points of Squares & streets' candidates (`layerStreets.ts`, ADR-0194), and merges the three;
 * 3. loads the cut through the flex style (`layer.lua`) into the `_next` copy,
 *    with osm2pgsql's node store in the database and dropped after the load;
 * 4. indexes the copy and swaps it in with the planet's replication timestamp,
 *    which every answer read from the layer carries (decision 5).
 * 5. fills the store of region shapes the world-view match reads from the
 *    objects it kept whole for the region items `drawnItems` lists, the
 *    `named` and `listed` ones (`layerShapes.ts`, ADR-0157);
 * 6. reads the line of each bridge, tunnel, dam and aqueduct Bridges &
 *    engineering marvels admits from the objects it kept whole for its
 *    `lined` items (`db/pathWriter.ts`, ADR-0212), and of each street and
 *    promenade Squares & streets admits from those it kept whole for its
 *    `streetLined` items and the ways drawn as its line
 *    (`services/sync/osm/streetLines.ts`, ADR-0240), and places every place a
 *    line decides;
 * 7. reads the outline of each World Heritage site from the areas tagged
 *    with its number and of each square from the areas carrying its item
 *    (`surfaced`) (`services/sync/osm/siteOutlines.ts`, ADR-0232 decision 2),
 *    and of each part of a serial site, which holds none of its own
 *    (`services/sync/osm/partOutlines.ts`, ADR-0242), among them the areas
 *    it kept whole for a part's item (`parts`), moves a part onto the
 *    object that names it by two ids, reads the outline of each place of
 *    another kind mapped away from its source's point
 *    (`services/sync/osm/namedOutlines.ts`, ADR-0357), and places every
 *    place an outline decides;
 * 8. reads the address of each marker of a listed person from the houses and
 *    streets around it, cut beside the street lines (`layerMarkers.ts`, ADR-0309).
 *
 * An object the catalogue names may since have been deleted from OSM or
 * redrawn under another id. `osmium getid` then exits 1 and names it; the
 * build goes on, and records how many are gone and which, since a place that
 * links an object the planet no longer holds is something the catalogue
 * should hear about.
 *
 * The cut's files live in a directory of their own beside the planet, under
 * a fixed name: the build empties it when it starts, before the planet is
 * held, so a cut that a build stopped by the worker's restart left behind
 * never takes the disk a new planet's download needs; and it removes the
 * directory when it ends, whatever the end. A failure or a cancel drops the copy and
 * leaves the layer in place.
 */

import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dumpNamed, type DumpFile, type TextReader } from '../catalog.js';
import { assertRoomOnceSettled, DATABASE_DISK_UNCHECKED, HEADROOM } from '../diskRoom.js';
import { fetchText } from '../fetch.js';
import { diskOf, olderCopies, removeCopies } from '../localCopies.js';
import { bytesHeld } from '../rangedDownload.js';
import { holdVerifiedCopy, type ReadOptions, type ReadResult } from '../read.js';
import {
  administrativeFile, drawnFile, drawnItems, type DrawnItems, LAYER_DRAWN, LAYER_SELECTION, PINNED_CUT, pinnedObjects, selectionFile,
} from './layerSelection.js';
import { currentLayerRules, LAYER_STYLE } from './layerRules.js';
import { refillRegionShapes } from './layerShapes.js';
import { writeLines } from '../../../db/pathWriter.js';
import { BRIDGES_SOURCE_ID } from '../../sync/bridges/source.js';
import { readPartOutlines } from '../../sync/osm/partOutlines.js';
import { layerHeld } from '../../sync/osm/placesOutlines.js';
import { writeNamedOutlines } from '../../sync/osm/namedOutlines.js';
import { writeSiteOutlines } from '../../sync/osm/siteOutlines.js';
import { writeStreetLines } from '../../sync/osm/streetLines.js';
import { areaNear, extractArea } from './layerArea.js';
import { addressesFrom, cutAroundMarkers, markerReach, markersToAddress, type MarkerPoint } from './layerMarkers.js';
import {
  STREET_CELL, STREET_HIGHWAYS, STREET_REACH_M, STREET_WAYS_CUT, streetArea, type StreetItem, streetItems, streetReach, streetsFile,
} from './layerStreets.js';
import { heldSiteRelations, SITE_MEMBERS_FILE, SITE_RELATIONS_FILTER, siteMembersFile, siteMembersOf } from './layerSites.js';
import { dropImportProperties, dropNextTable, indexNextTable, MIDDLE_PREFIX, nextStreetLines, nextTableCount, NEXT_TABLE, swapIn } from './layerTables.js';
import { bringForward, CURRENT_PLANET, DAILY_DIFF_ROOM, dailyState, firstDiffAfter, OVER_WEEKLY, readCurrent, type BroughtForward } from './planetCurrent.js';
import { databaseEnv, OSM2PGSQL, OSM2PGSQL_INPUT, OSMIUM, OSMIUM_OUTPUT, runTool, sideBySide, type ToolResult } from './tools.js';
import { swapWhenNoRunReads } from '../swapGuard.js';

export type LayerBuildOptions = ReadOptions & {
  buildId: number; onPhase: (message: string) => void; trial?: boolean;
  onMeasure?: (read: number, total: number) => void;
  /** Cut the kept current planet as it stands, applying no daily diff (a keep from the local copy, #2129). */
  asKept?: boolean;
};

/** The megabytes of node locations osm2pgsql keeps in memory while it loads; the rest go to its node table. */
const NODE_CACHE_MB = '4000';

/** The cut's directory under `DUMPS_DIR`: one build runs at a time, so one name serves. */
const CUT_DIRECTORY = 'osm-layer-cut';
/**
 * What the cut's files and the load take at most, per byte of the planet: the
 * files beside the planet, the tables on the database's disk. Build 62 of
 * 2026-12-31, on a planet of 119,710 MiB, took 22,819 MiB of files before its
 * load and 67,750 MiB of tables at the most, 0.19 and 0.57.
 */
const CUT_SHARE = 0.2;
const LOAD_SHARE = 0.6;

/** The street items the flex style reads, written in the cut's directory (`streetsFile`). */
const STREETS_FILE = 'streets.txt';

/** The highway and place ways and relations near the street items' points, merged into the load. */
const STREET_WAYS = 'street-ways.osm.pbf';

/** How many of the gone objects' ids a build's note names. */
const GONE_NAMED = 20;

/**
 * The objects the catalogue names that `osmium getid` did not find, from what
 * it wrote with `--verbose-ids`: how many it says it did not find, and their
 * ids as it lists them (`n999`).
 */
export function goneObjects(stderr: string): { count: number; ids: string[] } | null {
  const count = /Did not find (\d+) object\(s\)/.exec(stderr);
  if (!count) return null;
  const ids: string[] = [];
  for (const [, kind, list] of stderr.matchAll(/^Missing (node|way|relation) IDs: ?(.*)$/gm)) {
    for (const id of list.trim().split(/\s+/).filter(Boolean)) ids.push(`${kind[0]}${id}`);
  }
  return { count: Number(count[1]), ids };
}

/**
 * The instant a weekly planet is current to, from its header
 * (`osmosis_replication_timestamp`), or the start of its date where the header
 * names none.
 */
async function weeklyInstant(planet: string, file: DumpFile, signal: AbortSignal): Promise<string> {
  const header = (await runTool(OSMIUM, ['fileinfo', '-g', 'header.option.osmosis_replication_timestamp', planet], { signal })).stdout.trim();
  const instant = header ? new Date(header) : null;
  return instant && !Number.isNaN(instant.getTime()) ? instant.toISOString() : `${file.date}T00:00:00.000Z`;
}

interface Cut {
  cut: string;
  pins: string;
  /** The items whose objects the layer keeps whole. */
  items: DrawnItems;
  /** How many objects the catalogue names, and how many of them the planet no longer holds. */
  pinned: number;
  gone: number;
  /** How many site relations of the layer in place were cut with every level of their members, and how many members the style keeps whole (#2742). */
  siteRelations: number;
  siteMembers: number;
  /** How many of Squares & streets' candidates the cut looked for the lines of (ADR-0194). */
  streets: number;
  /** The listed people's markers of the layer in place (ADR-0309), and the cut of what stands around them, null where there is none or it failed. */
  markers: MarkerPoint[];
  aroundMarkers: string | null;
}

/** One part of the cut, run side by side with the others; `osmium getid`'s answer is the one read after. */
type CutPart = (each: AbortSignal) => Promise<ToolResult | null>;

/**
 * The cut near points: the street lines (ADR-0194), the planet's ways within
 * the polygon around the items' points, whole, then its highway and place ways
 * and relations; and what stands around the listed people's markers (ADR-0309).
 *
 * An extract reads the planet three times, so one serves both: it takes the
 * cells of either, and each part is cut out of what it wrote. The street lines
 * are cut from their own polygon again, so the markers' cells add no way to
 * them: a namesake that passes a marker beyond the streets' cells would
 * otherwise be loaded as a street's line. There is always a street here: the
 * planet is never read for the markers alone. One polygon after the other rather
 * than two extracts of the planet at once, which would hold osmium's record of
 * every node twice over while the other cuts run.
 */
function nearCut(
  planet: string, near: { streets: readonly StreetItem[]; markers: readonly MarkerPoint[] }, work: string,
  options: Pick<LayerBuildOptions, 'onNote'> & { onMarkersCut: (cut: string | null) => void },
): CutPart {
  return async (signal) => {
    const by = { strategy: STREET_WAYS_CUT.strategy, signal };
    let from = planet;
    if (near.markers.length > 0) {
      from = await extractArea(planet, areaNear([...streetReach(near.streets), ...markerReach(near.markers)], STREET_CELL)!, join(work, 'near-both'), by);
      options.onMarkersCut(await cutAroundMarkers(from, near.markers, work, { signal, onNote: options.onNote }));
    }
    const nearStreets = await extractArea(from, streetArea(near.streets)!, join(work, 'near-streets'), by);
    if (from !== planet) await rm(from, { force: true });
    await runTool(OSMIUM, ['tags-filter', nearStreets, ...STREET_WAYS_CUT.filter, '-o', join(work, STREET_WAYS), OSMIUM_OUTPUT, '--overwrite'], { signal });
    await rm(nearStreets, { force: true });
    return null;
  };
}

/** How many objects the catalogue names `osmium getid` did not find, named in a note; an exit 1 it does not explain fails the build. */
function goneCount(found: ToolResult, sites: ReadonlySet<string>, options: LayerBuildOptions): number {
  const answer = found.code === 0 ? { count: 0, ids: [] } : goneObjects(found.stderr);
  if (!answer) throw new Error(`osmium getid failed (1): ${found.stderr.slice(-2000).trim()}`);
  // A site relation the layer in place held and the planet no longer does is the layer's, not the catalogue's.
  const sitesGone = answer.ids.filter(id => sites.has(id));
  if (sitesGone.length > 0) {
    options.onNote?.(`${sitesGone.length.toLocaleString('en')} site relations of the layer in place are no longer in the planet: ${sitesGone.slice(0, GONE_NAMED).join(', ')}${sitesGone.length > GONE_NAMED ? ', ...' : ''}`);
  }
  const missing = { count: answer.count - sitesGone.length, ids: answer.ids.filter(id => !sites.has(id)) };
  if (missing.count > 0) {
    const listed = missing.ids.slice(0, GONE_NAMED).join(', ') + (missing.ids.length > GONE_NAMED ? ', ...' : '');
    const which = listed ? ': ' + listed : '';
    options.onNote?.(`${missing.count.toLocaleString('en')} objects the catalogue names are no longer in the planet${which}`);
  }
  return missing.count;
}

/**
 * List the members of the site relations carrying a World Heritage number in
 * `cut`, for the style to keep whole (#2742, `layerSites.ts`): one pass over
 * the cut, which holds a few million objects rather than the planet's
 * billions. Answers how many members it listed.
 */
async function listSiteMembers(cut: string, work: string, options: LayerBuildOptions): Promise<number> {
  options.onPhase('Listing the members of the World Heritage sites\' site relations...');
  const opl = await runTool(OSMIUM, ['tags-filter', cut, ...SITE_RELATIONS_FILTER, '-o', '-'], { signal: options.signal });
  const members = siteMembersOf(opl.stdout);
  await writeFile(join(work, SITE_MEMBERS_FILE), siteMembersFile(members));
  return members.size;
}

/**
 * Cut the layer's objects from `planet` into `work`: the selected objects
 * (`osmium tags-filter`), the objects the catalogue names and the site
 * relations of World Heritage sites the layer in place holds (`osmium getid
 * -r`, with what they are drawn from, at every level) and the highway and place ways and
 * relations near a street item's point (`nearCut`), merged into one file. What
 * stands around the markers is cut beside them and stays a file of its own. The
 * parts run side by side, so their reads overlap rather than add up (10.8 and 6
 * minutes one after the other on the first build for the first two). The site
 * relations' members are then listed from the merged cut for the style
 * (`listSiteMembers`).
 */
async function cutLayer(planet: string, work: string, options: LayerBuildOptions): Promise<Cut> {
  const { signal } = options;
  const selection = join(work, 'selection.txt');
  const pins = join(work, 'pins.txt');
  const named = await pinnedObjects();
  // Cut whole with the catalogue's: `tags-filter` stops at a member relation's members (#2742).
  const sites = new Set((await heldSiteRelations()).filter(ref => !named.includes(ref)));
  const getids = [...named, ...sites];
  const items = await drawnItems();
  const streets = await streetItems();
  const markers = await markersToAddress(streets.length, options);
  await writeFile(selection, selectionFile());
  await writeFile(join(work, 'drawn.txt'), drawnFile());
  const drawn = [...new Set([...items.named, ...items.listed, ...items.lined, ...items.surfaced, ...items.streetLined])];
  await writeFile(join(work, 'drawn-items.txt'), drawn.length > 0 ? `${drawn.join('\n')}\n` : '');
  const areas = [...new Set([...items.parts, ...items.placed])];
  await writeFile(join(work, 'area-items.txt'), areas.length > 0 ? `${areas.join('\n')}\n` : '');
  await writeFile(join(work, 'administrative.txt'), administrativeFile());
  await writeFile(pins, getids.length > 0 ? `${getids.join('\n')}\n` : '');
  await writeFile(join(work, STREETS_FILE), streetsFile(streets));

  const selected = join(work, 'selected.osm.pbf');
  const alone = getids.length === 0 && streets.length === 0;
  // Read by osm2pgsql itself where nothing is merged into it.
  const tagsFilter = ['tags-filter', planet, '-e', selection, '-o', selected, alone ? OSM2PGSQL_INPUT : OSMIUM_OUTPUT, '--overwrite'];
  if (alone) {
    options.onPhase('Cutting the selected objects from the planet...');
    await runTool(OSMIUM, tagsFilter, { signal });
    const members = await listSiteMembers(selected, work, options);
    return { cut: selected, pins, items, pinned: 0, gone: 0, siteRelations: 0, siteMembers: members, streets: 0, markers, aroundMarkers: null };
  }

  const linked = join(work, 'linked.osm.pbf');
  const cut = join(work, 'layer.osm.pbf');
  const said = [
    'the selected objects',
    ...(named.length ? [`the ${named.length.toLocaleString('en')} objects the catalogue names`] : []),
    ...(sites.size ? [`the ${sites.size.toLocaleString('en')} site relations of World Heritage sites with their members`] : []),
    ...(streets.length ? [`the ways near ${streets.length.toLocaleString('en')} streets and squares`] : []),
    ...(markers.length ? [`what stands around ${markers.length.toLocaleString('en')} markers of famous people`] : []),
  ];
  options.onPhase(`Cutting ${said.join(', ')} from the planet...`);
  const parts: CutPart[] = [async (each) => { await runTool(OSMIUM, tagsFilter, { signal: each }); return null; }];
  // Exit 1 is also osmium's answer to an error reading the data: it is taken
  // as "some objects are gone" only where osmium says so.
  if (getids.length) {
    parts.push((each) => runTool(OSMIUM, ['getid', ...PINNED_CUT, '--verbose-ids', planet, '-i', pins, '-o', linked, OSMIUM_OUTPUT, '--overwrite'], { signal: each, exitCodes: [0, 1] }));
  }
  let aroundMarkers: string | null = null;
  if (streets.length) parts.push(nearCut(planet, { streets, markers }, work, { onNote: options.onNote, onMarkersCut: (around) => { aroundMarkers = around; } }));
  const [, found] = await sideBySide(signal, parts);
  const gone = getids.length ? goneCount(found!, sites, options) : 0;
  const merged = [selected, ...(getids.length ? [linked] : []), ...(streets.length ? [join(work, STREET_WAYS)] : [])];
  await runTool(OSMIUM, ['merge', ...merged, '-o', cut, OSM2PGSQL_INPUT, '--overwrite'], { signal });
  const members = await listSiteMembers(cut, work, options);
  return { cut, pins, items, pinned: named.length, gone, siteRelations: sites.size, siteMembers: members, streets: streets.length, markers, aroundMarkers };
}

/** Load the cut through the flex style into the `_next` copy. */
async function loadLayer(cut: string, work: string, pins: string, signal: AbortSignal): Promise<void> {
  await dropNextTable();
  await runTool(OSM2PGSQL, [
    '--create', '--output=flex', `--style=${LAYER_STYLE}`, '--slim', '--drop', `--cache=${NODE_CACHE_MB}`,
    '--middle-schema=workbench', `--prefix=${MIDDLE_PREFIX}`, cut,
  ], {
    signal,
    env: {
      ...databaseEnv(), OSM_LAYER_TABLE: NEXT_TABLE, OSM_LAYER_SELECTION: join(work, 'selection.txt'),
      OSM_LAYER_DRAWN: join(work, 'drawn.txt'), OSM_LAYER_DRAWN_ITEMS: join(work, 'drawn-items.txt'), OSM_LAYER_PINS: pins,
      OSM_LAYER_AREA_ITEMS: join(work, 'area-items.txt'), OSM_LAYER_ADMINISTRATIVE: join(work, 'administrative.txt'),
      OSM_LAYER_STREETS: join(work, STREETS_FILE), OSM_LAYER_STREET_REACH_M: String(STREET_REACH_M),
      OSM_LAYER_STREET_HIGHWAYS: STREET_HIGHWAYS.join(','), OSM_LAYER_SITE_MEMBERS: join(work, SITE_MEMBERS_FILE),
    },
  });
  await dropImportProperties();
}

/** What the layer is cut from: the current planet, and the weekly planet held for it on a first build. */
type Planet = BroughtForward & { held: ReadResult | null };

/**
 * Start the current planet again from the weekly planet `file`: held as a
 * verified local copy, brought forward with every daily diff since the
 * instant its header names, and removed once the current planet replaces it.
 * A current planet kept before is dropped once the weekly one is verified and
 * the disk is known to hold the next (`bringForward`), so a download that
 * fails or a disk too full leaves it to be brought forward.
 */
async function planetFromWeekly(file: DumpFile, dir: string, work: string, options: LayerBuildOptions): Promise<Planet> {
  const { signal } = options;
  const read: TextReader = url => fetchText(url, signal);
  await makeRoomFromWeekly(file, dir, await dailyState(read), options);
  const held = await holdVerifiedCopy(file, options);
  const newest = await dailyState(read);
  const first = await firstDiffAfter(await weeklyInstant(held.path, file, signal), newest, read);
  const current = await bringForward(held.path, first, file.fileName, newest, { dir, work, signal, onPhase: options.onPhase });
  await rm(held.path, { force: true });
  options.onNote?.(`removed ${file.fileName}: the current planet, brought forward to daily diff ${current.state.sequence}, replaces it`);
  return { ...current, held };
}

/**
 * The current planet kept under `dir`, brought forward with the daily diffs
 * since its state, or as it stands where `asKept` asks the host nothing.
 */
async function planetKept(dir: string, work: string, options: LayerBuildOptions): Promise<Planet> {
  const { signal } = options;
  const kept = await readCurrent(dir);
  if (!kept) throw new Error('No current planet is kept to bring forward: build the layer from a weekly planet first');
  if (options.asKept) return { path: join(dir, CURRENT_PLANET), state: kept, applied: 0, bytes: 0, held: null };
  const newest = await dailyState(url => fetchText(url, signal));
  const current = await bringForward(join(dir, CURRENT_PLANET), kept.sequence + 1, kept.base, newest, { dir, work, signal, onPhase: options.onPhase });
  return { ...current, held: null };
}

/** Whether a current planet is kept under `DUMPS_DIR`, which a keeping build from the newest then brings forward. */
export async function hasCurrentPlanet(): Promise<boolean> {
  const dir = process.env.DUMPS_DIR?.trim();
  return dir ? (await readCurrent(dir)) !== null : false;
}

type LayerResult = { bytes: number; lines: number; checksumActual: string | null; summary?: string };

/**
 * Fill the store of region shapes from the layer just swapped in, and say
 * what it holds. The layer stands whether or not this succeeds: a store left
 * as it was is a note on the build, and the next build fills it again.
 */
async function regionShapesFrom(items: DrawnItems, options: LayerBuildOptions): Promise<string> {
  options.onPhase('Keeping the region shapes of the items the layer keeps whole...');
  try {
    const refilled = await refillRegionShapes([...items.named, ...items.listed]);
    const held = new Set(refilled.held);
    const said = (list: string[]) => `${list.filter(item => held.has(item)).length.toLocaleString('en')} of the ${list.length.toLocaleString('en')}`;
    return `; ${said(items.named)} items the world-view imports name have a region shape, `
      + `and ${said(items.listed)} other items their pages' mapshapes list; `
      + `${refilled.composed.length.toLocaleString('en')} more have the union of their child regions' shapes, `
      + `and ${refilled.uncomposed.toLocaleString('en')} with child regions have none, since a child has no shape`;
  } catch (error) {
    options.onNote?.(`the region shapes were not refreshed from this layer, and the store keeps the last build's: ${error instanceof Error ? error.message : String(error)}`);
    return '';
  }
}

/**
 * Read the lines of the places Bridges & engineering marvels admits, and of
 * the streets and promenades Squares & streets admits, from the layer just
 * swapped in, current to `currentTo`, and say what happened. A line that
 * changed places its place in the same commit (`settle_place_ground()`,
 * #3351), so a line whose placement fails is not written. As for the region
 * shapes, the layer stands whether or not either step succeeds, and a
 * failure is a note on the build: lines left as they were are read again by
 * the next build.
 */
async function linesFrom(currentTo: string, options: LayerBuildOptions): Promise<string> {
  options.onPhase('Reading the lines of the bridges, tunnels and dams the layer keeps whole...');
  let read = '';
  try {
    const written = await writeLines(BRIDGES_SOURCE_ID, new Date(currentTo));
    read = `. ${written.held.toLocaleString('en')} bridges, tunnels and dams hold a line, `
      + `and ${written.changed.length.toLocaleString('en')} lines changed`;
  } catch (error) {
    options.onNote?.(`the lines of the bridges, tunnels and dams were not read from this layer, and their places keep the last build's: ${error instanceof Error ? error.message : String(error)}`);
  }
  options.onPhase('Reading the lines of the streets and promenades...');
  try {
    const written = await writeStreetLines(new Date(currentTo), { highways: STREET_HIGHWAYS, reachM: STREET_REACH_M });
    read += `. ${written.held.toLocaleString('en')} streets and promenades hold a line, `
      + `and ${written.changed.length.toLocaleString('en')} of their lines changed`;
  } catch (error) {
    options.onNote?.(`the lines of the streets and promenades were not read from this layer, and their places keep the last build's: ${error instanceof Error ? error.message : String(error)}`);
  }
  return read;
}

/**
 * Read the outlines of the World Heritage sites and the squares, and of each
 * part of a serial site (ADR-0242), from the layer just swapped in, current to
 * `currentTo`, letting a part whose point an outline decides follow it
 * (`readPartOutlines`), and say what happened. As for the lines, what
 * changed is placed in the commit that writes it, the layer stands whether or not either step
 * succeeds, and a failure is a note on the build: outlines left as they were
 * are read again by the next build. A place that keeps its outline because its
 * border is broken on OpenStreetMap is named in a note at every build until the
 * border is whole (#3875).
 */
async function outlinesFrom(
  currentTo: string, options: Pick<LayerBuildOptions, 'onPhase' | 'onNote'>,
): Promise<{ said: string; stepsRead: number }> {
  options.onPhase('Reading the outlines of the World Heritage sites and the squares...');
  let read = '';
  let stepsRead = 0;
  const broken: string[] = [];
  try {
    const written = await writeSiteOutlines(new Date(currentTo));
    stepsRead += 1;
    broken.push(...written.broken);
    read = `. ${written.held.toLocaleString('en')} World Heritage sites and squares hold an outline, `
      + `and ${written.changed.length.toLocaleString('en')} outlines changed`;
  } catch (error) {
    options.onNote?.(`the outlines of the World Heritage sites and the squares were not read from this layer, and their places keep the last build's: ${error instanceof Error ? error.message : String(error)}`);
  }
  options.onPhase('Reading the outlines of the parts of serial World Heritage sites...');
  try {
    const written = await readPartOutlines(new Date(currentTo));
    stepsRead += 1;
    broken.push(...written.broken);
    read += `. ${written.held.toLocaleString('en')} parts of serial sites hold an outline, `
      + `and ${written.changed.length.toLocaleString('en')} of them changed`;
  } catch (error) {
    options.onNote?.(`the outlines of the parts of serial World Heritage sites were not read from this layer, and their places keep the last build's: ${error instanceof Error ? error.message : String(error)}`);
  }
  options.onPhase('Reading the outlines of the places OpenStreetMap maps away from their points...');
  try {
    const written = await writeNamedOutlines(new Date(currentTo));
    stepsRead += 1;
    broken.push(...written.broken);
    read += `. ${written.held.toLocaleString('en')} other places hold an outline away from their source's point, `
      + `and ${written.changed.length.toLocaleString('en')} of them changed`;
  } catch (error) {
    options.onNote?.(`the outlines of the places mapped away from their points were not read from this layer, and those places keep the last build's: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (broken.length > 0) {
    options.onNote?.(`the outline read before is kept where the border is broken on OpenStreetMap now: ${broken.join(', ')}`);
  }
  return { said: read, stepsRead };
}

/**
 * Read the outlines again from the layer in place, cutting nothing (#3293):
 * what a change to how an outline is read needs, or a curator's answers the
 * after-steps did not reach, in the minutes the read takes rather than a
 * build's hours. The same statements as a build (`outlinesFrom`). The read is
 * a build of the layer's own, so no other build swaps a layer in under it. A
 * cancel stops it between two of its steps; what a step wrote stands, and the
 * next read or build reads the rest.
 */
export async function readOutlinesAgain(options: { signal: AbortSignal; onPhase: (message: string) => void; onNote?: (note: string) => void }): Promise<string> {
  const currentTo = await layerHeld();
  if (!currentTo) throw new Error('No OpenStreetMap layer with objects is in place to read the outlines from. Build the layer first.');
  const { signal } = options;
  const { said, stepsRead } = await outlinesFrom(currentTo.toISOString(), {
    onNote: options.onNote,
    onPhase: message => { signal.throwIfAborted(); options.onPhase(message); },
  });
  // A layer build stands on its swapped-in layer whatever its outlines did;
  // this read is nothing but its outlines, so one that read none failed.
  if (stepsRead === 0) throw new Error('No outline was read from the layer in place: the notes say why');
  // The build's row already says what the build was: the line starts with the figures.
  return said.startsWith('. ') ? said.slice(2) : said;
}

/** What `path` takes on the disk, which for a cut download is less than its size (`bytesHeld`); nothing where it is not there. */
const bytesOn = (path: string) => stat(path).then(file => file.blocks * 512, () => 0);

/**
 * Throws, before the weekly planet `file` is downloaded, where the disk cannot
 * hold it and the current planet written from it (#3873): `bringForward` asks
 * only once the weekly one is on the disk, about 95 GB later. The planet the
 * new one replaces counts as free, as it does there, and so does an older
 * weekly planet a failed start left. That one is removed here where its room is
 * needed, since the download would keep none free before it removed it; else the
 * verified download retires it. The diffs are
 * counted by the days from the weekly planet's date to the newest one.
 */
async function makeRoomFromWeekly(
  file: DumpFile, dir: string, newest: { timestamp: string }, options: Pick<LayerBuildOptions, 'signal' | 'onNote'>,
): Promise<void> {
  if (file.expectedBytes === null) return;
  const download = Math.max(0, file.expectedBytes - await bytesHeld(join(dir, file.fileName), file.expectedBytes));
  const older = await olderCopies(dir, file.fileName, name => dumpNamed(file.key)?.isFileName(name) ?? false);
  const [replaced, ...retired] = await Promise.all([CURRENT_PLANET, ...older].map(name => bytesOn(join(dir, name))));
  const days = file.date ? Math.max(0, Math.ceil((Date.parse(newest.timestamp) - Date.parse(file.date)) / 86_400_000)) + 1 : 0;
  const next = file.expectedBytes * OVER_WEEKLY + days * DAILY_DIFF_ROOM;
  const freed = retired.reduce((sum, bytes) => sum + bytes, 0);
  const need = download + Math.max(0, next - replaced);
  await assertRoomOnceSettled('Downloading the weekly planet and starting again from it', [
    { dir, bytes: Math.max(0, need - freed) },
  ], options.signal);
  if (older.length === 0 || (await diskOf(dir)).free >= need + HEADROOM) return;
  await removeCopies(dir, older);
  options.onNote?.(`removed ${older.join(', ')} first: the disk could not hold ${file.fileName} beside it`);
}

/**
 * Throws where the disks cannot hold the cut and the load (#3873). The database
 * keeps its own log beside the tables, and a full disk stops it. An update that
 * brought the planet forward has asked for more than this already, where one
 * disk holds both; a planet cut as it stands, or a database on a disk of its
 * own, is asked for here alone. A refusal leaves the planet and the layer.
 */
async function assertRoomForLayer(planet: string, dir: string, options: Pick<LayerBuildOptions, 'signal' | 'onNote'>): Promise<void> {
  const { size } = await stat(planet);
  const dbDir = process.env.DB_DISK_DIR?.trim();
  await assertRoomOnceSettled('Cutting the layer and loading it', [
    { dir, bytes: size * CUT_SHARE }, ...(dbDir ? [{ dir: dbDir, bytes: size * LOAD_SHARE }] : []),
  ], options.signal);
  if (!dbDir) options.onNote?.(DATABASE_DISK_UNCHECKED);
}

/** Cut the layer from the planet `planetOf` makes ready in the cut's directory, and swap it in. */
async function cutAndSwap(
  options: LayerBuildOptions, planetOf: (dir: string, work: string) => Promise<Planet>,
): Promise<LayerResult> {
  if (options.trial) throw new Error('The OpenStreetMap layer has no trial build: it is cut from the whole planet');
  const { signal } = options;
  if (!options.dumpsDir) throw new Error('The OpenStreetMap layer is cut from a local copy of the planet (DUMPS_DIR is not set)');
  // A stopped build's cut goes before the planet is held, so a new planet's
  // download never waits on disk that cut still holds.
  const work = join(options.dumpsDir, CUT_DIRECTORY);
  await rm(work, { recursive: true, force: true });
  await mkdir(work);
  try {
    const planet = await planetOf(options.dumpsDir, work);
    const current = planet.state.timestamp;
    await assertRoomForLayer(planet.path, options.dumpsDir, options);
    const { cut, pins, items, pinned, gone, siteRelations, siteMembers, streets, markers, aroundMarkers } = await cutLayer(planet.path, work, options);
    // Read beside the load: the style on disk is the one osm2pgsql reads.
    const rules = await currentLayerRules();
    options.onPhase('Loading the layer into the database...');
    await loadLayer(cut, work, pins, signal);
    const objects = await nextTableCount();
    const lined = await nextStreetLines();
    if (objects === 0) throw new Error('The cut kept no object, so the layer in place stays');
    options.onPhase('Indexing the layer...');
    await indexNextTable(signal);
    // The layer's date is the day it is current to, so a newer weekly planet
    // is not offered as newer than a layer already brought past it.
    await swapWhenNoRunReads(options, () => swapIn({
      buildId: options.buildId, planetFile: planet.state.base, dumpDate: current.slice(0, 10), replicatedAt: current, objects, pinned, pinnedGone: gone,
      drawn: LAYER_DRAWN, selection: LAYER_SELECTION, streets, streetsLined: lined.items, rules,
    }, signal));
    const shapesSaid = await regionShapesFrom(items, options);
    const linesSaid = await linesFrom(current, options);
    const { said: outlinesSaid } = await outlinesFrom(current, options);
    const addressesSaid = aroundMarkers === null ? '' : await addressesFrom(aroundMarkers, markers, options);
    const goneSaid = gone > 0 ? ` (${gone.toLocaleString('en')} of them no longer in the planet)` : '';
    return {
      bytes: planet.held?.bytes ?? planet.bytes, lines: 0, checksumActual: planet.held?.checksumActual ?? null,
      summary: `kept ${objects.toLocaleString('en')} OpenStreetMap objects from ${planet.state.base} brought forward with `
        + `${planet.applied} daily diffs to diff ${planet.state.sequence}, current to ${current}, `
        + `with the ${pinned.toLocaleString('en')} objects the catalogue names cut in whatever their tags${goneSaid}, `
        + `the ${siteRelations.toLocaleString('en')} site relations of World Heritage sites the layer held cut with every level of their members, `
        + `${siteMembers.toLocaleString('en')} members of such relations listed, `
        + `and ${lined.lines.toLocaleString('en')} lines of ${lined.items.toLocaleString('en')} of the ${streets.toLocaleString('en')} streets and squares looked for${shapesSaid}${linesSaid}${outlinesSaid}${addressesSaid}`,
    };
  } catch (error) {
    await dropNextTable().catch(() => undefined);
    throw error;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Start the current planet again from the weekly planet `file`, cut the layer from it, and swap it in. */
export function buildLayer(file: DumpFile, options: LayerBuildOptions): Promise<LayerResult> {
  return cutAndSwap(options, (dir, work) => planetFromWeekly(file, dir, work, options));
}

/**
 * Bring the kept current planet forward with the daily diffs since, or take
 * it as it stands (`asKept`), cut the layer from it, and swap it in; reads no
 * weekly planet.
 */
export function updateLayer(options: LayerBuildOptions): Promise<LayerResult> {
  return cutAndSwap(options, (dir, work) => planetKept(dir, work, options));
}
