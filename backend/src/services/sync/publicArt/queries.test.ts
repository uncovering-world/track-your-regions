/**
 * What the public-art queries make of an answer: one entity per pool row
 * however many times the OPTIONALs repeat it, a coordinate that says which
 * globe it is on, and the facts pass grouped by entity.
 */

import { describe, it, expect, vi } from 'vitest';
import {
  fetchClassPool,
  fetchEntitiesByIds,
  fetchEntityFacts,
  fetchContainerFacts,
  POOL_BANDS,
  POOL_MIN_SITELINKS,
} from './queries.js';
import type { SparqlFn } from '../wikidataQueries.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import { answeringWith } from '../wikipediaEditionsFixture.js';

// Where the point settles an open country is the database's question (countryByPoint.ts,
// its own specs); here the parse is asked what it leaves open.
vi.mock('./countryByPoint.js', () => ({ settleCountriesByPoint: async (entities: unknown) => entities }));

const ENTITY = 'http://www.wikidata.org/entity/';
const ref = (qid: string) => ({ value: `${ENTITY}${qid}` });

/** One canned answer, and the recount every fetcher now asks answered from its own counts. */
const answer = (rows: SparqlBinding[]): SparqlFn => answeringWith(rows);
/**
 * Maman's coordinate statement for the point `coord`: the node the service names it by, and its id,
 * the cast's key in the work (ADR-0232 decision 4). One per point, as Wikidata states each once.
 */
const digitsOf = (coord: string) => coord.split('').filter(c => c >= '0' && c <= '9').join('').slice(0, 12);
const statementAt = (coord: string) => ({ value: `${ENTITY}statement/Q180887-${digitsOf(coord)}` });
const keyAt = (coord: string) => `Q180887$${digitsOf(coord)}`;

describe('fetchClassPool', () => {
  it('makes one entity of the rows an answer repeats', async () => {
    const rows: SparqlBinding[] = [
      { e: ref('Q185382'), eLabel: { value: 'Trevi Fountain' }, coord: { value: 'Point(12.4833 41.9009)' },
        sl: { value: '68' }, img: { value: 'a.jpg' }, countryLabel: { value: 'Italy' } },
      { e: ref('Q185382'), eLabel: { value: 'Trevi Fountain' }, coord: { value: 'Point(12.4833 41.9009)' },
        sl: { value: '68' }, img: { value: 'b.jpg' }, countryLabel: { value: 'Italy' } },
    ];
    const pool = await fetchClassPool(answer(rows), ['Q483453']);
    expect(pool).toHaveLength(1);
    expect(pool[0]).toMatchObject({
      qid: 'Q185382', label: 'Trevi Fountain', lat: 41.9009, lon: 12.4833, sitelinks: 68,
      imageUrl: 'a.jpg', countryLabel: 'Italy', onEarth: true,
    });
  });

  it('keeps one picture and one point of an item whatever order its rows arrive in (#1246)', async () => {
    // Wikidata holds two coordinates for the Cave of Altamira (Q133575), one to
    // the arc-second and one rounded to the arc-minute 752 m away, and the
    // pictures are the fixture's own.
    const precise = { e: ref('Q133575'), eLabel: { value: 'Cave of Altamira' },
      coord: { value: 'Point(-4.11975 43.376944444444)' }, sl: { value: '40' }, img: { value: 'b.jpg' } };
    const rounded = { ...precise, coord: { value: 'Point(-4.11667 43.38333)' }, img: { value: 'a.jpg' } };

    for (const rows of [[precise, rounded], [rounded, precise]]) {
      const [entity] = await fetchClassPool(answer(rows), ['Q35509']);
      expect(entity).toMatchObject({ lat: 43.376944444444, lon: -4.11975, imageUrl: 'a.jpg' });
    }
  });

  it('names a work in several places in the country of the cast it is drawn at (#1533)', async () => {
    // Louise Bourgeois's Maman (Q180887): four casts, each a P625 qualified with its host
    // (P518), and four P17s tied to none of them, so the answer cross-multiplies the two.
    // Tokyo's point is the most precisely written, so it is the one kept, and Japan is
    // the last of the four countries, never the first.
    const casts = [
      ['Point(-2.932958 43.269189)', 'Q8692', 'Spain'], ['Point(-75.697277 45.429333)', 'Q1930', 'Canada'],
      ['Point(-0.099333 51.507694)', 'Q84', 'United Kingdom'], ['Point(139.7296602 35.6610104)', 'Q190088', 'Japan'],
    ];
    const rows: SparqlBinding[] = casts.flatMap(([coord, host, hostCountry]) => casts.map(([, , country]) => ({
      e: ref('Q180887'), eLabel: { value: 'Maman' }, coord: { value: coord }, sl: { value: '30' },
      countryLabel: { value: country }, part: ref(host), partCountryLabel: { value: hostCountry },
    })));
    const [maman] = await fetchClassPool(answer(rows), ['Q860861']);
    expect([maman.lat, maman.lon]).toEqual([35.6610104, 139.7296602]);
    expect(maman.countryLabel).toBe('Japan');
  });

  it('reads an edition\'s casts off its qualified points, each named for where it stands (#880)', async () => {
    const casts = [
      ['Point(-2.932958 43.269189)', 'Q8692', 'Bilbao', 'Spain'], ['Point(-75.697277 45.429333)', 'Q1930', 'Ottawa', 'Canada'],
      ['Point(-0.099333 51.507694)', 'Q84', 'London', 'United Kingdom'], ['Point(139.7296602 35.6610104)', 'Q190088', 'Minato', 'Japan'],
    ];
    const rows: SparqlBinding[] = casts.flatMap(([coord, host, hostLabel, hostCountry]) => casts.map(([, , , country]) => ({
      e: ref('Q180887'), eLabel: { value: 'Maman' }, coord: { value: coord }, coordStatement: statementAt(coord), sl: { value: '30' },
      countryLabel: { value: country }, part: ref(host), partLabel: { value: hostLabel }, partCountryLabel: { value: hostCountry },
    })));
    const [maman] = await fetchClassPool(answer(rows), ['Q860861']);
    expect(maman.casts).toEqual([
      { key: keyAt('Point(-2.932958 43.269189)'), lat: 43.269189, lon: -2.932958, placeQid: 'Q8692', placeLabel: 'Bilbao', countryLabel: 'Spain' },
      { key: keyAt('Point(-75.697277 45.429333)'), lat: 45.429333, lon: -75.697277, placeQid: 'Q1930', placeLabel: 'Ottawa', countryLabel: 'Canada' },
      { key: keyAt('Point(-0.099333 51.507694)'), lat: 51.507694, lon: -0.099333, placeQid: 'Q84', placeLabel: 'London', countryLabel: 'United Kingdom' },
      { key: keyAt('Point(139.7296602 35.6610104)'), lat: 35.6610104, lon: 139.7296602, placeQid: 'Q190088', placeLabel: 'Minato', countryLabel: 'Japan' },
    ]);

    // One qualified point is a place given precisely, not an edition.
    const [one] = await fetchClassPool(answer(rows.filter(row => row.part?.value.endsWith('Q1930'))), ['Q860861']);
    expect(one.casts).toBeUndefined();
    // Minato's point written twice, once rounded, is one cast at the precise
    // point (the fold of ADR-0085); a cast whose place names no country is in none.
    const again: SparqlBinding[] = [...rows, {
      e: ref('Q180887'), eLabel: { value: 'Maman' }, coord: { value: 'Point(139.73 35.66)' }, coordStatement: statementAt('Point(139.73 35.66)'), sl: { value: '30' },
      countryLabel: { value: 'Spain' }, part: ref('Q190088'), partLabel: { value: 'Minato' }, partCountryLabel: { value: 'Japan' },
    }, {
      e: ref('Q180887'), eLabel: { value: 'Maman' }, coord: { value: 'Point(126.9780 37.5665)' }, coordStatement: statementAt('Point(126.9780 37.5665)'), sl: { value: '30' },
      countryLabel: { value: 'Spain' }, part: ref('Q8684'), partLabel: { value: 'Seoul' },
    }];
    const [folded] = await fetchClassPool(answer(again), ['Q860861']);
    expect(folded.casts).toHaveLength(5);
    expect(folded.casts!.filter(cast => cast.placeQid === 'Q190088')).toEqual([
      { key: keyAt('Point(139.7296602 35.6610104)'), lat: 35.6610104, lon: 139.7296602, placeQid: 'Q190088', placeLabel: 'Minato', countryLabel: 'Japan' },
    ]);
    expect(folded.casts!.find(cast => cast.placeQid === 'Q8684')).toMatchObject({ placeLabel: 'Seoul', countryLabel: null });
    // Two parts named on one point — Minato and Roppongi Hills in it — are one cast, and
    // one point under two names is no edition.
    // The park's row arrives first: the name is the lowest-numbered part's, not the first row's.
    const twoNames: SparqlBinding[] = [['Q1071084', 'Roppongi Hills'], ['Q190088', 'Minato']].map(([host, label]) => ({
      e: ref('Q180887'), eLabel: { value: 'Maman' }, coord: { value: 'Point(139.7296602 35.6610104)' }, coordStatement: statementAt('Point(139.7296602 35.6610104)'), sl: { value: '30' },
      countryLabel: { value: 'Japan' }, part: ref(host), partLabel: { value: label }, partCountryLabel: { value: 'Japan' },
    }));
    const [oneUnderTwoNames] = await fetchClassPool(answer(twoNames), ['Q860861']);
    expect(oneUnderTwoNames.casts).toBeUndefined();
    const [named] = await fetchClassPool(answer([...rows, ...twoNames]), ['Q860861']);
    expect(named.casts).toHaveLength(4);
    expect(named.casts!.find(cast => cast.placeQid === 'Q190088')).toMatchObject({ lat: 35.6610104, placeLabel: 'Minato' });
    // Two points no part tells apart are the same place written twice: the fold's, not casts.
    const twice: SparqlBinding[] = ['Point(-4.1225 43.3773)', 'Point(-4.12 43.38)'].map(coord => ({
      e: ref('Q166788'), eLabel: { value: 'Cave of Altamira' }, coord: { value: coord }, sl: { value: '60' },
    }));
    const [altamira] = await fetchClassPool(answer(twice), ['Q839954']);
    expect(altamira.casts).toBeUndefined();
  });

  it('names the country a place is in today, not a state that is gone (#757)', async () => {
    // The Stutthof camp (Q326193) is stated in Nazi Germany, its statement ended in 1945, and
    // in Poland; the answer lists Nazi Germany first.
    const at = { e: ref('Q326193'), eLabel: { value: 'Stutthof concentration camp' },
      coord: { value: 'Point(19.1525 54.3292)' }, sl: { value: '50' } };
    const rows = [
      { ...at, countryLabel: { value: 'Nazi Germany' }, countryEnded: { value: '1945-05-08T00:00:00Z' } },
      { ...at, countryLabel: { value: 'Poland' } },
    ];
    const [camp] = await fetchClassPool(answer(rows), ['Q152081']);
    expect(camp.countryLabel).toBe('Poland');
  });

  it('keeps a gone country, and leaves the point to name the one the place is in (#757, #1564)', async () => {
    // Mediolanum (Q729978) is stated in Ancient Rome alone: the parse keeps it rather than
    // no country, and says no country stands, for its point in Milan to settle.
    const rows = [{
      e: ref('Q729978'), eLabel: { value: 'Mediolanum' }, coord: { value: 'Point(9.19 45.4642)' }, sl: { value: '40' },
      country: ref('Q1747689'), countryLabel: { value: 'Ancient Rome' }, countryDissolved: { value: '-0026-01-16T00:00:00Z' },
    }];
    const [city] = await fetchClassPool(answer(rows), ['Q839954']);
    expect(city.countryLabel).toBe('Ancient Rome');
    expect(city.countryOptions).toEqual({ candidates: [{ qid: 'Q1747689', label: 'Ancient Rome' }], noneStands: true });
  });

  it('leaves two standing countries to the point, each with its item (#1564)', async () => {
    // The Basilica of Sant'Ambrogio (Q1071570): Wikidata lists Russia (Q159) before Italy (Q38).
    const at = { e: ref('Q1071570'), eLabel: { value: "Basilica of Sant'Ambrogio" },
      coord: { value: 'Point(9.1756 45.4623)' }, sl: { value: '40' } };
    const rows = [
      { ...at, country: ref('Q159'), countryLabel: { value: 'Russia' } },
      { ...at, country: ref('Q38'), countryLabel: { value: 'Italy' } },
    ];
    const [basilica] = await fetchClassPool(answer(rows), ['Q163687']);
    expect(basilica.countryOptions).toEqual({
      candidates: [{ qid: 'Q159', label: 'Russia' }, { qid: 'Q38', label: 'Italy' }], noneStands: false,
    });
  });

  it('reads a coordinate on another globe as not on Earth', async () => {
    // Fallen Astronaut: its P625 carries the Moon's IRI in front of the point.
    const rows: SparqlBinding[] = [{
      e: ref('Q1161218'), eLabel: { value: 'Fallen Astronaut' },
      coord: { value: '<http://www.wikidata.org/entity/Q405> Point(-3.6 26.1)' }, sl: { value: '33' },
    }];
    const [entity] = await fetchClassPool(answer(rows), ['Q860861']);
    expect(entity.onEarth).toBe(false);
    expect(entity.lat).toBeCloseTo(26.1, 3);
  });

  it('drops a row whose coordinate does not parse', async () => {
    const rows: SparqlBinding[] = [{ e: ref('Q1'), eLabel: { value: 'x' }, coord: { value: 'nowhere' }, sl: { value: '30' } }];
    expect(await fetchClassPool(answer(rows), ['Q860861'])).toEqual([]);
  });

  it('asks nothing for an empty class list', async () => {
    let asked = 0;
    const sparql: SparqlFn = () => { asked++; return Promise.resolve([]); };
    expect(await fetchClassPool(sparql, [])).toEqual([]);
    expect(asked).toBe(0);
  });
});

describe('fetchEntitiesByIds', () => {
  it('keeps an admitted row Wikidata still answers for but no longer places', async () => {
    // A row whose coordinate Wikidata removed: the class questions cannot name
    // it, and if the by-id question also demanded a coordinate the row would
    // fall to the sweep's generic reason while the source answers for it
    // perfectly well. It comes back placeless, for the rule to refuse by name.
    const rows: SparqlBinding[] = [
      { e: ref('Q1'), eLabel: { value: 'A lost pin' }, sl: { value: '30' } },
    ];
    const [entity] = await fetchEntitiesByIds(answer(rows), ['Q1']);
    expect(entity).toMatchObject({ qid: 'Q1', label: 'A lost pin', lat: null, lon: null, sitelinks: 30 });
  });

  it('asks for the coordinate as optional, unlike the pool', async () => {
    let sent = '';
    const sparql: SparqlFn = (q) => { sent = q; return Promise.resolve([]); };
    await fetchEntitiesByIds(sparql, ['Q1']);
    expect(sent).toMatch(/OPTIONAL \{ \?e wdt:P625 \?coord \}/);
  });
});

describe('POOL_BANDS', () => {
  it('tile the range from the pool floor upward with no gap and no overlap', () => {
    expect(POOL_BANDS[0].max).toBeNull();
    expect(POOL_BANDS[POOL_BANDS.length - 1].min).toBe(POOL_MIN_SITELINKS);
    // Below the stay line, so an admitted row that slipped to 17 is named with
    // its number rather than swept with the generic reason.
    expect(POOL_MIN_SITELINKS).toBe(15);
    for (let i = 1; i < POOL_BANDS.length; i++) {
      expect(POOL_BANDS[i].max).toBe(POOL_BANDS[i - 1].min);
    }
  });
});

describe('fetchEntityFacts', () => {
  it('groups every class, container, maker and subject by entity', async () => {
    const rows: SparqlBinding[] = [
      { e: ref('Q235242'), cls: ref('Q860861') },
      { e: ref('Q235242'), cls: ref('Q2065736') },
      { e: ref('Q235242'), loc: ref('Q12512') },
      { e: ref('Q235242'), creatorStatement: { value: 's1' }, creator: ref('Q5592'), creatorLabel: { value: 'Michelangelo' } },
      { e: ref('Q79961'), cls: ref('Q1779653') },
      { e: ref('Q79961'), creatorStatement: { value: 's2' }, creator: ref('Q451797'), creatorLabel: { value: 'Paul Landowski' } },
      { e: ref('Q79961'), creatorStatement: { value: 's3' }, creator: ref('Q5041289'), creatorLabel: { value: 'Carlos Oswald' } },
      { e: ref('Q79961'), parent: ref('Q2') },
      { e: ref('Q79961'), coll: ref('Q5710459') },
      // The Jefferson Memorial commemorates Thomas Jefferson; the Bronze
      // Horseman depicts Peter the Great and is filed as an equestrian statue.
      { e: ref('Q326183'), commemorates: ref('Q11812') },
      { e: ref('Q672444'), depicts: ref('Q8479') },
      { e: ref('Q672444'), genre: ref('Q659396') },
      // The Column of Marcus Aurelius: a victory column by preference, so its
      // normal-rank statue is outranked; Michelangelo's David's normal-rank
      // classes are the ones `wdt:` reads, so none is.
      { e: ref('Q265384'), cls: ref('Q1930585') },
      { e: ref('Q265384'), normalCls: ref('Q179700') },
      { e: ref('Q235242'), normalCls: ref('Q860861') },
    ];
    const facts = await fetchEntityFacts(answer(rows), ['Q235242', 'Q79961', 'Q326183', 'Q672444', 'Q265384']);
    expect(facts.get('Q235242')).toEqual({
      classes: ['Q860861', 'Q2065736'], outrankedClasses: [], locations: ['Q12512'], parents: [], collections: [],
      makers: [{ item: 'Q5592', label: 'Michelangelo', role: 'creator' }], commemorates: [], depicts: [], genres: [],
    });
    expect(facts.get('Q326183')?.commemorates).toEqual(['Q11812']);
    expect(facts.get('Q265384')).toMatchObject({ classes: ['Q1930585'], outrankedClasses: ['Q179700'] });
    expect(facts.get('Q672444')).toMatchObject({ depicts: ['Q8479'], genres: ['Q659396'] });
    expect(facts.get('Q79961')).toMatchObject({
      classes: ['Q1779653'], parents: ['Q2'], collections: ['Q5710459'],
      makers: [{ item: 'Q451797', label: 'Paul Landowski', role: 'creator' }, { item: 'Q5041289', label: 'Carlos Oswald', role: 'creator' }],
    });
  });

  it('reads where a work stands, what it is part of and whose it is as what still holds', async () => {
    // Ownership is not a place, and the rule reads it only when nothing says
    // where the work stands (#804) — but the question is asked once, with the
    // facts, and all three are read the way the museum import reads a work's
    // location: statement by statement, best-ranked, an end time dropping
    // that statement alone. The Horses of Saint Mark carry nine ended
    // locations and one collection that stands; a value that has both an
    // ended and a standing statement keeps the standing one.
    let sent = '';
    const sparql: SparqlFn = (q) => { sent = q; return Promise.resolve([]); };
    await fetchEntityFacts(sparql, ['Q1994701']);
    const flat = sent.replace(/\s+/g, ' ');
    expect(flat).toContain('?e p:P276 ?st276 . ?st276 a wikibase:BestRank ; ps:P276 ?loc . FILTER NOT EXISTS { ?st276 pq:P582 ?ended }');
    expect(flat).toContain('?e p:P361 ?st361 . ?st361 a wikibase:BestRank ; ps:P361 ?parent . FILTER NOT EXISTS { ?st361 pq:P582 ?ended }');
    expect(flat).toContain('?e p:P195 ?st195 . ?st195 a wikibase:BestRank ; ps:P195 ?coll . FILTER NOT EXISTS { ?st195 pq:P582 ?ended }');
    expect(flat).not.toMatch(/wdt:P(276|361|195)/);
  });

  it('counts a maker once, and never a bare QID the label service answered with', async () => {
    const rows: SparqlBinding[] = [
      { e: ref('Q1'), creatorStatement: { value: 's1' }, creator: ref('Q5592'), creatorLabel: { value: 'Michelangelo' } },
      { e: ref('Q1'), creatorStatement: { value: 's1' }, creator: ref('Q5592'), creatorLabel: { value: 'Michelangelo' } },
      { e: ref('Q1'), creatorStatement: { value: 's2' }, creator: ref('Q999'), creatorLabel: { value: 'Q999' } },
    ];
    const facts = await fetchEntityFacts(answer(rows), ['Q1']);
    expect(facts.get('Q1')?.makers).toEqual([{ item: 'Q5592', label: 'Michelangelo', role: 'creator' }]);
  });

  it('reads the Lincoln Memorial\'s maker and its architect, and a creator typed an architect as one (#2651)', async () => {
    // Q213559: P170 Daniel Chester French (Q720910), P84 Henry Bacon (Q2530379). A creator statement
    // whose role qualifier names an architect (Q42973) files its maker there,
    // and the role is gathered across the rows that repeat the statement.
    const rows: SparqlBinding[] = [
      { e: ref('Q213559'), creatorStatement: { value: 's1' }, creator: ref('Q720910'), creatorLabel: { value: 'Daniel Chester French' } },
      { e: ref('Q213559'), architectStatement: { value: 'a1' }, architect: ref('Q2530379'), architectLabel: { value: 'Henry Bacon' } },
      { e: ref('Q2'), creatorStatement: { value: 's2' }, creator: ref('Q3'), creatorLabel: { value: 'Pierre Fontaine' }, creatorRole: ref('Q1281618') },
      { e: ref('Q2'), creatorStatement: { value: 's2' }, creator: ref('Q3'), creatorLabel: { value: 'Pierre Fontaine' }, creatorRole: ref('Q42973') },
    ];
    const facts = await fetchEntityFacts(answer(rows), ['Q213559', 'Q2']);
    expect(facts.get('Q213559')?.makers).toEqual([
      { item: 'Q720910', label: 'Daniel Chester French', role: 'creator' },
      { item: 'Q2530379', label: 'Henry Bacon', role: 'architect' },
    ]);
    expect(facts.get('Q2')?.makers).toEqual([{ item: 'Q3', label: 'Pierre Fontaine', role: 'architect' }]);
  });

  it('lists the Arc de Triomphe\'s architects in the order they worked, whatever order the answer has (#2651)', async () => {
    // Q64436's four P84 statements, each with its start (P580): Chalgrin 1806, Goust 1811, Huyot 1823, Blouet 1832.
    const architect = (statement: string, item: string, label: string, start: string): SparqlBinding => ({
      e: ref('Q64436'), architectStatement: { value: statement }, architect: ref(item), architectLabel: { value: label },
      architectStart: { value: start },
    });
    const rows: SparqlBinding[] = [
      architect('a4', 'Q3119629', 'Guillaume Abel Blouet', '1832-01-01T00:00:00Z'),
      architect('a2', 'Q3260862', 'Louis-Robert Goust', '1811-01-01T00:00:00Z'),
      architect('a1', 'Q525487', 'Jean-François Chalgrin', '1806-01-01T00:00:00Z'),
      architect('a3', 'Q3168208', 'Jean-Nicolas Huyot', '1823-01-01T00:00:00Z'),
    ];
    const facts = await fetchEntityFacts(answer(rows), ['Q64436']);
    expect(facts.get('Q64436')?.makers.map(maker => maker.label)).toEqual([
      'Jean-François Chalgrin', 'Louis-Robert Goust', 'Jean-Nicolas Huyot', 'Guillaume Abel Blouet',
    ]);
  });

  it('asks each creator statement for its role qualifiers, and each maker statement for its start', async () => {
    let sent = '';
    const sparql: SparqlFn = (q) => { sent = q; return Promise.resolve([]); };
    await fetchEntityFacts(sparql, ['Q1']);
    const flat = sent.replace(/\s+/g, ' ');
    expect(flat).toContain('?e p:P170 ?creatorStatement . ?creatorStatement ps:P170 ?creator ; a wikibase:BestRank .');
    expect(flat).toContain('OPTIONAL { ?creatorStatement pq:P3831|pq:P2868 ?creatorRole }');
    expect(flat).toContain('OPTIONAL { ?creatorStatement pq:P580 ?creatorStart }');
    expect(flat).toContain('?e p:P84 ?architectStatement . ?architectStatement ps:P84 ?architect ; a wikibase:BestRank .');
    expect(flat).toContain('OPTIONAL { ?architectStatement pq:P580 ?architectStart }');
  });

  it('answers for every entity asked about, facts or none', async () => {
    const facts = await fetchEntityFacts(answer([]), ['Q1']);
    expect(facts.get('Q1')).toEqual({
      classes: [], outrankedClasses: [], locations: [], parents: [], collections: [], makers: [], commemorates: [],
      depicts: [], genres: [],
    });
  });
});

describe('fetchContainerFacts', () => {
  it('reads a container as a label, its classes and what it is in turn inside', async () => {
    // Room 325 of the Louvre is a room, located in the Sully Wing: the walk
    // up to the museum needs the next step from every container.
    const rows: SparqlBinding[] = [
      { c: ref('Q12512'), cLabel: { value: "St. Peter's Basilica" }, cls: ref('Q120560') },
      { c: ref('Q12512'), cLabel: { value: "St. Peter's Basilica" }, cls: ref('Q16970') },
      { c: ref('Q19119449'), cLabel: { value: 'Room 325' }, cls: ref('Q180516') },
      { c: ref('Q19119449'), cLabel: { value: 'Room 325' }, up: ref('Q3491580') },
    ];
    const containers = await fetchContainerFacts(answer(rows), ['Q12512', 'Q19119449']);
    expect(containers.get('Q12512')).toEqual({ label: "St. Peter's Basilica", classes: ['Q120560', 'Q16970'], parents: [] });
    expect(containers.get('Q19119449')).toEqual({ label: 'Room 325', classes: ['Q180516'], parents: ['Q3491580'] });
  });

  it('does not follow a location or a whole the container has left', async () => {
    // A statement carrying an end time is a place the container was in, by the
    // rule the entity facts read a work's own under; a museum a chapel was
    // once inside must not make the chapel's work the museum's.
    let sent = '';
    const sparql: SparqlFn = (q) => { sent = q; return Promise.resolve([]); };
    await fetchContainerFacts(sparql, ['Q1']);
    const flat = sent.replace(/\s+/g, ' ');
    expect(flat).toContain('?c p:P276 ?st276 . ?st276 a wikibase:BestRank ; ps:P276 ?up . FILTER NOT EXISTS { ?st276 pq:P582 ?ended }');
    expect(flat).toContain('?c p:P361 ?st361 . ?st361 a wikibase:BestRank ; ps:P361 ?up . FILTER NOT EXISTS { ?st361 pq:P582 ?ended }');
    expect(flat).not.toMatch(/wdt:P(276|361)/);
  });

  it('answers every item that exists, though it has no class and no container (#1819)', async () => {
    // Asked by its revision, so that no answer means nobody could read it, as on the subset.
    let sent = '';
    const sparql: SparqlFn = (q) => {
      sent = q;
      return Promise.resolve([{ c: ref('Q8'), cLabel: { value: 'A bare item' } }]);
    };
    const containers = await fetchContainerFacts(sparql, ['Q8', 'Q9']);
    expect(sent.replace(/\s+/g, ' ')).toContain('{ ?c schema:version ?revision } UNION');
    expect(containers.get('Q8')).toEqual({ label: 'A bare item', classes: [], parents: [] });
    expect(containers.has('Q9')).toBe(false);
  });

  it('names a container by its QID when the label service has no name for it', async () => {
    const rows: SparqlBinding[] = [{ c: ref('Q7'), cLabel: { value: 'Q7' }, cls: ref('Q33506') }];
    const containers = await fetchContainerFacts(answer(rows), ['Q7']);
    expect(containers.get('Q7')?.label).toBe('Q7');
  });
});
