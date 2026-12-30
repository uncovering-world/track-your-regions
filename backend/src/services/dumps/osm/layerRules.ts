/**
 * What the OpenStreetMap layer is cut and loaded by, recorded with each build
 * (`osm_layer_builds.rules`), so the admin panel can say when the layer in
 * place was cut by older code: the copy card then asks for an *Update*, which
 * cuts the layer again from the current planet.
 *
 * The record is a digest of what the code hands the cut and the load: the
 * flex style (`layer.lua`), the selection, the drawn rule and the
 * administrative tags as the files the style reads (`selectionFile`,
 * `drawnFile`, `administrativeFile`), the reach and highway types of
 * the street lines (`STREET_REACH_M`, `STREET_HIGHWAYS`), and the cut's own
 * choices: the cell of the street lines' polygon, how their ways are cut from
 * it, what is cut beside a named object and how the site relations'
 * members are listed (`STREET_CELL`, `STREET_WAYS_CUT`, `PINNED_CUT`,
 * `SITE_RELATIONS_FILTER`), and the statements that choose which
 * records' items are kept whole for a line or a surface (`LINED_ITEMS_SQL`,
 * `SURFACED_ITEMS_SQL`, `STREET_LINED_ITEMS_SQL`: an arrival still waiting
 * for a curator is among them since ADR-0235) or for a part's outline
 * (`PART_ITEMS_SQL`, ADR-0242) or a place's (`PLACE_ITEMS_SQL`, ADR-0357). It is derived from them, so no version is raised by
 * hand: a changed selection, style, cut or choice of records is a changed
 * digest. The lists of items and objects a build reads from the catalogue
 * (`drawnItems`, `pinnedObjects`, `streetItems`), and the site relations of
 * the layer in place it cuts whole (`heldSiteRelations`), are not in it: they follow
 * the catalogue, and the next build reads them as they are then.
 */

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { LINED_ITEMS_SQL } from '../../../db/pathWriter.js';
import { PLACE_ITEMS_SQL } from '../../sync/osm/namedOutlines.js';
import { PART_ITEMS_SQL } from '../../sync/osm/partOutlines.js';
import { SURFACED_ITEMS_SQL } from '../../sync/osm/siteOutlines.js';
import { STREET_LINED_ITEMS_SQL } from '../../sync/osm/streetLines.js';
import type { CopyNeeds } from '../wikidata/buildRules.js';
import { administrativeFile, drawnFile, PINNED_CUT, selectionFile } from './layerSelection.js';
import { STREET_CELL, STREET_HIGHWAYS, STREET_REACH_M, STREET_WAYS_CUT } from './layerStreets.js';
import { SITE_RELATIONS_FILTER } from './layerSites.js';
import { latestLayer } from './layerTables.js';

/** The flex style osm2pgsql loads the cut through. */
export const LAYER_STYLE = fileURLToPath(new URL('./layer.lua', import.meta.url));

/** What the code hands the cut and the load, beside the lists read from the catalogue. */
export interface LayerInputs {
  style: string;
  selection: string;
  drawn: string;
  /** The tags an area a part's or a place's item alone would draw keeps its point by. */
  administrative: string;
  streetHighways: readonly string[];
  streetReachM: number;
  /** The cut's own choices, as the tools are handed them. */
  cut: { streetCell: number; streetWays: { strategy: string; filter: readonly string[] }; pinned: readonly string[]; siteRelations: readonly string[] };
  /** The statements that choose the records whose items are kept whole for a line, for a surface, for a part's outline and for a place's. */
  drawnRecords: { lined: string; surfaced: string; streetLined: string; parts: string; placed: string };
}

/** The digest of `inputs`, as a build records it. */
export function layerRulesOf(inputs: LayerInputs): string {
  const { style, selection, drawn, administrative, streetHighways, streetReachM, cut, drawnRecords } = inputs;
  return createHash('sha256')
    .update(JSON.stringify([style, selection, drawn, administrative, streetHighways, streetReachM, cut, drawnRecords]))
    .digest('hex');
}

/** What this checkout hands the cut and the load: the style as it is on disk, which osm2pgsql reads. */
export async function layerInputs(): Promise<LayerInputs> {
  return {
    style: await readFile(LAYER_STYLE, 'utf8'), selection: selectionFile(), drawn: drawnFile(), administrative: administrativeFile(),
    streetHighways: STREET_HIGHWAYS, streetReachM: STREET_REACH_M,
    cut: { streetCell: STREET_CELL, streetWays: STREET_WAYS_CUT, pinned: PINNED_CUT, siteRelations: SITE_RELATIONS_FILTER },
    drawnRecords: { lined: LINED_ITEMS_SQL, surfaced: SURFACED_ITEMS_SQL, streetLined: STREET_LINED_ITEMS_SQL, parts: PART_ITEMS_SQL, placed: PLACE_ITEMS_SQL },
  };
}

/** The digest of what this checkout cuts and loads the layer by. */
export async function currentLayerRules(): Promise<string> {
  return layerRulesOf(await layerInputs());
}

/**
 * What the layer in place needs to match the code: a build where it was cut
 * by other rules. A layer cut before the rules were recorded (`null`) is read
 * as current, as the Wikidata subset's is (`whatTheCopyNeeds`): nothing says
 * otherwise, a false alarm would send the admin into an hour's update for
 * nothing, and the next build records them.
 */
export function whatTheLayerNeeds(stored: string | null, current: string): CopyNeeds {
  return stored === null || stored === current ? 'nothing' : 'rebuild';
}

/** The layer in place as its copy card reads it: its date, its swap, and what it needs. */
export async function keptLayer(): Promise<{ dumpDate: string; swappedAt: Date; needs: CopyNeeds } | null> {
  const layer = await latestLayer();
  if (!layer) return null;
  return { dumpDate: layer.dumpDate, swappedAt: layer.swappedAt, needs: whatTheLayerNeeds(layer.rules, await currentLayerRules()) };
}
