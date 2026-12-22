import { describe, it, expect } from 'vitest';
import type { DrawnGround, Experience, ExperienceLocation, HeldGround } from '../../api/experiences';
import { locationLabel } from '../../utils/locationLabel';
import { buildGroundedPlaces } from '../experienceMarkers/buildMarkers';
import { buildGroundFeatures } from '../experienceMarkers/groundLayers';
import { clickedPart, groundLocations, groundedRows, highlightPlaces, shouldFrameSelection } from './discoverSelection';

/**
 * What Discover draws and frames for the open card (#2652), on Piazza Navona,
 * a square a crowded Rome leaves out of its list and its region's batch: its
 * card is the tail's, and its own read is what brings its outline.
 */

const NAVONA_GROUND: DrawnGround = {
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
    const outlines = buildGroundFeatures(buildGroundedPlaces(drawn.rows, drawn.grounds, {}, new Set(), 9))
      .features.filter(feature => feature.geometry.type === 'MultiPolygon');
    expect(outlines).toHaveLength(1);
    expect(outlines[0].geometry).toEqual(NAVONA_GROUND.geometry);
    expect(outlines[0].properties).toMatchObject({ experienceId: navona.id, fromZoom: 12, shape: 'area' });
  });

  it("is called what the open kind calls the place, and by its own name on a map of every kind (ADR-0281)", () => {
    const home = row(5, 'Woolsthorpe Manor', {
      kind_id: 11, kinds: [{ kind_id: 11, kind_name: "Famous people's places", place_name: 'Birthplace of Isaac Newton (Woolsthorpe Manor)' }],
    } as unknown as Partial<Experience>);
    const named = (kindId: number | null) => buildGroundedPlaces([home], { 5: NAVONA_GROUND }, {}, new Set(), kindId).map(drawn => drawn.name);
    expect(named(11)).toEqual(['Birthplace of Isaac Newton (Woolsthorpe Manor)']);
    expect(named(null)).toEqual(['Woolsthorpe Manor']);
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

  it("marks each Berlin estate at its own outline's pin until its zoom, and a part with no ground at its point (ADR-0242)", () => {
    const britz: DrawnGround = {
      shape: 'area', pin: [13.4507, 52.4485], extent: [13.4466, 52.4459, 13.4544, 52.4513], shape_min_zoom: 14,
      geometry: { type: 'MultiPolygon', coordinates: [] },
    };
    const dots = highlightPlaces(undefined, [
      { id: 38553, lng: 13.4500, lat: 52.4500, name: 'Großsiedlung Britz (Hufeisensiedlung)' },
      { id: 38549, lng: 13.3460, lat: 52.5600, name: 'Siedlung Schillerpark' },
    ], id => (id === 38553 ? britz : undefined));
    expect(dots).toEqual([
      { coordinates: britz.pin, locationId: 38553, name: 'Großsiedlung Britz (Hufeisensiedlung)', untilZoom: 14 },
      { coordinates: [13.3460, 52.5600], locationId: 38549, name: 'Siedlung Schillerpark' },
    ]);
  });

  it("marks an estate at its outline's pin, as its marker stands, before the view has read the outline", () => {
    const waiting: HeldGround = {
      shape: 'area', pin: [13.4507, 52.4485], extent: [13.4466, 52.4459, 13.4544, 52.4513], shape_min_zoom: 14,
    };
    const [dot] = highlightPlaces(undefined, [{ id: 38553, lng: 13.45, lat: 52.45, name: 'Großsiedlung Britz (Hufeisensiedlung)' }], () => waiting);
    expect(dot).toEqual({ coordinates: [13.4507, 52.4485], locationId: 38553, name: 'Großsiedlung Britz (Hufeisensiedlung)' });
  });

  it('marks the open card on its outline once its outline is drawn (#2763)', () => {
    const drawn = groundedRows([pantheon], {}, navona, NAVONA_GROUND);
    const features = buildGroundFeatures(buildGroundedPlaces(drawn.rows, drawn.grounds, {}, new Set(), 9), navona.id).features;
    expect(features.map(feature => [feature.geometry.type, feature.properties?.selected]))
      .toEqual([['MultiPolygon', true]]);
  });

  it('draws the places of a card with no ground, an unnamed one by its order', () => {
    expect(highlightPlaces(undefined, [{ lng: 1, lat: 2 }])).toEqual([
      { coordinates: [1, 2], locationId: null, name: 'Location 1' },
    ]);
    expect(highlightPlaces(undefined, null)).toEqual([]);
  });
});

describe("the open serial site's parts, from its own read (ADR-0242)", () => {
  // The Berlin estates opened from a crowded city's tail: the batch holds none of their places.
  const estates = { id: 552, name: 'Berlin Modernism Housing Estates', has_parts: true } as Experience;
  const places = [
    { id: 38553, lng: 13.45, lat: 52.45, name: 'Großsiedlung Britz (Hufeisensiedlung)' },
    { id: 38552, lng: 13.257, lat: 52.449, externalRef: '1239-005' },
  ];

  it('draws the site among the rows once its parts stand on their grounds, though it has no ground of its own', () => {
    expect(groundedRows([], {}, estates, undefined, true).rows).toEqual([estates]);
    expect(groundedRows([], {}, estates, undefined, false).rows).toEqual([]);
  });

  it("reads the site's parts from its own read, every one in its region", () => {
    const read = groundLocations({}, estates.id, places)[estates.id];
    expect(read.map(loc => [loc.id, loc.longitude, loc.latitude, loc.in_region])).toEqual([
      [38553, 13.45, 52.45, true], [38552, 13.257, 52.449, true],
    ]);
    expect(groundLocations({}, null, places)).toEqual({});
  });

  it('names an unnamed part by its reference, as its outline is labelled', () => {
    const read = groundLocations({}, estates.id, places)[estates.id];
    expect(read.map(locationLabel)).toEqual(['Großsiedlung Britz (Hufeisensiedlung)', '1239-005']);
  });

  it("opens the part whose outline is clicked, named by its reference, though the batch holds none of the site's places", () => {
    const drawnOver = groundLocations({}, estates.id, places);
    const part = clickedPart(drawnOver, estates.id, 38552);
    expect(part && [part.id, locationLabel(part)]).toEqual([38552, '1239-005']);
    // The site's own ground, or no part named, opens the site.
    expect(clickedPart(drawnOver, estates.id, null)).toBeUndefined();
    expect(clickedPart(drawnOver, estates.id, estates.id)).toBeUndefined();
  });

  it("draws every estate of the open card as its outline, one outside the region included, so no dot hands over to nothing", () => {
    const area = (pin: [number, number]): DrawnGround => ({
      shape: 'area', pin, extent: [pin[0] - 0.003, pin[1] - 0.003, pin[0] + 0.003, pin[1] + 0.003], shape_min_zoom: 14,
      geometry: { type: 'MultiPolygon', coordinates: [] },
    });
    const grounds = { 38553: area([13.4507, 52.4485]), 38552: area([13.2570, 52.4490]) };
    const site = row(estates.id, estates.name, { kind_id: 1, kind_name: 'World Heritage Sites', type: null, has_parts: true });
    // The region holds Britz alone; the other estate is in the batch, outside it.
    const batch = { [site.id]: [
      { id: 38553, longitude: 13.45, latitude: 52.45, in_region: true, name: 'Großsiedlung Britz (Hufeisensiedlung)' },
      { id: 38552, longitude: 13.257, latitude: 52.449, in_region: false, name: null, external_ref: '1239-005' },
    ] as ExperienceLocation[] };
    const placesDrawn = (wholly: number | null) =>
      buildGroundedPlaces([site], grounds, batch, new Set(), null, undefined, wholly).map(place => place.placeId);
    expect(placesDrawn(null)).toEqual([38553]);
    expect(placesDrawn(site.id)).toEqual([38553, 38552]);
    // Its dot goes at the zoom its outline is drawn from.
    const [, outside] = highlightPlaces(undefined, places, id => grounds[id as keyof typeof grounds]);
    expect(outside.untilZoom).toBe(14);
  });

  it("leaves the batch's own places where it holds the site's", () => {
    // The site in the batch: its places carry whether each is in the region, which the card's read does not say.
    const batch = { [estates.id]: [{ id: 38553, longitude: 13.45, latitude: 52.45, in_region: true, name: null } as ExperienceLocation] };
    expect(groundLocations(batch, estates.id, places)).toBe(batch);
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
