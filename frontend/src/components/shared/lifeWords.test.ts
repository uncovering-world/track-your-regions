import { describe, expect, it } from 'vitest';
import type { LifeAct } from '@tyr/shared/commemorates';
import { cardSubtitleOf, lifeLine, markedLineParts, subtitleOf, wordsUnderPerson } from './lifeWords';

const said = (name: string, acts: LifeAct[], near?: boolean) => lifeLine(name, { acts, near });

describe('lifeLine', () => {
  it('says what happened there', () => {
    expect(said('Albert Einstein', ['worked'])).toBe('Albert Einstein worked here');
    expect(said('Franz Kafka', ['born'])).toBe('Franz Kafka was born here');
    expect(said('Anne Frank', ['held', 'died'])).toBe('Anne Frank was held and died here');
    expect(said('Anne Boleyn', ['lived', 'held'])).toBe('Anne Boleyn lived and was held here');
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
  /** The line in Famous people's places. */
  const line = (place: Omit<Parameters<typeof subtitleOf>[0], 'kind_id' | 'name'>) => subtitleOf({ kind_id: 11, name: 'Somebody: lived here', ...place }).subtitle;
  const life = (label: string, acts: LifeAct[], from_year?: number, until_year?: number) => ({ qid: 'Q7312', label, acts, near: false, from_year, until_year });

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
    expect(subtitleOf({ kind_id: 11, name: 'Somebody: lived here', subtitle: null, marked_lives: [{ ...grillparzer, ...over }] })).toEqual({ subtitle: says, saysWho: true });
  });

  it('says nothing of the person on the row of the place\'s other kind', () => {
    expect(subtitleOf({ kind_id: 1, name: 'Casa Azul', subtitle: null, marked_lives: [grillparzer] })).toEqual({ subtitle: null, saysWho: false });
  });

  it('says it of each of several people in the title’s order, by name only where one is not described', () => {
    expect(line({ subtitle: null, marked_lives: [grillparzer, eichendorff] }))
      .toBe('Austrian dramatist and poet, here 1812–1813; German poet and novelist, here 1810–1812');
    expect(line({ subtitle: null, marked_lives: [grillparzer, { ...eichendorff, who: undefined }] }))
      .toBe('Franz Grillparzer: Austrian dramatist and poet, here 1812–1813; Joseph Freiherr von Eichendorff: here 1810–1812');
    expect(line({ subtitle: null, marked_lives: [grillparzer, life('Somebody', [])] })).toBe('Franz Grillparzer: Austrian dramatist and poet, here 1812–1813');
  });

  it('says whose place it is under a name of its own, and gives a count of more than two people (ADR-0331)', () => {
    const palace = { kind_id: 11, name: 'Kensington Palace', subtitle: 'royal residence in London' };
    const lives = ['Anne, Queen of Great Britain', 'William III of England', 'Queen Victoria', 'Mary of Teck'].map(name => life(name, ['lived']));
    const says = (count: number) => subtitleOf({ ...palace, marked_lives: lives.slice(0, count) });
    expect(says(1)).toEqual({ subtitle: 'Anne, Queen of Great Britain: lived here', saysWho: true });
    expect(says(2).subtitle).toBe('Anne, Queen of Great Britain and William III of England: lived here');
    expect(says(3).subtitle).toBe('Anne, Queen of Great Britain; William III of England and 1 other');
    expect(says(4).subtitle).toBe('Anne, Queen of Great Britain; William III of England and 2 others');
    expect(says(0)).toEqual({ subtitle: 'royal residence in London', saysWho: false });
    expect(subtitleOf({ ...palace, kind_id: 2, marked_lives: lives }).subtitle).toBe('royal residence in London');
  });

  it('says on the open card what the place is, whose people have lines of their own there', () => {
    const lives = [life('Queen Victoria', ['born'], 1819)];
    const palace = { kind_id: 11, name: 'Kensington Palace', subtitle: 'royal residence in London', marked_lives: lives };
    expect(cardSubtitleOf(palace)).toBe('royal residence in London');
    expect(cardSubtitleOf({ ...palace, subtitle: ' ' })).toBeNull();
    expect(cardSubtitleOf({ ...palace, name: 'Queen Victoria: born here', subtitle: null })).toBe('1819');
  });
});

describe('a place\'s row under its person (#3462)', () => {
  const at = (acts: LifeAct[], from?: number, until?: number, over: { name?: string; subtitle?: string; near?: boolean; address?: { text: string; text_en?: string } } = {}) =>
    wordsUnderPerson('Q1394', {
      address: over.address,
      name: over.name ?? 'Vladimir Lenin: lived here', subtitle: over.subtitle ?? null,
      marked_lives: [{ qid: 'Q1394', label: 'Vladimir Lenin', acts, near: over.near ?? false, from_year: from, until_year: until }],
    });

  it.each<[string, LifeAct[], number | undefined, number | undefined]>([
    ['Lived here, 1893–1894', ['lived'], 1893, 1894],
    ['Lived here', ['lived'], undefined, undefined],
    ['Born here in 1870', ['born'], 1870, undefined],
    ['Born and lived here', ['born', 'lived'], undefined, undefined],
    ['Died here in 1924', ['died'], undefined, 1924],
    ['Lived here and died here in 1924', ['lived', 'died'], undefined, 1924],
    ['Spent time here', [], undefined, undefined],
    ['Spent time here, 1893–1895', [], 1893, 1895],
  ])('opens with what they did there and when: "%s"', (title, acts, from, until) => {
    expect(at(acts, from, until)).toMatchObject({ title, line: null });
  });

  it('names the person to whoever meets the row by itself', () => {
    expect(at(['lived'], 1893, 1894).name).toBe('Vladimir Lenin: lived here, 1893–1894');
  });

  it('says near here where the marker does', () => {
    expect(at(['lived'], 1893, 1894, { near: true }).title).toBe('Lived near here, 1893–1894');
  });

  it('opens with the house\'s own name, and says what they did under it', () => {
    expect(at(['lived'], 1922, 1924, { name: 'Gorki Leninskiye', subtitle: 'museum near Moscow' })).toEqual({
      title: 'Gorki Leninskiye', line: 'Lived here, 1922–1924 · museum near Moscow', name: 'Vladimir Lenin: lived here, 1922–1924, Gorki Leninskiye',
    });
    expect(at([], undefined, undefined, { name: 'Smolny Institute' })).toMatchObject({ title: 'Smolny Institute', line: 'Spent time here' });
  });

  it('opens a place with no name of its own with the address, in English where there is one, and says what they did under it (ADR-0312)', () => {
    expect(at(['lived'], 1893, 1894, { address: { text: 'улица Достоевского 4' } })).toEqual({
      title: 'Улица Достоевского 4', line: 'Lived here, 1893–1894', name: 'Vladimir Lenin: lived here, 1893–1894, Улица Достоевского 4',
    });
    expect(at(['lived'], undefined, undefined, { address: { text: 'Невский проспект', text_en: 'Nevsky Avenue' } }))
      .toMatchObject({ title: 'Nevsky Avenue', line: 'Lived here', name: 'Vladimir Lenin: lived here, Nevsky Avenue' });
  });

  it.each([
    ['Smolny Institute', 'Smolny Drive 1', 'Lived here, 1917–1918 · Smolny Drive 1'],
    ['Smolny Institute', 'Smolny institute, Smolny Drive 1', 'Lived here, 1917–1918 · Smolny Drive 1'],
    ['Smolny Institute', 'Smolny Institute', 'Lived here, 1917–1918'],
    ['Hetzendorfer Straße 90, Vienna', 'Hetzendorfer Straße 90', 'Lived here, 1917–1918'],
    ['Hetzendorfer Straße 90, Vienna', 'Hetzendorfer Straße 9', 'Lived here, 1917–1918 · Hetzendorfer Straße 9'],
    ['Villa İstanbul', 'Villa İstanbul, Main Street 1', 'Lived here, 1917–1918 · Main Street 1'],
    ['Villa i\u0307stanbul', 'Villa İstanbul, Main Street 1', 'Lived here, 1917–1918 · Villa İstanbul, Main Street 1'],
  ])('says under %s the address "%s" without what the name says', (name, text, line) => {
    expect(at(['lived'], 1917, 1918, { name, address: { text } })).toMatchObject({ title: name, line });
  });

  it('says of each of two people what that one did', () => {
    const house = {
      name: 'Franz Grillparzer: lived here; Joseph Freiherr von Eichendorff: worked here', subtitle: null,
      marked_lives: [
        { qid: 'Q154438', label: 'Franz Grillparzer', acts: ['lived' as const], near: false, from_year: 1812, until_year: 1813 },
        { qid: 'Q77204', label: 'Joseph Freiherr von Eichendorff', acts: ['worked' as const], near: false, from_year: 1810 },
      ],
    };
    expect(['Q154438', 'Q77204'].map(qid => wordsUnderPerson(qid, house).title)).toEqual(['Lived here, 1812–1813', 'Worked here from 1810']);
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
