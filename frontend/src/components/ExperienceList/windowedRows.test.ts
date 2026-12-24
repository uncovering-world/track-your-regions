import { describe, it, expect } from 'vitest';
import {
  flattenGroups, expansionForSelection, openGroups, rowIndexByExperienceId, experienceIdsAtIndices,
  experienceIdsInVisibleRange, rowEstimate, rowKey,
} from './utils';
import { echoRows, withPeople } from './kindRows';
import type { Experience } from '../../api/experiences';
import { PORTRAIT_SIZE } from '../shared/PersonPortrait';

const exp = (id: number, name = `E${id}`) => ({ id, name } as Experience);
const group = (kindName: string, ids: number[]) => ({
  kindName,
  experiences: ids.map(id => exp(id)),
});

/**
 * The three mechanisms windowing the experience list rests on.
 *
 * Measured on Europe before it, where the largest kind holds 467 rows:
 * opening a region blocked the main thread for 2571 ms in a single task, 3839 ms
 * in total, and the page carried 9474 DOM nodes. Windowed, 18 rows are mounted at
 * a time, the longest task is 626 ms and the node count is 2639 (#552). None of
 * that is something a unit test can assert, so these guard the parts the
 * measurement rests on.
 */
describe('the windowed experience list', () => {
  describe('flattenGroups', () => {
    it('gives a collapsed group its header and nothing else', () => {
      // What `unmountOnExit` did before, arrived at differently: a collapsed
      // group contributes no rows, so the virtualiser never counts them.
      const rows = flattenGroups([group('UNESCO', [1, 2, 3])], new Set());
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: 'header' });
    });

    it('gives an expanded group its header and every experience, in order', () => {
      const rows = flattenGroups([group('UNESCO', [1, 2, 3])], new Set(['UNESCO']));
      expect(rows.map(r => ('exp' in r ? r.exp.id : 'H'))).toEqual(['H', 1, 2, 3]);
    });

    it('keeps the groups in the order it was given', () => {
      // The reader's sequence must not change because the rows are windowed:
      // groups arrive sorted by display priority and leave that way.
      const rows = flattenGroups(
        [group('UNESCO', [1]), group('Museums', [2]), group('Public Art', [3])],
        new Set(['UNESCO', 'Museums', 'Public Art']),
      );
      expect(rows.map(r => ('exp' in r ? r.exp.id : r.group.kindName)))
        .toEqual(['UNESCO', 1, 'Museums', 2, 'Public Art', 3]);
    });

    it('expands only the groups named, leaving the others as headers', () => {
      const rows = flattenGroups(
        [group('UNESCO', [1, 2]), group('Museums', [3, 4])],
        new Set(['Museums']),
      );
      expect(rows.map(r => ('exp' in r ? r.exp.id : r.group.kindName)))
        .toEqual(['UNESCO', 'Museums', 3, 4]);
    });
  });

  describe('rowIndexByExperienceId', () => {
    it('finds an experience by the row it occupies', () => {
      // This is what the list's movements ask instead of the DOM. A marker's
      // row is usually outside the window, so `itemRefs` holds no element for
      // it — before windowing that path existed and worked; after it, a hover
      // from the map would silently scroll nowhere without this.
      const rows = flattenGroups([group('UNESCO', [7, 8, 9])], new Set(['UNESCO']));
      const index = rowIndexByExperienceId(rows);
      expect(index.get(7)).toBe(1);
      expect(index.get(9)).toBe(3);
    });

    it('finds a place whose card stands above the groups at the top, collapsed groups or not (#1262)', () => {
      const card = exp(6214, 'Capitoline Museums');
      const rows = flattenGroups([group('Art Museums', [6214, 6229])], new Set(), card);
      expect(rows[0]).toEqual({ kind: 'card', exp: card });
      expect(rowIndexByExperienceId(rows).get(6214)).toBe(0);
      expect(experienceIdsAtIndices(rows, [0, 1])).toEqual([6214]);
    });

    it('knows nothing of an experience whose group is collapsed', () => {
      // Correct rather than unfortunate: a collapsed row has no position to
      // scroll to, and the caller falls back to the element path.
      const rows = flattenGroups([group('UNESCO', [7])], new Set());
      expect(rowIndexByExperienceId(rows).has(7)).toBe(false);
    });
  });

  describe('experienceIdsAtIndices', () => {
    it('reports the experiences the window holds and skips its headers', () => {
      // What makes a New-badge impression honest once rows are windowed: the
      // server keeps the *first* impression, so a row the reader never scrolled
      // to would spend their personal window unseen. Before this the list
      // reported every experience of an expanded group — 467 of them — while
      // the reader had passed ten.
      const rows = flattenGroups([group('UNESCO', [1, 2, 3, 4])], new Set(['UNESCO']));
      expect(experienceIdsAtIndices(rows, [0, 1, 2])).toEqual([1, 2]);
    });

    it('ignores indices the list does not have', () => {
      // The virtualiser's items and the flat rows are recomputed in different
      // renders, and one commit can hold indices from the longer of the two.
      const rows = flattenGroups([group('UNESCO', [1])], new Set(['UNESCO']));
      expect(experienceIdsAtIndices(rows, [0, 1, 99])).toEqual([1]);
    });
  });

  describe('experienceIdsInVisibleRange', () => {
    const rows = flattenGroups([group('UNESCO', [1, 2, 3, 4, 5, 6])], new Set(['UNESCO']));

    it('leaves out the rows mounted only as overscan', () => {
      // The regression this guards: `getVirtualItems()` includes `overscan` rows
      // on either side of the viewport — mounted precisely because they are not
      // in view. Reporting them spends the reader's week on rows below the fold,
      // which is the same unrecoverable stamp windowing exists to stop, eight
      // rows at a time. `virtualizer.range` is the pre-overscan range.
      expect(experienceIdsInVisibleRange(rows, { startIndex: 2, endIndex: 4 })).toEqual([2, 3, 4]);
    });

    it('skips the headers inside the range', () => {
      expect(experienceIdsInVisibleRange(rows, { startIndex: 0, endIndex: 2 })).toEqual([1, 2]);
    });

    it('reports nothing before the first range is computed', () => {
      // `virtualizer.range` is null until the scroll element has been measured,
      // and a null range is "not yet known", never "the whole list".
      expect(experienceIdsInVisibleRange(rows, null)).toEqual([]);
    });

    it('stops at the end of the list when the range runs past it', () => {
      expect(experienceIdsInVisibleRange(rows, { startIndex: 5, endIndex: 40 })).toEqual([5, 6]);
    });
  });
});

/**
 * What the list opens by itself (#592, #2777).
 *
 * Every group is open unless the reader folded it, so a region arrives with
 * every kind open and nothing to decide. What is left is a card: a link to a
 * card in a group the reader folded, or a search result for a reader already
 * standing in the region — no region change, so nothing resets — must not land
 * on a folded card.
 */
describe('what the list opens by itself', () => {
  const groups = [
    group('UNESCO World Heritage Sites', [1, 2, 3]),
    group('Art Museums', [10, 11]),
    group('Public art', [20]),
  ];
  const base = {
    groups,
    selectedExperienceId: null as number | null,
    folded: new Set<string>(),
    openedForCard: null as number | null,
  };

  it('opens every group when a region arrives with no card named', () => {
    // Nothing to decide: no fold, so every group is open, and every kind's rows are listed.
    expect(expansionForSelection(base)).toBeNull();
    const open = openGroups(groups, base.folded);
    expect(open).toEqual(new Set(['UNESCO World Heritage Sites', 'Art Museums', 'Public art']));
    expect(flattenGroups(groups, open).filter(row => row.kind === 'experience')).toHaveLength(6);
  });

  it('keeps open a group that joins the list after the region arrived', () => {
    // A pan that brings a kind into view adds its group; the reader folded another.
    const later = [...groups, group('Towers', [30])];
    expect(openGroups(later, new Set(['Art Museums'])))
      .toEqual(new Set(['UNESCO World Heritage Sites', 'Public art', 'Towers']));
  });

  it('answers a card whose group is open without writing anything', () => {
    const decision = expansionForSelection({ ...base, selectedExperienceId: 11 });
    expect(decision).not.toBeNull();
    expect(decision?.folded).toBeNull();
    // Recorded even so: without it, the reader folding that group would be
    // overruled on the very next render.
    expect(decision?.forCard).toBe(11);
  });

  it('opens the folded group holding the card, and leaves the other folds', () => {
    // The reader folded two groups and picks a search result in one of them.
    const decision = expansionForSelection({
      ...base,
      selectedExperienceId: 11,
      folded: new Set(['UNESCO World Heritage Sites', 'Art Museums']),
    });
    expect(decision?.folded).toEqual(new Set(['UNESCO World Heritage Sites']));
    expect(decision?.forCard).toBe(11);
  });

  it('leaves a card it has already answered alone, so a fold stands', () => {
    expect(expansionForSelection({
      ...base,
      selectedExperienceId: 11,
      folded: new Set(['Art Museums']),
      openedForCard: 11,
    })).toBeNull();
  });

  it('waits for a card this region does not hold yet', () => {
    // The window between the address naming a card and its rows arriving:
    // unanswered, so the card is answered once its group is listed.
    expect(expansionForSelection({ ...base, selectedExperienceId: 999, folded: new Set(['Art Museums']) }))
      .toBeNull();
    expect(expansionForSelection({ ...base, groups: [], selectedExperienceId: 11 })).toBeNull();
  });
});

/** Famous people's places of Saint Petersburg by the person (#3462): Lenin's three, one shared with Krupskaya, and one nobody was read at. */
describe('the list by the person', () => {
  const [LENIN, KRUPSKAYA] = [['Q1394', 'Vladimir Lenin'], ['Q215637', 'Nadezhda Krupskaya']];
  const place = (id: number, people: string[][]) => ({
    ...exp(id), kind_id: 11, marked_lives: people.map(([qid, label]) => ({ qid, label, acts: ['lived'], near: false, from_year: 1890 + id })),
  } as Experience);
  const groups = withPeople([{
    kindName: "Famous people's places", kindPriority: 14, experiences: [place(1, [LENIN]), place(2, [LENIN, KRUPSKAYA]), place(3, [LENIN]), place(4, [])],
  }]);
  const flat = (openPeople: ReadonlySet<string> | null = null) =>
    flattenGroups(groups, new Set(["Famous people's places"]), null, new Map(), new Map(), null, new Map(), openPeople);
  const shape = (rows: ReturnType<typeof flat>) => rows.map(row => {
    if (row.kind === 'person') return row.person.name;
    return 'exp' in row ? row.exp.id : 'H';
  });

  it('puts each person over their places, and a place that names nobody after them', () => {
    expect(shape(flat())).toEqual(['H', 'Nadezhda Krupskaya', 2, 'Vladimir Lenin', 1, 2, 3, 4]);
  });

  it('folds the places of a person with several, and never the one of a person with one', () => {
    expect(shape(flat(new Set()))).toEqual(['H', 'Nadezhda Krupskaya', 2, 'Vladimir Lenin', 4]);
  });

  it('gives every row a key of its own, a place of two people twice', () => {
    const keys = flat().map(rowKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('aims at a place of two people where its card opens', () => {
    const rows = flat();
    const under = (person?: string) => rowIndexByExperienceId(rows, echoRows(groups, 2, 11, false, person)).get(2);
    expect(under()).toBe(5);
    expect(under('Q215637')).toBe(2);
  });

  it('reports no place for a person in view, and expects a head lower than a row', () => {
    const rows = flat();
    expect(experienceIdsAtIndices(rows, [1, 2, 3])).toEqual([2]);
    expect(rowEstimate(rows[1])).toBeLessThan(rowEstimate(rows[2]));
  });

  it('expects a head as high as the portrait in it with its padding and border', () => {
    const head = flat()[1];
    expect(head.kind).toBe('person');
    expect(rowEstimate(head)).toBe(PORTRAIT_SIZE + 17);
  });
});
