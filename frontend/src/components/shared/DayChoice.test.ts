import { describe, expect, it } from 'vitest';
import { chosenDay, dayWords, NOTHING_TYPED } from './DayChoice';

const LIVERPOOL_ENDED = { year: 2021, month: 7, day: 21 };
const typed = (year: string, month = '', day = '', era: 'AD' | 'BC' = 'AD') => ({ year, month, day, era });

describe('chosenDay', () => {
  it('sends the source\'s day, none where it is not known, and a typed day only once it is one', () => {
    expect(chosenDay('source', LIVERPOOL_ENDED, NOTHING_TYPED)).toEqual(LIVERPOOL_ENDED);
    expect(chosenDay('unknown', LIVERPOOL_ENDED, NOTHING_TYPED)).toBeNull();
    expect(chosenDay('other', null, NOTHING_TYPED)).toBeUndefined();
    // The Dresden Elbe Valley: Wikidata gives the year alone.
    expect(chosenDay('other', null, typed('2009'))).toEqual({ year: 2009, month: null, day: null });
    expect(chosenDay('other', null, typed('2021', '7', '21'))).toEqual(LIVERPOOL_ENDED);
    // A day with no month is not kept, and a day past the 31st is not one.
    expect(chosenDay('other', null, typed('2021', '', '21'))).toEqual({ year: 2021, month: null, day: null });
    expect(chosenDay('other', null, typed('2021', '7', '32'))).toBeUndefined();
    // A day the month does not have, the leap day of a common year, and a day still ahead.
    expect(chosenDay('other', null, typed('2021', '2', '31'))).toBeUndefined();
    expect(chosenDay('other', null, typed('2021', '2', '29'))).toBeUndefined();
    expect(chosenDay('other', null, typed('2020', '2', '29'))).toEqual({ year: 2020, month: 2, day: 29 });
    expect(chosenDay('other', null, typed('2999'))).toBeUndefined();
  });

  it('reads a year before the common era as negative: the Colossus of Rhodes fell in 226 BC', () => {
    expect(chosenDay('other', null, typed('226', '', '', 'BC'))).toEqual({ year: -226, month: null, day: null });
    expect(dayWords({ year: -226, month: null, day: null })).toBe('226 BC');
    expect(dayWords({ year: 1966, month: null, day: null })).toBe('1966');
  });
});

/**
 * The components that ask a curator for a day in a form of their own, `PeriodDialog` aside, each with
 * why it is not that one form (ADR-0302). A component goes from the list when its fact moves; a new
 * dated fact is drawn by `DatedFactRows`.
 */
const DAYS_ASKED_APART: Readonly<Record<string, string>> = {
  'components/shared/PlaceDatesSection.tsx': 'Owed by #3353: when and how a place, or its time in a kind, ended',
  'components/shared/FoundingEdit.tsx': 'Owed by #3353: when an institution was founded',
  'components/shared/KindStarts.tsx': 'Owed by #3353: when a place became what a kind offers it as',
  'components/curation/parts/PartListing.tsx': "Owed by #3353: a part's listing",
  'components/shared/PastPositionsRows.tsx': 'A past position is a point on the map with its days (#2893)',
  'components/shared/WorkCorrection.tsx': 'When a work was made is one date of the work, not periods of the place (#2651)',
  'components/curation/GoneQuestion.tsx': 'A review card: whether a place is gone (ADR-0217)',
  'components/curation/HeldPeriodCard.tsx': 'A review card: the dates a run held back (ADR-0217)',
  'components/curation/HeritageMissing.tsx': 'A review card: whether a site left the World Heritage List (ADR-0217)',
  'components/curation/PastPositionQuestion.tsx': 'A review card: whether a place stood at an earlier site (#2893)',
  'components/curation/UsesQuestion.tsx': 'A review card: the uses a source reads (#3133)',
};

/** The components that draw a `DayChoice` in a form of their own. */
const ownDayForms = (sources: Readonly<Record<string, string>>): string[] => Object.keys(sources)
  .filter((path) => /<DayChoice\b/.test(sources[path]) && !path.endsWith('/PeriodDialog.tsx')).sort();

describe('a dated fact of a place is edited in one form (#3353, ADR-0302)', () => {
  const SOURCES = Object.fromEntries(
    Object.entries(import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }))
      .map(([path, text]) => [path.replace(/^\/src\//, ''), text]),
  );

  it('and any other component that asks for a day is named with its reason', () => {
    expect(SOURCES['components/shared/PeriodDialog.tsx']).toMatch(/<DayChoice\b/);
    expect(ownDayForms(SOURCES), 'a new dated fact is an entry of DATED_FACT_WORDS, not a form of its own').toEqual(Object.keys(DAYS_ASKED_APART).sort());
    expect(Object.values(DAYS_ASKED_APART).filter((reason) => !/ADR-\d{4}|#\d+/.test(reason)), 'a reason cites its ADR or issue').toEqual([]);
  });

  it('finds a component that edits one dated fact alone', () => {
    expect(ownDayForms({
      'components/shared/ConsecrationEdit.tsx': 'return <DayChoice label="Consecrated on" offer={null} />;',
      'components/shared/PeriodDialog.tsx': 'return <DayChoice label={words.since} />;',
      'components/shared/PlaceKinds.tsx': 'return <Stack />;',
    })).toEqual(['components/shared/ConsecrationEdit.tsx']);
  });
});
