/**
 * An item is asked of the part of the site it stands nearest to, unless its
 * name ties it to a farther one (#3232). The parts are the World Heritage
 * list's, where the catalogue held them on 2026-12-26, and the items' labels
 * and coordinates are the local Wikidata subset's of that day.
 */

import { describe, it, expect } from 'vitest';
import { bestMatch, numberedMatches, type CandidateItem, type SitePart } from './componentItemMatching.js';

const part = (recordId: number, name: string, lat: number, lon: number, approximate = false): SitePart =>
  ({ recordId, name, lat, lon, approximate });
const item = (id: string, labels: string[], lat: number, lon: number): CandidateItem => ({ item: id, labels, coords: [[lat, lon]] });

/** Which of a site's parts the item is offered to under one rule, by name. */
const offeredTo = (parts: SitePart[], candidate: CandidateItem, basis: 'part_of' | 'near' | 'toponym') =>
  parts.filter(p => bestMatch({ ...p, siteParts: parts }, [candidate], basis, p.refused) !== null).map(p => p.name);

const DAMB = part(365, 'Iaz Tibiscum Dâmb', 45.45, 22.2, true);
const TRAIANU = part(479, 'Iaz – Tibiscum / Traianu', 45.4666666667, 22.1833333333, true);
const SATU_BATRAN = part(510, 'Iaz Tibiscum / Satu Bătrân', 45.4666666667, 22.2, true);
const CETATE = part(478, 'Jupa – Tibiscum / Cetate', 45.45, 22.1833333333, true);
const TIBISCUM = [DAMB, TRAIANU, SATU_BATRAN, CETATE];
const CASTRUM_TIBISCUM = item('Q404655', ['Castrum Tibiscum', 'Tibiscum'], 45.4663, 22.1895);

describe('an item another part of the site stands nearer to', () => {
  it('is offered to the nearest of the Tibiscum parts, not to Dâmb, whose shorter name alone scores higher', () => {
    expect(bestMatch(DAMB, [CASTRUM_TIBISCUM], 'part_of')!.similarity)
      .toBeGreaterThan(bestMatch(TRAIANU, [CASTRUM_TIBISCUM], 'part_of')!.similarity);
    expect(offeredTo(TIBISCUM, CASTRUM_TIBISCUM, 'part_of')).toEqual(['Iaz – Tibiscum / Traianu']);
  });

  it('is offered to the next nearest part once it was refused for the nearest', () => {
    const refused = { ...TRAIANU, refused: new Set(['Q404655']) };
    expect(offeredTo([DAMB, refused, SATU_BATRAN, CETATE], CASTRUM_TIBISCUM, 'part_of')).toEqual(['Iaz Tibiscum / Satu Bătrân']);
  });

  it('goes to the Temple Area at 40 m rather than the Jaina Temple at 846 m, both of which share its one common word', () => {
    const pattadakal = [part(6858, 'Jaina Temple', 15.949694, 75.808078), part(6857, 'Temple Area', 15.950194, 75.815611)];
    expect(offeredTo(pattadakal, item('Q97440566', ['Jambulinga temple', 'temple Jambulinga'], 15.95011167, 75.81597635), 'part_of'))
      .toEqual(['Temple Area']);
  });

  it("goes to the nearest of a fort's towers by the near rule: Castra Cannabiaca", () => {
    const zeiselmauer = [
      part(1038, 'Zeiselmauer – Kastell Kastentor, Fächerturm, Ostmauer', 48.3299722223, 16.1783055556),
      part(1016, 'Zeiselmauer – Kastell Hufeisenturm', 48.3285, 16.1766666667),
      part(1024, 'Zeiselmauer – Kastell Zentralbereich', 48.329, 16.17725),
      part(987, 'Zeiselmauer – Kleinkastell', 48.3298611111, 16.1764444445),
    ];
    const cannabiaca = item('Q1156633', ['Castra Cannabiaca', 'Cannabiaca', 'Kastell Zeiselmauer'], 48.3286388889, 16.1763194444);
    expect(offeredTo(zeiselmauer, cannabiaca, 'near')).toEqual(['Zeiselmauer – Kastell Hufeisenturm']);
  });

  it('goes to the nearest by the place-name rule, whose town both parts are named for: the finds in Linz', () => {
    const linz = [
      part(990, 'Linz – Siedlung Martinsfeld', 48.3046388889, 14.2796666667),
      part(1007, 'Linz – Befestigung Schlossberg', 48.30525, 14.2814722223),
    ];
    const finds = item('Q125002753', [
      'Archaeological finds from roman and medieval periods in Linz', 'Römerzeitliche und mittelalterliche Siedlung in der Altstadt',
    ], 48.30543, 14.28454);
    expect(offeredTo(linz, finds, 'toponym')).toEqual(['Linz – Befestigung Schlossberg']);
  });

  it("is not a part's by its number under another inscription: the tower of San Salvador carries San Pedro's", () => {
    const sanPedro = part(6945, 'Torre e iglesia de San Pedro', 40.3425555556, -1.1063333333);
    const salvador = part(6946, 'Torre de la iglesia del Salvador', 40.3419722222, -1.108);
    const tower = item('Q3896939', ['Tower of Iglesia de San Salvador', 'Torre de la iglesia del Salvador'], 40.3420956371, -1.1080907679);
    expect(numberedMatches(sanPedro, [tower])).toHaveLength(1);
    expect(numberedMatches({ ...sanPedro, siteParts: [sanPedro, salvador] }, [tower])).toEqual([]);
    expect(offeredTo([sanPedro, salvador], tower, 'near')).toEqual(['Torre de la iglesia del Salvador']);
  });

  it('stays with every part that stands as near, as parts sharing one point do', () => {
    const shared = [{ ...TRAIANU, recordId: 1 }, { ...TRAIANU, recordId: 2 }];
    expect(offeredTo(shared, CASTRUM_TIBISCUM, 'part_of')).toHaveLength(2);
  });
});

describe('an item whose name ties it to a farther part', () => {
  it.each([
    ['the very name', 'part_of', 'Fortlet of São Pedro', [
      part(2577, 'Fortlet of São Pedro', 38.8718305556, -7.1651638889),
      part(2579, 'Fortlet of São Domingos', 38.8776638889, -7.1769805556),
      part(2576, 'Amoreira Aqueduct', 38.878, -7.17239),
    ], item('Q64688322', ['Fortlet of São Pedro', 'fortin de São Pedro'], 38.87183, -7.17698)],
    ['the very name', 'part_of', 'Nonaka Kofun', [
      part(1417, 'Nonaka Kofun', 34.55898, 135.604471), part(1436, 'Hazamiyama Kofun', 34.5616666667, 135.602219444),
    ], item('Q11645001', ['Nonaka Kofun'], 34.56025, 135.60258333)],
    ['the very name', 'part_of', "Trajan's Arch, Concordia Temple", [
      part(5827, "Trajan's Arch, Concordia Temple", 38.91783435, -6.3464283227),
      part(5830, 'Roman Wall and Albarrana Islamic Tower', 38.9194531038, -6.3440583315),
    ], item('Q64850483', ["Trajan's Arch, Concordia Temple"], 38.9194, -6.34523)],
    ['the very name', 'part_of', 'Historic Centre of Rome', [
      part(7409, 'Historic Centre of Rome', 41.8902222222, 12.4923055556),
      part(7408, 'Properties of the Holy See in that City Enjoying Extraterritorial Rights', 41.9003333333, 12.4588888889),
    ], item('Q523026', ['historic centre of Rome'], 41.899, 12.47)],
    ['a name much more alike', 'part_of', 'Salt Mine in Wieliczka', [
      part(7661, 'Salt Mine in Wieliczka', 49.9791666667, 20.0638888889),
      part(7662, 'Saltworks Castle in Wieliczka', 49.9838888889, 20.0596388889),
    ], item('Q454019', ['Wieliczka Salt Mine'], 49.983053, 20.055655)],
    ['a name much more alike', 'near', 'Wallsee – Kastell', [
      part(965, 'Wallsee – Kastell', 48.1667777778, 14.7158055556), part(974, 'Wallsee – Kleinkastell', 48.1666944445, 14.7173611111),
    ], item('Q1735433', ['Castra Ad Iuvense', 'Kastell Wallsee'], 48.1667, 14.7167)],
    ['a place name the nearer lacks', 'part_of', 'Vărădia - Arcidava / Pustă', [
      part(521, 'Vărădia - Arcidava / Pustă', 45.0666666667, 21.55, true), part(363, 'Vărădia - Chilii', 45.0833333333, 21.5333333333, true),
    ], item('Q15187366', ['Castra Arcidava', 'Kastell Vărădia'], 45.08361111, 21.54388889)],
  ] as Array<[string, 'part_of' | 'near', string, SitePart[], CandidateItem]>)(
    'by %s (%s): %s', (_tie, basis, name, parts, candidate) => {
      const [own, ...others] = parts;
      const alone = bestMatch(own, [candidate], basis);
      // Another part does stand nearer, or the case would prove nothing.
      expect(Math.min(...others.map(p => bestDistance(p, candidate)))).toBeLessThan(bestDistance(own, candidate));
      expect(alone).not.toBeNull();
      expect(bestMatch({ ...own, siteParts: parts }, [candidate], basis)).toEqual(alone);
      expect(alone!.recordId).toBe(parts.find(p => p.name === name)!.recordId);
    });

  it('ties to neither of two parts of that very name, and goes to the nearer', () => {
    const near = part(1, 'Nonaka Kofun', 34.5602, 135.6025);
    const far = part(2, 'Nonaka Kofun', 34.55898, 135.604471);
    const nonaka = item('Q11645001', ['Nonaka Kofun'], 34.56025, 135.60258333);
    expect(bestMatch({ ...far, siteParts: [near, far] }, [nonaka], 'part_of')).toBeNull();
    expect(bestMatch({ ...near, siteParts: [near, far] }, [nonaka], 'part_of')).toMatchObject({ recordId: 1 });
  });
});

function bestDistance(p: SitePart, candidate: CandidateItem): number {
  return bestMatch({ ...p, name: candidate.labels[0] }, [candidate], 'part_of')!.distanceM;
}
