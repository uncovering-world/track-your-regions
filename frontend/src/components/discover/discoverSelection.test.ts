import { describe, it, expect } from 'vitest';
import type { DrawnGround, Experience, StandingGround } from '../../api/experiences';
import { buildGroundedPlaces } from '../experienceMarkers/buildMarkers';
import { buildGroundFeatures } from '../experienceMarkers/groundLayers';
import { groundedRows, highlightPlaces, shouldFrameSelection } from './discoverSelection';

/**
 * What Discover draws and frames for the open card (#2652), on Piazza Navona,
 * a square a crowded Rome leaves out of its list and its region's batch: its
 * card is the tail's, and its own read is what brings its outline.
 */

const NAVONA_GROUND: DrawnGround & StandingGround = {
  shape: 'area',
  pin: [12.4731, 41.8992],
  extent: [12.4724, 41.8978, 12.4738, 41.9006],
  shape_min_zoom: 12,
  geometry: {
    type: 'MultiPolygon',
    coordinates: [[[[12.4724, 41.8978], [12.4738, 41.8978], [12.4738, 41.9006], [12.4724, 41.9006], [12.4724, 41.8978]]]],
  },
};

const row = (id: number, name: string, overrides: Partial<Experience> = {}) =>
  ({ id, name, kind_id: 9, kind_name: 'Squares & streets', type: 'square', ...overrides }) as Experience;

const pantheon = row(1, 'Pantheon');
const navona = row(2, 'Piazza Navona');

describe('the outlines Discover draws', () => {
  it('draws the open card\'s outline when the list and the batch leave it out', () => {
    const drawn = groundedRows([pantheon], {}, navona, NAVONA_GROUND);
    expect(drawn.rows.map(exp => exp.name)).toEqual(['Pantheon', 'Piazza Navona']);
    expect(drawn.grounds[navona.id]).toBe(NAVONA_GROUND);
  });

  it('reaches the map as the tail card\'s outline, from its zoom', () => {
    const drawn = groundedRows([pantheon], {}, navona, NAVONA_GROUND);
    const outlines = buildGroundFeatures(buildGroundedPlaces(drawn.rows, drawn.grounds, new Set(), 9))
      .features.filter(feature => feature.geometry.type === 'MultiPolygon');
    expect(outlines).toHaveLength(1);
    expect(outlines[0].geometry).toEqual(NAVONA_GROUND.geometry);
    expect(outlines[0].properties).toMatchObject({ experienceId: navona.id, fromZoom: 12, shape: 'area' });
  });

  it('draws a listed place once, from the batch', () => {
    const grounds = { [navona.id]: NAVONA_GROUND };
    const drawn = groundedRows([pantheon, navona], grounds, navona, NAVONA_GROUND);
    expect(drawn.rows).toHaveLength(2);
    expect(drawn.grounds).toBe(grounds);
  });

  it('adds nothing for a card with no ground, or one a curator rejected', () => {
    expect(groundedRows([pantheon], {}, navona, undefined).rows).toEqual([pantheon]);
    expect(groundedRows([pantheon], {}, row(2, 'Piazza Navona', { is_rejected: true }), NAVONA_GROUND).rows)
      .toEqual([pantheon]);
  });
});

describe('the open card\'s dots', () => {
  const statue = { id: 7001, lng: 12.4732, lat: 41.8989, name: 'Fountain of the Four Rivers' };
  const church = { id: 7002, lng: 12.4727, lat: 41.8992, name: "Sant'Agnese in Agone" };

  it('marks a place on its ground with one place at its pin alone, until its outline is drawn (#2763)', () => {
    expect(highlightPlaces(NAVONA_GROUND, [statue])).toEqual([
      { coordinates: NAVONA_GROUND.pin, locationId: null, name: null, untilZoom: 12 },
    ]);
  });

  it('keeps each of several places beside the pin, so its dot still opens its own card at every zoom', () => {
    const dots = highlightPlaces(NAVONA_GROUND, [statue, church]);
    expect(dots.map(dot => dot.locationId)).toEqual([null, 7001, 7002]);
    expect(dots.map(dot => dot.untilZoom)).toEqual([12, undefined, undefined]);
    expect(dots[1]).toEqual({ coordinates: [12.4732, 41.8989], locationId: 7001, name: 'Fountain of the Four Rivers' });
  });

  it('marks the open card on its outline once its outline is drawn (#2763)', () => {
    const drawn = groundedRows([pantheon], {}, navona, NAVONA_GROUND);
    const features = buildGroundFeatures(buildGroundedPlaces(drawn.rows, drawn.grounds, new Set(), 9), navona.id).features;
    expect(features.map(feature => [feature.geometry.type, feature.properties?.selected]))
      .toEqual([['MultiPolygon', true], ['Point', true]]);
  });

  it('draws the places of a card with no ground, an unnamed one by its order', () => {
    expect(highlightPlaces(undefined, [{ lng: 1, lat: 2 }])).toEqual([
      { coordinates: [1, 2], locationId: null, name: 'Location 1' },
    ]);
    expect(highlightPlaces(undefined, null)).toEqual([]);
  });
});

describe('framing the open card', () => {
  const settled = {
    selectedId: navona.id, resolved: true, fromMapId: null, flown: null,
    hasGround: false, hasPlaces: true, hasFocus: false,
  };

  it('waits for its own read to settle', () => {
    expect(shouldFrameSelection({ ...settled, resolved: false })).toBe(false);
    expect(shouldFrameSelection(settled)).toBe(true);
  });

  it('frames its outline once more when the outline arrives after a frame of its points', () => {
    // A failed read framed the card's own point; the region's batch then
    // brings the outline the reader selected.
    const flown = { id: navona.id, onGround: false };
    expect(shouldFrameSelection({ ...settled, flown })).toBe(false);
    expect(shouldFrameSelection({ ...settled, flown, hasGround: true })).toBe(true);
    expect(shouldFrameSelection({ ...settled, flown: { id: navona.id, onGround: true }, hasGround: true })).toBe(false);
  });

  it('never frames a selection made on the map, the outline arriving late included', () => {
    const fromMap = { ...settled, fromMapId: navona.id };
    expect(shouldFrameSelection(fromMap)).toBe(false);
    expect(shouldFrameSelection({ ...fromMap, hasGround: true, flown: { id: navona.id, onGround: false } })).toBe(false);
  });

  it('frames an outline with no places in hand, and waits when there is nothing to frame', () => {
    const empty = { ...settled, hasPlaces: false };
    expect(shouldFrameSelection(empty)).toBe(false);
    expect(shouldFrameSelection({ ...empty, hasGround: true })).toBe(true);
    expect(shouldFrameSelection({ ...empty, hasFocus: true })).toBe(true);
  });

  it('frames a new selection whatever the last one was', () => {
    expect(shouldFrameSelection({ ...settled, flown: { id: pantheon.id, onGround: true } })).toBe(true);
  });
});
