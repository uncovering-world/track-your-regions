import { describe, it, expect } from 'vitest';
import { placeArtwork, whereaboutsUnknown, type VenueStatement } from './placement.js';
import { resolveVenue } from './resolveVenue.js';
import { museumRule, type VenueFacts } from './venueTest.js';

// Resolution is stubbed: a room and an umbrella resolve to nothing, museums to themselves.
const RESOLVES: Record<string, string | null> = {
  prado: 'prado', royalPalace: 'royalPalace', tate: null, tateBritain: 'tateBritain',
  nationalGallery: 'nationalGallery', galleryOfHonour: null, rijksmuseum: 'rijksmuseum',
  amsterdamMuseum: 'amsterdamMuseum', munichCCP: 'munichCCP', czartoryski: 'czartoryski',
  nmKrakow: 'nmKrakow', tateModern: 'tateModern', philadelphia: 'philadelphia', sfmoma: 'sfmoma',
  branch: 'branch', museum: 'museum', umbrella: null,
  // A reciprocal P361 pair: two records of one institution that each name the other.
  twinA: 'twinA', twinB: 'twinB',
};
const resolve = (q: string) => RESOLVES[q] ?? null;
const PARENTS: Record<string, string[]> = {
  tateBritain: ['tate'], tateModern: ['tate'], czartoryski: ['nmKrakow'],
  // Three levels, so a direct-parent-only ancestorsOf and a transitive one disagree.
  branch: ['museum'], museum: ['umbrella'],
  twinA: ['twinB'], twinB: ['twinA'],
};
// Full P361 closure, not just the direct parent — see the transitivity test below for why.
const ancestorsOf = (q: string): ReadonlySet<string> => {
  const seen = new Set<string>();
  let frontier = PARENTS[q] ?? [];
  while (frontier.length) {
    const next: string[] = [];
    for (const p of frontier) {
      // `next === qid` is skipped the way venueGraph.makeAncestors skips it, so a
      // reciprocal pair does not make a venue its own ancestor here either.
      if (p !== q && !seen.has(p)) {
        seen.add(p);
        next.push(...(PARENTS[p] ?? []));
      }
    }
    frontier = next;
  }
  return seen;
};
const s = (venue: string, property: 'P195' | 'P276', rank: 'preferred' | 'normal' = 'normal'): VenueStatement =>
  ({ venue, property, rank });
/** A statement whose value is Wikidata's *unknown value*. */
const u = (property: 'P195' | 'P276', rank: 'preferred' | 'normal' = 'normal'): VenueStatement =>
  ({ venue: null, property, rank });

describe('placeArtwork', () => {
  it('leaves a work located in a reading room there, whoever owns it (#2150)', () => {
    // A cathedral chapter's codex kept in the chapter's library: the owner resolves to the
    // church, but the codex is read in the library, not shown in the church.
    const keptBack = (q: string) => q === 'chapterLibrary';
    const owned = [s('cathedral', 'P195'), s('chapterLibrary', 'P276')];
    const resolveChurch = (q: string) => (q === 'cathedral' ? 'cathedral' : null);
    expect(placeArtwork(owned, resolveChurch, ancestorsOf, keptBack)).toEqual([]);
    // Without the stop the owner wins, as for any museum.
    expect(placeArtwork(owned, resolveChurch, ancestorsOf)).toEqual(['cathedral']);
  });

  it('drops a location the owner contradicts (Las Meninas)', () => {
    // P276 names the Royal Palace of Madrid, where they hung before 1819 and where Wikidata
    // never closed the statement. Agreement on the Prado wins.
    expect(placeArtwork([s('prado', 'P195'), s('prado', 'P276'), s('royalPalace', 'P276')], resolve, ancestorsOf))
      .toEqual(['prado']);
  });

  it('lets a location corroborate an umbrella owner (Ophelia)', () => {
    // P195 = Tate (an umbrella that resolves to nothing) + National Gallery (who owned it
    // before 1897). P276 = Tate Britain, whose ancestor is Tate. Agreement must see the
    // umbrella, so matching happens on raw values, before resolution.
    expect(placeArtwork([s('tate', 'P195'), s('nationalGallery', 'P195'), s('tateBritain', 'P276')], resolve, ancestorsOf))
      .toEqual(['tateBritain']);
  });

  it('does not let a preferred room silence a normal museum (Syndics of the Drapers Guild)', () => {
    // The preferred P276 is the Rijksmuseum's Gallery of Honour, a room and no venue. Applying
    // rank before resolution emptied the locations, dropped to ownership, and admitted the
    // Amsterdam Museum, which owns the painting but does not show it.
    expect(placeArtwork([
      s('rijksmuseum', 'P195'), s('amsterdamMuseum', 'P195'),
      s('galleryOfHonour', 'P276', 'preferred'), s('rijksmuseum', 'P276'),
    ], resolve, ancestorsOf)).toEqual(['rijksmuseum']);
  });

  it('obeys rank when the preferred statement resolves (Lady with an Ermine)', () => {
    // Editors marked the Czartoryski Museum preferred and left the Munich Central Collecting
    // Point, a Nazi-era art depot, at normal rank. That is an explicit human judgement.
    // munichCCP resolves to a real venue (it was a real depot) so this pins that rank actually
    // drops the normal-rank statement — if it resolved to nothing, ownership would come out to
    // just Czartoryski anyway and the rank gate could be deleted without this test noticing.
    expect(placeArtwork([s('munichCCP', 'P195'), s('czartoryski', 'P195', 'preferred')], resolve, ancestorsOf))
      .toEqual(['czartoryski']);
  });

  it('prefers the branch over its parent organisation (Lady with an Ermine, continued)', () => {
    // The Czartoryski Museum is P361 part of the National Museum in Kraków, 500 m away. Two
    // separate visits, and the work is in the branch. The Amsterdam Museum is an unrelated
    // second owner: without it, this case is indistinguishable from the plain owner-fallback
    // (czartoryski would win even if agreement never fired), so it cannot pin that agreement is
    // what is choosing the branch here rather than the fallback happening to land on it too.
    expect(placeArtwork(
      [s('czartoryski', 'P195'), s('amsterdamMuseum', 'P195'), s('nmKrakow', 'P276')], resolve, ancestorsOf,
    )).toEqual(['czartoryski']);
  });

  it('needs the full P361 closure, not just the direct parent, to see agreement', () => {
    // branch -> museum -> umbrella. P195 names the umbrella; P276 names both the branch and its
    // direct parent. A direct-parent-only ancestorsOf sees the umbrella agree with the museum
    // (one hop) but not with the branch (two hops), and mostSpecific then keeps the museum —
    // the wrong building. A transitive ancestorsOf sees the umbrella agree with both, and
    // mostSpecific narrows to the branch.
    expect(placeArtwork([s('umbrella', 'P195'), s('branch', 'P276'), s('museum', 'P276')], resolve, ancestorsOf))
      .toEqual(['branch']);
  });

  it('keeps every owner when nothing corroborates any of them (Fountain)', () => {
    // Duchamp's Fountain has five authorised replicas; each owner is true.
    expect(placeArtwork([s('tateModern', 'P195'), s('philadelphia', 'P195'), s('sfmoma', 'P195')], resolve, ancestorsOf).sort())
      .toEqual(['philadelphia', 'sfmoma', 'tateModern']);
  });

  it('falls back to location when there is no owner at all (Sunflowers)', () => {
    expect(placeArtwork([s('philadelphia', 'P276'), s('sfmoma', 'P276')], resolve, ancestorsOf).sort())
      .toEqual(['philadelphia', 'sfmoma']);
  });

  it('keeps a work whose two venues each name the other as their container', () => {
    // Wikidata holds reciprocal P361 pairs — the fold rule exists for nothing else. Each twin is
    // the other's ancestor, so a plain "is anyone below me" filter drops both and returns
    // nothing: the work goes to `homeless`, and a venue holding only that work leaves the
    // catalogue with it. Agreement across both properties, the strongest evidence there is,
    // would be the thing that deleted it.
    expect(placeArtwork([s('twinA', 'P195'), s('twinB', 'P276')], resolve, ancestorsOf).sort())
      .toEqual(['twinA', 'twinB']);
  });

  it('still drops the parent when the ancestry only runs one way', () => {
    // The tie above must not become a licence to keep everything: a branch inside an
    // organisation is not a cycle, and the work belongs to the door a visitor walks through.
    expect(placeArtwork([s('branch', 'P195'), s('museum', 'P276')], resolve, ancestorsOf))
      .toEqual(['branch']);
  });

  it('picks the owner when owner and location both resolve but neither corroborates the other', () => {
    // National Gallery (P195) and Tate Britain (P276) share no P361 family in this fixture, so
    // agreement never fires and the code falls back to ownership. This pins current behaviour,
    // not a settled decision: whether ownership should beat visitability when the two flatly
    // disagree is still open. Do not change this test to make a different fallback "pass" —
    // change it only alongside a deliberate decision about which side should win.
    expect(placeArtwork([s('nationalGallery', 'P195'), s('tateBritain', 'P276')], resolve, ancestorsOf))
      .toEqual(['nationalGallery']);
  });

  it('never resolves an unknown value as if it were a venue', () => {
    // Nude, Green Leaves and Bust: owned by an anonymous collector (P195 unknown, normal) and
    // hanging at Tate Modern on loan. The unknown owner is not a place to fall back to.
    expect(placeArtwork([u('P195'), s('tateModern', 'P276')], resolve, ancestorsOf))
      .toEqual(['tateModern']);
  });
});

/**
 * Whether the source says nobody can name where the work is (#868). Each case is
 * a real statement set, read with `wbgetentities` on 2026-09-12.
 */
describe('whereaboutsUnknown', () => {
  it('reads a preferred unknown location (The Concert, stolen 1990)', () => {
    expect(whereaboutsUnknown([u('P276', 'preferred'), s('gardner', 'P195')])).toBe(true);
  });

  it('reads a preferred unknown collection (The Storm on the Sea of Galilee)', () => {
    expect(whereaboutsUnknown([u('P195', 'preferred'), s('gardner', 'P195')])).toBe(true);
  });

  it('reads a normal unknown location beside normal named ones (Salvator Mundi)', () => {
    // Three locations at normal rank, one of them unknown: no best-ranked statement says
    // where the painting is, and it has never been shown at the Louvre Abu Dhabi.
    expect(whereaboutsUnknown([
      u('P276'), s('louvreAbuDhabi', 'P276'), s('saudiVault', 'P276'), s('louvreAbuDhabi', 'P195', 'preferred'),
    ])).toBe(true);
  });

  it('reads a normal unknown location beside one normal named one (The Tower of Blue Horses)', () => {
    expect(whereaboutsUnknown([u('P276'), s('unknownDepot', 'P276'), s('nationalgalerie', 'P195')])).toBe(true);
  });

  it('is silent about an unknown collection at normal rank (Nude, Green Leaves and Bust)', () => {
    expect(whereaboutsUnknown([u('P195'), s('tateModern', 'P276')])).toBe(false);
  });

  it('lets a preferred named location silence a normal unknown one', () => {
    expect(whereaboutsUnknown([u('P276'), s('prado', 'P276', 'preferred')])).toBe(false);
  });

  it('is silent with no unknown value at all', () => {
    expect(whereaboutsUnknown([s('prado', 'P276'), s('prado', 'P195')])).toBe(false);
    expect(whereaboutsUnknown([])).toBe(false);
  });
});

/**
 * The two modules composed, on the shape the Louvre actually has today.
 *
 * Each is covered on its own above and in `resolveVenue.test.ts`, and their
 * composition is what the catalogue's largest museum rests on: measured
 * 2026-08-20, Wikidata names *no statement at all* that points straight at the
 * Louvre for 113 of the 122 works this catalogue shows there. Ownership names a
 * curatorial department, location names a room, and neither is a venue. Read as
 * statements those 113 works have left the building — the Venus de Milo, the
 * Raft of the Medusa, Liberty Leading the People. Resolved, none of them has
 * moved.
 *
 * Which is the constraint on anything that later diffs contents: **the delta is
 * computed from placements, never from statements.** The number a statement-level
 * diff produces is 138 withdrawals across the source, and a curator offered
 * "publish all" over that card empties the Louvre.
 */
describe('a work filed under a department and a room (the Louvre, 2026)', () => {
  const ART_MUSEUM = new Set(['Q207694']);
  // The real graph, fetched the day this test was written. A room reaches the
  // Louvre *Palace* rather than the museum, which is a building and no venue —
  // so the location side resolves to nothing and the department carries it.
  const world: Record<string, VenueFacts & { parents: string[] }> = {
    Q19675: { qid: 'Q19675', classes: ['Q207694'], lat: 48.86, lon: 2.34, parents: [] },
    Q3044768: { qid: 'Q3044768', classes: ['Q11681271'], lat: null, lon: null, parents: ['Q19675'] },
    Q4032340: { qid: 'Q4032340', classes: ['Q667276'], lat: null, lon: null, parents: ['Q14619172'] },
    Q14619172: { qid: 'Q14619172', classes: ['Q667276'], lat: null, lon: null, parents: ['Q1075988'] },
    Q1075988: { qid: 'Q1075988', classes: ['Q16560'], lat: 48.86, lon: 2.33, parents: [] },
  };
  const facts = (q: string) => world[q];
  const parentsOf = (q: string) => world[q]?.parents ?? [];
  const resolveThroughAncestry = (q: string) => {
    const answer = resolveVenue(q, facts, parentsOf, museumRule(ART_MUSEUM));
    return 'venue' in answer ? answer.venue : null;
  };
  const ancestryOf = (q: string): ReadonlySet<string> => {
    const seen = new Set<string>();
    let frontier = parentsOf(q);
    while (frontier.length) {
      const next: string[] = [];
      for (const p of frontier) {
        if (p !== q && !seen.has(p)) {
          seen.add(p);
          next.push(...parentsOf(p));
        }
      }
      frontier = next;
    }
    return seen;
  };

  it('stays in the museum that shows it', () => {
    const statements = [s('Q3044768', 'P195'), s('Q4032340', 'P276', 'preferred')];

    expect(placeArtwork(statements, resolveThroughAncestry, ancestryOf)).toEqual(['Q19675']);

    // And the other half of the claim, so this test carries its own proof: a
    // resolution that only recognises what it is handed — which is what diffing
    // statements amounts to — places the work nowhere at all.
    const identityOnly = (q: string) => (q === 'Q19675' ? q : null);
    expect(placeArtwork(statements, identityOnly, ancestryOf)).toEqual([]);
  });

  it('stays there when the room is the only thing named', () => {
    // Room 345 is P361 of the museum itself rather than of the palace, so this
    // one resolves on the location side — the same answer by the other road.
    world.Q19060517 = {
      qid: 'Q19060517', classes: ['Q667276'], lat: null, lon: null, parents: ['Q19675'],
    };
    expect(placeArtwork([s('Q19060517', 'P276')], resolveThroughAncestry, ancestryOf)).toEqual(['Q19675']);
  });
});

describe('placeArtwork — a collection spread over several houses (#2207)', () => {
  // The Antikensammlung Berlin (Q475394) on the subset, 2026-11-01: an art
  // collection typed an archaeological museum, `part of` the Pergamon, Altes
  // and Neues Museums, its own coordinate the Altes Museum's. Forgiven as a
  // museum (ADR-0170 decision 1) it resolves to itself, and `foldVenues`
  // folds it into the Altes Museum; what placement must not do is read the
  // Pergamon Museum, which stands above it in `P361`, as its umbrella.
  const berlinParents: Record<string, string[]> = {
    ...PARENTS, antikensammlung: ['pergamon', 'altes', 'neues', 'smb'], pergamon: ['smb'], altes: ['smb'], neues: ['smb'],
  };
  const berlinAncestors = (q: string): ReadonlySet<string> => {
    const seen = new Set<string>();
    let frontier = berlinParents[q] ?? [];
    while (frontier.length) {
      const next: string[] = [];
      for (const p of frontier) if (p !== q && !seen.has(p)) { seen.add(p); next.push(...(berlinParents[p] ?? [])); }
      frontier = next;
    }
    return seen;
  };
  const berlinResolve = (q: string) => (
    ({ antikensammlung: 'antikensammlung', pergamon: 'pergamon', altes: 'altes', neues: 'neues', smb: null } as Record<string, string | null>)[q]
    ?? resolve(q)
  );
  const standsForHouses = (q: string) => q === 'antikensammlung' || q === 'tate';

  it('places a work located in a museum there alone, not also at the house its collection stands for', () => {
    // The Pergamon Altar and the Market Gate of Miletus: collection Antikensammlung, location Pergamon Museum.
    expect(placeArtwork([s('antikensammlung', 'P195'), s('pergamon', 'P276')], berlinResolve, berlinAncestors, undefined, standsForHouses))
      .toEqual(['pergamon']);
  });

  it('still places a work that names the collection and no museum at the collection, which folds into its house', () => {
    // The Duenos Inscription: collection Antikensammlung, no location.
    expect(placeArtwork([s('antikensammlung', 'P195')], berlinResolve, berlinAncestors, undefined, standsForHouses))
      .toEqual(['antikensammlung']);
  });

  it('keeps the owner-first fallback for a one-house museum typed a collection (the Frick)', () => {
    // The Frick Collection is forgiven as a museum and is part of no venue, so
    // the resolver does not say it stands for houses: a stale location beside
    // it (the module header's Meninas at the Royal Palace) does not win.
    const resolveFrick = (q: string) => (q === 'frick' ? 'frick' : berlinResolve(q));
    expect(placeArtwork([s('frick', 'P195'), s('prado', 'P276')], resolveFrick, berlinAncestors, undefined, standsForHouses))
      .toEqual(['frick']);
  });

  it('keeps the network\'s house for a work whose location names no venue', () => {
    // Marilyn Diptych: the Tate, and a location that resolves to nothing.
    const resolveWithHouse = (q: string) => (q === 'tate' ? 'tateBritain' : resolve(q));
    expect(placeArtwork([s('tate', 'P195'), s('village', 'P276')], resolveWithHouse, ancestorsOf, undefined, standsForHouses))
      .toEqual(['tateBritain']);
  });

  it('is unchanged for a work whose location names a branch of the network', () => {
    const resolveWithHouse = (q: string) => (q === 'tate' ? 'tateBritain' : resolve(q));
    expect(placeArtwork([s('tate', 'P195'), s('tateModern', 'P276')], resolveWithHouse, ancestorsOf, undefined, standsForHouses))
      .toEqual(['tateModern']);
  });
});

describe('placeArtwork — a network that stands for a house (#1617)', () => {
  // The Tate now resolves to the house at its coordinate, Tate Britain; Ophelia names Tate as its
  // collection and Tate Britain as its location, Weeping Woman names Tate and Tate Modern.
  const resolveWithHouse = (q: string) => (q === 'tate' ? 'tateBritain' : resolve(q));

  it('does not add the network\'s house beside the branch the work names', () => {
    expect(placeArtwork([s('tate', 'P195'), s('tateModern', 'P276')], resolveWithHouse, ancestorsOf)).toEqual(['tateModern']);
    expect(placeArtwork([s('tate', 'P195'), s('tateBritain', 'P276')], resolveWithHouse, ancestorsOf)).toEqual(['tateBritain']);
  });

  it('places a work that names the network alone at its house', () => {
    // The Kiss names the Museo Soumaya as collection and location, and no building.
    expect(placeArtwork([s('tate', 'P195'), s('tate', 'P276')], resolveWithHouse, ancestorsOf)).toEqual(['tateBritain']);
  });
});

/**
 * A preferred location that is a room of one museum (#3168). Read off the
 * subset on 2026-12-20: *The Night Watch* is located in the Nightwatch hall,
 * preferred, and owned by the Rijksmuseum and the Amsterdam Museum, which lends
 * it; *The Windmill at Wijk bij Duurstede* is located in the Gallery of Honour,
 * preferred, and in both museums at normal rank. Where each room stands is the
 * stub below: inside the Rijksmuseum, 1.2 km from the Amsterdam Museum.
 */
describe('placeArtwork — a preferred room inside one of the museums its statements name (#3168)', () => {
  const ROOMS: Record<string, string[]> = {
    galleryOfHonour: ['rijksmuseum'], nightwatchHall: ['rijksmuseum'], salonCarre: ['louvre'],
  };
  const standsWithin = (location: string, venue: string) => (ROOMS[location] ?? []).includes(venue);
  const roomResolve = (q: string) => (
    ({
      louvre: 'louvre', uffizi: 'uffizi', virtualMuseum: 'virtualMuseum', scottishNationalGallery: 'scottishNationalGallery',
    } as Record<string, string>)[q] ?? resolve(q)
  );
  const place = (statements: VenueStatement[], within = standsWithin) =>
    placeArtwork(statements, roomResolve, ancestorsOf, undefined, undefined, within).sort();
  const part = (venue: string, property: 'P195' | 'P276'): VenueStatement => ({ ...s(venue, property), forAPart: true });

  it('places a work at the museum its preferred room stands in, not at a normal-rank one (The Windmill)', () => {
    const windmill = [
      s('rijksmuseum', 'P195'), s('amsterdamMuseum', 'P195'),
      s('galleryOfHonour', 'P276', 'preferred'), s('rijksmuseum', 'P276'), s('amsterdamMuseum', 'P276'),
    ];
    expect(place(windmill)).toEqual(['rijksmuseum']);
    // Without the room's ground, both museums the statements agree on keep it.
    expect(place(windmill, () => false)).toEqual(['amsterdamMuseum', 'rijksmuseum']);
  });

  it('does not let a second owner place the work where its preferred room is not (The Night Watch)', () => {
    // The hall's P361 names a virtual museum, so the room resolves, to a venue nobody owns the work through.
    const resolveHall = (q: string) => (q === 'nightwatchHall' ? 'virtualMuseum' : roomResolve(q));
    const nightWatch = [s('rijksmuseum', 'P195'), s('amsterdamMuseum', 'P195'), s('nightwatchHall', 'P276', 'preferred')];
    expect(placeArtwork(nightWatch, resolveHall, ancestorsOf, undefined, undefined, standsWithin)).toEqual(['rijksmuseum']);
    expect(placeArtwork(nightWatch, resolveHall, ancestorsOf).sort()).toEqual(['amsterdamMuseum', 'rijksmuseum']);
  });

  it('keeps both galleries of a pair shown in turn (Diana and Actaeon)', () => {
    // Owned jointly by the National Gallery and the National Galleries of Scotland, located in neither by a room.
    expect(place([s('nationalGallery', 'P195'), s('scottishNationalGallery', 'P195')]))
      .toEqual(['nationalGallery', 'scottishNationalGallery']);
  });

  it('keeps every museum that holds an impression of a print', () => {
    expect(place([s('tateModern', 'P195'), s('philadelphia', 'P195'), s('sfmoma', 'P195'), s('rijksmuseum', 'P195')]))
      .toEqual(['philadelphia', 'rijksmuseum', 'sfmoma', 'tateModern']);
  });

  it('keeps the museum a part of the work is in (the Barbadori Altarpiece and its predella)', () => {
    const barbadori = [
      s('louvre', 'P195'), part('uffizi', 'P195'),
      s('salonCarre', 'P276', 'preferred'), part('uffizi', 'P276'), s('louvre', 'P276'),
    ];
    expect(place(barbadori)).toEqual(['louvre', 'uffizi']);
    // Read as a statement for the whole, the predella's museum would be narrowed away.
    const whole = barbadori.map(({ forAPart: _part, ...statement }) => statement);
    expect(place(whole)).toEqual(['louvre']);
    // A preferred room of a part says where that part is, not the whole.
    expect(place([s('louvre', 'P195'), s('uffizi', 'P195'), { ...s('salonCarre', 'P276', 'preferred'), forAPart: true }]))
      .toEqual(['louvre', 'uffizi']);
  });

  it('changes nothing where the preferred room stands in none of the museums, or the room is not preferred', () => {
    const owned = [s('rijksmuseum', 'P195'), s('amsterdamMuseum', 'P195')];
    expect(place([...owned, s('nowhereRoom', 'P276', 'preferred')])).toEqual(['amsterdamMuseum', 'rijksmuseum']);
    expect(place([...owned, s('nightwatchHall', 'P276')])).toEqual(['amsterdamMuseum', 'rijksmuseum']);
  });

  it('reads no room off an ended statement', () => {
    const owned = [s('rijksmuseum', 'P195'), s('amsterdamMuseum', 'P195')];
    expect(place([...owned, { ...s('nightwatchHall', 'P276', 'preferred'), ended: true }]))
      .toEqual(['amsterdamMuseum', 'rijksmuseum']);
  });
});
