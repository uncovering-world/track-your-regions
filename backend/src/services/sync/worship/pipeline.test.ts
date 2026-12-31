/**
 * The places-of-worship collection as one run against a fake door: the class
 * trees, then the two doors — a place admitted for its own fame, a place
 * admitted for a work it holds — and what the catalogue makes of the two
 * together.
 *
 * The door answers on the *shape* of the question rather than on the order the
 * calls arrive in, as the museum fixture does and for the same reason: this
 * pipeline sends both the public-art pool questions and the museum works
 * questions, interleaved, and a positional stub cannot survive that.
 *
 * The QIDs are real and were verified against Wikidata on 2026-09-08 — the
 * class ids, the entities, and the `P31`/`P195`/`P276` statements each work
 * carries (the Pietà is owned by and located in St Peter's; the Ecstasy is
 * owned by Santa Maria della Vittoria and located in the Cornaro Chapel; the
 * Creation of Adam is the Vatican Museums' and is located in the Sistine
 * Chapel; the Statue of Zeus is a `lost sculpture` at the Temple of Zeus; the
 * Shroud is a `relic associated with Jesus` at Turin Cathedral). What is the
 * fixture's own: the sitelink counts and coordinates, rounded to what the rule
 * needs, and the `P279` edges of the works closure — the live tree reaches
 * `fresco` from `painting` in three hops through `wall painting`, which this
 * flattens to two.
 */

import { why } from '@tyr/shared/admission';
import { describe, it, expect } from 'vitest';
import { collectPlacesOfWorship, type CollectedWorship, type WorshipPipelineDeps } from './pipeline.js';
import { WORSHIP_KIND } from './places.js';
import { gatherPlaces, shareOf } from '../places/gather.js';
import { LOST_WORK_ROOT } from '../museum/worksCollector.js';
import { POOL_MIN_SITELINKS } from '../publicArt/queries.js';
import type { SourceLine } from '../sourceLine.js';
import { type WorldBars, type WorldRead } from '../places/worldBars.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import { isWikipediaArticlesQuery, isWikipediaEditionsQuery, wikipediaEditionsRows } from '../wikipediaEditionsFixture.js';

const ENTITY = 'http://www.wikidata.org/entity/';
const RANK = 'http://wikiba.se/ontology#NormalRank';
const uri = (qid: string) => ({ value: `${ENTITY}${qid}` });

// Classes: real, labels verified with wbgetentities on 2026-09-08.
const CHURCH = 'Q16970'; // church building
const MINOR_BASILICA = 'Q120560'; // minor basilica
const CHAPEL = 'Q108325'; // chapel
const CATHEDRAL = 'Q2977'; // cathedral
const CATHOLIC_CATHEDRAL = 'Q56242215'; // Catholic cathedral
const MOSQUE = 'Q32815'; // mosque
const TEMPLE = 'Q44539'; // temple
const GREEK_TEMPLE = 'Q267596'; // ancient Greek temple
const ARCHAEOLOGICAL_SITE = 'Q839954'; // archaeological site
const HILL = 'Q54050'; // hill
const CHURCH_TOWER = 'Q72926449'; // church tower
const ART_MUSEUM = 'Q207694'; // art museum
const PAINTING = 'Q3305213'; // painting
const WALL_PAINTING = 'Q99516640'; // wall painting
const FRESCO = 'Q22669139'; // fresco (the artwork, not the technique)
const SCULPTURE = 'Q860861'; // sculpture
const LOST_SCULPTURE = 'Q26883973'; // lost sculpture
const RELIC = 'Q187616'; // relic
const CHRISTIAN_RELIC = 'Q4501454'; // Christian relic
const RELIC_OF_JESUS = 'Q1087471'; // relic associated with Jesus
const TOMB = 'Q381885'; // tomb
const SHRINE = 'Q697295'; // shrine
const PAPAL_PALACE = 'Q83400038'; // palace of the Popes
const LIBRARY = 'Q7075'; // library
const ILLUMINATED_MANUSCRIPT = 'Q48498'; // illuminated manuscript
const CONCLAVE = 'Q186431'; // conclave — what the Sistine Chapel's `P276` names most (#890)
/** This fixture's own: a class no treasure root reaches, so a work typed by it is in no pool (#890). */
const SACRED_OBJECT = 'Q900991';

interface FixturePlace {
  label: string;
  classes: string[];
  sitelinks: number;
  lat: number;
  lon: number;
  description?: string;
  imageUrl?: string;
  /** `P361`: what it is part of. */
  parents?: string[];
  /** `P276`: what it is located in. */
  locations?: string[];
}

interface FixtureWork {
  label: string;
  sitelinks: number;
  /** The narrow class a `VALUES ?cls` batch matches it under, with the label that batch returns. */
  cls: string;
  clsLabel: string;
  /** The broad root whose fame bands answer with it. Those rows bind no class. */
  broadRoot?: string;
  artists?: string[];
  statements: { property: 'P195' | 'P276'; venue: string }[];
  /**
   * Every `P31` it carries, as the venue-side by-id question answers (#890);
   * `cls` alone where absent. A `cls` no treasure root reaches keeps the work
   * out of the pool, which is what makes it a venue-side object at all.
   */
  classes?: { qid: string; label: string }[];
}

interface World {
  places: Record<string, FixturePlace>;
  works: Record<string, FixtureWork>;
  /** What `?c wdt:P279* wd:<root>` answers. A root not named here answers with itself alone. */
  trees: Record<string, string[]>;
  /** Direct `P279` children, for the works closure. */
  children: Record<string, string[]>;
}

const WORLD: World = {
  places: {
    Q12512: {
      label: "St. Peter's Basilica", classes: [MINOR_BASILICA], sitelinks: 129,
      lat: 41.9022, lon: 12.4539, description: 'basilica in Vatican City',
      imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/StPeters.jpg',
    },
    Q863593: {
      label: 'Santa Maria della Vittoria', classes: [CHURCH], sitelinks: 36,
      lat: 41.9047, lon: 12.4946,
    },
    // 30 m from the church it is part of, and known to almost nobody: the fold
    // rule hands its work to the church around it.
    Q588885: {
      label: 'Cornaro Chapel', classes: [CHAPEL], sitelinks: 4,
      lat: 41.90497, lon: 12.4946, parents: ['Q863593'],
    },
    Q2943: { label: 'Sistine Chapel', classes: [CHAPEL], sitelinks: 90, lat: 41.9029, lon: 12.4545 },
    Q182955: { label: 'Vatican Museums', classes: [ART_MUSEUM], sitelinks: 80, lat: 41.9065, lon: 12.4536 },
    Q197019: {
      label: 'Temple of Zeus in Olympia', classes: [GREEK_TEMPLE], sitelinks: 32,
      lat: 37.638, lon: 21.63,
    },
    Q172077: { label: 'Dome of the Rock', classes: [MOSQUE], sitelinks: 87, lat: 31.7780, lon: 35.2354 },
    // A ruin is still a place to stand in front of: `archaeological site` is
    // deliberately not a kill class.
    Q10288: {
      label: 'Parthenon', classes: [GREEK_TEMPLE, ARCHAEOLOGICAL_SITE], sitelinks: 136,
      lat: 37.9715, lon: 23.7267,
    },
    Q193163: { label: 'Temple Mount', classes: [MOSQUE, HILL], sitelinks: 75, lat: 31.7784, lon: 35.2360 },
    // A place at door one and nowhere else: 117 sitelinks, refused as a tower,
    // and offered to the cathedral it is `part of` no more than to anybody else.
    Q39054: {
      label: 'Leaning Tower of Pisa', classes: [CHURCH_TOWER], sitelinks: 117,
      lat: 43.7230, lon: 10.3966, parents: ['Q1754247'],
    },
    Q1754247: { label: 'Pisa Cathedral', classes: [CATHOLIC_CATHEDRAL], sitelinks: 60, lat: 43.7232, lon: 10.3964 },
    // A chapel inside a building the kind refuses, 147 m from it: the real rows
    // of log 102, where the chapel folded into the palace and its frescoes went
    // with it. `palace of the Popes` is filed under `religious building`, so the
    // palace is in the pool and refused there by name.
    Q1034868: {
      label: 'Cappella Paolina', classes: [CHAPEL], sitelinks: 17,
      lat: 41.90276, lon: 12.45478, parents: ['Q145093'],
    },
    Q145093: {
      label: 'Apostolic Palace', classes: [PAPAL_PALACE], sitelinks: 59,
      lat: 41.90390, lon: 12.45570,
    },
    // A library that is part of a basilica's complex, 40 m from it (#2150): the
    // subset's rows, the library `part of` the basilica.
    Q573881: {
      label: 'Basilica of San Lorenzo', classes: [MINOR_BASILICA, CHURCH], sitelinks: 35,
      lat: 43.77490, lon: 11.25370,
    },
    Q856419: {
      label: 'Laurentian Library', classes: [LIBRARY], sitelinks: 38,
      lat: 43.77460, lon: 11.25390, parents: ['Q573881'],
    },
    // 20 sitelinks here; the real row has 35. The case needs a church the fame
    // line leaves out, so that what admits it is the Caravaggio it holds.
    Q869513: {
      label: 'Santa Maria del Popolo', classes: [CHURCH], sitelinks: 20,
      lat: 41.9110, lon: 12.4763,
    },
    // A place a traveller visits that the tomb tree also collects as a work:
    // `mosque, synagogue, tomb, archaeological site, mausoleum` on the real row.
    Q204200: {
      label: 'Cavern of the Patriarchs', classes: [MOSQUE, TOMB], sitelinks: 53,
      lat: 31.5246, lon: 35.1106,
    },
    Q958699: {
      label: 'Turin Cathedral', classes: [CATHOLIC_CATHEDRAL], sitelinks: 20,
      lat: 45.0731, lon: 7.6856, description: 'church building in Turin, Italy',
      imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Duomo.jpg',
    },
  },
  works: {
    Q235242: {
      label: 'Pietà', sitelinks: 56, cls: SCULPTURE, clsLabel: 'sculpture', broadRoot: SCULPTURE,
      artists: ['Michelangelo'],
      statements: [{ property: 'P195', venue: 'Q12512' }, { property: 'P276', venue: 'Q12512' }],
    },
    Q1333433: {
      label: 'Ecstasy of Saint Teresa', sitelinks: 41, cls: SCULPTURE, clsLabel: 'sculpture',
      broadRoot: SCULPTURE, artists: ['Gian Lorenzo Bernini'],
      statements: [{ property: 'P195', venue: 'Q863593' }, { property: 'P276', venue: 'Q588885' }],
    },
    Q500242: {
      label: 'The Creation of Adam', sitelinks: 61, cls: FRESCO, clsLabel: 'fresco',
      statements: [{ property: 'P195', venue: 'Q182955' }, { property: 'P276', venue: 'Q2943' }],
    },
    Q46239: {
      label: 'Statue of Zeus at Olympia', sitelinks: 93, cls: LOST_SCULPTURE, clsLabel: 'lost sculpture',
      statements: [{ property: 'P276', venue: 'Q197019' }],
    },
    Q178331: {
      label: 'Shroud of Turin', sitelinks: 67, cls: RELIC_OF_JESUS, clsLabel: 'relic associated with Jesus',
      statements: [{ property: 'P276', venue: 'Q958699' }],
    },
    // Both hang in the Cerasi Chapel of Santa Maria della Popolo and are owned
    // by the church, which is the statement kept here (the chapel's own row is
    // left out; the Cornaro Chapel already carries the fold). The Conversion
    // has 21 sitelinks on the real row and 23 here, so that both clear a line
    // of 22 and the more famous of the two has to be picked.
    Q685916: {
      label: 'Crucifixion of Saint Peter', sitelinks: 24, cls: PAINTING, clsLabel: 'painting',
      broadRoot: PAINTING, artists: ['Caravaggio'],
      statements: [{ property: 'P195', venue: 'Q869513' }],
    },
    Q2273517: {
      label: 'Conversion on the Way to Damascus', sitelinks: 23, cls: PAINTING, clsLabel: 'painting',
      broadRoot: PAINTING, artists: ['Caravaggio'],
      statements: [{ property: 'P195', venue: 'Q869513' }],
    },
    // The library's codex, under `illuminated manuscript`, a root taken whole.
    // 23 sitelinks here, so that it clears the line and the case is the fold's.
    Q2567818: {
      label: 'Codex Amiatinus', sitelinks: 23, cls: ILLUMINATED_MANUSCRIPT, clsLabel: 'illuminated manuscript',
      statements: [{ property: 'P195', venue: 'Q856419' }, { property: 'P276', venue: 'Q856419' }],
    },
    // Michelangelo's last fresco, in the Cappella Paolina. 22 sitelinks here
    // against 16 on the real row, so that the chapel is admitted for it and the
    // case is about the fold and not about the line.
    Q1886263: {
      label: 'The Crucifixion of Saint Peter', sitelinks: 22, cls: FRESCO, clsLabel: 'fresco',
      artists: ['Michelangelo'],
      statements: [{ property: 'P276', venue: 'Q1034868' }],
    },
    // What the venue-side read finds (#890). The 2025 conclave is real: a
    // `conclave` located in the Sistine Chapel, 48 sitelinks (wbgetentities,
    // 2026-09-15) — the shape of most of what a church's `P276` names, and
    // refused with its class on the report. The reliquary-shaped object is
    // this fixture's own: typed first by a class no treasure root reaches, and
    // carrying `relic` beside it, so the class pool never asks for it and the
    // venue-side read keeps it by the pool's own vocabulary, typed `relic`.
    Q133999044: {
      label: '2025 conclave', sitelinks: 48, cls: CONCLAVE, clsLabel: 'conclave',
      classes: [{ qid: CONCLAVE, label: 'conclave' }],
      statements: [{ property: 'P276', venue: 'Q2943' }],
    },
    Q900990: {
      label: 'Relic Nobody Asked For', sitelinks: 20, cls: SACRED_OBJECT, clsLabel: 'sacred object',
      classes: [{ qid: SACRED_OBJECT, label: 'sacred object' }, { qid: RELIC, label: 'relic' }],
      statements: [{ property: 'P276', venue: 'Q12512' }],
    },
    // The same shape, owned by the Vatican Museums and standing in St Peter's:
    // kept by class, and then the museum wins — reported, not lost.
    Q900993: {
      label: 'Relic the Museum Owns', sitelinks: 21, cls: SACRED_OBJECT, clsLabel: 'sacred object',
      classes: [{ qid: SACRED_OBJECT, label: 'sacred object' }, { qid: RELIC, label: 'relic' }],
      statements: [{ property: 'P195', venue: 'Q182955' }, { property: 'P276', venue: 'Q12512' }],
    },
    // This fixture's own, in the band only the venue-side read sees — above
    // its floor of 10 and below the places pool's 15: a tomb that is also a
    // chapel, standing in St Peter's. The read keeps it by `tomb`, and only
    // its by-id answer knows it is a chapel; a place is nobody's treasure.
    Q900994: {
      label: 'Chapel Tomb Below the Places Floor', sitelinks: 12, cls: SACRED_OBJECT, clsLabel: 'sacred object',
      classes: [
        { qid: SACRED_OBJECT, label: 'sacred object' }, { qid: TOMB, label: 'tomb' }, { qid: CHAPEL, label: 'chapel' },
      ],
      statements: [{ property: 'P276', venue: 'Q12512' }],
    },
    // The same entity as the place above. Wikidata places it by `P131` Hebron
    // and nothing else, so the location below is this case's own hypothesis —
    // what the run must do when a row that is a place carries a venue, which
    // the 19 worship classes under the tomb tree (imamzadeh, chapel tomb,
    // temple-tomb, …) make an everyday shape.
    Q204200: {
      label: 'Cavern of the Patriarchs', sitelinks: 53, cls: TOMB, clsLabel: 'tomb',
      statements: [{ property: 'P276', venue: 'Q172077' }],
    },
  },
  trees: {
    // The lost tree the shared collector reads (#868): the Statue of Zeus is under it.
    [LOST_WORK_ROOT]: [LOST_WORK_ROOT, 'Q21745157', LOST_SCULPTURE, 'Q104438958'],
    Q1370598: [
      'Q1370598', CHURCH, MINOR_BASILICA, CHAPEL, CATHEDRAL, CATHOLIC_CATHEDRAL,
      MOSQUE, TEMPLE, GREEK_TEMPLE, CHURCH_TOWER, PAPAL_PALACE,
    ],
    [CATHEDRAL]: [CATHEDRAL, CATHOLIC_CATHEDRAL],
    [CHURCH]: [CHURCH, MINOR_BASILICA, CHAPEL],
    // The two generic roots answer the way the live graph does — everything
    // Christian is under both — so a run that walked them would type St
    // Peter's a shrine and the Sistine Chapel a temple. Nothing asks for them.
    [TEMPLE]: [TEMPLE, GREEK_TEMPLE, CHURCH, MINOR_BASILICA, CHAPEL, CATHEDRAL, CATHOLIC_CATHEDRAL],
    [SHRINE]: [
      SHRINE, TEMPLE, GREEK_TEMPLE, CHURCH, MINOR_BASILICA, CHAPEL, CATHEDRAL, CATHOLIC_CATHEDRAL,
    ],
    [GREEK_TEMPLE]: [GREEK_TEMPLE],
    // The Shroud is an instance of none of these but the third: a treasure
    // class is reached through its tree, not by its root alone.
    [RELIC]: [RELIC, CHRISTIAN_RELIC, RELIC_OF_JESUS],
    Q33506: ['Q33506', ART_MUSEUM],
  },
  children: {
    [PAINTING]: [WALL_PAINTING],
    [WALL_PAINTING]: [FRESCO],
    [SCULPTURE]: [LOST_SCULPTURE],
  },
};

const world = (): World => structuredClone(WORLD);

const askedFor = (query: string): string[] => [...query.matchAll(/wd:(Q\d+)/g)].map((m) => m[1]);

function bandOf(query: string): { min: number; max: number | null } {
  const bounded = /FILTER\(\?sl >= (\d+) && \?sl < (\d+)\)/.exec(query);
  if (bounded) return { min: Number(bounded[1]), max: Number(bounded[2]) };
  const open = /FILTER\(\?sl >= (\d+)\)/.exec(query);
  if (!open) throw new Error(`pool query with no band: ${query}`);
  return { min: Number(open[1]), max: null };
}

const inBand = (sitelinks: number, band: { min: number; max: number | null }): boolean =>
  sitelinks >= band.min && (band.max === null || sitelinks < band.max);

function placeRow(qid: string, place: FixturePlace): SparqlBinding {
  const row: SparqlBinding = {
    e: uri(qid),
    eLabel: { value: place.label },
    sl: { value: String(place.sitelinks) },
    coord: { value: `Point(${place.lon} ${place.lat})` },
  };
  if (place.description) row.eDescription = { value: place.description };
  if (place.imageUrl) row.img = { value: place.imageUrl };
  return row;
}

/** A pool of places: by id, by narrow class, or one fame band of one broad root. */
function placePoolRows(w: World, query: string, asked: string[]): SparqlBinding[] {
  const places = Object.entries(w.places);
  if (query.includes('VALUES ?e')) {
    return places.filter(([qid]) => asked.includes(qid)).map(([qid, p]) => placeRow(qid, p));
  }
  if (query.includes('VALUES ?cls')) {
    return places
      .filter(([, p]) => p.sitelinks >= POOL_MIN_SITELINKS && p.classes.some((c) => asked.includes(c)))
      .map(([qid, p]) => placeRow(qid, p));
  }
  const root = /\?e wdt:P31 wd:(Q\d+)/.exec(query);
  if (!root) throw new Error(`unexpected place pool: ${query}`);
  const band = bandOf(query);
  return places
    .filter(([, p]) => p.classes.includes(root[1]) && inBand(p.sitelinks, band))
    .map(([qid, p]) => placeRow(qid, p));
}

function workRows(qid: string, work: FixtureWork, withClass: boolean): SparqlBinding[] {
  const base: SparqlBinding = {
    w: uri(qid), wLabel: { value: work.label }, sl: { value: String(work.sitelinks) },
  };
  if (withClass) {
    base.cls = uri(work.cls);
    base.clsLabel = { value: work.clsLabel };
  }
  const artists = work.artists ?? [];
  if (!artists.length) return [base];
  // One row per maker, the shape the endpoint answers a work with two in.
  return artists.map((artist) => ({ ...base, creator: uri('Q0'), creatorLabel: { value: artist } }));
}

/** A pool of works: a batch of narrow classes, or one fame band of one broad root. */
function workPoolRows(w: World, query: string, asked: string[]): SparqlBinding[] {
  const works = Object.entries(w.works);
  if (query.includes('VALUES ?cls')) {
    return works.filter(([, work]) => asked.includes(work.cls))
      .flatMap(([qid, work]) => workRows(qid, work, true));
  }
  const root = /\?w wdt:P31 wd:(Q\d+)/.exec(query);
  if (!root) throw new Error(`unexpected work pool: ${query}`);
  const band = bandOf(query);
  return works.filter(([, work]) => work.broadRoot === root[1] && inBand(work.sitelinks, band))
    .flatMap(([qid, work]) => workRows(qid, work, false));
}

/** The venue statements of a batch: what each of its works says about where it is. */
function statementRows(w: World, asked: string[]): SparqlBinding[] {
  const rows: SparqlBinding[] = [];
  for (const qid of asked) {
    for (const statement of w.works[qid]?.statements ?? []) {
      rows.push({
        w: uri(qid),
        rel: { value: statement.property },
        venue: uri(statement.venue),
        rank: { value: RANK },
      });
    }
  }
  return rows;
}

const detailRows = (w: World, asked: string[]): SparqlBinding[] =>
  asked.filter((qid) => w.places[qid]).map((qid) => placeRow(qid, w.places[qid]));

/**
 * What an entity is, is part of and stands in. One answer serves both questions
 * that ask it — the museum import's edges and the public-art facts — since both
 * bind the same three columns (`?cls`, `?parent`, `?loc`) to the same entity.
 */
const edgeRows = (w: World, asked: string[]): SparqlBinding[] =>
  asked.flatMap((qid) => {
    const place = w.places[qid];
    if (!place) return [];
    return [
      ...place.classes.map((c) => ({ e: uri(qid), cls: uri(c) })),
      ...(place.parents ?? []).map((p) => ({ e: uri(qid), parent: uri(p) })),
      ...(place.locations ?? []).map((l) => ({ e: uri(qid), loc: uri(l) })),
    ];
  });

/**
 * What a batch of venues holds at the floor the question names (#890): one
 * row per statement of a work at or above it naming one of them.
 */
function holdingRows(w: World, venues: string[], floor: number): SparqlBinding[] {
  const rows: SparqlBinding[] = [];
  for (const [qid, work] of Object.entries(w.works)) {
    if (work.sitelinks < floor) continue;
    for (const statement of work.statements) {
      if (!venues.includes(statement.venue)) continue;
      rows.push({
        w: uri(qid),
        sl: { value: String(work.sitelinks) },
        venue: uri(statement.venue),
        rel: { value: statement.property },
        rank: { value: RANK },
      });
    }
  }
  return rows;
}

/** What each work of a batch is, by id: the pool's columns, one row per class (and per maker). */
function workByIdRows(w: World, asked: string[]): SparqlBinding[] {
  return asked.filter((qid) => w.works[qid]).flatMap((qid) => {
    const work = w.works[qid];
    const classes = work.classes ?? [{ qid: work.cls, label: work.clsLabel }];
    return classes.flatMap((cls) =>
      workRows(qid, { ...work, cls: cls.qid, clsLabel: cls.label }, true));
  });
}

function answer(w: World, sent: string): SparqlBinding[] {
  const query = sent.trimStart();
  // The Wikipedia articles of the placed works (#1608, #2717): this world knows none.
  if (isWikipediaArticlesQuery(query)) return [];
  if (isWikipediaEditionsQuery(query)) {
    return wikipediaEditionsRows(query, (q) => w.places[q]?.sitelinks ?? w.works[q]?.sitelinks);
  }
  const asked = askedFor(query);
  // Which door candidates are organisations (#798): none in this world counts
  // a museum among its parts. Before the tree arm, whose pattern the question
  // also carries (`wdt:P279* wd:Q33506`).
  if (query.includes('?e wdt:P527 ?part')) return [];
  const tree = /wdt:P279\* wd:(Q\d+)/.exec(query);
  if (tree) return (w.trees[tree[1]] ?? [tree[1]]).map((c) => ({ c: uri(c) }));
  if (query.includes('?c wdt:P279 ?p')) {
    return asked.flatMap((p) => w.children[p] ?? []).map((c) => ({ c: uri(c) }));
  }
  // Before the statements question: the public-art facts question reads a
  // collection through `p:P195` too, and names `?coll` where the other does not.
  if (query.includes('?coll')) return edgeRows(w, asked);
  // The venue-side read (#890): what a batch of venues holds — asked before the
  // statements question, which the same `p:P195` is in — and what each object
  // found that way is, by id.
  if (query.includes('VALUES ?venue')) return holdingRows(w, asked, bandOf(query).min);
  if (query.includes('OPTIONAL { ?w wdt:P31 ?cls }')) return workByIdRows(w, asked);
  if (query.includes('p:P195')) return statementRows(w, asked);
  if (query.includes('SELECT ?e ?cls ?parent ?loc')) return edgeRows(w, asked);
  // What a holy place's location is (`places/containment.ts`): a place this
  // world holds answers with its classes, anything else is unread.
  if (query.includes('SELECT ?c ?cLabel ?cls ?up')) {
    return asked.filter((qid) => w.places[qid]).flatMap((qid) => [
      { c: uri(qid), cLabel: { value: w.places[qid].label } },
      ...w.places[qid].classes.map((c) => ({ c: uri(qid), cls: uri(c) })),
    ]);
  }
  if (query.includes('?dissolved')) return detailRows(w, asked);
  if (query.includes('SELECT ?w')) return workPoolRows(w, query, asked);
  return placePoolRows(w, query, asked);
}

const LINE: SourceLine = { enterSitelinks: 22, staySitelinks: 18 };
/**
 * Door one's bars, handed in since a fixture of a few places is no pool to
 * read bars off (ADR-0175): an editions bar of 22, where a held place stays at
 * 0.8 of it, and Places of worship's readers' bars as the review read them.
 */
const BARS: WorldBars = { editions: 22, readers: 49_634, guidedReaders: 10_577, pool: 56_962 };
const UNREAD: WorldRead = { readers: new Map(), guided: new Set(), atlas: new Set() };

function collect(w: World, opts: {
  line?: SourceLine; admitted?: string[]; previousPlacements?: Record<string, string[]>;
  openDoor?: WorshipPipelineDeps['openDoor'];
} = {}): Promise<CollectedWorship> {
  const admitted = new Set(opts.admitted ?? []);
  return collectPlacesOfWorship({
    sparql: (query: string) => Promise.resolve(answer(w, query)),
    previousPlacements: opts.previousPlacements ?? {},
    admitted,
    // The place gather asked for this kind alone, as the place pass asks it with the others.
    places: async (run) => shareOf(await gatherPlaces(run, [{ kind: WORSHIP_KIND, admitted }]), WORSHIP_KIND),
    line: opts.line ?? LINE,
    openDoor: opts.openDoor,
    placeWorld: { read: UNREAD, bars: BARS },
  });
}

const item = (out: CollectedWorship, qid: string) => out.items.find((i) => i.qid === qid);
const whyOf = (out: CollectedWorship, qid: string) =>
  out.filtered.find((f) => f.externalId === qid)?.why;
const worksOf = (out: CollectedWorship, qid: string) =>
  (item(out, qid)?.artworks ?? []).map((a) => a.externalId);

describe('collectPlacesOfWorship', () => {
  it("admits St Peter's by both doors, with the Pietà as its treasure and its admitting work", async () => {
    const out = await collect(world());

    expect(item(out, 'Q12512')).toMatchObject({
      door: 'both',
      type: 'church',
      label: "St. Peter's Basilica",
      description: 'basilica in Vatican City',
      sitelinks: 129,
      admittedFor: { qid: 'Q235242', label: 'Pietà' },
    });
    // The Pietà from the pool, and the relic the venue-side read found in St
    // Peter's own statements that no class question asked for (#890).
    expect(worksOf(out, 'Q12512')).toEqual(['Q235242', 'Q900990']);
    expect(item(out, 'Q12512')?.artworks[0]).toMatchObject({
      name: 'Pietà', treasureType: 'sculpture', artists: ['Michelangelo'],
    });
    // A minor basilica is a kind of church building, and St Peter's is not a
    // cathedral: Rome's is the Archbasilica of St John Lateran.
    expect(item(out, 'Q12512')?.classes).toEqual([MINOR_BASILICA]);
  });

  it('folds the Cornaro Chapel into Santa Maria della Vittoria and hangs the Ecstasy there', async () => {
    const out = await collect(world());

    expect(worksOf(out, 'Q863593')).toEqual(['Q1333433']);
    expect(item(out, 'Q588885')).toBeUndefined();
    expect(whyOf(out, 'Q588885')).toEqual({
      code: 'folded-into',
      evidence: { into: 'Q863593', intoLabel: 'Santa Maria della Vittoria', metres: 30, why: 'door' },
    });
    expect(whyOf(out, 'Q588885')).toEqual({
      code: 'folded-into',
      evidence: { into: 'Q863593', intoLabel: 'Santa Maria della Vittoria', metres: 30, why: 'door' },
    });
  });

  it('keeps the Cappella Paolina, whose Apostolic Palace the kind refuses', async () => {
    const out = await collect(world());

    // The fold rule is the museum import's and knows nothing about worship: it
    // put the chapel into the palace it is housed in — the better-known name,
    // 147 m away — and the kind's verdict was asked of the palace only
    // afterwards, which refuses it as a `palace of the Popes`. The chapel and
    // Michelangelo's fresco went out of the catalogue with it. A fold may only
    // land on a place this kind could admit, so this one is dropped and the
    // chapel stands, admitted for the work it holds.
    expect(item(out, 'Q1034868')).toMatchObject({
      door: 'work',
      type: 'chapel',
      sitelinks: 17,
      admittedFor: { qid: 'Q1886263', label: 'The Crucifixion of Saint Peter' },
    });
    expect(worksOf(out, 'Q1034868')).toEqual(['Q1886263']);
    // The palace is still refused, and not as a fold loss: nothing folded into
    // it, so nothing was lost there.
    expect(item(out, 'Q145093')).toBeUndefined();
    expect(whyOf(out, 'Q145093')).toEqual({
      code: 'not-a-place-to-visit',
      evidence: { labels: ['palace of the Popes'] },
    });
    expect(whyOf(out, 'Q1034868')).toBeUndefined();
  });

  it('does not show a library’s codex in the basilica the library is part of (#2150)', async () => {
    const out = await collect(world());

    // The Laurentian Library has its own entrance from San Lorenzo's cloister,
    // and its codices are read by appointment: a visitor to the basilica sees
    // neither. The basilica stands on its own fame and holds nothing of the library's.
    expect(item(out, 'Q573881')).toMatchObject({ door: 'place' });
    expect(worksOf(out, 'Q573881')).not.toContain('Q2567818');
  });

  it('keeps a fold onto a place the rule admits and only the line leaves out', async () => {
    // The Temple of Amun at Karnak's shape on log 102: it folded into the
    // Precinct of Amun-Re, which the run never admits — not because the rule
    // refuses it (it is a `temple complex`) but because it has 18 sitelinks
    // against a line of 22. The test is the rule's, not the line's, so the fold
    // stands: a survivor the rule admits is admitted for any iconic work it
    // receives, and a work below the line was going to be written nowhere
    // either way.
    const w = world();
    w.places.Q863593.sitelinks = 19;
    w.works.Q1333433.sitelinks = 20;
    const out = await collect(w);

    expect(whyOf(out, 'Q588885')).toEqual({
      code: 'folded-into',
      evidence: { into: 'Q863593', intoLabel: 'Santa Maria della Vittoria', metres: 30, why: 'door' },
    });
    expect(item(out, 'Q588885')).toBeUndefined();
    expect(item(out, 'Q863593')).toBeUndefined();
  });

  it('leaves the Creation of Adam to the Vatican Museums; the Sistine Chapel enters on its own fame', async () => {
    const out = await collect(world());

    expect(item(out, 'Q2943')).toMatchObject({ door: 'place', type: 'chapel' });
    expect(worksOf(out, 'Q2943')).toEqual([]);
    // A museum is not a place of worship, and it is not filed as a loss either.
    expect(item(out, 'Q182955')).toBeUndefined();
  });

  it('opens nothing for a lost work: the Temple of Zeus enters on its own fame only', async () => {
    const out = await collect(world());

    expect(item(out, 'Q197019')).toMatchObject({ door: 'place', type: 'temple' });
    expect(worksOf(out, 'Q197019')).toEqual([]);
  });

  it('admits Turin Cathedral, below the line at 20 sitelinks, through the relic it holds', async () => {
    const out = await collect(world());

    expect(item(out, 'Q958699')).toMatchObject({
      door: 'work',
      type: 'cathedral',
      sitelinks: 20,
      description: 'church building in Turin, Italy',
      admittedFor: { qid: 'Q178331', label: 'Shroud of Turin' },
    });
    expect(worksOf(out, 'Q958699')).toEqual(['Q178331']);
    expect(item(out, 'Q958699')?.artworks[0]?.treasureType).toBe('relic associated with Jesus');
  });

  it('admits Turin Cathedral through a relic below the line the world reads, and asks a curator (ADR-0056)', async () => {
    const w = world();
    w.works.Q178331.sitelinks = 15;
    expect(item(await collect(w), 'Q958699')).toBeUndefined();

    const opened = new Map([['Q178331', { views: 300_000, burst: true }]]);
    const out = await collect(w, { openDoor: async () => ({ opened, bar: 133_366, exit: 88_364 }) });
    const turin = item(out, 'Q958699');
    expect(turin).toMatchObject({ door: 'work', admittedFor: { qid: 'Q178331', label: 'Shroud of Turin' } });
    expect(turin?.admissionWhy).toEqual({
      code: 'held-work',
      evidence: { burst: true, item: 'Q178331', label: 'Shroud of Turin', views: 300000 },
    });
    expect(turin?.artworks[0]?.readIconic).toBe(true);
    // It arrives for a person whatever the source's gate (ADR-0258).
    expect(turin?.arrivesHeld).toBe(true);
    // A place its own fame admits is asked nothing about a work, and follows the gate.
    expect(item(out, 'Q12512')?.admissionWhy).toBeUndefined();
    expect(item(out, 'Q12512')?.arrivesHeld).toBeUndefined();
  });

  it('admits it only where the relic is shown already, and no second holder (#3887)', async () => {
    const w = world();
    w.works.Q178331.sitelinks = 15;
    const at = async (venue: string) => {
      const opened = new Map([['Q178331', { views: 300_000, burst: false, onlyAt: new Set([venue]) }]]);
      return item(await collect(w, { openDoor: async () => ({ opened, bar: 133_366, exit: 88_364 }) }), 'Q958699');
    };
    expect(await at('Q958699')).toBeDefined();
    expect(await at('Q51252')).toBeUndefined();
  });

  it("refuses the Temple Mount and the Leaning Tower with the rule's own reasons", async () => {
    const out = await collect(world());

    expect(item(out, 'Q193163')).toBeUndefined();
    expect(whyOf(out, 'Q193163')).toEqual({
      code: 'not-a-place-to-visit',
      evidence: { labels: ['hill'] },
    });
    // A tower is refused and offered to nobody: it is not Pisa Cathedral's
    // second visit and it is not one of the cathedral's treasures either, so
    // the cathedral enters on its own fame with nothing of ours in it.
    expect(item(out, 'Q39054')).toBeUndefined();
    expect(whyOf(out, 'Q39054')).toEqual({
      code: 'tower-not-worship',
      evidence: { labels: ['church tower'] },
    });
    expect(item(out, 'Q1754247')).toMatchObject({ door: 'place', type: 'cathedral' });
    expect(worksOf(out, 'Q1754247')).toEqual([]);
  });

  it('admits a church below the line for the work it holds, and names the more famous of two', async () => {
    const out = await collect(world());

    // 20 sitelinks is under the line of 22, so nothing but the Caravaggios
    // admits it; both clear the line the source row states, and the card names
    // the better known one.
    expect(item(out, 'Q869513')).toMatchObject({
      door: 'work',
      type: 'church',
      sitelinks: 20,
      admittedFor: { qid: 'Q685916', label: 'Crucifixion of Saint Peter' },
    });
    expect(worksOf(out, 'Q869513')).toEqual(['Q685916', 'Q2273517']);
  });

  it('does not write a work that is itself a place as another place\'s treasure', async () => {
    const out = await collect(world());

    // The Cavern of the Patriarchs is a mosque and a synagogue that the tomb
    // tree also collects. It is a place a traveller goes to, so it enters at
    // door one — and it is nobody's treasure, however famous.
    expect(item(out, 'Q204200')).toMatchObject({ door: 'place', type: 'mosque' });
    expect(item(out, 'Q172077')).toMatchObject({ door: 'place' });
    expect(worksOf(out, 'Q172077')).toEqual([]);
    // And a row both pools named is one entity fetched: 15 places at the pool's
    // floor and 10 works, of which only the Cavern is in both — plus the four
    // objects the admitted places hold that no class asked for (#890): the
    // conclave refused, the relic kept, the relic the museum wins and the
    // chapel tomb that is a place, each fetched all the same.
    expect(out.fetched).toBe(28);
  });

  it('admits the Parthenon, which Wikidata also calls an archaeological site', async () => {
    const out = await collect(world());

    expect(item(out, 'Q10288')).toMatchObject({ door: 'place', type: 'temple' });
  });

  it('does not admit a place its own rule refuses, however famous the work it holds', async () => {
    // Wikidata does not type Turin Cathedral a hill. The case asks what the
    // rule does when a place that holds a treasure carries a kill class, which
    // the Temple Mount (mosque, hill) shows is a real shape — the kill list is
    // door one's, and the venue test that admits a holder does not carry it.
    const w = world();
    w.places.Q958699.classes = [CATHOLIC_CATHEDRAL, HILL];
    const out = await collect(w);

    expect(item(out, 'Q958699')).toBeUndefined();
    expect(whyOf(out, 'Q958699')).toEqual({
      code: 'not-a-place-to-visit',
      evidence: { labels: ['hill'] },
    });
  });

  it('reads the works\' line from the row: at 30 the relic still admits its church, and the places keep their bars', async () => {
    const w = world();
    w.places.Q197019.sitelinks = 26;
    const out = await collect(w, { line: { enterSitelinks: 30, staySitelinks: 25 } });

    expect(item(out, 'Q863593')).toMatchObject({ door: 'both' });
    // Door one admits by the world bars (ADR-0175), which the row's line does not move.
    expect(item(out, 'Q197019')).toMatchObject({ door: 'place' });
    expect(item(out, 'Q958699')).toMatchObject({ door: 'work' });
    // The same line moves the works door: at 30 neither Caravaggio is iconic,
    // and their church — 20 sitelinks — is in by neither door.
    expect(item(out, 'Q869513')).toBeUndefined();
  });

  it('keeps an admitted row over 0.8 of the editions bar and refuses one under every stay bar by name', async () => {
    const w = world();
    w.places.Q172077.sitelinks = 17;
    w.places.Q197019.sitelinks = 19;
    const out = await collect(w, { admitted: ['Q172077', 'Q197019'] });

    expect(item(out, 'Q197019')).toMatchObject({ door: 'place' });
    expect(item(out, 'Q172077')).toBeUndefined();
    expect(whyOf(out, 'Q172077')).toEqual({
      code: 'below-world-bars',
      evidence: { atlas: false, editions: 17, guide: false, guidesAsLastRead: false, heritage: false, readers: 0, readersAsLastRead: false },
    });
  });

  it('says where the works it writes have moved since the last run', async () => {
    const out = await collect(world(), { previousPlacements: { Q235242: ['Q999'] } });

    expect(out.diff.moved).toEqual([{ work: 'Q235242', from: ['Q999'], to: ['Q12512'] }]);
  });

  it('reads what each admitted place holds, keeps a relic no class asked for, and reports the rest (#890)', async () => {
    const out = await collect(world());

    // Kept by the treasure vocabulary — `relic` is among its classes — and
    // typed by it, though the class it is filed under first is one no pool
    // question would ever ask.
    const relic = item(out, 'Q12512')?.artworks.find((a) => a.externalId === 'Q900990');
    expect(relic).toMatchObject({ name: 'Relic Nobody Asked For', treasureType: 'relic' });
    // St Peter's is in for its own fame and the Pietà; a relic read from its
    // own side does not change what admitted it.
    expect(item(out, 'Q12512')?.admittedFor).toEqual({ qid: 'Q235242', label: 'Pietà' });

    // The conclave is what a chapel's `P276` mostly names: refused with its
    // class on the changeset, and no refusal of the chapel, which stands. And
    // the relic the Vatican Museums own is kept by class and then handed to
    // the museum by this door's own rule — reported with that reason, not
    // lost between the two.
    expect(out.refusedContents).toEqual([
      {
        externalId: 'Q133999044',
        name: '2025 conclave',
        why: why('not-a-museum-class', {
          noun: 'treasure', classes: ['conclave'], classItems: [CONCLAVE], heldBy: ['Q2943'], heldByLabels: ['Sistine Chapel'],
        }),
      },
      {
        externalId: 'Q900993',
        name: 'Relic the Museum Owns',
        why: why('held-by', { holder: 'museum', heldBy: ['Q12512'], heldByLabels: ["St. Peter's Basilica"] }),
      },
    ]);
    expect(worksOf(out, 'Q12512')).not.toContain('Q900993');
    expect(out.filtered.map((f) => f.externalId)).not.toContain('Q133999044');
    expect(item(out, 'Q2943')).toMatchObject({ door: 'place' });
    expect(worksOf(out, 'Q2943')).toEqual([]);
  });

  it('does not write a place the venue-side read brought as a treasure, whatever it was typed (#890)', async () => {
    const out = await collect(world());

    // The chapel tomb stands in St Peter's at 12 sitelinks: below the places
    // pool's floor, so only its by-id answer says it is a chapel. Kept by
    // `tomb`, it is a place all the same — written nowhere, and being under
    // the contents line it is not reported either; it simply is not a treasure.
    expect(worksOf(out, 'Q12512')).toEqual(['Q235242', 'Q900990']);
    expect(out.refusedContents.map((r) => r.externalId)).not.toContain('Q900994');
    expect(item(out, 'Q900994')).toBeUndefined();
  });
});
