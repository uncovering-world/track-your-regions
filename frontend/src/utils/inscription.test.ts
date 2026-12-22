import { describe, expect, it } from 'vitest';
import { foldedInscription, inscriptionLines, inscriptionText, isCutInscription } from './inscription';

// node/11516911881, Dimitar Blagoev's in Saint Petersburg, on one line of 234 characters.
const BLAGOEV = '1856-1924 Жил в Петербурге в 1880-1885 гг. Вступил здесь в революционное движение Создал одну из первых марксистских групп Организовал выход нелегальной социал-демократической газеты "Рабочий" Основатель Болгарской коммунистической партии';

describe('inscriptionText', () => {
  it('keeps the line breaks of the map, however the mapper wrote them', () => {
    expect(inscriptionText('ADA COUNTESS OF LOVELACE\nComputer Pioneer\n1815-1852')).toBe('ADA COUNTESS OF LOVELACE\nComputer Pioneer\n1815-1852');
    expect(inscriptionText('Franz Grillparzer | wohnte in den Jahren | 1800-1812')).toBe('Franz Grillparzer\nwohnte in den Jahren\n1800-1812');
    expect(inscriptionText('Ici naquit le 20 juin 1899 / Jean Moulin/ (Max)')).toBe('Ici naquit le 20 juin 1899\nJean Moulin\n(Max)');
  });

  it('leaves a slash inside a word or a date alone', () => {
    expect(inscriptionText('Lived here 1934/35')).toBe('Lived here 1934/35');
  });

  it('ends an inscription the map cut at its limit with an ellipsis, once', () => {
    const cut = 'a'.repeat(255);
    expect(inscriptionText(cut)).toBe(`${cut}…`);
    expect(inscriptionText('a'.repeat(254))).toBe('a'.repeat(254));
    const marked = `${'a'.repeat(250)}[...]`;
    expect(inscriptionText(marked)).toBe(marked);
  });

  it('gives a curator the lines without the ellipsis, and says the map cut them', () => {
    const cut = `Hier wohnte / ${'a'.repeat(241)}`;
    expect(inscriptionLines(cut)).toBe(`Hier wohnte\n${'a'.repeat(241)}`);
    expect([cut, 'Hier wohnte', undefined].map(value => isCutInscription(value))).toEqual([true, false, false]);
  });

  it('leaves one a curator typed as they typed it, whatever its length', () => {
    const typed = 'Jean Moulin / Max | 1899\n\nIci naquit';
    expect([inscriptionLines(typed, true), inscriptionText(typed, true)]).toEqual([typed, typed]);
    expect(inscriptionText('a'.repeat(255), true)).toBe('a'.repeat(255));
    expect(isCutInscription('a'.repeat(255), true)).toBe(false);
  });

  it('is empty for anything that is no text', () => {
    expect([undefined, null, 7, {}, '  '].map(value => inscriptionText(value))).toEqual(['', '', '', '', '']);
  });
});

describe('foldedInscription', () => {
  it('shows a short one whole', () => {
    expect(foldedInscription('Dans cette maison est né Maurice Ravel le 7 mars 1875')).toBeNull();
  });

  it('cuts a long one between words', () => {
    const folded = foldedInscription(BLAGOEV);
    expect(folded).toMatch(/…$/);
    const start = folded!.slice(0, -1);
    expect(BLAGOEV.startsWith(`${start} `)).toBe(true);
    expect(start.length).toBeGreaterThan(100);
    expect(start.length).toBeLessThanOrEqual(140);
  });

  it('cuts one of many short lines by its lines', () => {
    expect(foldedInscription(['1', '2', '3', '4', '5', '6', '7'].join('\n'))).toBe('1\n2\n3\n4…');
    expect(foldedInscription(['1', '2', '3', '4', '5', '6'].join('\n'))).toBeNull();
  });

  it('never cuts a character in two in a script without spaces', () => {
    expect(foldedInscription('𠮷'.repeat(210))).toBe(`${'𠮷'.repeat(140)}…`);
  });
});
