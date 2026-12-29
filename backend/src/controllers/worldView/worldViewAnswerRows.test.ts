import { describe, expect, it } from 'vitest';
import { DeleteImpact, WorldView } from '../../api/responses/worldViews.js';
import { deleteImpactOf, worldViewOf } from './worldViewAnswerRows.js';

describe('worldViewOf', () => {
  it('reads a world view whose tile version was never bumped as version 0', () => {
    const worldView = worldViewOf({
      id: 1, name: 'GADM', description: null, source: null, is_default: true, is_public: true, tile_version: null,
      source_credit: null, source_licence: null, source_adapted: false, has_hull_regions: false,
    });
    expect(worldView.tileVersion).toBe(0);
    expect(worldView.credit).toBeNull();
    expect(worldView.hasHullRegions).toBe(false);
    expect(WorldView.safeParse(worldView).success).toBe(true);
  });

  it("carries the credit of a view taken from Wikivoyage, and that it adapts it (#2086)", () => {
    const worldView = worldViewOf({
      id: 2, name: 'Wikivoyage Regions', description: null, source: 'English Wikivoyage', is_default: false,
      is_public: true, tile_version: 4, source_credit: 'Wikivoyage contributors', source_licence: 'CC BY-SA 4.0',
      source_adapted: true, has_hull_regions: true,
    });
    expect(worldView.credit).toEqual({ credit: 'Wikivoyage contributors', licence: 'CC BY-SA 4.0', adapted: true });
    expect(WorldView.safeParse(worldView).success).toBe(true);
  });
});

describe('deleteImpactOf', () => {
  it('reads a world view whose default flag is null as not the default', () => {
    const impact = deleteImpactOf({ region_count: 3831, experience_assignment_count: 11817, user_visit_count: 0 }, null);
    expect(impact.isDefault).toBe(false);
    expect(DeleteImpact.safeParse(impact).success).toBe(true);
  });
});
