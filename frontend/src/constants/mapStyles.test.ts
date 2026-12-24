/**
 * Every map drawn on OpenStreetMap's tiles credits OpenStreetMap (#2350): the
 * tile usage policy and the attribution guidelines ask for the credit on the
 * map, visible without interaction and linked to the copyright page.
 */
import { describe, expect, it } from 'vitest';
import {
  CALM_MAP_STYLES, EOX_ATTRIBUTION, MAP_STYLE, MAPLIBRE_ATTRIBUTION, MUTED_MAP_STYLE, OSM_ATTRIBUTION, OSM_ATTRIBUTION_CONTROL, OSM_RASTER_SOURCE, SATELLITE_MAP_STYLE,
} from './mapStyles';

// The tiles' URL as a pattern, since a host matched as a substring reads like a URL check, which this is not.
const TILE_URL = /https:\/\/tile\.openstreetmap\.org\//;

/** Every source file of the web, by its path from `src/`, specs left out. */
const SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true }))
    .map(([path, text]) => [path.replace(/^\/src\//, ''), text]),
);
const filesWhere = (test: (text: string) => boolean) => Object.keys(SOURCES).filter((path) => test(SOURCES[path])).sort();

describe('the OpenStreetMap credit', () => {
  it('links the copyright page', () => {
    expect(OSM_ATTRIBUTION).toContain('href="https://www.openstreetmap.org/copyright"');
    expect(OSM_ATTRIBUTION).toContain('OpenStreetMap</a> contributors');
  });

  it('is carried by every shared style that draws the tiles', () => {
    for (const style of [MAP_STYLE, MUTED_MAP_STYLE, CALM_MAP_STYLES.light, CALM_MAP_STYLES.dark]) {
      expect(style.sources.osm).toBe(OSM_RASTER_SOURCE);
      expect(style.sources.osm.attribution).toBe(OSM_ATTRIBUTION);
    }
  });

  it('comes with the tiles: only the shared source names their host', () => {
    // A map that spelled the tile URL itself could draw the tiles without their credit.
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    expect(filesWhere((text) => TILE_URL.test(text))).toEqual(['constants/mapStyles.ts']);
  });

  it('is in the corner from the map\'s creation, beside MapLibre\'s own (#2364)', () => {
    expect(OSM_ATTRIBUTION_CONTROL.customAttribution).toContain(OSM_ATTRIBUTION);
    expect(OSM_ATTRIBUTION_CONTROL.customAttribution).toContain(MAPLIBRE_ATTRIBUTION);
  });

  it('is named at creation by every map drawn on the tiles (#2364)', () => {
    // A map that left it to the source's load would widen its corner under the
    // reader. A map draws the tiles through a shared style, or through the
    // shared source in a style of its own (the location picker's).
    const drawsTheTiles = (text: string) => /import \{[^}]*\b(CALM_MAP_STYLES|MAP_STYLE|MUTED_MAP_STYLE|OSM_RASTER_SOURCE)\b[^}]*\} from '[./]*constants\/mapStyles'/.test(text);
    const drawing = filesWhere(drawsTheTiles);
    expect(drawing.length).toBeGreaterThan(5);
    expect(drawing.filter((path) => !SOURCES[path].includes('OSM_ATTRIBUTION_CONTROL'))).toEqual([]);
    for (const path of drawing) {
      // A map that swaps its style counts once: the point dialog's satellite switch (#2204).
      const maps = (SOURCES[path].match(/mapStyle=\{[^}]*\b(?:MAP_STYLE|MUTED_MAP_STYLE|CALM_MAP_STYLES\[mode\])\}|style: (?:MAP_STYLE|MUTED_MAP_STYLE),/g) ?? []).length;
      const credited = (SOURCES[path].match(/attributionControl(?:=\{|: \{ \.\.\.)OSM_ATTRIBUTION_CONTROL/g) ?? []).length;
      expect([path, credited]).toEqual([path, maps]);
    }
  });

  it('is never hidden by a map that turns its attribution control off', () => {
    const hides = (text: string) => ['attributionControl: false', 'attributionControl={false}'].some((form) => text.includes(form));
    expect(filesWhere(hides)).toEqual([]);
  });
});

describe('the satellite imagery credit (#2204, ADR-0186)', () => {
  it('names the maker, the Copernicus data and the licence, linked', () => {
    expect(EOX_ATTRIBUTION).toContain('href="https://cloudless.eox.at"');
    expect(EOX_ATTRIBUTION).toContain('EOX IT Services GmbH');
    expect(EOX_ATTRIBUTION).toContain('modified Copernicus Sentinel data 2025');
    expect(EOX_ATTRIBUTION).toContain('href="https://creativecommons.org/licenses/by-nc-sa/4.0/"');
  });

  it('comes with the imagery, and no OpenStreetMap tile is drawn under it', () => {
    expect(Object.values(SATELLITE_MAP_STYLE.sources).map((source) => source.attribution)).toEqual([EOX_ATTRIBUTION]);
    expect(Object.values(SATELLITE_MAP_STYLE.sources)).not.toContain(OSM_RASTER_SOURCE);
  });
});
