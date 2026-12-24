import { describe, it, expect } from 'vitest';
import { buildExperienceMarkers } from './buildMarkers';
import type { Experience, ExperienceLocation } from '../../api/experiences';
import { experienceColor } from '../../utils/kindColors';

/**
 * The marker set is what the list-to-map hover resolves an experience against:
 * `markersRef.current.filter(m => m.experienceId === expId)` returns nothing for
 * anything not built, and the hover handler then returns silently. So a marker
 * missing is not a marker missing — it is a row whose hover does nothing, with
 * no error and no clue.
 *
 * Since #558 the set holds one marker per *place* rather than one per object.
 * Measured on Europe with the UNESCO kind expanded, the set both surfaces
 * were reading: its 467 objects drew 467 markers and now draw 3463. The region as
 * a whole holds 661 offered objects over 3725 visible places in the database, of
 * which 3531 are UNESCO's — the app draws fewer than the raw count because an
 * object with any in-region place draws only those. The Rock Art of the
 * Mediterranean Basin contributes 734 of the 3463 and the Frontiers of the Roman
 * Empire 420.
 */
function makeExperience(id: number, overrides: Partial<Experience> = {}): Experience {
  return {
    id,
    name: `Experience ${id}`,
    kind_name: 'World Heritage Sites',
    longitude: 10 + id / 1000,
    latitude: 50 + id / 1000,
    location_count: 1,
    ...overrides,
  } as Experience;
}

function makeLocation(id: number, overrides: Partial<ExperienceLocation> = {}): ExperienceLocation {
  return {
    id,
    name: `Location ${id}`,
    longitude: 10,
    latitude: 50,
    in_region: true,
    ...overrides,
  } as ExperienceLocation;
}

describe('an object made of several places', () => {
  it('draws every one of them', () => {
    // ADR-0028 decision 1: a surface that can draw more than one point draws the
    // object's places. Before this, forty components of Gondwana were one dot a
    // reader had to click to learn there was anything else.
    const exp = makeExperience(1, { location_count: 3 });
    const locations = {
      1: [
        makeLocation(11, { longitude: 1, latitude: 1 }),
        makeLocation(12, { longitude: 2, latitude: 2 }),
        makeLocation(13, { longitude: 3, latitude: 3 }),
      ],
    };

    const markers = buildExperienceMarkers([exp], locations, new Set());

    expect(markers.map(m => m.locationId)).toEqual([11, 12, 13]);
    expect(markers.map(m => m.longitude)).toEqual([1, 2, 3]);
    // Every marker still names its object, which is what the hover resolves and
    // what makes forty pins one row rather than forty.
    expect(markers.every(m => m.experienceId === 1)).toBe(true);
  });

  it('gives each place its own identity, so no two features share an id', () => {
    // The map keys features by this: two markers carrying one id is a source
    // whose points cannot be told apart by anything reading a rendered feature.
    const exp = makeExperience(1);
    const markers = buildExperienceMarkers(
      [exp], { 1: [makeLocation(11), makeLocation(12)] }, new Set());

    expect(new Set(markers.map(m => m.id)).size).toBe(2);
  });

  it('draws nothing of its own while the batch holds none of its parts', () => {
    // A whole made of parts has no coordinate a traveller can go to (#2122):
    // Seville's World Heritage site is its three places, and no dot of its own
    // stands in for them before they load.
    const seville = makeExperience(1175, { has_parts: true, location_count: 3, longitude: null, latitude: null });
    expect(buildExperienceMarkers([seville], {}, new Set())).toEqual([]);
    expect(buildExperienceMarkers([seville], { 1175: [] }, new Set())).toEqual([]);
  });
});

describe('a place two listed objects show', () => {
  // Seville Cathedral, a place of worship of its own and a part of Seville's
  // World Heritage site: the region's batch lists its pin under both.
  const kind = (kind_id: number, kind_name: string, kind_priority: number, type: string) => ({
    kind_id, kind_name, kind_priority, type, source_id: kind_id, source_membership: 'present' as const,
  });
  const site = makeExperience(1175, {
    has_parts: true, longitude: null, latitude: null, kind_id: 1, type: 'cultural', kinds: [kind(1, 'World Heritage Sites', 1, 'cultural')],
  });
  const cathedral = makeExperience(13223, {
    has_parts: false, kind_id: 4, type: 'cathedral', kinds: [kind(4, 'Places of worship', 4, 'cathedral')],
  });
  // The site lists both parts' pins; the cathedral lists its own, by its place.
  const point = makeLocation(13223, { longitude: -5.9931, latitude: 37.3858 });
  const alcazar = makeLocation(12007, { longitude: -5.9910, latitude: 37.3833 });
  const locations = { 1175: [point, alcazar], 13223: [{ ...point, own_pin: true as const }] };

  it('is one pin, opening the place it is the pin of, with both kinds', () => {
    for (const order of [[site, cathedral], [cathedral, site]]) {
      const markers = buildExperienceMarkers(order, locations, new Set());
      const atPoint = markers.filter(m => m.locationId === 13223);
      expect(atPoint).toHaveLength(1);
      expect(atPoint[0].experienceId).toBe(13223);
      expect([...atPoint[0].experienceIds].sort((a, b) => a - b)).toEqual([1175, 13223]);
      // In the kinds' order, whichever row came first.
      expect(atPoint[0].kindColors).toEqual([experienceColor(1, 'cultural'), experienceColor(4, 'cathedral')]);
    }
    expect(buildExperienceMarkers([site, cathedral], locations, new Set())).toHaveLength(2);
  });

  it('keeps one kind where the reader folded the other', () => {
    const markers = buildExperienceMarkers([site, cathedral], locations, new Set(['World Heritage Sites']));
    expect(markers.map(m => [m.experienceId, m.experienceIds])).toEqual([[13223, [13223]]]);
  });
});

describe('a pin a whole and a whole nested in it both list (#2534)', () => {
  // A mountain (100) whose part, a spring group (200), is a whole too, with a
  // pin of its own and ponds inside it: both are made of parts, so whether
  // each has parts cannot say whose the pin is. The batch says it.
  const mountain = makeExperience(100, { has_parts: true, longitude: null, latitude: null });
  const springs = makeExperience(200, { has_parts: true, longitude: null, latitude: null });
  const own = makeLocation(200, { own_pin: true });
  const pond = makeLocation(3001, { longitude: 10.1 });

  it("opens the place the pin is its own, whichever row the region lists first", () => {
    // The batch sends the key only on the row that owns the pin.
    const locations = { 100: [makeLocation(200)], 200: [own] };
    for (const order of [[mountain, springs], [springs, mountain]]) {
      const atPoint = buildExperienceMarkers(order, locations, new Set()).filter(m => m.locationId === 200);
      expect(atPoint).toHaveLength(1);
      expect(atPoint[0].experienceId).toBe(200);
      expect([...atPoint[0].experienceIds].sort((a, b) => a - b)).toEqual([100, 200]);
    }
  });

  it('keeps the place drawn first where neither row is the pin\'s own: a pond the list names under both', () => {
    const locations = { 100: [pond], 200: [pond] };
    for (const order of [[mountain, springs], [springs, mountain]]) {
      const atPoint = buildExperienceMarkers(order, locations, new Set()).filter(m => m.locationId === 3001);
      expect(atPoint.map(m => [m.experienceId, m.experienceIds])).toEqual([[order[0].id, [order[0].id, order[1].id]]]);
    }
  });
});

describe('buildExperienceMarkers', () => {
  it('builds a marker for every experience, past the hundredth', () => {
    // The regression: `experiences.slice(0, 100)`. Europe carries 200 in the
    // administrative mirror, so half the list hovered to nothing.
    const experiences = Array.from({ length: 200 }, (_, i) => makeExperience(i + 1));

    const markers = buildExperienceMarkers(experiences, {}, new Set());

    expect(markers).toHaveLength(200);
    expect(markers.some(m => m.experienceId === 101)).toBe(true);
    expect(markers.some(m => m.experienceId === 200)).toBe(true);
  });

  it('every experience is reachable by the lookup the hover uses', () => {
    const experiences = Array.from({ length: 150 }, (_, i) => makeExperience(i + 1));
    const markers = buildExperienceMarkers(experiences, {}, new Set());

    const unreachable = experiences
      .filter(exp => !markers.find(m => m.experienceId === exp.id))
      .map(exp => exp.id);

    expect(unreachable).toEqual([]);
  });

  it('draws the places in this region and leaves the ones outside it out', () => {
    const exp = makeExperience(1, { location_count: 2 });
    const locations = {
      1: [
        makeLocation(10, { in_region: false, longitude: 1, latitude: 1 }),
        makeLocation(11, { longitude: 5, latitude: 6, name: 'In region' }),
      ],
    };

    const markers = buildExperienceMarkers([exp], locations, new Set());

    expect(markers.map(m => m.locationId)).toEqual([11]);
    expect(markers[0].longitude).toBe(5);
  });

  it('falls back to the experience coordinates before locations load', () => {
    const exp = makeExperience(7, { longitude: 20, latitude: 30 });

    const [marker] = buildExperienceMarkers([exp], {}, new Set());

    expect(marker.locationId).toBeNull();
    expect(marker.longitude).toBe(20);
    expect(marker.latitude).toBe(30);
  });

  it('still draws an experience whose every place is out of region', () => {
    // What a curator's manual assignment looks like: the experience is in the
    // region because someone put it there, and none of its locations are, which
    // is why they had to. Skipped, the row had no marker — so hovering it
    // painted nothing and left the previously hovered row's ring standing in
    // for it.
    const exp = makeExperience(1, { location_count: 2 });
    const locations = {
      1: [
        makeLocation(10, { in_region: false, longitude: 3, latitude: 4 }),
        makeLocation(11, { in_region: false, longitude: 7, latitude: 8 }),
      ],
    };

    const markers = buildExperienceMarkers([exp], locations, new Set());

    // Every one of them, out of region or not: skipping them left the row with
    // no marker at all, and its hover painting nothing.
    expect(markers.map(m => m.locationId)).toEqual([10, 11]);
  });

  it('falls back to the experience point when the location list is empty', () => {
    // `[]` is not `undefined`. Guarding on `!locations` alone dropped the row
    // with no marker and no error — the same silent shape as the out-of-region
    // skip, reached whenever the batch answers with nothing for an experience.
    const exp = makeExperience(3, { longitude: 12, latitude: 34 });

    const [marker, ...rest] = buildExperienceMarkers([exp], { 3: [] }, new Set());

    expect(rest).toHaveLength(0);
    expect(marker.experienceId).toBe(3);
    expect(marker.locationId).toBeNull();
    expect(marker.longitude).toBe(12);
  });

  it('leaves out the kinds the reader folded, and only those (#2777)', () => {
    const shown = makeExperience(1, { kind_name: 'Top Museums' });
    const hidden = makeExperience(2, { kind_name: 'Public Art' });

    const markers = buildExperienceMarkers([shown, hidden], {}, new Set());
    const filtered = buildExperienceMarkers([shown, hidden], {}, new Set(['Public Art']));
    const everyFolded = buildExperienceMarkers([shown, hidden], {}, new Set(['Top Museums', 'Public Art']));

    expect(markers.map(m => m.experienceId)).toEqual([1, 2]);
    expect(filtered.map(m => m.experienceId)).toEqual([1]);
    // Folding every group leaves the map empty, as folding one leaves its kind out.
    expect(everyFolded).toEqual([]);
  });
});

describe('a place in several kinds', () => {
  it('draws one pin while any of its kinds\' groups is open (#1245)', () => {
    const capitoline = makeExperience(6214, {
      kind_name: 'Art Museums',
      kinds: [
        { kind_id: 2, kind_name: 'Art Museums', kind_priority: 2, type: null, source_id: 2, source_membership: 'present' },
        { kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, type: 'museum', source_id: 5, source_membership: 'present' },
      ],
    });

    const markers = buildExperienceMarkers([capitoline], {}, new Set(['Art Museums']));

    expect(markers.map(m => m.experienceId)).toEqual([6214]);
    expect(buildExperienceMarkers([capitoline], {}, new Set(['Art Museums', 'Archaeology']))).toEqual([]);
  });

  it('shows the colours of the kinds the surface is showing (#1262)', () => {
    const capitoline = makeExperience(6214, {
      kind_id: 2, kind_name: 'Art Museums', type: null,
      kinds: [
        { kind_id: 2, kind_name: 'Art Museums', kind_priority: 2, type: null, source_id: 2, source_membership: 'present' },
        { kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, type: 'museum', source_id: 5, source_membership: 'present' },
      ],
    });
    const art = experienceColor(2, null);
    const archaeology = experienceColor(5, 'museum');

    // Every kind shown: a split pin.
    expect(buildExperienceMarkers([capitoline], {}, new Set())[0].kindColors).toEqual([art, archaeology]);
    // Map mode with Art Museums folded, and Discover's Archaeology view: that kind's colour.
    expect(buildExperienceMarkers([capitoline], {}, new Set(['Art Museums']))[0].kindColors).toEqual([archaeology]);
    expect(buildExperienceMarkers([capitoline], {}, new Set(), 5)[0].kindColors).toEqual([archaeology]);
  });
});


describe('a kind narrowed to one type in the list (#589)', () => {
  const site = (id: number, type: string) => makeExperience(id, {
    kind_id: 1, type,
    kinds: [{ kind_id: 1, kind_name: 'World Heritage Sites', kind_priority: 1, type, source_id: 1, source_membership: 'present' }],
  });

  it("draws only the chosen type's pins", () => {
    // Italy's World Heritage group narrowed to Natural: the Dolomites stay, Pompeii goes.
    const pompeii = site(829, 'cultural');
    const dolomites = site(1237, 'natural');
    const markers = buildExperienceMarkers(
      [pompeii, dolomites], {}, new Set(), null,
      new Map([['World Heritage Sites', { type: 'natural', worldwide: false }]]),
    );
    expect(markers.map(m => m.experienceId)).toEqual([1237]);
  });

  it("draws a famous person's place under each thing that happened there (ADR-0281)", () => {
    const name = "Famous people's places";
    const pelin = makeExperience(1, {
      kind_id: 11, kind_name: name, type: 'residence', marked_lives: [{ qid: 'Q357980', label: 'Elin Pelin', acts: ['lived', 'died'], near: false }],
      kinds: [{ kind_id: 11, kind_name: name, kind_priority: 11, type: 'residence', source_id: 14, source_membership: 'present' }],
    });
    const drawn = (type: string) => buildExperienceMarkers([pelin], {}, new Set(), null, new Map([[name, { type, worldwide: false }]])).length;
    expect(['residence', 'place-of-death', 'workplace'].map(drawn)).toEqual([1, 1, 0]);
  });

  it('draws only the homes of people known worldwide where the list leaves only them (#3361)', () => {
    // Vienna: a home of Beethoven's and one of Elfriede Jelinek's.
    const name = "Famous people's places";
    const home = (id: number, known: Partial<Experience>) => makeExperience(id, {
      kind_id: 11, kind_name: name, type: 'residence', ...known,
      kinds: [{ kind_id: 11, kind_name: name, kind_priority: 11, type: 'residence', source_id: 14, source_membership: 'present' }],
    });
    const markers = buildExperienceMarkers(
      [home(1, { person_known_worldwide: true }), home(2, {})], {}, new Set(), null, new Map([[name, { type: null, worldwide: true }]]),
    );
    expect(markers.map(m => m.experienceId)).toEqual([1]);
  });

  it("keeps a place another open kind shows, in that kind's colour", () => {
    const capitoline = makeExperience(6214, {
      kind_id: 2, kind_name: 'Art Museums', type: null,
      kinds: [
        { kind_id: 2, kind_name: 'Art Museums', kind_priority: 2, type: null, source_id: 2, source_membership: 'present' },
        { kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, type: 'museum', source_id: 5, source_membership: 'present' },
      ],
    });
    const markers = buildExperienceMarkers(
      [capitoline], {}, new Set(), null,
      new Map([['Archaeology', { type: 'site', worldwide: false }]]),
    );
    expect(markers[0].kindColors).toEqual([experienceColor(2, null)]);
  });
});

describe("a place marker's name (#1268)", () => {
  // Two of the Via Appia's parts, which UNESCO leaves unnamed, and a museum's one point.
  const appia = { id: 1045, name: 'Via Appia. Regina Viarum', kind_id: 1, kind_name: 'World Heritage Sites',
    kind_priority: 1, type: 'cultural', longitude: 12.5, latitude: 41.8 } as unknown as Experience;
  const part = (id: number, ref: string) => ({
    id, experience_id: 1045, name: null, external_ref: ref, longitude: 12.7273, latitude: 41.6718,
    approximate: null, curated_fields: [], in_region: true, region_path: null,
    image_url: null, image_credit: null, wikipedia_url: null,
  });

  it('names an unnamed part by its reference, and two parts apart', () => {
    const markers = buildExperienceMarkers([appia], { 1045: [part(11562, '1708-003'), part(11563, '1708-004')] }, new Set());
    expect(markers.map(marker => marker.locationName)).toEqual(['1708-003', '1708-004']);
  });

  it('names a part even where it is the only one of its object the region draws', () => {
    const outside = { ...part(11563, '1708-004'), in_region: false };
    const markers = buildExperienceMarkers([appia], { 1045: [part(11562, '1708-003'), outside] }, new Set());
    expect(markers.map(marker => marker.locationName)).toEqual(['1708-003']);
  });

  it("leaves a museum's one unnamed point to the museum's own name", () => {
    const markers = buildExperienceMarkers([appia], { 1045: [{ ...part(11562, 'Q185382') }] }, new Set());
    expect(markers[0].locationName).toBeNull();
  });
});
