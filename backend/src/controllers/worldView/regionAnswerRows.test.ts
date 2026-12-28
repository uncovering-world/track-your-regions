import { describe, expect, it } from 'vitest';
import { Region, RegionSearchResult } from '../../api/responses/regions.js';
import { regionOf, regionSearchResultOf, type RegionRow } from './regionAnswerRows.js';

/** Zürich, of the Europe tree of the dev data, as the region SELECT hands it over. */
const ZURICH: RegionRow = {
  id: 7349, world_view_id: 5, name: 'Zürich', description: null, parent_region_id: 7323, color: null,
  is_custom_boundary: false, uses_hull: false,
  focus_bbox: [8.358933449, 47.163570405, 8.986018181, 47.698986054], land_bbox: null, anchor_point: [8.672475815, 47.431278229],
  has_subregions: false, has_hull_children: false, tickable: true, source_url: null, region_map_url: null,
  from_year: null, from_month: null, from_day: null, ended: false, until_year: null, until_month: null, until_day: null,
  closing_recorded_at: null,
};

describe('regionOf', () => {
  it('answers a region the schema accepts', () => {
    expect(Region.safeParse(regionOf(ZURICH)).success).toBe(true);
  });

  it('answers the box of a main land only where a region has one apart from the whole: Tokyo and its far islands (#3697)', () => {
    const tokyo = regionOf({ ...ZURICH, name: 'Tokyo', focus_bbox: [138.815, 29.347, 140.866, 35.894], land_bbox: [138.947, 35.502, 139.939, 35.894] });
    expect(Region.safeParse(tokyo).success).toBe(true);
    expect(tokyo.landBbox).toEqual([138.947, 35.502, 139.939, 35.894]);
    expect(regionOf(ZURICH)).not.toHaveProperty('landBbox');
  });

  it('reads a null flag as the column default, false', () => {
    const region = regionOf({ ...ZURICH, is_custom_boundary: null, uses_hull: null });
    expect(region.isCustomBoundary).toBe(false);
    expect(region.usesHull).toBe(false);
  });

  it('answers a closed region with its period and when its closing was recorded: Artsakh (#2891)', () => {
    const artsakh = regionOf({
      ...ZURICH, name: 'Artsakh', from_year: 1991, from_month: 9, from_day: 2, ended: true,
      until_year: 2024, until_month: 1, until_day: 1, closing_recorded_at: new Date('2026-12-13T10:00:00Z'),
    });
    expect(Region.safeParse(artsakh).success).toBe(true);
    expect(artsakh.period).toEqual({ from: { year: 1991, month: 9, day: 2 }, until: { year: 2024, month: 1, day: 1 } });
    expect(artsakh.closed).toBe(true);
    expect(artsakh.closingRecordedAt).toBe('2026-12-13T10:00:00.000Z');
    expect(regionOf(ZURICH)).toMatchObject({ period: { from: null, until: null }, closed: false, closingRecordedAt: null });
  });

  it('does not serve a column the schema does not name', () => {
    const region = regionOf({ ...ZURICH, geom_area_km2: 1729 } as RegionRow);
    expect(region).not.toHaveProperty('geom_area_km2');
    expect(region).not.toHaveProperty('geomAreaKm2');
  });
});

describe('regionSearchResultOf', () => {
  it('answers a match the schema accepts, with its path', () => {
    const match = regionSearchResultOf({ ...ZURICH, path: 'Europe > Switzerland > Zürich', relevance_score: 318 });
    expect(match.path).toBe('Europe > Switzerland > Zürich');
    expect(RegionSearchResult.safeParse(match).success).toBe(true);
  });
});
