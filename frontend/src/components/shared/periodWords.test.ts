import { describe, expect, it } from 'vitest';
import { formatApproximateDate } from '../../utils/dateFormat';
import { madeWords, periodDateWords, placeDateRows, standingRows, type Period, type PeriodDate } from './periodWords';

const on = (year: number, rest: Partial<PeriodDate> = {}): PeriodDate =>
  ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null, ...rest });

describe('standingRows', () => {
  it('reads the Cathedral of Christ the Saviour: built 1883, destroyed on 5 December 1931 (in the reader\'s locale), rebuilt 2000', () => {
    const periods: Period[] = [
      { from: on(1883), ended: true, until: on(1931, { month: 12, day: 5 }), ending: 'destroyed' },
      { from: on(2000), ended: false, until: null, ending: null },
    ];
    expect(standingRows(periods)).toMatchObject([
      { label: 'Built', when: '1883' },
      { label: 'Destroyed', when: formatApproximateDate({ year: 1931, month: 12, day: 5 }) },
      { label: 'Rebuilt', when: '2000' },
    ]);
  });

  it('reads a kind\'s standing as opened and closed, and an end with no date as "No date"', () => {
    expect(standingRows([{ from: on(2021), ended: true, until: null, ending: 'closed' }], 'kind'))
      .toEqual([{ label: 'Opened', when: '2021' }, { label: 'Closed', when: 'No date' }]);
  });

  it('reads the Gemäldegalerie\'s founding as founded, not built (#3105)', () => {
    expect(standingRows([{ from: on(1830), ended: false, until: null, ending: null }], 'founding'))
      .toEqual([{ label: 'Founded', when: '1830' }]);
  });
});

describe('placeDateRows (#3174)', () => {
  const open = (from: PeriodDate): Period => ({ from, ended: false, until: null, ending: null });
  const opened = (year: number) => on(year, { opening: true });

  it('says a start stated as an opening opened, and names the period whose start a curator may word (#3355)', () => {
    const shard = open(opened(2012));
    expect(placeDateRows([shard], null)).toEqual([{ label: 'Opened', when: '2012', starts: shard }]);
    expect(placeDateRows([open(opened(1902))], opened(1902))).toEqual([{ label: 'Opened', when: '1902' }]);
    // A century is when it was built, which no word changes; a building older than its museum was built then.
    const century = open(on(400, { span: 'century' }));
    expect(placeDateRows([century], null)).toEqual([{ label: 'Built', when: periodDateWords(century.from!) }]);
    expect(placeDateRows([open(opened(1563))], on(1887))).toEqual([{ label: 'Founded', when: '1887' }, { label: 'Built', when: '1563' }]);
  });

  it('reads the Gemäldegalerie, standing from its founding, as founded 1830 and never also built 1830', () => {
    expect(placeDateRows([open(on(1830))], on(1830))).toEqual([{ label: 'Founded', when: '1830' }]);
  });

  it('says when a museum founded earlier came to this building, since or from', () => {
    expect(placeDateRows([open(on(1998))], on(1830))).toEqual([
      { label: 'Founded', when: '1830' }, { label: 'In this building since', when: '1998' },
    ]);
    expect(placeDateRows([{ from: on(1998), ended: true, until: on(2020), ending: null }], on(1830))).toEqual([
      { label: 'Founded', when: '1830' }, { label: 'In this building from', when: '1998' }, { label: 'Ended', when: '2020' },
    ]);
  });

  it('keeps a building older than the founding as built, and a place with no founding as its standing alone', () => {
    // The Uffizi's building of 1560, beside a gallery founded in 1581.
    expect(placeDateRows([open(on(1560))], on(1581))).toEqual([{ label: 'Founded', when: '1581' }, { label: 'Built', when: '1560' }]);
    expect(placeDateRows([open(on(1560))], null)).toMatchObject([{ label: 'Built', when: '1560' }]);
  });
});

describe('periodDateWords', () => {
  it('says a span as one, an approximate date with "c." and a year before the common era with "BC"', () => {
    expect(periodDateWords(on(1880, { span: 'decade' }))).toBe('1880s');
    expect(periodDateWords(on(1150, { span: 'century' }))).toBe('12th century');
    expect(periodDateWords(on(-226))).toBe('226 BC');
    expect(periodDateWords(on(-9999, { span: 'millennium', circa: true }))).toBe('c. 10th millennium BC');
  });

  it('reads a place\'s date by the same words as a work\'s: a decade it does not open as about, a year under 1000 with AD', () => {
    // A place built in 1503, stated to the decade, is "about 1503", never "1500s" (the whole 16th century to a reader);
    // a circa on it adds nothing to "about".
    expect(periodDateWords(on(1503, { span: 'decade' }))).toBe('about 1503');
    expect(periodDateWords(on(1503, { span: 'decade', circa: true }))).toBe('about 1503');
    expect(periodDateWords(on(-450, { span: 'decade' }))).toBe('about 450 BC');
    expect(periodDateWords(on(200))).toBe('AD 200');
    expect(periodDateWords(on(200, { span: 'century' }))).toBe('2nd century');
    expect(periodDateWords(on(-12000, { span: 'millennium' }))).toBe('about 12,000 BC');
  });
});

describe('madeWords', () => {
  it('says when a work was made as precisely as its source states it, never more (#2651)', () => {
    // The Rosetta Stone's kind of date, a year; a bronze dated to its century; the Borghese Gladiator, about 100 BC.
    expect(madeWords(on(1503))).toBe('1503');
    expect(madeWords(on(1550, { span: 'century' }))).toBe('16th century');
    expect(madeWords(on(-100, { circa: true }))).toBe('about 100 BC');
    expect(madeWords(on(1830, { month: 10 }))).toBe(formatApproximateDate({ year: 1830, month: 10, day: null }));
    expect(madeWords(null)).toBeNull();
  });

  it('says a range by its two ends, and a day in one as a place\'s day (#3354)', () => {
    expect(madeWords({ ...on(1494), until: on(1498) })).toBe('1494–1498');
    expect(madeWords({ ...on(-150), until: on(-125) })).toBe('150–125 BC');
    expect(madeWords({ ...on(1830, { month: 10 }), until: on(1831) }))
      .toBe(`${formatApproximateDate({ year: 1830, month: 10, day: null })} – 1831`);
  });

  it('reads the named works as a guidebook writes them, claiming no more than the source', () => {
    // 1503, stated to the decade.
    expect(madeWords(on(1503, { span: 'decade' }))).toBe('about 1503');
    // The Discobolus: 450 BC, stated to the decade; "450s BC" would run backwards.
    expect(madeWords(on(-450, { span: 'decade' }))).toBe('about 450 BC');
    // The Great Wave off Kanagawa: 1830, stated to the decade it opens.
    expect(madeWords(on(1830, { span: 'decade' }))).toBe('1830s');
    // The Antinous Farnese: 200, stated to its century, reads the century; a year
    // under 1000 alone carries AD, so it is not read beside "200 BC" as the same.
    expect(madeWords(on(200, { span: 'century' }))).toBe('2nd century');
    expect(madeWords(on(200))).toBe('AD 200');
    expect(madeWords(on(-200))).toBe('200 BC');
    // The Clacton Spear: 400,000 BC, stated to a hundred thousand years, read here as the run reads it.
    expect(madeWords(on(-400000, { span: 'millennium' }))).toBe('about 400,000 BC');
    expect(madeWords(on(-400000, { span: 'millennium', circa: true }))).toBe('about 400,000 BC');
  });
});
