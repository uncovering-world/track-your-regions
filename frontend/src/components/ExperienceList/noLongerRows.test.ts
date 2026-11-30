import { describe, expect, it } from 'vitest';
import type { Experience, NoLongerExperience } from '../../api/experiences';
import { noLongerSections, withNoLongerGroups } from './noLongerRows';
import { flattenGroups, rowIndexByExperienceId } from './utils';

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
  if (row.kind === 'gone') return `G ${row.section.heading} ${row.section.count}`;
  if (row.kind === 'tail') return `T ${row.section.label}`;
  return `${row.kind === 'gone-place' ? 'n' : 'e'} ${row.exp.name}`;
});

describe("a kind's section in the region list", () => {
  it('heads each kind by whether its list is kept outside the catalogue', () => {
    const sections = noLongerSections([PILLAR, LIVERPOOL], new Set());
    expect(sections.get('Monuments & memorials')).toMatchObject({ heading: 'No longer there', count: 1, open: false });
    expect(sections.get('World Heritage Sites')).toMatchObject({ heading: 'No longer listed', count: 1, open: false });
  });

  it("ends the kind's open group, after its own places, and opens its places under it", () => {
    const groups = [{ kindName: 'Monuments & memorials', kindPriority: 6, experiences: [SPIRE] }];
    const folded = flattenGroups(groups, new Set(['Monuments & memorials']), null, new Map(), noLongerSections([PILLAR], new Set()));
    expect(shape(folded)).toEqual(['H Monuments & memorials', 'e Spire of Dublin', 'G No longer there 1']);
    const open = flattenGroups(groups, new Set(['Monuments & memorials']), null, new Map(), noLongerSections([PILLAR], new Set([6])));
    expect(shape(open)).toEqual(['H Monuments & memorials', 'e Spire of Dublin', 'G No longer there 1', "n Nelson's Pillar"]);
    expect(rowIndexByExperienceId(open).get(2)).toBe(3);
  });

  it('draws nothing of a section under a folded group', () => {
    const groups = [{ kindName: 'Monuments & memorials', kindPriority: 6, experiences: [SPIRE] }];
    const rows = flattenGroups(groups, new Set(), null, new Map(), noLongerSections([PILLAR], new Set([6])));
    expect(shape(rows)).toEqual(['H Monuments & memorials']);
  });

  it('gives a kind only a section holds a group of its own, in the kinds\' order', () => {
    const groups = [{ kindName: 'Monuments & memorials', kindPriority: 6, experiences: [SPIRE] }];
    const withSections = withNoLongerGroups(groups, [LIVERPOOL, PILLAR], new Set(['Monuments & memorials']));
    expect(withSections.map(group => [group.kindName, group.experiences.length]))
      .toEqual([['World Heritage Sites', 0], ['Monuments & memorials', 1]]);
  });

  it('adds no group for a kind the list holds but the view filtered away', () => {
    expect(withNoLongerGroups([], [PILLAR], new Set(['Monuments & memorials']))).toEqual([]);
  });
});
