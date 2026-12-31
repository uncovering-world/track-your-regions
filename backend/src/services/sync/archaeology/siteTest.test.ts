/**
 * The site door on the places the measurement of 2026-09-14 recorded.
 *
 * Every QID, class, tag and object id below is real and was read off
 * `data/cache/osm-sites/` (`wd-sites.json`, `osm-tags.json`,
 * `living-facts.json`) and confirmed with `wbgetentities` the same day. That is
 * the point of the file: the rule was written from these rows, and a rule that
 * stops agreeing with them has changed what the catalogue admits.
 */
import { describe, it, expect } from 'vitest';
import { buildArchaeologyTrees, SHIPWRECK_ROOT } from './classes.js';
import { siteExtent, siteSignal, siteVerdict, type SiteFacts } from './siteTest.js';
import type { OsmObject } from '../osm/types.js';

/** The trees a run fetches, as far as these rows need them. */
const TREES = buildArchaeologyTrees({
  museum: [], park: [], naturalHistory: [], artefact: [],
  // Real edges, checked on 2026-09-14: `polis`, `ancient city`, `settlement
  // site`, `free city` and `Bronze Age settlement` are all under
  // `archaeological site`, and every one of them is under `human settlement`
  // too — which is the whole reason OSM is asked. `lost city`, `necropolis`
  // and `shipwreck` are under it as well; `lake`, `mountain range` and `ruins`
  // are not, and the rows carrying those reach the pool by carrying
  // `archaeological site` itself.
  site: ['Q839954', 'Q148837', 'Q15661340', 'Q1708422', 'Q5500203', 'Q65064889',
    'Q200141', 'Q852190', 'Q2974842', 'Q755017', 'Q3363945'],
  settlement: ['Q486972', 'Q133442', 'Q148837', 'Q1134686', 'Q1549591', 'Q15661340',
    'Q1708422', 'Q200250', 'Q2974842', 'Q515', 'Q51929311', 'Q532', 'Q5500203', 'Q65064889'],
  shipwreck: [SHIPWRECK_ROOT],
});

const object = (ref: string, tags: Record<string, string>, wkt: string | null = null): OsmObject => ({
  ref,
  kind: ref.split('/')[0] as OsmObject['kind'],
  tags,
  geometryType: wkt ? wkt.slice(0, wkt.indexOf('(')) : null,
  wkt,
});

// No `settlementBranch` here, and that is the point of it having gone: the
// branch is a question about the class tree, and the rule holds the tree, so
// the rule asks it. A helper that computed it was a second copy of a rule the
// verdict already applies — and a caller that forgot it admitted Athens.
const facts = (over: Partial<SiteFacts> & Pick<SiteFacts, 'qid' | 'classes'>): SiteFacts => ({
  worldHeritage: false,
  statesPopulation: false,
  at: null,
  ...over,
});

const verdictOf = (f: SiteFacts, objects: OsmObject[] = []) =>
  siteVerdict({ facts: f, objects, trees: TREES });

const POLYGON = 'POLYGON((26.23 39.95,26.24 39.95,26.24 39.96,26.23 39.95))';

describe('the site door, on the rows it was written from', () => {
  it('admits Troy: a settlement to Wikidata, an excavation on the map', () => {
    // Q22647, 121 sitelinks, classes city-state / polis / Bronze Age settlement
    // / settlement site — not one of them says "site" on its own — and
    // way/423938794 tagged historic=archaeological_site.
    const verdict = verdictOf(
      facts({ qid: 'Q22647', classes: ['Q133442', 'Q148837', 'Q65064889', 'Q1708422'], worldHeritage: true }),
      [object('way/423938794', {
        historic: 'archaeological_site', archaeological_site: 'city',
        heritage: '1', tourism: 'attraction', boundary: 'protected_area',
      }, POLYGON)],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.verdict).toBe('ruin');
    expect(verdict.osm.object).toBe('way/423938794');
    expect(verdict.osm.tag).toBe('historic=archaeological_site');
  });

  it('refuses Athens: OSM maps a city and Wikidata counts its people', () => {
    // Q1524, 288 sitelinks, classes big city / largest city / metropolis / free
    // city — no site class — population 643,452, node/441183 place=city.
    const verdict = verdictOf(
      facts({ qid: 'Q1524', classes: ['Q1549591', 'Q51929311', 'Q200250', 'Q5500203'], statesPopulation: true }),
      [object('node/441183', { place: 'city', name: 'Αθήνα' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Athens must be refused by name');
    expect(verdict.why).toEqual({
      code: 'living-place',
      evidence: { element: 'node/441183', mapped: 'town', population: true, tag: 'place=city' },
    });
  });

  it('refuses Populonia without claiming Wikidata counted anybody', () => {
    // Q1231948, 22 sitelinks, classes frazione / ancient city — no site class —
    // with node/2813463723 place=hamlet and **no population statement at all**.
    // Baia (32), Tindari (28), Tus (43) and Halki (38) are the same shape above
    // the line: the refusal stands, and the sentence says what was read.
    const verdict = verdictOf(
      facts({ qid: 'Q1231948', classes: ['Q1134686', 'Q15661340'] }),
      [object('node/2813463723', { place: 'hamlet', name: 'Populonia' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Populonia must be refused by name');
    expect(verdict.why).toEqual({
      code: 'living-place',
      evidence: { element: 'node/2813463723', mapped: 'town', population: false, tag: 'place=hamlet' },
    });
  });

  it('admits Pompeii: a named spot is not a living place, and the class says site', () => {
    // Q43332, 122 sitelinks, classes archaeological site / ancient city, and
    // node/4753980853 place=locality — which the measurement found on Pompeii,
    // Sounion and Capernaum and which names a spot, not a town.
    const verdict = verdictOf(
      facts({ qid: 'Q43332', classes: ['Q839954', 'Q15661340'], statesPopulation: true }),
      [object('node/4753980853', { place: 'locality', name: 'Pompei Antica' })],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.verdict).toBe('none');
    expect(verdict.osm.extentFrom).toBeNull();
  });

  it('admits Bagan: OSM maps a town, and the site is World Heritage itself', () => {
    // Q29317, 79 sitelinks, P757 1588 and P1435 Q9259, population 22,000,
    // node/597205381 place=town.
    const verdict = verdictOf(
      facts({ qid: 'Q29317', classes: ['Q7830262', 'Q839954', 'Q15661340'], worldHeritage: true, statesPopulation: true }),
      [object('node/597205381', { place: 'town' })],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.verdict).toBe('living');
  });

  it('admits Saqqara: a site class, and Wikidata counts nobody there', () => {
    // Q192134, 65 sitelinks, classes village / necropolis / archaeological site,
    // no population statement, node/331877485 place=village.
    const verdict = verdictOf(
      facts({ qid: 'Q192134', classes: ['Q532', 'Q200141', 'Q839954'] }),
      [object('node/331877485', { place: 'village' })],
    );
    expect(verdict.pass).toBe(true);
  });

  it('refuses Asyut: the same site class, and half a million people', () => {
    // Q29962, 74 sitelinks, classes city / big city / archaeological site,
    // population 562,061, a node and a way both place=city.
    const verdict = verdictOf(
      facts({ qid: 'Q29962', classes: ['Q515', 'Q1549591', 'Q839954'], statesPopulation: true }),
      [object('node/6379231716', { place: 'city' }), object('way/94168759', { place: 'city' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Asyut must be refused by name');
    expect(verdict.why).toEqual({
      code: 'living-place',
      evidence: { element: 'node/6379231716', mapped: 'town', population: true, tag: 'place=city' },
    });
  });

  it('refuses the Aysén Region by name: a region of Chile mis-typed as a site', () => {
    // Q2181, 67 sitelinks, classes region of Chile / archaeological site /
    // pene-enclave, and relation/305693 boundary=administrative. Nothing else
    // in the rule catches it: the class says site and OSM says nothing.
    const verdict = verdictOf(
      facts({ qid: 'Q2181', classes: ['Q590080', 'Q8273909', 'Q839954'] }),
      [object('relation/305693', { boundary: 'administrative' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Aysén must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-this-kind',
      evidence: { class: 'Q2181', label: 'the Aysén Region of Chile, mis-typed on Wikidata as an archaeological site' },
    });
  });

  it('refuses the Titanic: Wikidata types it a shipwreck', () => {
    // Q25173, 160 sitelinks, classes four funnel liner / steamship /
    // shipwreck. 58 shipwrecks sit in the site tree.
    const verdict = verdictOf(
      facts({ qid: 'Q25173', classes: ['Q3362987', 'Q12859788', 'Q852190'] }),
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('the Titanic must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-this-kind',
      evidence: { class: 'Q852190', label: 'shipwreck' },
    });
  });

  it('admits Angkor on its class where OSM says only "heritage"', () => {
    // Q163607, 91 sitelinks, classes city / ancient city / ruins /
    // archaeological site, relation/8160590 carrying heritage=1 and nothing
    // else of interest.
    const verdict = verdictOf(
      facts({ qid: 'Q163607', classes: ['Q515', 'Q15661340', 'Q109607', 'Q839954'], worldHeritage: true }),
      [object('relation/8160590', { heritage: '1', name: 'Angkor' })],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.verdict).toBe('none');
  });

  it('refuses Rhodes as an island, which is what the map calls it', () => {
    // Q43048, 116 sitelinks, classes polis / island — no site class — with
    // relation/452614 place=island and relation/5321592 boundary=administrative.
    // 17 of the 60 rows this sentence refuses are mapped place=island (Samos,
    // Chios, Ithaca, Zakynthos, Milos …), and calling Ithaca a city is telling
    // a curator something false about the island in the photograph.
    const verdict = verdictOf(
      facts({ qid: 'Q43048', classes: ['Q148837', 'Q23442'] }),
      [object('relation/452614', { place: 'island' }), object('relation/5321592', { boundary: 'administrative' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Rhodes must be refused by name');
    expect(verdict.why).toEqual({
      code: 'no-ruin',
      evidence: { objects: 2, place: 'island', population: false, weakTag: null },
    });
    expect(verdict.group).toBe('no-ruin');
  });

  it('refuses Sabratha, and says OSM has nothing to say about it', () => {
    // Q192918, 57 sitelinks, classes city / ancient city / municipality of
    // Libya — no site class, no P757 on the item — and no OSM object at all.
    // Its World Heritage row stands on its own, from source 1.
    const verdict = verdictOf(
      facts({ qid: 'Q192918', classes: ['Q515', 'Q16124843', 'Q1549591', 'Q15661340'], statesPopulation: true }),
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Sabratha must be refused by name');
    expect(verdict.why).toEqual({
      code: 'no-ruin',
      evidence: { objects: 0, place: 'city', population: true, weakTag: null },
    });
    // A city, because nothing on the map says island: the two sentences are
    // told apart by the map's own tags and by nothing else.
    expect(verdict.group).toBe('no-ruin');
  });

  it('refuses Constantinople, and counts the one object OSM does carry', () => {
    // Q16869, 127 sitelinks, classes city / administrative territorial entity /
    // ancient city — no site class — and one OSM object, relation/20353798,
    // a walking tour named "Sultanahmet Historic Tour" carrying no tag this
    // kind reads. 16 rows of the pool take this branch, Samos and Chios among
    // them, so the singular has to read as a sentence.
    const verdict = verdictOf(
      facts({ qid: 'Q16869', classes: ['Q515', 'Q56061', 'Q15661340'] }),
      [object('relation/20353798', { name: 'Sultanahmet Historic Tour' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Constantinople must be refused by name');
    expect(verdict.why).toEqual({
      code: 'no-ruin',
      evidence: { objects: 1, place: 'city', population: false, weakTag: null },
    });
  });

  it('refuses Lake Bled, which is a lake with no ruin mapped on it', () => {
    // Q648902, 55 sitelinks, classes lake / archaeological site / glacial lake
    // / tectonic lake, P1435 Q18519893 (not World Heritage), relation/646
    // natural=water.
    const verdict = verdictOf(
      facts({ qid: 'Q648902', classes: ['Q23397', 'Q839954', 'Q211302', 'Q3511952'] }),
      [object('relation/646', { natural: 'water' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Lake Bled must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-this-kind',
      evidence: { alsoSite: true, class: 'Q23397', label: 'lake' },
    });
  });

  it('keeps Tassili n\'Ajjer, a mountain range that is a World Heritage site itself', () => {
    // Q190048, 69 sitelinks, classes mountain range / archaeological site,
    // P757 179 — the rock art is the reason to go — with no ruin object:
    // way/464707583 carries place=region, heritage=1 and natural=mountain_range.
    const verdict = verdictOf(
      facts({ qid: 'Q190048', classes: ['Q46831', 'Q839954'], worldHeritage: true }),
      [object('way/464707583', { place: 'region', heritage: '1', natural: 'mountain_range' })],
    );
    expect(verdict.pass).toBe(true);
  });

  it('keeps Tadrart Acacus, a mountain range with a ruin mapped in it', () => {
    // Q308807, 55 sitelinks, classes mountain range / archaeological site, and
    // node/7702655158 historic=archaeological_site beside relation/16911758
    // natural=mountain_range.
    const verdict = verdictOf(
      facts({ qid: 'Q308807', classes: ['Q46831', 'Q839954'], worldHeritage: true }),
      [object('node/7702655158', { historic: 'archaeological_site' }),
        object('relation/16911758', { natural: 'mountain_range' })],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.verdict).toBe('ruin');
  });

  it('refuses Pripyat and Thinis: a town people left, and a city nobody can find', () => {
    // Q170456, 86 sitelinks, typed `lost city` and nothing this kind admits,
    // with node/127835001 place=town. Q1153959 Thinis, 39 sitelinks, typed
    // `lost city` alone with no OSM object — its site has never been located.
    const pripyat = verdictOf(
      facts({ qid: 'Q170456', classes: ['Q2974842', 'Q2514025'], statesPopulation: true }),
      [object('node/127835001', { place: 'town' })],
    );
    expect(pripyat.pass).toBe(false);
    const thinis = verdictOf(facts({ qid: 'Q1153959', classes: ['Q2974842'] }));
    expect(thinis.pass).toBe(false);
    if (thinis.pass || 'out' in thinis) throw new Error('Thinis must be refused by name');
    // The sentence names the class and stops there: which of the two kinds of
    // lost city this one is, the row's own description says.
    expect(thinis.why).toEqual({
      code: 'not-this-kind',
      evidence: { class: 'Q2974842', label: 'lost city' },
    });
  });

  it('keeps Al-Hirah, the lost city Wikidata also calls a dig', () => {
    // Q310799, 35 sitelinks, typed `lost city` **and** `archaeological site` —
    // the Lakhmid capital — with node/2485464979 place=town over the village
    // that carries the name and way/1155256213 historic=archaeological_site
    // over the dig. The ring below stands in for that way's: the measurement
    // kept only the type word and its first characters, `POLYGON((44.`.
    const objects = [
      object('node/2485464979', { place: 'town', name: 'الحيرة' }),
      object('way/1155256213', { historic: 'archaeological_site', archaeological_site: 'city' },
        'POLYGON((44.48 31.90,44.49 31.90,44.49 31.91,44.48 31.90))'),
    ];
    const verdict = verdictOf(
      facts({ qid: 'Q310799', classes: ['Q2974842', 'Q839954'] }), objects,
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.verdict).toBe('ruin');
    expect(verdict.osm.extentFrom).toBe('way/1155256213');

    // And the order of the steps: what the item is *not* is asked before the
    // map is read. The same mapped dig, on an item that does not carry the site
    // class, gets Pripyat's answer rather than Troy's.
    const withoutTheSiteClass = verdictOf(
      facts({ qid: 'Q310799', classes: ['Q2974842'] }), objects,
    );
    expect(withoutTheSiteClass.pass).toBe(false);
    if (withoutTheSiteClass.pass || 'out' in withoutTheSiteClass) {
      throw new Error('the kill list is asked before the map');
    }
    expect(withoutTheSiteClass.why).toEqual({
      code: 'not-this-kind',
      evidence: { class: 'Q2974842', label: 'lost city' },
    });
  });

  it('admits Petra, where the ruin beats the village beside it', () => {
    // Q5788, 117 sitelinks, node/7549551054 place=village for the modern town
    // and way/424506592 historic=archaeological_site with the polygon.
    const verdict = verdictOf(
      facts({ qid: 'Q5788', classes: ['Q15661340', 'Q515', 'Q839954'], worldHeritage: true }),
      [object('node/7549551054', { place: 'village' }),
        object('way/424506592', {
          historic: 'archaeological_site', archaeological_site: 'city', boundary: 'protected_area',
        }, POLYGON)],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.verdict).toBe('ruin');
    expect(verdict.osm.extentFrom).toBe('way/424506592');
  });
});

describe('siteSignal and siteExtent', () => {
  it('names the object and the tag the verdict was read off', () => {
    expect(siteSignal([object('way/1', { ruins: 'yes' })])).toEqual({
      verdict: 'ruin', object: 'way/1', tag: 'ruins=yes',
    });
    expect(siteSignal([object('node/1', { place: 'town' })])).toEqual({
      verdict: 'living', object: 'node/1', tag: 'place=town',
    });
    expect(siteSignal([object('relation/1', { boundary: 'administrative' })])).toEqual({
      verdict: 'none', object: null, tag: null,
    });
    expect(siteSignal([])).toEqual({ verdict: 'none', object: null, tag: null });
  });

  it('reads a mound, a tell and a geoglyph as ruins', () => {
    expect(siteSignal([object('way/1', { man_made: 'tell' })]).verdict).toBe('ruin');
    expect(siteSignal([object('way/2', { man_made: 'mound' })]).verdict).toBe('ruin');
    expect(siteSignal([object('way/3', { man_made: 'geoglyph' })]).verdict).toBe('ruin');
    expect(siteSignal([object('way/4', { man_made: 'pier' })]).verdict).toBe('none');
  });

  it('reads an island and a named spot as neither living nor ruin', () => {
    expect(siteSignal([object('relation/1', { place: 'island' })]).verdict).toBe('none');
    expect(siteSignal([object('node/1', { place: 'locality' })]).verdict).toBe('none');
  });

  it('takes the ruin polygon, the largest where there are several', () => {
    const small = 'POLYGON((0 0,1 0,1 1,0 0))';
    const large = 'POLYGON((0 0,1 0,1 1,0 1,0.5 0.5,0.25 0.25,0 0))';
    expect(siteExtent([
      object('way/1', { historic: 'archaeological_site' }, small),
      object('way/2', { historic: 'ruins', name: 'Ayla' }, large),
    // With its tags, for what the map calls it (ADR-0352).
    ], null)).toEqual({ ref: 'way/2', wkt: large, tags: { historic: 'ruins', name: 'Ayla' } });
  });

  it('takes the protected area over a ruin object that is a speck: the Nazca Lines', () => {
    // Q2620036's two real objects (`osm-tags.json`): relation/17435522 carries
    // historic=archaeological_site over one group of geoglyphs and measures
    // 0.0015 km², and relation/2729059 is the World Heritage protected zone
    // over the whole desert of lines at 774 km² (both areas measured on the dev
    // database on 2026-09-14 with the writer's own expression). A ruin-first
    // rule drew the speck. The rings below stand in for the tracings, ordered
    // as the real WKT lengths are — 9,055 characters against 41,913.
    const speck = 'POLYGON((-75.13 -14.72,-75.12 -14.72,-75.12 -14.71,-75.13 -14.72))';
    const zone = 'POLYGON((-75.31 -14.87,-75.05 -14.87,-75.05 -14.53,-75.31 -14.53,'
      + '-75.20 -14.60,-75.15 -14.70,-75.31 -14.87))';
    expect(siteExtent([
      object('relation/17435522', { historic: 'archaeological_site', man_made: 'geoglyph' }, speck),
      object('relation/2729059', { boundary: 'protected_area', heritage: '1' }, zone),
    ], null)).toMatchObject({ ref: 'relation/2729059', wkt: zone });
  });

  it('takes the designated zone over a larger box nobody designated: the Nazca reserve', () => {
    // The third real object at Nazca (the dev cache, 2026-09-14):
    // relation/12530031 is the outer archaeological reserve, four corners and
    // 5,638 km² by the writer's own expression, carrying no heritage
    // designation. By ground alone it would beat the 774 km² World Heritage
    // zone; the designation keeps the zone.
    const zone = 'POLYGON((-75.31 -14.87,-75.05 -14.87,-75.05 -14.53,-75.31 -14.53,-75.31 -14.87))';
    const reserve = 'POLYGON((-76.0 -15.5,-74.5 -15.5,-74.5 -14.0,-76.0 -14.0,-76.0 -15.5))';
    expect(siteExtent([
      object('relation/12530031', { boundary: 'protected_area' }, reserve),
      object('relation/2729059', { boundary: 'protected_area', heritage: '1' }, zone),
    ], null)).toMatchObject({ ref: 'relation/2729059', wkt: zone });
  });

  it('takes the most ground, not the most vertices: Sarmizegetusa Regia', () => {
    // Q739802's two objects (the dev cache, 2026-09-14): way/266554383 is a
    // castle traced in 3,217 characters over 0.006 km², way/258689243 the
    // archaeological site in 267 characters over 1 km². The length of the
    // text chose the speck.
    const speck = 'POLYGON((23.310 45.622,23.311 45.622,23.311 45.6225,23.3105 45.6228,'
      + '23.3102 45.6227,23.3101 45.6224,23.310 45.622))';
    const site = 'POLYGON((23.30 45.61,23.32 45.61,23.32 45.63,23.30 45.63,23.30 45.61))';
    expect(siteExtent([
      object('way/266554383', { historic: 'castle' }, speck),
      object('way/258689243', { historic: 'archaeological_site', ruins: 'yes' }, site),
    ], null)).toMatchObject({ ref: 'way/258689243', wkt: site });
  });

  it('draws a protected area, and never a city or an administrative outline', () => {
    const wkt = 'POLYGON((0 0,1 0,1 1,0 0))';
    expect(siteExtent([object('relation/1', { boundary: 'protected_area' }, wkt)], null))
      .toMatchObject({ ref: 'relation/1', wkt });
    expect(siteExtent([object('relation/2', { boundary: 'administrative' }, wkt)], null)).toBeNull();
    expect(siteExtent([object('relation/3', { place: 'city' }, wkt)], null)).toBeNull();
  });

  it('takes no extent from an object that only once showed the site (ADR-0359)', () => {
    const own = object('way/1', { boundary: 'protected_area' }, 'POLYGON((0 0,1 0,1 1,0 0))');
    const kept = { ...object('way/2', { historic: 'archaeological_site', heritage: '1' }, 'POLYGON((0 0,9 0,9 9,0 0))'), keptFrom: true as const };
    expect(siteExtent([kept], null)).toBeNull();
    expect(siteExtent([kept, own], null)?.ref).toBe('way/1');
  });

  it('takes no extent from a line or a point, whatever the tags say', () => {
    expect(siteExtent([
      object('way/1', { historic: 'archaeological_site' }, 'LINESTRING(0 0,1 1)'),
      object('node/1', { historic: 'ruins' }, 'POINT(0 0)'),
    ], null)).toBeNull();
  });

  describe('of an item put on several ruins (ADR-0352)', () => {
    // Llaqtapata (Q15242571): the item's point 13 m from way/760434749, and way/157865854, Patallacta, larger and
    // 17.8 km east of it.
    const at = { lat: -13.18, lon: -72.62 };
    const square = (east: number, half: number, from = at): string => {
      const [w, e, s, n] = [from.lon + east - half, from.lon + east + half, from.lat - half, from.lat + half];
      return `POLYGON((${w} ${s},${e} ${s},${e} ${n},${w} ${n},${w} ${s}))`;
    };
    const ruin = (ref: string, wkt: string, tags: Record<string, string> = {}) => object(ref, { historic: 'archaeological_site', ...tags }, wkt);
    const here = ruin('way/760434749', square(0.001, 0.0005));
    const far = ruin('way/157865854', square(0.165, 0.003), { heritage: '2' });

    it('takes the one at the point, not a larger or a designated one far away', () => {
      expect(siteExtent([far, here], at)?.ref).toBe('way/760434749');
      // The nearest of those within 1 km, and of two that hold the point the larger.
      const beside = ruin('way/3', square(0.006, 0.002));
      expect(siteExtent([far, beside, here], at)?.ref).toBe('way/760434749');
      expect(siteExtent([far, ruin('way/4', square(0, 0.001)), ruin('way/5', square(0, 0.002))], at)?.ref).toBe('way/5');
    });

    it('takes the far one where nothing else stands within 1 km, or the item states no point', () => {
      expect(siteExtent([far, ruin('way/6', square(0.012, 0.0005))], at)?.ref).toBe('way/157865854');
      expect(siteExtent([far, object('node/7', { historic: 'ruins' }, `POINT(${at.lon} ${at.lat})`)], at)?.ref).toBe('way/157865854');
      expect(siteExtent([far, object('way/8', { building: 'yes' }, square(0, 0.001))], at)?.ref).toBe('way/157865854');
      expect(siteExtent([far, here], null)?.ref).toBe('way/157865854');
    });

    it('changes nothing where the one chosen lies within 1 km', () => {
      const park = ruin('relation/9', square(0.012, 0.005), { heritage: '1' });
      expect(siteExtent([park, here], at)?.ref).toBe('relation/9');
    });

    it('names the same object on the record it admits', () => {
      const verdict = verdictOf(facts({ qid: 'Q15242571', classes: ['Q839954'], at }), [far, here]);
      expect(verdict.pass && verdict.osm.extentFrom).toBe('way/760434749');
    });
  });
});

describe('what the final pass of #581 changed', () => {
  it('refuses Qiandao Lake: the dig is thirty metres under a reservoir', () => {
    // Q2470528, 22 sitelinks, P31 reservoir / archaeological site / Q6838244
    // (checked with wbgetentities on 2026-09-14), no World Heritage listing and
    // no population. Shi Cheng, the drowned city, is under the water a dam put
    // there in 1959; relation/162908 is tagged natural=water.
    const verdict = verdictOf(
      facts({ qid: 'Q2470528', classes: ['Q131681', 'Q839954', 'Q6838244'] }),
      [object('relation/162908', { natural: 'water' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Qiandao Lake must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-this-kind',
      evidence: { alsoSite: true, class: 'Q131681', label: 'reservoir' },
    });
    expect(verdict.group).toBe('class-or-name');
  });

  it('refuses the Lop Desert, whose one mapped object is a memorial', () => {
    // Q620724, 22 sitelinks, P31 desert / archaeological site. Its only OSM
    // object is node/3640081430, historic=memorial — the one item in the whole
    // pool that tag decides, which is why `memorial` left RUIN_HISTORIC: a
    // memorial is a modern marker, and reading it as a ruin lifted the kill.
    const verdict = verdictOf(
      facts({ qid: 'Q620724', classes: ['Q8514', 'Q839954'] }),
      [object('node/3640081430', { historic: 'memorial' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('the Lop Desert must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-this-kind',
      evidence: { alsoSite: true, class: 'Q8514', label: 'desert' },
    });
  });

  it('keeps both lifts on the widened natural kill: a ruin on it, or the Committee', () => {
    // Tadrart Acacus (Q308807) is the ruin lift and **is asked without its
    // World Heritage flag**, so the ruin object on it is the only thing that
    // can keep it: with the flag passed, the test could not tell the two lifts
    // apart. Tassili n'Ajjer (Q190048) is the other lift, a mountain range with
    // no ruin object that stays because the Committee listed it (World Heritage
    // 179 — the rock art is the reason to go). Without both, the widened list
    // would take the rock art along with the reservoirs.
    const acacus = verdictOf(
      facts({ qid: 'Q308807', classes: ['Q46831', 'Q839954'] }),
      [object('node/7702655158', { historic: 'archaeological_site' })],
    );
    expect(acacus.pass).toBe(true);
    const listed = verdictOf(
      facts({ qid: 'Q190048', classes: ['Q46831', 'Q839954'], worldHeritage: true }),
      [object('way/464707583', { natural: 'mountain_range' })],
    );
    expect(listed.pass).toBe(true);
  });

  it('refuses Acomita Lake: a census boundary is a counted population', () => {
    // Q342064, 25 sitelinks, P31 census-designated place (Q498162) /
    // archaeological site, P1082 416 and 339 (wbgetentities, 2026-09-14), with
    // relation/171143 tagged place=locality + boundary=census. North Acomita
    // Village (Q1237840), Skyline-Ganipa (Q2293403) and Sunrise (Q1836972) are
    // the same shape: read as named spots they walked in as digs.
    const verdict = verdictOf(
      facts({ qid: 'Q342064', classes: ['Q498162', 'Q839954'], statesPopulation: true }),
      [object('relation/171143', {
        place: 'locality', boundary: 'census', name: 'Acomita Lake',
      })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Acomita Lake must be refused by name');
    expect(verdict.why).toEqual({
      code: 'living-place',
      evidence: { element: 'relation/171143', mapped: 'counted population', population: true, tag: 'boundary=census' },
    });
    expect(verdict.group).toBe('living');
  });

  it('admits Carthage: somebody protects it and nobody is counted there', () => {
    // Q6343, 121 sitelinks, P31 city-state / emporium / ancient city — no site
    // class — and **no P1082 at all** (wbgetentities, 2026-09-14), with its one
    // real object, relation/8305288, carrying heritage=1 and nothing else this
    // kind reads. Demetrias (Q1150349, 25 sitelinks, ancient city,
    // relation/18138696 heritage=2, no population) is the pool's only other row
    // of this shape.
    const verdict = verdictOf(
      facts({ qid: 'Q6343', classes: ['Q133442', 'Q655593', 'Q15661340'] }),
      [object('relation/8305288', { heritage: '1', name: 'موقع قرطاج الأثري' })],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.verdict).toBe('none');
  });

  it('still refuses Syracuse, whose one object is the outline of a comune', () => {
    // Q13670, 120 sitelinks, classes tourist destination / big city / polis /
    // city / comune — no site class — and one OSM object in the measurement,
    // relation/39169, `boundary=administrative`. No weak tag, so the lift never
    // comes into it: the refusal counts the object and says it is not a ruin.
    // Syracuse is the step-4 known miss; Tyre, Sidon, Agrigento and Side are
    // refused a step earlier, as living places.
    const verdict = verdictOf(
      facts({ qid: 'Q13670', classes: ['Q515', 'Q148837'], statesPopulation: true }),
      [object('relation/39169', { boundary: 'administrative', name: 'Siracusa' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Syracuse must be refused by name');
    expect(verdict.why).toEqual({
      code: 'no-ruin',
      evidence: { objects: 1, place: 'city', population: true, weakTag: null },
    });
  });

  it('refuses Tyre as the living city it is mapped as, not at step 4', () => {
    // Q82070, 103 sitelinks, P31 city / big city / ancient city / city-state —
    // no site class — population 160,000, and node/803018184 place=city beside
    // relation/12196423 boundary=administrative (wbgetentities and
    // `osm-tags.json`, 2026-09-14). Sidon (Q163490), Agrigento (Q13678) and
    // Side (Q152405, whose `archaeological site` statement is deprecated) read
    // the same way. Their card is the living-place sentence, which is what a
    // curator returning them from the kept-out card will be reading.
    const verdict = verdictOf(
      facts({ qid: 'Q82070', classes: ['Q515', 'Q1549591', 'Q15661340', 'Q133442'], statesPopulation: true }),
      [object('node/803018184', { place: 'city', name: 'صور' }),
        object('relation/12196423', { boundary: 'administrative', name: 'صور' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Tyre must be refused by name');
    expect(verdict.why).toEqual({
      code: 'living-place',
      evidence: { element: 'node/803018184', mapped: 'town', population: true, tag: 'place=city' },
    });
    expect(verdict.group).toBe('living');
  });

  it('does not read a Roman road as a ruin standing somewhere', () => {
    // Watling Street (Q1434239) and the Via Flaminia (Q374149) are the two
    // items `historic=roman_road` decided, and a 430 km road is not a place a
    // traveller stands in. The tag says nothing now: this item is judged by its
    // branch and its class, not by the road.
    expect(siteSignal([object('way/1', { historic: 'roman_road' })]).verdict).toBe('none');
  });
});

/**
 * The second entrance (#895): a candidate OpenStreetMap named and the class
 * tree did not — no `P31` under `archaeological site` at all. Every row below
 * is real, read on 2026-09-15 off `data/cache/895-site-doors/` (the OSM-first
 * pool, `osm-first-facts.json`, `osm-first-objects.json`) and confirmed with
 * `wbgetentities` the same day.
 */
describe('a candidate only OpenStreetMap named', () => {
  // The trees the vetoes read, floored by their roots inside
  // `buildArchaeologyTrees`: `quadrangular castle` (Q92107) and `castle ruin`
  // (Q17715832) sit under `castle` (Q23413) under `fortification` (Q57821);
  // `Catholic cathedral` (Q56242215) and `temple` (Q44539) under `structure of
  // worship` (Q1370598); `archaeological find` (Q10855061) under
  // `archaeological artefact` (Q220659). Checked 2026-09-15.
  const OSM_TREES = buildArchaeologyTrees({
    museum: [], park: [], naturalHistory: [], artefact: ['Q10855061'],
    site: ['Q839954'],
    settlement: ['Q486972', 'Q515', 'Q1549591'],
    shipwreck: [SHIPWRECK_ROOT],
    fortification: ['Q57821', 'Q23413', 'Q92107', 'Q17715832'],
    palace: ['Q16560'],
    worship: ['Q1370598', 'Q56242215', 'Q44539'],
  });
  const osmVerdict = (f: SiteFacts, objects: OsmObject[]) =>
    siteVerdict({ facts: f, objects, trees: OSM_TREES });

  it('admits Ajanta on the map\'s word alone, and says so on the card', () => {
    // Q184427, 83 sitelinks, classes grotto / artificial cave / temple — a
    // place of worship to Wikidata, a dig to nobody — and way/115567314
    // tagged historic=archaeological_site.
    const verdict = osmVerdict(
      facts({ qid: 'Q184427', classes: ['Q1131329', 'Q88778578', 'Q44539'], worldHeritage: true }),
      [object('way/115567314', { historic: 'archaeological_site', tourism: 'attraction', name: 'Ajanta Caves' }, POLYGON)],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.tag).toBe('historic=archaeological_site');
    expect(verdict.why).toEqual({
      code: 'osm-site',
      evidence: { byCategory: false, element: 'way/115567314', names: 'dig', tag: 'historic=archaeological_site' },
    });
  });

  it('admits Nemrut through the object that carried its article, not its item', () => {
    // Q207917, 61 sitelinks, class mountain. The objects carrying the item are
    // a peak node and a heritage=1 boundary; the ruin object carries only
    // wikipedia=tr:Nemrut Dağı, and the pool resolved it. Merged, the ruin is
    // what decides.
    const verdict = osmVerdict(
      facts({ qid: 'Q207917', classes: ['Q8502'], worldHeritage: true }),
      [
        object('node/75969654', { name: 'Nemrut Dağı' }),
        object('way/974945296', { heritage: '1', boundary: 'protected_area', name: 'Nemrut Dağı' }, POLYGON),
        object('way/1069114387', { historic: 'archaeological_site', name: 'Nemrut Dağı Tümülüsü' }),
      ],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.osm.object).toBe('way/1069114387');
  });

  // #1352: a building in use that a mapper's dig tag named. The objects and
  // their tags as OpenStreetMap held them on 2026-10-12.
  it("refuses Reims Cathedral: its crypt's dig tag does not undo the cathedral's own object", () => {
    // Q206823, class Catholic cathedral, World Heritage on the item itself —
    // which does not lift this refusal.
    const verdict = osmVerdict(
      facts({ qid: 'Q206823', classes: ['Q56242215'], worldHeritage: true }),
      [
        object('node/7388163831', { historic: 'archaeological_site', archaeological_site: 'church', name: 'Cathédrale de Reims' }),
        object('way/92294792', { amenity: 'place_of_worship', building: 'cathedral', tourism: 'attraction' }, POLYGON),
      ],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Reims Cathedral must be refused by name');
    expect(verdict.group).toBe('living');
    expect(verdict.why).toEqual({
      code: 'in-use-today',
      evidence: {
        element: 'way/92294792',
        namedElement: 'node/7388163831',
        namedTag: 'historic=archaeological_site',
        names: 'dig',
        tag: 'amenity=place_of_worship',
        use: 'place of worship',
      },
    });
  });

  it('refuses Prora, where people live in the blocks the map also calls ruins', () => {
    const verdict = osmVerdict(
      facts({ qid: 'Q685448', classes: ['Q486972'] }),
      [
        object('way/91181455', { building: 'ruins', historic: 'ruins' }),
        object('way/117783762', { building: 'apartments', heritage: 'yes' }),
      ],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Prora must be refused by name');
    expect(verdict.why).toEqual({
      code: 'in-use-today',
      evidence: {
        element: 'way/117783762',
        namedElement: 'way/91181455',
        namedTag: 'historic=ruins',
        names: 'ruins',
        tag: 'building=apartments',
        use: 'homes',
      },
    });
  });

  it('admits Bamburgh Castle, a standing castle English Wikipedia files under its archaeological sites', () => {
    const verdict = osmVerdict(
      facts({ qid: 'Q2026185', classes: ['Q23413'], namedByCategory: true }),
      [
        object('way/405517389', { historic: 'archaeological_site', name: 'Bamburgh Research Project Archaeological Site' }),
        object('way/301645315', { historic: 'castle', castle_type: 'fortress' }, POLYGON),
      ],
    );
    expect(verdict.pass).toBe(true);
  });

  it('admits Dunfermline Palace and Zvartnots, whose place of worship and church are ruins', () => {
    const dunfermline = osmVerdict(
      facts({ qid: 'Q2014458', classes: ['Q23413'] }),
      [object('relation/5353726', {
        amenity: 'place_of_worship', building: 'yes', historic: 'archaeological_site', ruins: 'yes',
      }, POLYGON)],
    );
    const zvartnots = osmVerdict(
      facts({ qid: 'Q17054090', classes: ['Q56242215'], worldHeritage: true }),
      [
        object('way/1169668461', { historic: 'archaeological_site' }),
        object('way/360172402', { building: 'church', historic: 'ruins', ruins: 'temple' }, POLYGON),
      ],
    );
    expect(dunfermline.pass).toBe(true);
    expect(zvartnots.pass).toBe(true);
  });

  it('refuses Potenza: a town whose ruin the mapper linked to the town', () => {
    // Q3543, 106 sitelinks, classes city / comune of Italy, a population
    // statement, and node/1687849903 tagged historic=archaeological_site.
    const verdict = osmVerdict(
      facts({ qid: 'Q3543', classes: ['Q515', 'Q747074'], statesPopulation: true }),
      [object('node/1687849903', { historic: 'archaeological_site', name: 'Potentia' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Potenza must be refused by name');
    expect(verdict.group).toBe('living');
    expect(verdict.why).toEqual({
      code: 'living-place',
      evidence: { namedElement: 'node/1687849903', namedTag: 'historic=archaeological_site', names: 'dig', population: true },
    });
  });

  it('names the ruins tag when that is what the map said of a living place', () => {
    // The card says what the mapper wrote: a town under `historic=ruins` was
    // not called a dig by anyone.
    const verdict = osmVerdict(
      facts({ qid: 'Q3543', classes: ['Q515'], statesPopulation: true }),
      [object('way/1', { historic: 'ruins', name: 'Potentia' })],
    );
    if (verdict.pass || 'out' in verdict) throw new Error('a counted town must be refused by name');
    expect(verdict.group).toBe('living');
    expect(verdict.why).toEqual({
      code: 'living-place',
      evidence: { namedElement: 'way/1', namedTag: 'historic=ruins', names: 'ruins', population: true },
    });
  });

  it('admits Jerash on English Wikipedia\'s second vote', () => {
    // Q31565, 54 sitelinks, class city, a population statement — the same
    // shape as Potenza — but its article sits under `Archaeological sites in
    // Jordan`, and the mapped object says archaeological_site=city.
    const verdict = osmVerdict(
      facts({ qid: 'Q31565', classes: ['Q515'], statesPopulation: true, namedByCategory: true }),
      [
        object('way/28969503', { historic: 'archaeological_site', archaeological_site: 'city', name: 'Jerash' }, POLYGON),
        object('node/250367730', { place: 'city', name: 'Jerash' }),
      ],
    );
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.why).toEqual({
      code: 'osm-site',
      evidence: { byCategory: true, element: 'way/28969503', names: 'dig', tag: 'historic=archaeological_site' },
    });
  });

  it('admits Delos: a population statement is outweighed by the listing itself', () => {
    // Q173148, 80 sitelinks, classes island / World Heritage Site / human
    // settlement, a population statement, World Heritage 530, and
    // way/125611041 tagged historic=archaeological_site.
    const verdict = osmVerdict(
      facts({ qid: 'Q173148', classes: ['Q23442', 'Q9259', 'Q486972'], statesPopulation: true, worldHeritage: true }),
      [object('way/125611041', { historic: 'archaeological_site', name: 'Δήλος' }, POLYGON)],
    );
    expect(verdict.pass).toBe(true);
  });

  it('keeps the Hanging Gardens, whose destroyed class ends its periods rather than refusing it (#2649)', () => {
    // Q41931, 99 sitelinks, classes hanging garden / Wonder of the Ancient
    // World / destroyed building or structure, and a historic=ruins node. A
    // place that went keeps its record: the kind's end rule reads it gone
    // (`siteEnd`), so it is off today's maps.
    const verdict = osmVerdict(
      facts({ qid: 'Q41931', classes: ['Q2332212', 'Q66108498', 'Q19860854'] }),
      [object('node/4623538420', { historic: 'ruins', name: 'Hanging Gardens of Babylon' })],
    );
    expect(verdict.pass).toBe(true);
  });

  it('refuses the Venus of Willendorf: a find is not a site', () => {
    // Q131397, 67 sitelinks, classes sculpture / archaeological find / Venus
    // figurine, with the find spot as its coordinate and a
    // historic=archaeological_site node on it.
    const verdict = osmVerdict(
      facts({ qid: 'Q131397', classes: ['Q860861', 'Q10855061', 'Q248726'] }),
      [object('node/2547106017', { historic: 'archaeological_site', name: 'Venus von Willendorf' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('the Venus must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-this-kind',
      evidence: { label: 'archaeological artefact' },
    });
  });

  it('refuses Devín Castle: ruins=yes on a castle is a condition, not a dig', () => {
    // Q830976, 34 sitelinks, classes castle / castle ruin, and a ruins=yes
    // way. `historic=archaeological_site` would have carried it in.
    const verdict = osmVerdict(
      facts({ qid: 'Q830976', classes: ['Q23413', 'Q17715832'] }),
      [object('way/23745380', { historic: 'castle', ruins: 'yes', name: 'Hrad Devín' }, POLYGON)],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Devín must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-this-kind',
      evidence: { element: 'way/23745380', label: 'fortification', tag: 'ruins=yes' },
    });
  });

  it('admits Sigiriya: ruins on a settlement nobody is counted at', () => {
    // Q272153, 62 sitelinks, class human settlement, no population statement,
    // World Heritage 202, and a way tagged historic=ruins + ruins=yes.
    const verdict = osmVerdict(
      facts({ qid: 'Q272153', classes: ['Q486972'], worldHeritage: true }),
      [object('way/196493741', { historic: 'ruins', ruins: 'yes', name: 'Sigiriya' }, POLYGON)],
    );
    expect(verdict.pass).toBe(true);
  });

  it('refuses a living place whatever its fame: whether the refusal is named is the frame\'s', () => {
    // Q3543, a comune of 12 editions: the rule refuses it as it refuses
    // Potenza, and the frame names the refusal only of a row the kind holds or
    // the world reads (`namesRefusal`).
    const verdict = osmVerdict(
      facts({ qid: 'Q3543', classes: ['Q515', 'Q747074'], statesPopulation: true }),
      [object('node/1687849903', { historic: 'archaeological_site' })],
    );
    if (verdict.pass || 'out' in verdict) throw new Error('a living place is refused by the rule');
    expect(verdict.group).toBe('living');
  });
});

/**
 * What dry run 136 (2026-09-15, through Overpass) would have created beside
 * the digs, and the three vetoes it taught. Every row real, `wbgetentities`
 * the same day.
 */
describe('a candidate only OpenStreetMap named, after dry run 136', () => {
  const OSM_TREES = buildArchaeologyTrees({
    museum: [], park: [], naturalHistory: [], artefact: [],
    site: ['Q839954'], settlement: ['Q486972'], shipwreck: [SHIPWRECK_ROOT],
    fortification: ['Q57821', 'Q23413'], palace: ['Q16560'], worship: ['Q1370598'],
  });
  const osmVerdict = (f: SiteFacts, objects: OsmObject[]) =>
    siteVerdict({ facts: f, objects, trees: OSM_TREES });

  it('refuses Azovstal: a business whose plant lies in ruins is not a place to stand in', () => {
    // Q4058442, 37 sitelinks, class business, ruins=yes on the works.
    const verdict = osmVerdict(
      facts({ qid: 'Q4058442', classes: ['Q4830453'] }),
      [object('way/24868143', { ruins: 'yes', name: 'Азовсталь' }, POLYGON)],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Azovstal must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-a-place-to-visit',
      evidence: { labels: ['business'] },
    });
  });

  it('refuses the National Library of Serbia: a living institution whose old building is the ruin', () => {
    // Q945496, 35 sitelinks, classes national library, academic publisher,
    // cultural institution (`wbgetentities` 2026-09-15); the bombed 1941
    // building on Kosančićev Venac is tagged historic=ruins. The publisher
    // class is left out here so that the library class alone is what refuses
    // it: with both on the row, the sentence quotes whichever the item lists
    // first, and the verdict is the same.
    const verdict = osmVerdict(
      facts({ qid: 'Q945496', classes: ['Q22806', 'Q3152824'] }),
      [object('way/1', { historic: 'ruins', name: 'Народна библиотека Србије' }, POLYGON)],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('the library must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-a-place-to-visit',
      evidence: { labels: ['national library'] },
    });
  });

  it('refuses the First Council of Nicaea: an event with a coordinate is not a dig', () => {
    // Q133331, 85 sitelinks, class ecumenical council, and a node tagged
    // historic=archaeological_site where the basilica stood.
    const verdict = osmVerdict(
      facts({ qid: 'Q133331', classes: ['Q51645'] }),
      [object('node/4270000000', { historic: 'archaeological_site', name: 'Council of Nicaea' })],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('the council must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-a-place-to-visit',
      evidence: { labels: ['ecumenical council'] },
    });
  });

  it('refuses the Château de Blois: a château in ruins is a monument, and no tree holds it', () => {
    // Q4055, class château (Q751876) — under manor house, not under
    // fortification or palace — with ruins=* on one of its objects.
    const verdict = osmVerdict(
      facts({ qid: 'Q4055', classes: ['Q751876'] }),
      [object('way/4650000000', { historic: 'castle', ruins: 'yes', name: 'Château de Blois' }, POLYGON)],
    );
    expect(verdict.pass).toBe(false);
    if (verdict.pass || 'out' in verdict) throw new Error('Blois must be refused by name');
    expect(verdict.why).toEqual({
      code: 'not-this-kind',
      evidence: { element: 'way/4650000000', label: 'château', tag: 'ruins=yes' },
    });
  });
});

describe('a ruins key whose value says no', () => {
  const OSM_TREES = buildArchaeologyTrees({
    museum: [], park: [], naturalHistory: [], artefact: [],
    site: ['Q839954'], settlement: ['Q486972'], shipwreck: [SHIPWRECK_ROOT],
  });

  it('is not a ruin to the signal', () => {
    // The enumerations leave `ruins=no` out; the per-item read never did, and
    // both readers see the same objects.
    expect(siteSignal([object('way/1', { ruins: 'no', name: 'Restored' })]).verdict).toBe('none');
    expect(siteSignal([object('way/2', { historic: 'ruins', ruins: 'no' })]).verdict).toBe('ruin');
  });

  it('never names a row only the map named, whatever order the objects come in', () => {
    // A candidate that entered on a `ruins=yes` way, whose item a second
    // object carries with `ruins=no`: the per-item read's object comes first
    // in the merge, and the card must not read "maps ruins here (ruins=no …)".
    const verdict = siteVerdict({
      facts: facts({ qid: 'Q272153', classes: ['Q486972'], worldHeritage: true }),
      objects: [
        object('node/1', { ruins: 'no', name: 'Sigiriya village' }),
        object('way/196493741', { ruins: 'yes', name: 'Sigiriya' }, POLYGON),
      ],
      trees: OSM_TREES,
    });
    expect(verdict.pass).toBe(true);
    if (!verdict.pass) return;
    expect(verdict.why).toEqual({
      code: 'osm-site',
      evidence: { byCategory: false, element: 'way/196493741', names: 'ruins', tag: 'ruins=yes' },
    });
    // And with only the `no` object the map names nothing: out, not a card.
    expect(siteVerdict({
      facts: facts({ qid: 'Q272153', classes: ['Q486972'] }),
      objects: [object('node/1', { ruins: 'no' })],
      trees: OSM_TREES,
    })).toEqual({ pass: false, out: true });
  });
});
