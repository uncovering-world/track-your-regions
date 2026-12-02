/**
 * A sculpture the find rule refuses, kept in a museum of archaeology
 * (ADR-0229): a sculpture, statue or relief, undated or made before 1500, at
 * a museum the verdict admits for its archaeological nature, and nowhere else.
 * The museums and works are real, with the statements and editions the subset
 * of 2026-12-01 holds; each work keeps only the statements that name a museum
 * of this world.
 */

import { describe, it, expect } from 'vitest';
import type { CollectedArchaeology } from './pipeline.js';
import {
  ART_MUSEUM, ARCHAEOLOGICAL_MUSEUM, MUSEUM, NATIONAL_MUSEUM, collect, item, world, type World,
} from './pipelineFixture.js';

const SCULPTURE = 'Q860861';
const FLORENCE = 'Q637237';
const MEXICO_CITY = 'Q524249';
const BORGHESE = 'Q841506';
const ISRAEL_MUSEUM = 'Q46815';
const CHIMERA = 'Q478807';
const COATLICUE = 'Q1622223';
const DAVID = 'Q766487';
const FOUNTAIN = 'Q1206847';
const HERMITAGE = 'Q132783';

const treasuresOf = (out: CollectedArchaeology, qid: string) =>
  (item(out, qid)?.treasures ?? []).map((t) => t.externalId);

const sculpture = (label: string, sitelinks: number, venue: string, year?: number) => ({
  label, sitelinks, cls: SCULPTURE, clsLabel: 'sculpture', broadRoot: SCULPTURE, classes: [SCULPTURE],
  ...(year === undefined ? {} : { year }),
  statements: [{ property: 'P195' as const, venue }],
});

function museums(): World {
  const w = world();
  w.museums[FLORENCE] = {
    label: 'National Archaeological Museum', classes: [ARCHAEOLOGICAL_MUSEUM, MUSEUM], sitelinks: 22,
    lat: 43.776222, lon: 11.26225, countryLabel: 'Italy',
  };
  w.museums[MEXICO_CITY] = {
    label: 'National Museum of Anthropology', classes: [NATIONAL_MUSEUM, ARCHAEOLOGICAL_MUSEUM, MUSEUM], sitelinks: 41,
    lat: 19.426111, lon: -99.186111, countryLabel: 'Mexico',
  };
  // Wikidata calls the Galleria Borghese an archaeological museum too, and
  // English Wikipedia files the Israel Museum under its country's: both are
  // admitted for their nature, so what keeps their works out is the date.
  w.museums[BORGHESE] = {
    label: 'Galleria Borghese', classes: [ART_MUSEUM, MUSEUM, ARCHAEOLOGICAL_MUSEUM], sitelinks: 45,
    lat: 41.91421, lon: 12.492144, countryLabel: 'Italy',
  };
  w.museums[ISRAEL_MUSEUM] = {
    label: 'Israel Museum', classes: [ART_MUSEUM, NATIONAL_MUSEUM], sitelinks: 88,
    lat: 31.7725, lon: 35.204167, countryLabel: 'Israel',
    articleUrl: 'https://en.wikipedia.org/wiki/Israel_Museum',
    categories: ['Archaeological museums in Israel', 'Art museums and galleries in Israel'],
    inNatureCategories: true,
  };
  // Undated, with no find spot: the find rule refuses it by all four roads.
  w.finds[CHIMERA] = sculpture('Chimera of Arezzo', 30, FLORENCE);
  // About 1487, as its inception's earliest date reads (#2724).
  w.finds[COATLICUE] = sculpture('Coatlicue statue', 10, MEXICO_CITY, 1487);
  w.finds[DAVID] = sculpture('David', 23, BORGHESE, 1624);
  w.finds[FOUNTAIN] = sculpture('Fountain', 29, ISRAEL_MUSEUM, 1917);
  return w;
}

describe('a sculpture the find rule refuses, kept in a museum of archaeology (ADR-0229)', () => {
  it('keeps the Chimera of Arezzo in Florence and the Coatlicue in Mexico City', async () => {
    const out = await collect(museums());
    expect(item(out, FLORENCE)?.nature).toBe('archaeological');
    expect(treasuresOf(out, FLORENCE)).toContain(CHIMERA);
    expect(item(out, MEXICO_CITY)?.nature).toBe('archaeological');
    expect(treasuresOf(out, MEXICO_CITY)).toContain(COATLICUE);
  });

  it("keeps out Bernini's David at the Galleria Borghese and Duchamp's Fountain at the Israel Museum", async () => {
    const out = await collect(museums());
    expect(item(out, BORGHESE)?.nature).toBe('archaeological');
    expect(treasuresOf(out, BORGHESE)).not.toContain(DAVID);
    expect(item(out, ISRAEL_MUSEUM)?.nature).toBe('archaeological');
    expect(treasuresOf(out, ISRAEL_MUSEUM)).not.toContain(FOUNTAIN);
  });

  it('keeps it only in a museum of archaeology, never in one admitted for an antiquities department', async () => {
    // This fixture's own: a second holder, the Hermitage, which the kind holds
    // for its department and not for its nature.
    const w = museums();
    w.finds[CHIMERA].statements.push({ property: 'P195', venue: HERMITAGE });
    const out = await collect(w);
    expect(item(out, HERMITAGE)?.nature).toBe('department');
    expect(treasuresOf(out, FLORENCE)).toContain(CHIMERA);
    expect(treasuresOf(out, HERMITAGE)).not.toContain(CHIMERA);
  });

  it('keeps it where its location puts it, though its owner is a museum that is not of archaeology', async () => {
    // This fixture's own: the Hermitage as its owner and Florence as where it
    // is. Placement reads the owner where the two disagree, and the Hermitage
    // keeps no such sculpture, which would leave the Chimera nowhere.
    const w = museums();
    w.finds[CHIMERA].statements = [{ property: 'P195', venue: HERMITAGE }, { property: 'P276', venue: FLORENCE }];
    const out = await collect(w);
    expect(treasuresOf(out, FLORENCE)).toContain(CHIMERA);
    expect(treasuresOf(out, HERMITAGE)).not.toContain(CHIMERA);
  });
});
