/**
 * A work a museum's collection holds as an exhibit is that museum's, wherever
 * its location points (#2730, `exhibitHeldBy`): the Acropolis Museum's korai
 * and the Hermitage's Kostenki figurines, while the outdoor statues HAM
 * Helsinki Art Museum owns stay places. Each case is a real item with the
 * statements the subset held on 2026-12-06.
 */

import { type AdmissionWhy } from '@tyr/shared/admission';
import { describe, it, expect } from 'vitest';
import { whyLine } from '../whyLine.js';
import { publicArtVerdict, type PublicArtFacts } from './publicArtTest.js';
import type { ContainerFact } from '../places/containment.js';
import { buildTrees } from './classes.js';
import { PUBLIC_ART_RULE as art } from './kindRules.js';

const SCULPTURE = 'Q860861';
const STATUE = 'Q179700';
const MONUMENT = 'Q4989906';
const SQUARE = 'Q174782';
const MUSEUM = 'Q33506';
const ART_MUSEUM = 'Q207694';
const OBELISK = 'Q170980';

const trees = buildTrees({
  sculptural: [SCULPTURE, STATUE, 'Q2293362'],
  fountain: [],
  commemorative: [],
  museum: [MUSEUM, ART_MUSEUM],
  worship: [],
});

const facts = (over: Partial<PublicArtFacts>): PublicArtFacts => ({
  qid: 'Q1', classes: [SCULPTURE], containers: [], collections: [], commemorates: [], depicts: [], genres: [], subjects: [],
  onEarth: true, lat: 37.97, lon: 23.73, ...over,
});

/** A place the entity is located in (`P276`). */
const inside = (qid: string, label: string, classes: string[]): ContainerFact => ({ qid, label, classes, relation: 'located in' });

/** An owner (`P195`). */
const owned = (qid: string, label: string, classes: string[]): ContainerFact =>
  ({ qid, label, classes, relation: 'in the collection of' });

function reasonOf(v: ReturnType<typeof publicArtVerdict>): string {
  expect(v.pass).toBe(false);
  return whyLine((v as { why: AdmissionWhy }).why);
}

describe('an exhibit a museum holds, wherever its location points (#2730)', () => {
  const ACROPOLIS = inside('Q131013', 'Acropolis of Athens', ['Q839954']);
  const ACROPOLIS_MUSEUM = owned('Q421084', 'Acropolis Museum', [MUSEUM]);
  const HAM = owned('Q5710459', 'HAM Helsinki Art Museum', [ART_MUSEUM]);
  const heldByTheAcropolisMuseum =
    'held-by: owner Q421084, ownerLabel Acropolis Museum, holder museum, how in the collection of';

  it('hands the Moschophoros, made about 600 BC, to the Acropolis Museum', () => {
    // Located on the Acropolis of Athens and in Athens, where it was found, and
    // in the Acropolis Museum's collection, where a traveller sees it.
    const v = publicArtVerdict(facts({
      classes: [STATUE], madeYear: -600,
      containers: [ACROPOLIS, inside('Q1524', 'Athens', ['Q515'])],
      collections: [ACROPOLIS_MUSEUM],
    }), trees, art);
    expect(reasonOf(v)).toBe(heldByTheAcropolisMuseum);
    expect(v).toMatchObject({ heldIn: ['Q421084'] });
  });

  it('hands the Peplos Kore, found on the Acropolis, to the Acropolis Museum', () => {
    const v = publicArtVerdict(facts({
      classes: [STATUE], findspots: ['Q131013'], containers: [ACROPOLIS], collections: [ACROPOLIS_MUSEUM],
    }), trees, art);
    expect(reasonOf(v)).toBe(heldByTheAcropolisMuseum);
  });

  it('hands the Venus figurines of Kostenki, located in a country, to the Hermitage', () => {
    const v = publicArtVerdict(facts({
      classes: ['Q2293362'], madeYear: -23000, findspots: ['Q4235785'],
      containers: [inside('Q212', 'Ukraine', ['Q6256'])],
      collections: [owned('Q132783', 'Hermitage Museum', [ART_MUSEUM])],
    }), trees, art);
    expect(reasonOf(v)).toBe('held-by: owner Q132783, ownerLabel Hermitage Museum, holder museum, how in the collection of');
  });

  it.each([
    ['the Sibelius Monument', 1967, inside('Q5406924', 'Sibelius Park', ['Q22698'])],
    ['Havis Amanda', 1906, inside('Q541933', 'Kauppatori', [SQUARE])],
    ['the Equestrian statue of Marshal Mannerheim', 1960, inside('Q25352896', 'Mannerheiminaukio', [SQUARE])],
  ])('leaves %s, made in %i and found nowhere, a place in the city that gave it to HAM', (_name, madeYear, stands) => {
    const v = publicArtVerdict(facts({
      classes: [SCULPTURE, MONUMENT], madeYear, containers: [stands], collections: [HAM],
    }), trees, art);
    expect(v).toMatchObject({ pass: true });
  });

  it('leaves the Pergamon Altar to the museum it stands in, not the collection that holds it', () => {
    // Found at Pergamon, located in the Pergamon Museum, in the Antikensammlung's
    // collection, itself typed a museum.
    const v = publicArtVerdict(facts({
      classes: ['Q2293362'], findspots: ['Q178981'], madeYear: -170,
      containers: [inside('Q157307', 'Pergamon Museum', [MUSEUM])],
      collections: [owned('Q475394', 'Antikensammlung Berlin', [MUSEUM])],
    }), trees, art);
    expect(reasonOf(v)).toBe('inside-a-venue: container Q157307, containerLabel Pergamon Museum, holder museum');
    expect(v).toMatchObject({ heldIn: ['Q157307'] });
  });

  it('keeps an ancient obelisk whose museum no kind offers, as a venue it stood in would', () => {
    const v = publicArtVerdict(facts({
      classes: [SCULPTURE, OBELISK], madeYear: -1450, containers: [inside('Q5406924', 'A square', [SQUARE])],
      collections: [ACROPOLIS_MUSEUM],
    }), trees, art, new Set());
    expect(v).toMatchObject({ pass: true });
  });

  it('reads no ancient work as an exhibit of an owner that is not a museum', () => {
    const v = publicArtVerdict(facts({
      classes: [STATUE], madeYear: -600, containers: [inside('Q5406924', 'Sibelius Park', ['Q22698'])],
      collections: [owned('Q83627', 'Akademgorodok', ['Q209465'])],
    }), trees, art);
    expect(v).toMatchObject({ pass: true });
  });
});
