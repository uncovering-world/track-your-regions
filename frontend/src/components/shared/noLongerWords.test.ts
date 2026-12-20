import { describe, expect, it } from 'vitest';
import type { NoLongerMark, PlaceTime } from '../../api/experiences';
import { formatApproximateDate } from '../../utils/dateFormat';
import { datesLine, noLongerSectionWords, noLongerWords, ruinLabel, ruinSentence, workLeftWords } from './noLongerWords';

type Day = NonNullable<NoLongerMark['until']>;
const on = (year: number, rest: Partial<Day> = {}): Day => ({ year, month: null, day: null, span: null, circa: false, ...rest });
const mark = (rest: Partial<NoLongerMark>): NoLongerMark =>
  ({ cause: 'place', ending: null, until: null, tickable: true, kept_outside: false, ...rest });
const period = (from: Day | null, until: Day | null, ending: PlaceTime['stood'][number]['ending'] = null, ended = until !== null) =>
  ({ from, ended, until, ending });
const noTime: PlaceTime = { stood: [], sited: [], used: [], founded: null, ruined: [], kinds: [] };
const kindNames = new Map([[2, 'Art Museums'], [6, 'Monuments & memorials']]);

describe('noLongerWords', () => {
  it('reads Machu Picchu as of 1980 as inscribed in 1983, and a list of another kind as naming it (#2653)', () => {
    const notYet = { cause: 'not-yet' as const, from: on(1983, { month: 12, day: 9 }), tickable: true as const, kept_outside: true as const };
    expect(noLongerWords(notYet, 1, 'World Heritage Sites')).toEqual({
      label: 'Inscribed in 1983', title: `UNESCO inscribed it on ${formatApproximateDate({ year: 1983, month: 12, day: 9 })}.`,
    });
    expect(noLongerWords({ ...notYet, from: on(1983) }, 2, 'Art Museums')).toEqual({
      label: 'Listed in 1983', title: 'Its list named it in 1983.',
    });
  });

  it("heads what was not yet listed with the year read, after what is no longer (#2653)", () => {
    expect(noLongerSectionWords(true, 1, 'not-yet', 1980)).toEqual({
      heading: 'Not yet listed', info: 'Sites UNESCO listed after 1980. Opening this shows them on the map.',
    });
  });

  it("reads Nelson's Pillar: destroyed in 1966 on the chip, on 8 March 1966 in the tooltip", () => {
    const words = noLongerWords(mark({ ending: 'destroyed', until: on(1966, { month: 3, day: 8 }) }), 6, 'Monuments & memorials');
    expect(words).toEqual({
      label: 'Destroyed in 1966',
      title: `Destroyed on ${formatApproximateDate({ year: 1966, month: 3, day: 8 })}.`,
    });
  });

  it('reads Liverpool as UNESCO delisting it', () => {
    const words = noLongerWords(
      mark({ cause: 'delisted', until: on(2021, { month: 7, day: 21 }), kept_outside: true }), 1, 'World Heritage Sites',
    );
    expect(words).toEqual({
      label: 'Delisted in 2021',
      title: `UNESCO delisted it on ${formatApproximateDate({ year: 2021, month: 7, day: 21 })}.`,
    });
  });

  it('reads Château de Chambord, taken into the Loire Valley, as merged and never as delisted (#2838)', () => {
    const words = noLongerWords(mark({ cause: 'delisted', ending: 'dropped', until: on(2000), kept_outside: true }), 1, 'World Heritage Sites');
    expect(words).toEqual({ label: 'Merged in 2000', title: 'UNESCO has listed it as part of another site since 2000.' });
    expect(`${words.label} ${words.title}`).not.toMatch(/delisted/i);
  });

  it('says around in the tooltip where the chip of a merge says around', () => {
    const words = noLongerWords(mark({ cause: 'delisted', ending: 'dropped', until: on(2000, { circa: true }), kept_outside: true }), 1, 'World Heritage Sites');
    expect(words).toEqual({ label: 'Merged around 2000', title: 'UNESCO has listed it as part of another site since around 2000.' });
  });

  it('reads a listing dropped on a kind whose list the catalogue keeps as struck off, never as merged', () => {
    // A curator's removal on such a kind ends the listing dropped (closeListing), with no other entry behind it.
    const words = noLongerWords(mark({ cause: 'delisted', ending: 'dropped', until: on(2023), kept_outside: false }), 2, 'Art Museums');
    expect(words).toEqual({ label: 'Delisted in 2023', title: 'Its list struck it off in 2023.' });
  });

  it('reads Liverpool, whose listing ended delisted, as UNESCO delisting it (#2838)', () => {
    const words = noLongerWords(
      mark({ cause: 'delisted', ending: 'delisted', until: on(2021, { month: 7, day: 21 }), kept_outside: true }), 1, 'World Heritage Sites',
    );
    expect(words.label).toBe('Delisted in 2021');
  });

  it('reads Frick Madison as closed as an art museum', () => {
    const words = noLongerWords(mark({ cause: 'kind', ending: 'closed', until: on(2024, { month: 3, day: 3 }) }), 2, 'Art Museums');
    expect(words).toEqual({
      label: 'Closed in 2024',
      title: `Closed as an art museum on ${formatApproximateDate({ year: 2024, month: 3, day: 3 })}.`,
    });
  });

  it("reads Old St. Peter's, an end with no word for how, as stood until 1505", () => {
    expect(noLongerWords(mark({ until: on(1505), tickable: false }), 4, 'Places of worship'))
      .toEqual({ label: 'Stood until 1505', title: 'Stood until 1505.' });
  });

  it('writes a span as one and circa as around', () => {
    const words = noLongerWords(mark({ until: on(-7000, { span: 'millennium', circa: true }) }), 5, 'Archaeology');
    expect(words.label).toBe('Stood until around the 7th millennium BC');
  });

  it('says so where the end has no date', () => {
    expect(noLongerWords(mark({ ending: 'demolished' }), 6, 'Monuments & memorials'))
      .toEqual({ label: 'Demolished', title: 'Demolished. The date is not known.' });
  });
});

describe('noLongerSectionWords', () => {
  it('heads a list kept outside the catalogue "No longer listed", any other "No longer there"', () => {
    expect(noLongerSectionWords(true, 1)).toEqual({
      heading: 'No longer listed', info: 'Sites UNESCO delisted, or listed under another site. Opening this shows them on the map.',
    });
    expect(noLongerSectionWords(false, 6)).toEqual({
      heading: 'No longer there', info: 'Places that stood here once. Opening this shows them on the map.',
    });
  });
});

describe('datesLine', () => {
  it('shows nothing where the place holds no period: Liverpool', () => {
    expect(datesLine(noTime, kindNames)).toBeNull();
    expect(datesLine(undefined, kindNames)).toBeNull();
  });

  it('reads the Cathedral of Christ the Saviour: both of its periods', () => {
    const time: PlaceTime = {
      ...noTime,
      stood: [
        period(on(1883), on(1931, { month: 12, day: 5 }), 'destroyed'),
        period(on(2000, { month: 8, day: 19 }), null),
      ],
    };
    expect(datesLine(time, kindNames)).toBe(
      `Built in 1883. Destroyed on ${formatApproximateDate({ year: 1931, month: 12, day: 5 })}.`
      + ` Rebuilt on ${formatApproximateDate({ year: 2000, month: 8, day: 19 })}.`,
    );
  });

  it('reads Göbekli Tepe in millennia', () => {
    const time: PlaceTime = {
      ...noTime,
      stood: [period(on(-9500, { span: 'millennium', circa: true }), null)],
      used: [period(null, on(-6500, { span: 'millennium' }))],
    };
    expect(datesLine(time, kindNames)).toBe('Built around the 10th millennium BC. In use until the 7th millennium BC.');
  });

  it('names the Gemäldegalerie\'s 1830 a founding, not a building date (#3105)', () => {
    const time: PlaceTime = { ...noTime, founded: on(1830), stood: [period(on(1830), null)] };
    expect(datesLine(time, kindNames)).toBe('Founded in 1830.');
  });

  it('says since when a museum founded elsewhere is in its building, where its standing starts later (#3105)', () => {
    const time: PlaceTime = { ...noTime, founded: on(1830), stood: [period(on(1998), null)] };
    expect(datesLine(time, kindNames)).toBe('Founded in 1830. In this building since 1998.');
    const around: PlaceTime = { ...noTime, founded: on(1830), stood: [period(on(1890, { circa: true }), null)] };
    expect(datesLine(around, kindNames)).toBe('Founded in 1830. In this building since around 1890.');
  });

  it('says from when, not since, where the museum\'s first building ended, and goes on to its rebuilding (#3105)', () => {
    const time: PlaceTime = {
      ...noTime, founded: on(1830), stood: [period(on(1998), on(2000), 'destroyed'), period(on(2010), null)],
    };
    expect(datesLine(time, kindNames)).toBe('Founded in 1830. In this building from 1998. Destroyed in 2000. Rebuilt in 2010.');
    const around: PlaceTime = { ...noTime, founded: on(1830), stood: [period(on(1890, { circa: true }), on(1945), 'destroyed')] };
    expect(datesLine(around, kindNames)).toBe('Founded in 1830. In this building from around 1890. Destroyed in 1945.');
  });

  it('keeps a building older than the museum as its building\'s date, never as an arrival (#3105)', () => {
    const time: PlaceTime = { ...noTime, founded: on(1830), stood: [period(on(1700), null)] };
    expect(datesLine(time, kindNames)).toBe('Founded in 1830. Built in 1700.');
    // A building known to its century may be older than an 1890 founding or not: no arrival is read into it.
    const century: PlaceTime = { ...noTime, founded: on(1890), stood: [period(on(1900, { span: 'century' }), null)] };
    expect(datesLine(century, kindNames)).toBe('Founded in 1890. Built in the 19th century.');
  });

  it('reads the Kaiser-Wilhelm-Gedächtniskirche in ruins since its bombing, after its end of use (#3135)', () => {
    const time: PlaceTime = {
      ...noTime,
      stood: [period(on(1895), null)],
      used: [period(null, on(1943))],
      ruined: [period(on(1943, { month: 11, day: 22 }), null)],
    };
    expect(datesLine(time, kindNames)).toBe(
      `Built in 1895. In use until 1943. In ruins since ${formatApproximateDate({ year: 1943, month: 11, day: 22 })}.`,
    );
  });

  it('reads a ruin that ended, one whose start is not known, and one that only ended (#3135)', () => {
    // The Church of Our Lady in Dresden, rebuilt by 2005; the Parthenon, in ruins since a day not known.
    expect(ruinSentence(period(on(1945), on(2005)))).toBe('In ruins from 1945 until 2005.');
    expect(ruinSentence(period(null, null))).toBe('In ruins.');
    expect(ruinSentence(period(null, on(1953)))).toBe('In ruins until 1953.');
    expect(ruinSentence(period(null, null, null, true))).toBe('Once in ruins.');
    expect(ruinSentence(period(on(1540, { circa: true }), null))).toBe('In ruins since around 1540.');
  });

  it('says "about" once, and no "the", of a span that reads about its year (#3135)', () => {
    // The Odeon of Herodes Atticus, sacked in the decade of 267 by a source's reading, rebuilt by 1953.
    const sacked = on(267, { span: 'decade', circa: true });
    expect(ruinSentence(period(sacked, on(1953)))).toBe('In ruins from about AD 267 until 1953.');
    expect(ruinSentence(period(on(161), sacked))).toBe('In ruins from AD 161 until about AD 267.');
    expect(noLongerWords(mark({ ending: 'destroyed', until: sacked }), 5, 'Archaeology').title)
      .toBe('Destroyed in about AD 267.');
    expect(ruinSentence(period(on(1880, { span: 'decade', circa: true }), null))).toBe('In ruins since around the 1880s.');
  });

  it("reads Frick Madison's standing as an art museum", () => {
    const time: PlaceTime = { ...noTime, kinds: [{ kind_id: 2, periods: [period(on(2021), on(2024, { month: 3, day: 3 }), 'closed')] }] };
    expect(datesLine(time, kindNames)).toBe(
      `Opened as an art museum in 2021. Closed on ${formatApproximateDate({ year: 2024, month: 3, day: 3 })}.`,
    );
  });
});

describe('workLeftWords', () => {
  const left = (ending: 'moved' | 'stolen' | 'lost' | 'destroyed' | null, until: Day | null) => ({ ending, until, tickable: true });

  it('reads the Concert, gone from the Gardner since the theft of 18 March 1990: missing since 1990', () => {
    const words = workLeftWords(left('lost', on(1990, { month: 3, day: 18 })));
    expect(words.label).toBe('Missing since 1990');
    expect(words.title).toBe(`Missing since ${formatApproximateDate({ year: 1990, month: 3, day: 18 })}. Where it went is not known.`);
  });

  it('keeps an approximate end approximate: missing since around 1945', () => {
    const words = workLeftWords(left('lost', { ...on(1945), circa: true }));
    expect(words.label).toBe('Missing since around 1945');
    expect(words.title).toBe('Missing since around 1945. Where it went is not known.');
  });

  it('reads Guernica at MoMA as moved away in 1981, and a theft as stolen', () => {
    expect(workLeftWords(left('moved', on(1981))).label).toBe('Moved away in 1981');
    expect(workLeftWords(left('stolen', on(1911))).label).toBe('Stolen in 1911');
    expect(workLeftWords(left('destroyed', on(1945))).label).toBe('Destroyed in 1945');
  });

  it('reads an end its source does not explain as here until the year', () => {
    expect(workLeftWords(left(null, on(1897))).label).toBe('Here until 1897');
  });
});

describe('ruinLabel (#3135)', () => {
  const day = (year: number, rest: Partial<{ month: number; day: number; span: 'decade' | 'century' | 'millennium'; circa: boolean }> = {}) =>
    ({ year, month: rest.month ?? null, day: rest.day ?? null, span: rest.span ?? null, circa: rest.circa ?? false });
  const line = (from: ReturnType<typeof day>) => ruinSentence({ from, ended: false, until: null, ending: null });

  it('says the year a ruin began, whatever day the dates line holds', () => {
    expect(ruinLabel({ since: day(1943, { month: 11, day: 22 }) })).toBe('In ruins since 1943');
    expect(ruinLabel({ since: null })).toBe('In ruins');
    expect(ruinLabel({ since: day(-146) })).toBe('In ruins since 146 BC');
  });

  it('words an approximate or spanned start as the dates line does', () => {
    // "c." on the chip and "around" on the line would say one date two ways.
    for (const since of [day(1700, { circa: true }), day(1150, { span: 'century', circa: true }), day(1880, { span: 'decade' })]) {
      expect(`${ruinLabel({ since })}.`).toBe(line(since));
    }
    expect(ruinLabel({ since: day(1700, { circa: true }) })).toBe('In ruins since around 1700');
  });
});
