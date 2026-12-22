import { describe, expect, it } from 'vitest';
import {
  commemoratesOf, depictsOf, isMadeOfLives, LIFE_ACTS, lifePlaceName, nameInLives, placeInSentence, sameSubjects, subjectGroups, subjectLineParts, tidyRole, titleParts, type LifeAct, type SubjectLinePart,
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

  it('reads who somebody was, no key where nobody said, and asks nothing of a changed word (#3363)', () => {
    const read = (description: unknown) => commemoratesOf({ via: 'map-subject', subjects: [{ ...MININ, description }] })?.subjects[0];
    expect(read('merchant from Nizhny Novgorod')).toEqual({ ...MININ, description: 'merchant from Nizhny Novgorod' });
    for (const none of [null, '  ', 7]) expect(read(none)).toEqual(MININ);
    expect(sameSubjects({ via: 'map-subject', subjects: [{ ...MININ, description: 'merchant' }] }, { via: 'map-subject', subjects: [MININ] })).toBe(true);
  });

  it('reads what a person did at their marker, off the marker or from a curator (ADR-0279)', () => {
    const elinPelin = { item: 'Q357980', label: 'Elin Pelin', articleUrl: null, readFrom: 'map-tag' };
    const read = (over: object) => commemoratesOf({ via: 'map-subject', subjects: [{ ...elinPelin, ...over }] })?.subjects[0];
    expect(read({ acts: ['died', 'married', 'lived'] })).toEqual({ ...elinPelin, acts: ['lived', 'died'], near: false });
    expect(read({ acts: ['lived'], near: true })).toMatchObject({ near: true });
    // A photo says it of a marker with no words.
    expect(read({ readFrom: 'photo', acts: ['lived'] })).toMatchObject({ readFrom: 'photo', acts: ['lived'] });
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

describe("the title of a famous person's place (ADR-0289)", () => {
  const life = (label: string, acts?: LifeAct[], near = false) => ({ label, acts, near });

  it.each([
    ['Franz Schubert: born here', [life('Franz Schubert', ['born'])]],
    ['Charles Dickens: born near here', [life('Charles Dickens', ['born'], true)]],
    ['Albert Einstein: lived here', [life('Albert Einstein', ['lived'])]],
    ['Elin Pelin: lived, worked and died here', [life('Elin Pelin', ['died', 'worked', 'lived'])]],
    ['Clare of Assisi: born and lived here', [life('Clare of Assisi', ['born', 'lived'])]],
    ['Ada Lovelace: lived near here', [life('Ada Lovelace', ['lived'], true)]],
    ['Rigas Feraios: spent time here', [life('Rigas Feraios', [])]],
    ['Rigas Feraios: spent time here', [life('Rigas Feraios', undefined, true)]],
    ['Paul Cézanne and Paul Signac: lived and worked here', [life('Paul Cézanne', ['lived', 'worked']), life('Paul Signac', ['lived', 'worked'])]],
    ['A, B and C: born here', [life('A', ['born']), life('B', ['born']), life('C', ['born'])]],
    ['A: born here; B: lived here', [life('A', ['born']), life('B', ['lived'])]],
    ['A and C: lived here; B: died near here', [life('A', ['lived']), life('B', ['died'], true), life('C', ['lived'])]],
    ['A: lived here; B: spent time here', [life('A', ['lived']), life('B')]],
  ])('is "%s"', (name, lives) => {
    expect(lifePlaceName(lives)).toBe(name);
  });

  it('is none where nobody is named, and names no plaque and no house', () => {
    expect(lifePlaceName([])).toBeNull();
    for (const act of LIFE_ACTS) expect(lifePlaceName([life('A', [act])])).not.toMatch(/plaque|house|home/i);
  });

  it('is found, and parted into its people, whatever the acts, however many people, near or at, with an own name or none', () => {
    const acts = Array.from({ length: 2 ** LIFE_ACTS.length }, (_, bits) => LIFE_ACTS.filter((_act, i) => bits & (1 << i)));
    for (const done of acts) {
      for (const near of [false, true]) {
        const one = life('Zoë Akins', done, near);
        for (const lives of [[one], [one, life('B', done, near)], [one, life('B', ['died'])]]) {
          for (const name of [lifePlaceName(lives)!, nameInLives('Casa (Vecchia)', lives)]) {
            expect(isMadeOfLives(name)).toBe(true);
            const parts = titleParts(name)!;
            expect(parts.map(({ text }) => text).join('')).toBe(name);
            expect(parts.filter(({ person }) => person).map(({ text }) => text)).toEqual(lives.map(({ label }) => label));
          }
        }
      }
    }
  });

  it.each([
    'Birthplace of Franz Schubert', 'Near the birthplace of John Snow', 'A place in the life of Karl Marx', 'Where Elin Pelin lived, worked and died',
    'Near where Ada Lovelace lived', 'Where A and B were born and lived', 'Where A lived and where B died',
  ])('finds "%s", stored until the next run, which has no part to tell apart', name => {
    expect(isMadeOfLives(name)).toBe(true);
    expect(titleParts(name)).toBeNull();
  });

  it.each([
    'Woolsthorpe Manor', "Wesley's Chapel", 'Mozart Residence', "Goethe's Birthplace", 'Where the Wild Things Are Playground',
    'The Birthplace of Aviation Museum', 'Einstein Lived Here', 'Birthplace of ', 'Wat Pho: temple', 'Hiroshima: a city died here once',
    ': lived here', 'Franz Kafka: lived here for a year',
  ])('does not take "%s" for one', name => {
    expect(isMadeOfLives(name)).toBe(false);
    expect(titleParts(name)).toBeNull();
  });

  it('is parted at the last "and" and at no comma, which a person\'s name may hold', () => {
    expect(titleParts('Arthur Wellesley, 1st Duke of Wellington and B: lived here; C: died near here (Apsley House)')).toEqual([
      { text: 'Arthur Wellesley, 1st Duke of Wellington', person: true }, { text: ' and ', person: false }, { text: 'B', person: true },
      { text: ': lived here; ', person: false }, { text: 'C', person: true }, { text: ': died near here', person: false },
      { text: ' (Apsley House)', person: false },
    ]);
    expect(titleParts('A, B and C: born here')!.filter(({ person }) => person).map(({ text }) => text)).toEqual(['A, B', 'C']);
  });

  it('puts the own name of a place in brackets after what happened there', () => {
    expect(nameInLives('Woolsthorpe Manor', [life('Isaac Newton', ['born'])])).toBe('Isaac Newton: born here (Woolsthorpe Manor)');
    expect(nameInLives('Mozart Residence', [life('Wolfgang Amadeus Mozart', ['lived', 'worked']), life('Leopold Mozart', ['died'])]))
      .toBe('Wolfgang Amadeus Mozart: lived and worked here; Leopold Mozart: died here (Mozart Residence)');
  });

  it('leaves out an own name that is itself made of lives, in either form', () => {
    for (const name of ['Elin Pelin: lived here', 'Where Elin Pelin lived', 'Birthplace of Charles de Gaulle']) {
      expect(nameInLives(name, [life('Elin Pelin', ['lived', 'died'])])).toBe('Elin Pelin: lived and died here');
    }
  });

  it('is the own name where nobody is named at the place', () => {
    expect(nameInLives('Woolsthorpe Manor', [])).toBe('Woolsthorpe Manor');
    expect(nameInLives('Where Elin Pelin lived', [])).toBe('Where Elin Pelin lived');
  });
});

describe("a famous person's place inside a sentence (ADR-0289)", () => {
  it.each([
    ['Ada Lovelace: lived here', 'the place where Ada Lovelace lived'],
    ['Franz Schubert: born here', 'the place where Franz Schubert was born'],
    ['Elin Pelin: lived, worked and died here', 'the place where Elin Pelin lived, worked and died'],
    ['Paul Cézanne and Paul Signac: lived and worked here', 'the place where Paul Cézanne and Paul Signac lived and worked'],
    ['Jacob Grimm and Wilhelm Grimm: born and lived here', 'the place where Jacob Grimm and Wilhelm Grimm were born and lived'],
    ['Arthur Wellesley, 1st Duke of Wellington: born here', 'the place where Arthur Wellesley, 1st Duke of Wellington was born'],
    ['A: born here; B: lived here', 'the place where A was born and B lived'],
    ['A: born here; B: lived here; C: died here', 'the place where A was born, B lived and C died'],
    ['Alfred Hitchcock: born near here', 'the place near where Alfred Hitchcock was born'],
    ['A: born near here; B: lived near here', 'the place near where A was born and B lived'],
    ['A: born here; B: lived near here', 'the place where A was born and near where B lived'],
    ['Rigas Feraios: spent time here', 'the place where Rigas Feraios spent time'],
    ['Isaac Newton: born here (Woolsthorpe Manor)', 'Woolsthorpe Manor'],
  ])('words "%s" as "%s"', (title, phrase) => {
    expect(placeInSentence(title)).toBe(phrase);
  });

  it('opens a sentence with a capital', () => {
    expect(placeInSentence('Ada Lovelace: lived here', 'start')).toBe('The place where Ada Lovelace lived');
    expect(placeInSentence('Isaac Newton: born here (Woolsthorpe Manor)', 'start')).toBe('Woolsthorpe Manor');
  });

  it.each(['Pergamon Museum', 'Where Ada Lovelace lived', 'Miniatur Wunderland: a model railway here', 'de Young Museum'])('leaves "%s" as it is', (name) => {
    expect(placeInSentence(name)).toBe(name);
    expect(placeInSentence(name, 'start')).toBe(name);
  });

  it('words every title the catalogue makes, with no colon left', () => {
    for (const acts of [[], ...LIFE_ACTS.map(act => [act]), [...LIFE_ACTS]]) {
      for (const near of [false, true]) {
        const title = lifePlaceName([{ label: 'A', acts, near }, { label: 'B', acts: ['died'] }])!;
        expect(placeInSentence(title)).toMatch(/^the place (near )?where A [a-z, ]+B[a-z ]* died$|^the place where A and B died$/);
      }
    }
  });
});
