/**
 * What the maps are drawn on, and whose credit they carry (#2350, #651): one
 * module names the basemap, and every map drawn on it shows its credit from the
 * map's creation.
 */
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BASEMAP_ATTRIBUTION, BASEMAP_ATTRIBUTION_CONTROL, BASEMAP_STYLE_URL, EOX_ATTRIBUTION, MAPLIBRE_ATTRIBUTION, OPENFREEMAP_ATTRIBUTION, OSM_ATTRIBUTION,
  PLAIN_MAP_STYLE, SATELLITE_MAP_STYLE,
} from './mapStyles';

/** Every source file of the web, by its path from `src/`, specs left out. */
const SOURCES: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true }))
    .map(([path, text]) => [path.replace(/^\/src\//, ''), text]),
);
const filesWhere = (test: (text: string) => boolean) => Object.keys(SOURCES).filter((path) => test(SOURCES[path])).sort();

describe('the basemap', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  const under = async (style: string, credit: string) => {
    vi.stubEnv('VITE_BASEMAP_STYLE_URL', style);
    vi.stubEnv('VITE_BASEMAP_ATTRIBUTION', credit);
    vi.resetModules();
    return import('./mapStyles');
  };

  it('is OpenFreeMap\'s Positron with its credit, where the deployment names none', async () => {
    expect(BASEMAP_STYLE_URL).toBe('https://tiles.openfreemap.org/styles/positron');
    expect(BASEMAP_ATTRIBUTION).toBe(OPENFREEMAP_ATTRIBUTION);
    // Compose hands an unset setting over as an empty one.
    expect((await under('', '')).BASEMAP_STYLE_URL).toBe(BASEMAP_STYLE_URL);
  });

  it('is the deployment\'s own where it names one, with the credit it names', async () => {
    const chosen = await under('https://maps.example.org/pale.json', '© Example Maps');
    expect(chosen.BASEMAP_STYLE_URL).toBe('https://maps.example.org/pale.json');
    expect(chosen.BASEMAP_ATTRIBUTION_CONTROL.customAttribution).toEqual([MAPLIBRE_ATTRIBUTION, '© Example Maps']);
  });

  it('is not credited to OpenFreeMap where the deployment names a style and no credit', async () => {
    const chosen = await under('https://maps.example.org/pale.json', '');
    expect(chosen.BASEMAP_ATTRIBUTION).toBeUndefined();
    expect(chosen.BASEMAP_ATTRIBUTION_CONTROL.customAttribution).toEqual([MAPLIBRE_ATTRIBUTION]);
  });

  it('is named in one place', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    expect(filesWhere((text) => /\/styles\/|style\.json/.test(text))).toEqual(['constants/mapStyles.ts']);
    expect(filesWhere((text) => /\bBASEMAP_STYLE_URL\b/.test(text))).toEqual(['constants/mapStyles.ts', 'constants/thirdPartyHosts.ts', 'utils/basemap.ts']);
  });
});

describe('the basemap\'s credit', () => {
  it('links OpenStreetMap\'s copyright page, and names who draws and serves the tiles', () => {
    expect(OSM_ATTRIBUTION).toContain('href="https://www.openstreetmap.org/copyright"');
    expect(OSM_ATTRIBUTION).toContain('OpenStreetMap</a> contributors');
    for (const part of [OSM_ATTRIBUTION, 'OpenFreeMap', '© OpenMapTiles']) expect(OPENFREEMAP_ATTRIBUTION).toContain(part);
  });

  it('is in the corner from the map\'s creation, beside MapLibre\'s own (#2364)', () => {
    expect(BASEMAP_ATTRIBUTION_CONTROL.customAttribution).toEqual([MAPLIBRE_ATTRIBUTION, BASEMAP_ATTRIBUTION]);
  });

  it('is named at creation by every map drawn on the basemap (#2364)', () => {
    // A map that left it to the source's load would widen its corner under the reader.
    const drawing = filesWhere((text) => /import \{ BASEMAP_STYLE \} from '[./]*utils\/basemap'/.test(text));
    expect(drawing.length).toBeGreaterThan(15);
    for (const path of drawing) {
      // A map that swaps its style counts once: the point dialog's satellite switch (#2204).
      const maps = (SOURCES[path].match(/mapStyle=\{[^}]*\bBASEMAP_STYLE\}|style: BASEMAP_STYLE,/g) ?? []).length;
      const credited = (SOURCES[path].match(/attributionControl(?:=\{|: \{ \.\.\.)BASEMAP_ATTRIBUTION_CONTROL/g) ?? []).length;
      expect([path, maps > 0, credited]).toEqual([path, true, maps]);
    }
  });

  it('is never hidden by a map that turns its attribution control off', () => {
    const hides = (text: string) => ['attributionControl: false', 'attributionControl={false}'].some((form) => text.includes(form));
    expect(filesWhere(hides)).toEqual([]);
  });
});

describe('the plain ground', () => {
  it('is a style that asks no server for anything', () => {
    expect(validateStyleMin(PLAIN_MAP_STYLE)).toEqual([]);
    expect(JSON.stringify(PLAIN_MAP_STYLE)).not.toContain('//');
  });
});

describe('the satellite imagery credit (#2204, ADR-0186)', () => {
  it('names the maker, the Copernicus data and the licence, linked', () => {
    expect(EOX_ATTRIBUTION).toContain('href="https://cloudless.eox.at"');
    expect(EOX_ATTRIBUTION).toContain('EOX IT Services GmbH');
    expect(EOX_ATTRIBUTION).toContain('modified Copernicus Sentinel data 2025');
    expect(EOX_ATTRIBUTION).toContain('href="https://creativecommons.org/licenses/by-nc-sa/4.0/"');
  });

  it('comes with the imagery, the one source of its style', () => {
    expect(Object.values(SATELLITE_MAP_STYLE.sources).map((source) => source.attribution)).toEqual([EOX_ATTRIBUTION]);
  });
});
