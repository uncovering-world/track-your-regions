/**
 * What a dry run of a class change prints (#3095): the places of other kinds
 * the change moves across the surroundings cut, with their reasons before and
 * after. The places are the Skyscrapers case of 2026-12-16: Santa Cruz de la
 * Sierra's cathedral, whose group fell from 28 to 24 under the floor of 25,
 * Cartagena's, whose group rose from 22 to 26, and Sanxia Old Street, whose
 * guide line Taipei 101 lifted from 1 to 1.13. Their ids are the catalogue's;
 * the figures beside the study's, and the best places around, are the
 * fixture's. A place no record holds is the fixture's own id.
 */

import { describe, expect, it } from 'vitest';
import { why, type AdmissionEvidence } from '@tyr/shared/admission';
import { cutFlips, dryRunReport, flipsTable, type DryRunFlip } from './surroundingsDryRunTable.js';
import type { CutStanding } from './surroundingsTier.js';

const SANTA_CRUZ = 'Q5758383';
const CARTAGENA = 'Q5047033';
const SANXIA = 'Q10865951';
const TAMSUI = 'Q11152318';
const UNRECORDED = 'Q9309501';

const standing = (state: CutStanding['standing'], code: Parameters<typeof why>[0], evidence: AdmissionEvidence): CutStanding =>
  ({ standing: state, why: why(code, evidence), counted: true });

const santaCruzBefore = standing('in', 'stays-surroundings', {
  by: ['editions', 'readers'], neighbours: 28, editions: 6, readers: 9_970, guideEditions: 0,
  editionsLine: 2, readersLine: 1_826.4, guideLine: 1, readersTop: 41_000, readersTopName: 'Santa Cruz de la Sierra Zoo',
});
const santaCruzAfter = standing('out', 'below-surroundings-cut', {
  neighbours: 24, editions: 6, readers: 9_970, guideEditions: 0, editionsLine: null, readersLine: null, guideLine: null,
  readersTop: 52_000, readersTopName: 'A tower of Equipetrol',
});
const cartagenaBefore = standing('out', 'below-surroundings-cut', { neighbours: 22, editions: 14, editionsLine: null, readersLine: null, guideLine: 1 });
const cartagenaAfter = standing('in', 'admitted-surroundings', { by: ['editions'], neighbours: 26, editions: 14, editionsLine: 12, readersLine: 40_000, guideLine: 1 });

describe('the places a class change moves across the cut', () => {
  it('names a place in under one pool and out under the other, either way, and no place whose standing holds', () => {
    const before = new Map([[SANTA_CRUZ, santaCruzBefore], [CARTAGENA, cartagenaBefore], [TAMSUI, cartagenaBefore]]);
    const after = new Map([[SANTA_CRUZ, santaCruzAfter], [CARTAGENA, cartagenaAfter], [TAMSUI, santaCruzAfter]]);
    expect(cutFlips(4, before, after).map(({ qid, move }) => [qid, move])).toEqual([[CARTAGENA, 'enters'], [SANTA_CRUZ, 'leaves']]);
  });

  it('reads a place one pool did not read at all as out there, and a stay as in', () => {
    // Sanxia Old Street, held by its guide; with the change it is read at no line, or not read at all.
    const held = standing('in', 'stays-surroundings', { by: ['guides'] });
    expect(cutFlips(9, new Map([[SANXIA, held]]), new Map())).toEqual([{ sourceId: 9, qid: SANXIA, before: held, after: null, move: 'leaves' }]);
    expect(cutFlips(9, new Map(), new Map([[SANXIA, held]]))).toEqual([{ sourceId: 9, qid: SANXIA, before: null, after: held, move: 'enters' }]);
  });

  it('never reads a place the cut neither admits nor refuses as in', () => {
    // A place under the floors whose surroundings were never read, not held: neither, never a door.
    const neither = standing('neither', 'admitted-surroundings', {});
    expect(cutFlips(4, new Map([[SANXIA, neither]]), new Map())).toEqual([]);
  });
});

describe('the table a pull request carries', () => {
  const kindName = (sourceId: number) => (sourceId === 4 ? 'Places of worship' : `source ${sourceId}`);
  const santaCruz: DryRunFlip = {
    sourceId: 4, qid: SANTA_CRUZ, before: santaCruzBefore, after: santaCruzAfter, move: 'leaves',
    record: { name: 'Cathedral Basilica of St. Lawrence', admission: 'admitted', tier: 'surroundings', code: 'stays-surroundings' },
  };
  const cartagena: DryRunFlip = {
    sourceId: 4, qid: CARTAGENA, before: cartagenaBefore, after: cartagenaAfter, move: 'enters',
    record: { name: 'Cartagena Cathedral, Colombia', admission: 'refused', tier: 'surroundings', code: 'below-surroundings-cut' },
  };
  const unrecorded: DryRunFlip = { ...cartagena, qid: UNRECORDED, record: null };

  it('gives each moved place its reason before and after, its neighbours, and each test\'s figure and line', () => {
    const [header, , row] = flipsTable([santaCruz], kindName, () => 'unused');
    expect(header).toMatch(/^\| Kind \| Place \| Record \| Move \| Before \| After \| Neighbours \|/);
    expect(row.split(' | ')).toEqual([
      '| Places of worship', `Cathedral Basilica of St. Lawrence (${SANTA_CRUZ})`, 'admitted (surroundings)', 'leaves',
      'stays-surroundings by editions, readers', 'below-surroundings-cut', '28 → 24',
      '6 (2 → –)', '9,970 (1,826.4 → –)', '0 (1 → –)', 'A tower of Equipetrol (52,000) |',
    ]);
  });

  it('names a place no record holds by its label, and a refused record by its code', () => {
    const [, , row] = flipsTable([unrecorded], kindName, (qid) => (qid === UNRECORDED ? 'A chapel no record holds' : qid));
    expect(row).toContain(`A chapel no record holds (${UNRECORDED}) | no record | enters | below-surroundings-cut | admitted-surroundings by editions | 22 → 26`);
    expect(flipsTable([cartagena], kindName, String)[2])
      .toContain(`Cartagena Cathedral, Colombia (${CARTAGENA}) | refused (surroundings): below-surroundings-cut | enters |`);
  });

  it('keeps a pipe in a name from breaking the table', () => {
    const piped = { ...santaCruz, record: { ...santaCruz.record!, name: 'Plaza | 24 de Septiembre' } };
    expect(flipsTable([piped], kindName, String)[2]).toContain('Plaza \\| 24 de Septiembre');
    // A backslash before the pipe would otherwise escape the escape and leave the pipe bare.
    const slashed = { ...santaCruz, record: { ...santaCruz.record!, name: 'Plaza \\| 24' } };
    const row = flipsTable([slashed], kindName, String)[2];
    expect(row).toContain('Plaza \\\\\\| 24');
    expect(row.split(/(?<!\\)(?:\\\\)*\|/)).toHaveLength(flipsTable([santaCruz], kindName, String)[2].split('|').length);
  });

  it('counts the records that leave and enter apart from the places no record holds, the kind\'s rule deciding those', () => {
    const report = dryRunReport([santaCruz, cartagena, unrecorded], kindName, () => 'A chapel no record holds');
    expect(report[0]).toBe('Records of other kinds: 1 leave, 1 enter.');
    expect(report.filter((line) => line.startsWith('| Places of worship'))).toHaveLength(3);
    expect(report).toContain('Places no record holds, which the kind\'s rule decides after the cut: 0 leave the cut, 1 enter it.');
    expect(dryRunReport([], kindName, String)).toEqual([
      'Records of other kinds: 0 leave, 0 enter.', '', 'None.', '',
      'Places no record holds, which the kind\'s rule decides after the cut: 0 leave the cut, 0 enter it.',
    ]);
  });
});
