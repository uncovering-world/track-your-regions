import { describe, expect, it } from 'vitest';
import {
  commemoratesOf, depictsOf, isMadeOfLives, LIFE_ACTS, lifePlaceName, nameInLives, sameSubjects, subjectGroups, subjectLineParts, tidyRole, type LifeAct, type SubjectLinePart,
} from './commemorates.js';

// The Monument to Minin and Pozharsky (Q187531) depicts Dmitry Pozharsky (Q15756) and Kuzma Minin (Q469785).
const POZHARSKY = { item: 'Q15756', label: 'Dmitry Pozharsky', articleUrl: 'https://en.wikipedia.org/wiki/Dmitry_Pozharsky' };
const MININ = { item: 'Q469785', label: 'Kuzma Minin', articleUrl: null };

describe('whom a place commemorates, as stored (#2144)', () => {
  it('reads a stored value key by key, and nothing that is not one', () => {
    expect(commemoratesOf({ via: 'depicts', subjects: [{ ...POZHARSKY, extra: 1 }, MININ] }))
      .toEqual({ via: 'depicts', subjects: [POZHARSKY, MININ] });
    expect(commemoratesOf({ via: 'guess', subjects: [POZHARSKY] })).toBeNull();
    // The step that reads a dedication from the place's lead (#2472) is a step like any other.
    expect(commemoratesOf({ via: 'lead', subjects: [MININ] })).toEqual({ via: 'lead', subjects: [MININ] });
    expect(commemoratesOf({ via: 'depicts', subjects: [{ item: 'Q15756', label: '' }] })).toBeNull();
    expect(commemoratesOf(null)).toBeNull();
  });

  it('reads what a person did at their marker, off the marker or from a curator (ADR-0279)', () => {
    const elinPelin = { item: 'Q357980', label: 'Elin Pelin', articleUrl: null, readFrom: 'map-tag' };
    const read = (over: object) => commemoratesOf({ via: 'map-subject', subjects: [{ ...elinPelin, ...over }] })?.subjects[0];
    expect(read({ acts: ['died', 'married', 'lived'] })).toEqual({ ...elinPelin, acts: ['lived', 'died'], near: false });
    expect(read({ acts: ['lived'], near: true })).toMatchObject({ near: true });
    // Near nothing, where no act was read.
    expect(read({ acts: [], near: true })).toMatchObject({ acts: [], near: false });
    // The years only beside the acts, each where it is a year, and never backwards.
    expect(read({ acts: ['lived'], fromYear: 1926, untilYear: 1949 })).toMatchObject({ fromYear: 1926, untilYear: 1949 });
    expect(read({ acts: ['lived'], fromYear: null, untilYear: 1949 })).toEqual({ ...elinPelin, acts: ['lived'], near: false, untilYear: 1949 });
    for (const years of [{ fromYear: 1949, untilYear: 1926 }, { fromYear: 0 }, { untilYear: 1926.5 }]) {
      expect(read({ acts: ['lived'], ...years })).toEqual({ ...elinPelin, acts: ['lived'], near: false });
    }
    expect(read({ fromYear: 1926 })).toEqual(elinPelin);
    expect(read({})).not.toHaveProperty('acts');
    expect(read({ readFrom: 'category', acts: ['lived'] })).not.toHaveProperty('acts');
    const said = { item: elinPelin.item, label: elinPelin.label, articleUrl: null };
    expect(commemoratesOf({ via: 'curator', subjects: [{ ...said, acts: ['died'], near: true }] })?.subjects).toEqual([{ ...said, acts: ['died'], near: true }]);
    expect(sameSubjects({ via: 'map-subject', subjects: [{ ...elinPelin, acts: ['lived'] }] }, { via: 'map-subject', subjects: [elinPelin] })).toBe(true);
  });

  it('calls two values the same when they name the same items, whatever their order, words or step', () => {
    expect(sameSubjects({ via: 'depicts', subjects: [POZHARSKY, MININ] },
      { via: 'main-subject', subjects: [{ ...MININ, label: 'Minin' }, { ...POZHARSKY, articleUrl: null }] })).toBe(true);
    expect(sameSubjects({ via: 'depicts', subjects: [POZHARSKY, MININ] }, { via: 'depicts', subjects: [POZHARSKY] })).toBe(false);
  });

  it("keeps a curator's list, even one naming nobody, and a reading's only where it names someone", () => {
    expect(commemoratesOf({ via: 'curator', subjects: [MININ] })).toEqual({ via: 'curator', subjects: [MININ] });
    // The curator's word that the place commemorates nobody, which a run must not undo.
    expect(commemoratesOf({ via: 'curator', subjects: [] })).toEqual({ via: 'curator', subjects: [] });
    expect(commemoratesOf({ via: 'depicts', subjects: [] })).toBeNull();
  });

  it("reads a curator's empty list as naming nobody, as no value does", () => {
    const nobody = { via: 'curator', subjects: [] };
    expect(sameSubjects(nobody, undefined)).toBe(true);
    expect(sameSubjects(nobody, null)).toBe(true);
    expect(sameSubjects(nobody, { via: 'depicts', subjects: [POZHARSKY] })).toBe(false);
    expect(sameSubjects({ via: 'curator', subjects: [POZHARSKY, MININ] }, { via: 'depicts', subjects: [MININ, POZHARSKY] })).toBe(true);
  });
});

// Big Vishnu (Garuda Wisnu Kencana, Q12498977) shows Vishnu (Q11380) riding Garuda (Q188676).
const GARUDA = { item: 'Q188676', label: 'Garuda', articleUrl: 'https://en.wikipedia.org/wiki/Garuda' };
const VISHNU = { item: 'Q11380', label: 'Vishnu', articleUrl: 'https://en.wikipedia.org/wiki/Vishnu' };

describe('the figures a work depicts, as stored (#2404, #2421)', () => {
  it("reads a run's list and a curator's", () => {
    expect(depictsOf({ via: 'main-subject', subjects: [GARUDA] })).toEqual({ via: 'main-subject', subjects: [GARUDA] });
    expect(depictsOf({ via: 'curator', subjects: [VISHNU, GARUDA] })).toEqual({ via: 'curator', subjects: [VISHNU, GARUDA] });
  });

  it("keeps a curator's empty list as their word that the work shows no named figure, and a run's as none", () => {
    expect(depictsOf({ via: 'curator', subjects: [] })).toEqual({ via: 'curator', subjects: [] });
    expect(depictsOf({ via: 'main-subject', subjects: [] })).toBeNull();
  });

  it('reads no dedication step as a depiction', () => {
    expect(depictsOf({ via: 'commemorates', subjects: [GARUDA] })).toBeNull();
  });

  it("finds a curator's list that names the run's figures the same", () => {
    expect(sameSubjects({ via: 'curator', subjects: [GARUDA] }, { via: 'main-subject', subjects: [GARUDA] })).toBe(true);
    expect(sameSubjects({ via: 'curator', subjects: [VISHNU, GARUDA] }, { via: 'main-subject', subjects: [GARUDA] })).toBe(false);
  });
});

// The Lady Godiva equestrian statue (Q17540305) depicts Lady Godiva (Q106077),
// and its statement names her role: equestrian (Q2730732).
const GODIVA = { item: 'Q106077', label: 'Lady Godiva', articleUrl: 'https://en.wikipedia.org/wiki/Lady_Godiva' };

describe('the form a figure is shown in (#2485)', () => {
  it('reads a stored role, tidied, and a subject without one as it always read', () => {
    expect(depictsOf({ via: 'depicts', subjects: [{ ...GODIVA, role: ' equestrian ' }] }))
      .toEqual({ via: 'depicts', subjects: [{ ...GODIVA, role: 'equestrian' }] });
    expect(depictsOf({ via: 'depicts', subjects: [GODIVA] })?.subjects[0]).not.toHaveProperty('role');
    // An empty role and one that is no text are no role.
    expect(depictsOf({ via: 'curator', subjects: [{ ...GODIVA, role: '  ' }] })?.subjects[0]).not.toHaveProperty('role');
    expect(depictsOf({ via: 'curator', subjects: [{ ...GODIVA, role: 7 }] })?.subjects[0]).not.toHaveProperty('role');
  });

  it('stores a role without the "as" the card puts before it', () => {
    expect(tidyRole('  as   women ')).toBe('women');
    expect(tidyRole('As women')).toBe('women');
    expect(tidyRole('ascetic')).toBe('ascetic');
    expect(tidyRole('   ')).toBe('');
  });

  it("never reads a curator's role as the same line as a reading without it", () => {
    const curators = { via: 'curator', subjects: [{ ...GODIVA, role: 'equestrian' }] };
    expect(sameSubjects(curators, { via: 'depicts', subjects: [GODIVA] })).toBe(false);
    expect(sameSubjects(curators, { via: 'depicts', subjects: [{ ...GODIVA, role: 'rider' }] })).toBe(false);
    expect(sameSubjects(curators, { via: 'depicts', subjects: [{ ...GODIVA, label: 'Godiva', role: 'equestrian' }] })).toBe(true);
    // Two rows stored before roles existed compare as they always did.
    expect(sameSubjects({ via: 'depicts', subjects: [GODIVA] }, { via: 'curator', subjects: [{ ...GODIVA, articleUrl: null }] })).toBe(true);
  });

  // The Neptune Fountain in Berlin (Q650657): Neptune and a triton, and four
  // women who are the rivers of Prussia. Figures stand in by name here.
  const fountain = [
    { label: 'Neptune' }, { label: 'Rhine', role: 'women' }, { label: 'Triton', role: null },
    { label: 'Elbe', role: 'women' }, { label: 'Oder', role: 'women' }, { label: 'Vistula', role: 'women' },
  ];
  const words = <T extends { label: string }>(parts: SubjectLinePart<T>[]) =>
    parts.map(part => ('text' in part ? part.text : part.subject.label)).join('');

  it('groups the figures by role, those without one first, then each role as its first figure comes', () => {
    expect(subjectGroups(fountain).map(group => [group.role, group.subjects.map(subject => subject.label)])).toEqual([
      [null, ['Neptune', 'Triton']],
      ['women', ['Rhine', 'Elbe', 'Oder', 'Vistula']],
    ]);
    expect(subjectGroups([])).toEqual([]);
  });

  it('words the line with each role after its figures', () => {
    expect(words(subjectLineParts(fountain))).toBe('Neptune, Triton; Rhine, Elbe, Oder and Vistula as women');
    expect(words(subjectLineParts([{ label: 'Lady Godiva', role: 'equestrian' }]))).toBe('Lady Godiva as equestrian');
    expect(words(subjectLineParts([{ label: 'Rhine', role: 'women' }, { label: 'Elbe', role: 'women' }]))).toBe('Rhine and Elbe as women');
    // A line without roles reads as it always has.
    expect(words(subjectLineParts<{ label: string; role?: string }>([{ label: 'Neptune' }, { label: 'Triton' }, { label: 'Medusa' }]))).toBe('Neptune, Triton, Medusa');
  });
});

describe("the name of a famous person's place (ADR-0281)", () => {
  const life = (label: string, acts?: LifeAct[], near = false) => ({ label, acts, near });

  it.each([
    ['Birthplace of Franz Schubert', [life('Franz Schubert', ['born'])]],
    ['Near the birthplace of Charles Dickens', [life('Charles Dickens', ['born'], true)]],
    ['Where Albert Einstein lived', [life('Albert Einstein', ['lived'])]],
    ['Where Elin Pelin lived, worked and died', [life('Elin Pelin', ['died', 'worked', 'lived'])]],
    ['Where John Cockcroft was born and lived', [life('John Cockcroft', ['born', 'lived'])]],
    ['Near where Ada Lovelace lived', [life('Ada Lovelace', ['lived'], true)]],
    ['A place in the life of J. Robert Oppenheimer', [life('J. Robert Oppenheimer', [])]],
    ['A place in the life of J. Robert Oppenheimer', [life('J. Robert Oppenheimer')]],
    ['Where A and B lived', [life('A', ['lived']), life('B', ['lived'])]],
    ['Birthplace of A and B', [life('A', ['born']), life('B', ['born'])]],
    ['Where A and B were born and lived', [life('A', ['born', 'lived']), life('B', ['born', 'lived'])]],
    ['Where A lived and where B died', [life('A', ['lived']), life('B', ['died'])]],
    ['Where A and C lived and near where B died', [life('A', ['lived']), life('B', ['died'], true), life('C', ['lived'])]],
    ['Where A lived and a place in the life of B', [life('A', ['lived']), life('B')]],
  ])('is "%s"', (name, lives) => {
    expect(lifePlaceName(lives)).toBe(name);
  });

  it('is none where nobody is named, and names no plaque and no house', () => {
    expect(lifePlaceName([])).toBeNull();
    for (const act of LIFE_ACTS) expect(lifePlaceName([life('A', [act])])).not.toMatch(/plaque|house|home/i);
  });

  it('finds every name it makes, whatever the acts, however many people and near or at', () => {
    const acts = Array.from({ length: 2 ** LIFE_ACTS.length }, (_, bits) => LIFE_ACTS.filter((_act, i) => bits & (1 << i)));
    for (const done of acts) {
      for (const near of [false, true]) {
        const one = life('Zoë Akins', done, near);
        for (const lives of [[one], [one, life('B', done, near)], [one, life('B', ['died'])]]) {
          expect(isMadeOfLives(lifePlaceName(lives)!)).toBe(true);
        }
      }
    }
  });

  it.each([
    'Woolsthorpe Manor', "Wesley's Chapel", 'Mozart Residence', "Goethe's Birthplace", 'Where the Wild Things Are Playground',
    'The Birthplace of Aviation Museum', 'Einstein Lived Here', 'Birthplace of ',
  ])('does not take "%s" for one', name => {
    expect(isMadeOfLives(name)).toBe(false);
  });

  it('puts the own name of a place in brackets after what happened there', () => {
    expect(nameInLives('Woolsthorpe Manor', [life('Isaac Newton', ['born'])])).toBe('Birthplace of Isaac Newton (Woolsthorpe Manor)');
    expect(nameInLives('Mozart Residence', [life('Wolfgang Amadeus Mozart', ['lived', 'worked']), life('Leopold Mozart', ['died'])]))
      .toBe('Where Wolfgang Amadeus Mozart lived and worked and where Leopold Mozart died (Mozart Residence)');
  });

  it('leaves alone a name made of lives, whichever lives it was made of, and a place nobody is named at', () => {
    expect(nameInLives('Where Elin Pelin lived', [life('Elin Pelin', ['lived', 'died'])])).toBe('Where Elin Pelin lived');
    expect(nameInLives('Woolsthorpe Manor', [])).toBe('Woolsthorpe Manor');
  });
});
