import { describe, expect, it } from 'vitest';
import type { Experience, NoLongerExperience, NotYetExperience } from '../../api/experiences';
import { sectionRows } from '../shared/sectionMarks';
import { noLongerSections, withNoLongerGroups } from './noLongerRows';
import { flattenGroups, rowIndexByExperienceId, sectionsLead } from './utils';

const place = (id: number, name: string, kindId: number, kindName: string): Experience =>
  ({ id, name, kind_id: kindId, kind_name: kindName, kind_priority: kindId } as Experience);
const ended = (row: Experience, keptOutside = false): NoLongerExperience => ({
  ...row,
  no_longer: { cause: keptOutside ? 'delisted' : 'place', ending: null, until: null, tickable: true, kept_outside: keptOutside },
} as NoLongerExperience);

// Dublin: the Spire stands where Nelson's Pillar stood until 1966.
const SPIRE = place(1, 'Spire of Dublin', 6, 'Monuments & memorials');
const PILLAR = ended(place(2, "Nelson's Pillar", 6, 'Monuments & memorials'));
// The United Kingdom: Liverpool, delisted in 2021.
const LIVERPOOL = ended(place(3, 'Liverpool – Maritime Mercantile City', 1, 'World Heritage Sites'), true);

const shape = (rows: ReturnType<typeof flattenGroups>) => rows.map((row) => {
  if (row.kind === 'header') return `H ${row.group.kindName}`;
  if (row.kind === 'person') return `P ${row.person.name}`;
  if (row.kind === 'gone') {
    const lead = row.lead ? ['(', row.lead, ') '].join('') : '';
    return `G ${lead}${row.section.heading} ${row.section.count}`;
  }
  if (row.kind === 'tail') return `T ${row.section.label}`;
  return `${row.kind === 'gone-place' ? 'n' : 'e'} ${row.exp.name}`;
});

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

  it("ends the kind's open group, after its own places, and opens its places under it", () => {
    const groups = [{ kindName: 'Monuments & memorials', kindPriority: 6, experiences: [SPIRE] }];
    const folded = flattenGroups(groups, new Set(['Monuments & memorials']), null, new Map(), noLongerSections([PILLAR], new Set()));
    expect(shape(folded)).toEqual(['H Monuments & memorials', 'e Spire of Dublin', 'G No longer there 1']);
    const open = flattenGroups(groups, new Set(['Monuments & memorials']), null, new Map(), noLongerSections([PILLAR], new Set(['6:no-longer'])));
    expect(shape(open)).toEqual(['H Monuments & memorials', 'e Spire of Dublin', 'G No longer there 1', "n Nelson's Pillar"]);
    expect(rowIndexByExperienceId(open).get(2)).toBe(3);
  });

  it('draws nothing of a section under a folded group', () => {
    const groups = [{ kindName: 'Monuments & memorials', kindPriority: 6, experiences: [SPIRE] }];
    const rows = flattenGroups(groups, new Set(), null, new Map(), noLongerSections([PILLAR], new Set(['6:no-longer'])));
    expect(shape(rows)).toEqual(['H Monuments & memorials']);
  });

  it('gives a kind only a section holds a group of its own, in the kinds\' order', () => {
    const groups = [{ kindName: 'Monuments & memorials', kindPriority: 6, experiences: [SPIRE] }];
    const withSections = withNoLongerGroups(groups, [LIVERPOOL, PILLAR]);
    expect(withSections.map(group => [group.kindName, group.experiences.length]))
      .toEqual([['World Heritage Sites', 0], ['Monuments & memorials', 1]]);
  });

  it('keeps an in-view section even when its kind has no main-list row in view', () => {
    expect(withNoLongerGroups([], [PILLAR]).map(group => group.kindName)).toEqual(['Monuments & memorials']);
  });
});

// The United Kingdom's World Heritage Sites as of 2023 (#2653): Liverpool struck off in 2021, the Flow Country
// inscribed in 2024. Peru's as of 1980: none listed yet, Machu Picchu inscribed in 1983.
const notYet = (row: Experience, year: number): NotYetExperience => ({
  ...row, not_yet: { extension: false, from: { year, month: null, day: null, span: null, circa: false } },
} as NotYetExperience);
const FLOW = notYet(place(4, 'The Flow Country', 1, 'World Heritage Sites'), 2024);
const MACHU = notYet(place(5, 'Historic Sanctuary of Machu Picchu', 1, 'World Heritage Sites'), 1983);
const TOWER = place(6, 'Tower of London', 1, 'World Heritage Sites');

describe("a kind's sections in a list read as of a past year", () => {
  it('ends the group with what is no longer listed, then what is not yet listed, each opened on its own', () => {
    const rows = sectionRows({ noLonger: [LIVERPOOL], notYet: [FLOW] });
    const groups = [{ kindName: 'World Heritage Sites', kindPriority: 1, experiences: [TOWER] }];
    const sections = noLongerSections(rows, new Set(['1:not-yet']), 2023);
    expect(sections.get('World Heritage Sites')?.map(section => [section.heading, section.open, section.info])).toEqual([
      ['No longer listed', false, 'Sites UNESCO delisted, or listed under another site. Opening this shows them on the map.'],
      ['Not yet listed', true, 'Sites UNESCO listed here after 2023. Opening this shows them on the map.'],
    ]);
    expect(shape(flattenGroups(groups, new Set(['World Heritage Sites']), null, new Map(), sections, 2023))).toEqual([
      'H World Heritage Sites', 'e Tower of London', 'G No longer listed 1', 'G Not yet listed 1', 'n The Flow Country',
    ]);
  });

  it('says nothing above a kind that listed none then and holds only what ended, nor above today\'s', () => {
    expect(sectionsLead(1980, 0, [{ section: 'no-longer' }])).toBeNull();
    expect(sectionsLead(null, 0, [{ section: 'not-yet' }])).toBeNull();
    expect(sectionsLead(1980, 2, [{ section: 'not-yet' }])).toBeNull();
    expect(sectionsLead(1980, 0, [{ section: 'no-longer' }, { section: 'not-yet' }])).toBe(
      'None was listed here in 1980. Those listed later are below.');
  });

  it('says above its sections that a kind listed none of its places in the year read', () => {
    const groups = withNoLongerGroups([], sectionRows({ noLonger: [], notYet: [MACHU] }));
    const sections = noLongerSections(sectionRows({ noLonger: [], notYet: [MACHU] }), new Set(), 1980);
    expect(shape(flattenGroups(groups, new Set(['World Heritage Sites']), null, new Map(), sections, 1980))).toEqual([
      'H World Heritage Sites',
      'G (None was listed here in 1980. Those listed later are below.) Not yet listed 1',
    ]);
  });

  it('asks the whole region, not the map\'s view, whether a kind listed none then', () => {
    // The United Kingdom as of 2023 with the map on Scotland: the Tower of London
    // is listed then, outside the view, and the Flow Country is listed only later.
    const groups = [{ kindName: 'World Heritage Sites', kindPriority: 1, experiences: [] }];
    const sections = noLongerSections(sectionRows({ noLonger: [], notYet: [FLOW] }), new Set(), 2023);
    const inWholeRegion = new Map([['World Heritage Sites', 1]]);
    expect(shape(flattenGroups(groups, new Set(['World Heritage Sites']), null, new Map(), sections, 2023, inWholeRegion))).toEqual([
      'H World Heritage Sites', 'G Not yet listed 1',
    ]);
  });
});
