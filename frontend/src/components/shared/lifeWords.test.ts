import { describe, expect, it } from 'vitest';
import type { LifeAct } from '@tyr/shared/commemorates';
import { lifeLine, markedLineParts, subtitleOf } from './lifeWords';

const said = (name: string, acts: LifeAct[], near?: boolean) => lifeLine(name, { acts, near });

describe('lifeLine', () => {
  it('says what happened there', () => {
    expect(said('Albert Einstein', ['worked'])).toBe('Albert Einstein worked here');
    expect(said('Franz Kafka', ['born'])).toBe('Franz Kafka was born here');
    expect(said('John Cockcroft', ['born', 'lived'])).toBe('John Cockcroft was born and lived here');
  });

  it('tells the acts in the order of a life, whatever order they come in', () => {
    expect(said('Elin Pelin', ['died', 'worked', 'lived'])).toBe('Elin Pelin lived, worked and died here');
  });

  it('says near here of everything they did, where the inscription speaks of somewhere near', () => {
    expect(said('Ada Lovelace', ['lived'], true)).toBe('Ada Lovelace lived near here');
    expect(said('Charles Dickens', ['lived', 'born'], true)).toBe('Charles Dickens was born and lived near here');
  });

  it('claims no act where none was read, near or not', () => {
    expect(said('J. R. R. Tolkien', [])).toBe('A place in the life of J. R. R. Tolkien');
    expect(said('Karl Marx', [], true)).toBe('A place in the life of Karl Marx');
  });
});

describe('the years of a life at a marker (ADR-0280)', () => {
  it.each<[string, LifeAct[], number | null, number | null]>([
    ['Franz Kafka lived here, 1916–1917', ['lived'], 1916, 1917],
    ['Franz Kafka lived here in 1917', ['lived'], 1917, 1917],
    ['Franz Kafka lived here from 1916', ['lived'], 1916, null],
    ['Franz Kafka lived here until 1917', ['lived'], null, 1917],
    ['Franz Kafka was born here in 1883', ['born'], 1883, null],
    ['Franz Kafka died here in 1924', ['died'], null, 1924],
    ['Franz Kafka lived and died here, 1916–1924', ['lived', 'died'], 1916, 1924],
    ['Franz Kafka lived and worked here and died here in 1924', ['lived', 'worked', 'died'], null, 1924],
    ['Franz Kafka was born here in 1883 and lived here', ['born', 'lived'], 1883, null],
    ['A place in the life of Franz Kafka, 1916–1917', [], 1916, 1917],
    ['A place in the life of Franz Kafka, 1917', [], 1917, 1917],
    ['A place in the life of Franz Kafka until 1917', [], null, 1917],
  ])('says "%s"', (line, acts, from, until) => {
    expect(lifeLine('Franz Kafka', { acts, near: false, from, until })).toBe(line);
  });
});

describe('subtitleOf', () => {
  const line = (place: Parameters<typeof subtitleOf>[0]) => subtitleOf(place).subtitle;
  const life = (label: string, acts: LifeAct[], from_year?: number, until_year?: number) => ({ label, acts, near: false, from_year, until_year });

  it.each<[string | null, LifeAct[], number | undefined, number | undefined]>([
    ['1904–1908', ['lived'], 1904, 1908],
    ['1903', ['lived'], 1903, 1903],
    ['From 1945', ['worked'], 1945, undefined],
    ['Until 1903', ['lived', 'worked'], undefined, 1903],
    ['1828', ['died'], undefined, 1828],
    ['1797', ['born'], 1797, undefined],
    ['1723–1759', ['lived', 'died'], 1723, 1759],
    ['Died in 1929', ['lived', 'died'], undefined, 1929],
    ['Born in 1883', ['born', 'lived'], 1883, undefined],
    ['1832–1833', [], 1832, 1833],
    [null, ['lived'], undefined, undefined],
  ])('says "%s" and never what the name says', (says, acts, from, until) => {
    expect(line({ subtitle: null, marked_lives: [life('Franz Schubert', acts, from, until)] })).toBe(says);
  });

  it('says it once of two people whose years are the same, and by name where they differ', () => {
    const villa = [life('Paul Cézanne', ['lived'], 1890, 1895), life('Paul Signac', ['lived'], 1890, 1895)];
    expect(line({ subtitle: null, marked_lives: villa })).toBe('1890–1895');
    expect(line({ subtitle: null, marked_lives: [villa[0], life('Paul Signac', ['lived', 'died'], undefined, 1935)] }))
      .toBe('Paul Cézanne: 1890–1895; Paul Signac: died in 1935');
    expect(line({ subtitle: null, marked_lives: [life('Paul Cézanne', ['lived']), villa[1]] })).toBe('Paul Signac: 1890–1895');
  });

  it('keeps a place’s own subtitle, and says nothing where nothing is known', () => {
    expect(line({ subtitle: 'museum in Vienna', marked_lives: [life('Franz Schubert', ['died'], undefined, 1828)] })).toBe('museum in Vienna');
    expect([line({ subtitle: null }), line({ subtitle: null, marked_lives: [life('J. R. R. Tolkien', [])] })]).toEqual([null, null]);
  });

  // Franz Grillparzer and Joseph von Eichendorff lived at the same house in Vienna, one after the other.
  const grillparzer = { ...life('Franz Grillparzer', ['lived'], 1812, 1813), who: 'Austrian dramatist and poet' };
  const eichendorff = { ...life('Joseph Freiherr von Eichendorff', ['lived'], 1810, 1812), who: 'German poet and novelist' };

  it.each<[string, Partial<typeof grillparzer>]>([
    ['Austrian dramatist and poet, here 1812–1813', {}],
    ['Austrian dramatist and poet, near here 1812–1813', { near: true }],
    ['Austrian dramatist and poet, here in 1812', { until_year: 1812 }],
    ['Austrian dramatist and poet, here from 1812', { until_year: undefined }],
    ['Austrian dramatist and poet, here until 1813', { from_year: undefined }],
    ['Austrian dramatist and poet, died in 1872', { acts: ['lived', 'died'], from_year: undefined, until_year: 1872 }],
    ['Austrian dramatist and poet, here in 1791', { acts: ['born'], from_year: 1791, until_year: undefined }],
    ['Austrian dramatist and poet', { from_year: undefined, until_year: undefined }],
    ['Leader of the resistance of Tirol, here 1812–1813', { who: 'leader of the resistance of Tirol' }],
  ])('says who they were and when: "%s" (#3363)', (says, over) => {
    expect(subtitleOf({ subtitle: null, marked_lives: [{ ...grillparzer, ...over }] })).toEqual({ subtitle: says, saysWho: true });
  });

  it('says it of each of several people in the title’s order, by name only where one is not described', () => {
    expect(line({ subtitle: null, marked_lives: [grillparzer, eichendorff] }))
      .toBe('Austrian dramatist and poet, here 1812–1813; German poet and novelist, here 1810–1812');
    expect(line({ subtitle: null, marked_lives: [grillparzer, { ...eichendorff, who: undefined }] }))
      .toBe('Franz Grillparzer: Austrian dramatist and poet, here 1812–1813; Joseph Freiherr von Eichendorff: here 1810–1812');
    expect(line({ subtitle: null, marked_lives: [grillparzer, life('Somebody', [])] })).toBe('Franz Grillparzer: Austrian dramatist and poet, here 1812–1813');
  });
});

describe('markedLineParts', () => {
  const said = (subjects: Parameters<typeof markedLineParts<{ label: string; role?: string; acts?: ('lived' | 'died')[]; near?: boolean }>>[0], withRoles = false) =>
    markedLineParts(subjects, withRoles).map(part => ('text' in part ? part.text : part.subject.label)).join('');

  it('says each life, then the others with their roles', () => {
    expect(said([
      { label: 'Rhine', role: 'women' }, { label: 'Giacomo Leopardi', acts: ['died'] }, { label: 'Elbe', role: 'women' },
      { label: 'Ada Lovelace', acts: ['lived'], near: true },
    ])).toBe('Giacomo Leopardi died here; Ada Lovelace lived near here; Rhine and Elbe as women');
  });

  it('says a life’s role in the history alone, and words a list with no life as its line does', () => {
    const godiva = [{ label: 'Lady Godiva', acts: ['lived' as const], role: 'equestrian' }];
    expect([said(godiva), said(godiva, true)]).toEqual(['Lady Godiva lived here', 'Lady Godiva lived here, as equestrian']);
    expect(said([{ label: 'Neptune' }, { label: 'Triton' }])).toBe('Neptune, Triton');
  });
});
