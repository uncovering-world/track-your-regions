import { describe, expect, it } from 'vitest';
import { foldName, matchTableRows, overlap, type TablePart, type TableRow } from './matchRows.js';

/**
 * The matcher on Dacia's own rows and parts (1718), as Romania's table and the
 * World Heritage list gave them on 2026-12-16: the names they share, the ones
 * spelled apart, the sub-areas of one fort and the parts the two lists cut
 * differently.
 */

let next = 0;
const row = (id: string, name: string, code: string | null = null, point = true): TableRow => ({
  id, componentRef: null, name, code,
  point: point ? { latitude: 45 + next / 100, longitude: 21 + next++ / 100 } : null,
  href: code === null ? 'https://table.example/' : `https://ran.example/?codran=${code}`,
});
const part = (ref: string, name: string): TablePart => ({ recordId: Number(ref.split('-')[1]), ref, name });

/** Each matched part's reference, the row it got and how. */
const read = (parts: TablePart[], rows: TableRow[]) => {
  const { matches, unmatched } = matchTableRows(parts, rows);
  const refs = new Map(parts.map(p => [p.recordId, p.ref]));
  return {
    matches: matches.map(m => [refs.get(m.recordId), m.row.id, m.by]),
    unmatched: unmatched.map(p => p.ref),
  };
};

describe('a name folded for comparison', () => {
  it('drops the diacritics, the case and the punctuation, cedilla and comma below alike', () => {
    expect(foldName('Brebu - Caput Bubali /Cetăţuie')).toBe('brebu caput bubali cetatuie');
    expect(foldName('Brebu – Caput Bubali / Cetățuie')).toBe('brebu caput bubali cetatuie');
  });

  it('shares the words of the shorter name, three letters or more', () => {
    expect(overlap('Iaz Tibiscum Dâmb', 'Iaz - Dâmb')).toBe(1);
    expect(overlap('Perisor - Corobana', "Perișor - Turnu' Popii")).toBe(0.5);
    expect(overlap('Comărnicel II', 'Comărnicel I')).toBe(1);
  });
});

describe("a State Party's table matched to the site's parts", () => {
  it('matches a name both lists spell alike, and an order-matched part between two of them by its words', () => {
    const rows = [
      row('1.1', 'Pojejena - Șitarnița', '53522.01'),
      row('1.6', 'Brebu - Caput Bubali / Pădurea Puiu', '51635.11'),
      row('1.7.1', 'Drobeta-Turnu Severin - Podul lui Traian', '109782.02'),
    ];
    const parts = [
      part('1718-001', 'Pojejena - Șitarnița'),
      part('1718-006', 'Brebu - Caput Bubali /Cetăţuie'),
      part('1718-007', 'Drobeta-Turnu Severin - Podul lui Traian'),
    ];
    expect(read(parts, rows)).toEqual({
      matches: [['1718-001', '1.1', 'name'], ['1718-006', '1.6', 'order'], ['1718-007', '1.7.1', 'name']],
      unmatched: [],
    });
  });

  it("reads one fort's sub-areas, one name and one code, as one component standing at its first row", () => {
    const rows = [
      row('1.4', 'Surducu Mare - Centum Putea / Rovină', '52892.01'),
      row('1.5.1', 'Berzovia - Berzobis', '51519.01'),
      row('1.5.2', 'Berzovia - Berzobis', '51519.01'),
      row('1.5.3', 'Berzovia - Berzobis', '51519.01'),
    ];
    const parts = [part('1718-004', 'Surducu Mare – Centum Putea / Rovină'), part('1718-005', 'Berzovia - Berzobis')];
    expect(read(parts, rows).matches).toEqual([['1718-004', '1.4', 'name'], ['1718-005', '1.5.1', 'name']]);
  });

  it('pairs a name repeated as often on each side in order, and leaves a name repeated unevenly unmatched', () => {
    const rows = [
      row('2.1.1', 'Vețel – Micia / Grădiște', '91991.01'),
      row('2.1.2', 'Vețel – Micia / Grădiște', '91991.02'),
      row('8.6.1', 'Costești - Comărnicel', '1.01'),
      row('8.6.2', 'Costești - Comărnicel', '1.02'),
    ];
    const parts = [
      part('1718-018', 'Vețel – Micia / Grădiște'),
      part('1718-019', 'Vețel – Micia / Grădiște'),
      part('1718-268', 'Costești - Comărnicel'),
    ];
    expect(read(parts, rows)).toEqual({
      matches: [['1718-018', '2.1.1', 'name'], ['1718-019', '2.1.2', 'name']],
      unmatched: ['1718-268'],
    });
  });

  it('leaves a part unmatched when two rows share its words equally, or when its row is claimed by another', () => {
    const rows = [
      row('2.3', 'Geoagiu-Băi - Germisara / Dâmbul Romanilor'),
      row('8.6.1', 'Comărnicel II'),
      row('8.6.2', 'Comărnicel I'),
      row('8.6.3', 'Sarmizegetusa Regia'),
      row('2.4.3', 'Alba Iulia - Apulum / Governor\'s Palace'),
      row('9.1', 'Ulpia Traiana'),
    ];
    const parts = [
      part('1718-021', 'Geoagiu-Băi - Germisara / Dâmbul Romanilor'),
      part('1718-022', 'Comărnicel'),
      part('1718-023', 'Sarmizegetusa Regia'),
      part('1718-024', 'Alba Iulia Apulum / Ravelinul Capistrano'),
      part('1718-025', 'Alba Iulia - Apulum / Palatul Guvernatorului'),
      part('1718-026', 'Ulpia Traiana'),
    ];
    expect(read(parts, rows).unmatched).toEqual(['1718-022', '1718-024', '1718-025']);
  });

  it('matches by reference first, where the table states one, and never gives one row to two parts', () => {
    const rows = [{ ...row('1', 'Castle'), componentRef: '9999-002' }, row('2', 'Castle')];
    const parts = [part('9999-001', 'Castle'), part('9999-002', 'Castle')];
    expect(read(parts, rows).matches).toEqual([['9999-002', '1', 'reference']]);
  });

  it('keeps a pair whose rows stand in the other order matched by name, without bounding a gap with it', () => {
    const rows = [row('1', 'Alpha Fort'), row('2', 'Gamma Tower'), row('3', 'Beta Fort'), row('4', 'Delta Camp')];
    const parts = [part('9-001', 'Alpha Fort'), part('9-002', 'Beta Fort'), part('9-003', 'Gamma Tower'), part('9-004', 'Delta Camp')];
    expect(read(parts, rows).matches).toEqual([
      ['9-001', '1', 'name'], ['9-002', '3', 'name'], ['9-003', '2', 'name'], ['9-004', '4', 'name'],
    ]);
  });

  it('gives no row to a part whose row gives no point', () => {
    const parts = [part('1718-009', 'Mehadia - Praetorium / Zidină')];
    expect(read(parts, [row('1.8', 'Mehadia - Praetorium / Zidină', null, false)]).unmatched).toEqual(['1718-009']);
  });
});
