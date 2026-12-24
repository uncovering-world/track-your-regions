import { describe, expect, it } from 'vitest';
import type { Experience, NoLongerExperience, NotYetExperience } from '../../api/experiences';
import { sectionRows } from '../shared/sectionMarks';
import { noLongerSections } from './noLongerRows';
import { sectionsLead } from './utils';

const place = (id: number, name: string, kindId: number, kindName: string): Experience =>
  ({ id, name, kind_id: kindId, kind_name: kindName, kind_priority: kindId } as Experience);
const ended = (row: Experience, keptOutside = false): NoLongerExperience => ({
  ...row,
  no_longer: { cause: keptOutside ? 'delisted' : 'place', ending: null, until: null, tickable: true, kept_outside: keptOutside },
} as NoLongerExperience);

// Dublin: Nelson's Pillar stood until 1966.
const PILLAR = ended(place(2, "Nelson's Pillar", 6, 'Monuments & memorials'));
// The United Kingdom: Liverpool, delisted in 2021.
const LIVERPOOL = ended(place(3, 'Liverpool – Maritime Mercantile City', 1, 'World Heritage Sites'), true);

describe("a kind's section in the region list", () => {
  it('heads each kind by whether its list is kept outside the catalogue', () => {
    const sections = noLongerSections([PILLAR, LIVERPOOL], new Set());
    expect(sections.get('Monuments & memorials')).toMatchObject([{ heading: 'No longer there', count: 1, open: false }]);
    expect(sections.get('World Heritage Sites')).toMatchObject([{ heading: 'No longer listed', count: 1, open: false }]);
  });

  it('lists its places by the name the kind calls them (ADR-0281)', () => {
    const famous = (id: number, name: string, placeName?: string) => ended({
      ...place(id, name, 11, "Famous people's places"), kinds: [{ kind_id: 11, place_name: placeName }],
    } as unknown as Experience);
    const rows = [famous(7, 'Franz Kafka: lived here'), famous(8, 'Zum Elephanten', 'A: born here (Zum Elephanten)')];
    expect(noLongerSections(rows, new Set()).get("Famous people's places")![0].places.map(row => row.id)).toEqual([8, 7]);
  });
});

// The United Kingdom's World Heritage Sites as of 2023 (#2653): Liverpool struck off in 2021, the Flow Country
// inscribed in 2024.
const notYet = (row: Experience, year: number): NotYetExperience => ({
  ...row, not_yet: { extension: false, from: { year, month: null, day: null, span: null, circa: false } },
} as NotYetExperience);
const FLOW = notYet(place(4, 'The Flow Country', 1, 'World Heritage Sites'), 2024);

describe("a kind's sections in a list read as of a past year", () => {
  it('holds what is no longer listed, then what is not yet listed, each opened on its own', () => {
    const rows = sectionRows({ noLonger: [LIVERPOOL], notYet: [FLOW] });
    const sections = noLongerSections(rows, new Set(['1:not-yet']), 2023);
    expect(sections.get('World Heritage Sites')?.map(section => [section.heading, section.open, section.info])).toEqual([
      ['No longer listed', false, 'Sites UNESCO delisted, or listed under another site. Opening this shows them on the map.'],
      ['Not yet listed', true, 'Sites UNESCO listed here after 2023. Opening this shows them on the map.'],
    ]);
  });

  it('says nothing above a kind that listed none then and holds only what ended, nor above today\'s', () => {
    expect(sectionsLead(1980, 0, [{ section: 'no-longer' }])).toBeNull();
    expect(sectionsLead(null, 0, [{ section: 'not-yet' }])).toBeNull();
    expect(sectionsLead(1980, 2, [{ section: 'not-yet' }])).toBeNull();
    expect(sectionsLead(1980, 0, [{ section: 'no-longer' }, { section: 'not-yet' }])).toBe(
      'None was listed here in 1980. Those listed later are below.');
  });
});
