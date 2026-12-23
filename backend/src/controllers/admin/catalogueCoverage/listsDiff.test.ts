import { describe, expect, it } from 'vitest';
import type { CityReport } from '../../../services/goldStandard/compare/report.js';
import { listsDiff, NotComparableError } from './listsDiff.js';
import { CUT, movedNothing, renderListsDiff } from './listsDiffText.js';
import type { Top } from './listQueries.js';
import { goldLines, STATE_VERSION, type GoldLine, type ListsState, type SurveyLine } from './listsState.js';
import type { OfferedRow } from './offeredQueries.js';

const survey = (slug: string, over: Partial<SurveyLine> = {}): SurveyLine =>
  ({ region: 'paris', slug, name: slug, sitelinks: 10, verdict: 'offered', why: null, ...over });
const row = (key: string, over: Partial<OfferedRow> = {}): OfferedRow => ({
  key, kind: 'Towers', name: key, known: 5, listed: false, type: 'tower', point: '1, 2', picture: null, article: null, regions: 'a', dates: null, wholes: null, ...over,
});
const statement = (subject: string, field: string, outcome: string, catalogue = 'church'): GoldLine => ({ subject, field, outcome, gold: 'church', catalogue });

const top = (slug: string, name: string, sitelinks: number, kind = 'towers'): Top => ({ kind, slug, name, sitelinks, asks: slug });
const TOPS = [top('cn-tower', 'CN Tower', 90), top('eiffel-tower', 'Eiffel Tower', 200), top('ostankino', 'Ostankino Tower', 60)];

function state(over: Partial<ListsState> = {}): ListsState {
  return {
    version: STATE_VERSION,
    origin: { at: '2026-12-23T21:12:00.000Z', commit: 'abc123456', command: 'read it', database: 'track_regions', lastRun: 222, wikidata: '2026-12-07' },
    regions: { paris: 'Paris', rome: 'Rome' },
    lists: {
      surveys: { 'paris/sacre-coeur': 'a', 'paris/eiffel': 'b', 'paris/far-tail': 'c', 'rome/trevi': 'd' }, tops: TOPS, gold: { rome: 'g' },
    },
    kinds: [{ slug: 'towers', name: 'Towers' }, { slug: 'famous', name: 'Famous places' }],
    surveys: [survey('sacre-coeur'), survey('eiffel'), survey('far-tail', { verdict: 'tail' }), survey('trevi', { region: 'rome' })],
    misses: [{ kind: 'towers', slug: 'cn-tower', name: 'CN Tower', sitelinks: 90, standing: 'refused', why: 'under the line' }],
    gold: { rome: [statement('trevi', 'subject', 'agree'), statement('trevi', 'type', 'agree')] },
    offered: [row('1:Q1'), row('1:Q2', { listed: true })],
    ...over,
  };
}

describe('two states of the catalogue over the same lists', () => {
  it('says that nothing moved where nothing did, and what it compared', () => {
    const diff = listsDiff(state(), state());
    expect(movedNothing(diff)).toBe(true);
    const text = renderListsDiff(diff, state(), state());
    expect(text).toContain('Nothing moved.');
    expect(text).toContain('the tops of 1 kinds, the surveys of 2 regions, 2 fields');
    expect(text).toContain('not compared by one: Famous places.');
  });

  it('names a survey entry lost, with where it stands now, and counts it out of its region alone', () => {
    const after = state({ surveys: [survey('sacre-coeur', { verdict: 'held', why: 'held as Sacré-Cœur' }), ...state().surveys.slice(1)] });
    const diff = listsDiff(state(), after);
    expect(diff.regions).toEqual([{ name: 'Paris', entries: 2, before: 2, after: 1 }]);
    expect(diff.lost).toEqual([{ list: 'survey of Paris', name: 'sacre-coeur', sitelinks: 10, from: 'offered', to: 'held', why: 'held as Sacré-Cœur' }]);
    expect(renderListsDiff(diff, state(), after)).toContain('| sacre-coeur | survey of Paris | 10 | held: held as Sacré-Cœur |  |');
  });

  it('shows a kind whose number stayed while one top went and another came', () => {
    const after = state({ misses: [{ kind: 'towers', slug: 'eiffel-tower', name: 'Eiffel Tower', sitelinks: 200, standing: 'crowded', why: null }] });
    const diff = listsDiff(state(), after);
    expect(diff.kinds).toEqual([{ name: 'Towers', entries: 3, before: 2, after: 2 }]);
    expect(diff.lost.map(move => [move.name, move.to])).toEqual([['Eiffel Tower', 'crowded']]);
    expect(diff.gained.map(move => [move.name, move.from])).toEqual([['CN Tower', 'refused']]);
  });

  it('counts a top that waits for a curator as not offered: its refusal is no loss, and its approval a gain', () => {
    const waiting = state({ misses: [{ ...state().misses[0]!, standing: 'admitted' }] });
    expect(listsDiff(waiting, state()).lost).toEqual([]);
    expect(listsDiff(waiting, state({ misses: [] })).gained.map(move => [move.name, move.from])).toEqual([['CN Tower', 'admitted']]);
  });

  it('puts the best known loss first', () => {
    const misses = [...state().misses, ...TOPS.slice(1).reverse().map(({ asks: _, ...line }) => ({ ...line, standing: 'refused' as const, why: null }))];
    expect(listsDiff(state(), state({ misses })).lost.map(move => move.name)).toEqual(['Eiffel Tower', 'Ostankino Tower']);
  });

  it('keeps a miss that only stands elsewhere out of the losses and the gains', () => {
    const diff = listsDiff(state(), state({ misses: [{ ...state().misses[0]!, standing: 'held' }] }));
    expect([diff.lost, diff.gained]).toEqual([[], []]);
  });

  it('tells the gold\'s statements that ceased to agree from those that came to and those that disagree otherwise', () => {
    const lines = (type: string, date: string, name: string) => ({ rome: [statement('trevi', 'subject', 'agree'), statement('trevi', 'type', type, 'chapel'), statement('trevi', 'date', date), statement('trevi', 'name', name)] });
    const [before, after] = [state({ gold: lines('agree', 'differ', 'differ') }), state({ gold: lines('differ', 'agree', 'only in the gold') })];
    const diff = listsDiff(before, after);
    expect(diff.goldLost.map(move => move.field)).toEqual(['type']);
    expect(diff.goldGained.map(move => move.field)).toEqual(['date']);
    expect(diff.goldOther.map(move => [move.field, move.from, move.to])).toEqual([['name', 'differ', 'only in the gold']]);
    expect(diff.gold.map(share => share.field)).toEqual(['type', 'date', 'name']);
  });

  it('names what came, went and changed beside the lists, and a listed place that shows another value', () => {
    const after = state({ offered: [row('1:Q2', { listed: true, type: 'chapel' }), row('1:Q3'), row('1:Q4')] });
    const before = state({ offered: [...state().offered, row('1:Q4', { name: 'Old name' })] });
    const diff = listsDiff(before, after);
    expect(diff.outside.entered.map(one => one.key)).toEqual(['1:Q3']);
    expect(diff.outside.left.map(one => one.key)).toEqual(['1:Q1']);
    expect(diff.outside.changed.map(one => one.changes)).toEqual([[{ field: 'name', from: 'Old name', to: '1:Q4' }]]);
    expect(diff.listed.changed.map(one => one.changes)).toEqual([[{ field: 'type', from: 'tower', to: 'chapel' }]]);
    expect(movedNothing(diff)).toBe(false);
  });

  it('cuts a long list in the description, says how many it left out, and names all in the whole report', () => {
    const misses = Array.from({ length: CUT + 3 }, (_, at) => ({ kind: 'towers', slug: `t${at}`, name: `Tower ${at}`, sitelinks: at, standing: 'refused' as const, why: null }));
    const lists = { ...state().lists, tops: misses.map(({ standing: _s, why: _w, ...line }) => ({ ...line, asks: line.slug })) };
    const [before, after] = [state({ lists, misses: [] }), state({ lists, misses })];
    const diff = listsDiff(before, after);
    expect(renderListsDiff(diff, before, after)).toContain('And 3 more in the whole report.');
    expect(renderListsDiff(diff, before, after)).not.toContain('Tower 0 ');
    expect(renderListsDiff(diff, before, after, true)).toContain('Tower 0 ');
  });

  it('names a listed place that left the catalogue or one of its kinds, though its list has nothing to say of it', () => {
    // An entry of a survey's tail has the verdict `tail` whatever is held of it, and one offered in a second kind stays offered.
    const before = state({ offered: [row('1:Q2', { listed: true, kind: 'Worship' }), row('1:Q2', { listed: true })] });
    const after = state({ offered: [row('1:Q2', { listed: true })] });
    const diff = listsDiff(before, after);
    expect([diff.lost, diff.gained]).toEqual([[], []]);
    expect(diff.listed.left.map(one => [one.key, one.kind])).toEqual([['1:Q2', 'Worship']]);
    expect(movedNothing(diff)).toBe(false);
    expect(renderListsDiff(diff, before, after)).toContain('- **Left:** 1. 1:Q2 (Worship).');
  });

  it('names a statement that went from one wrong value to another', () => {
    const gold = (year: string) => ({ rome: [statement('trevi', 'date', 'differ', year)] });
    const diff = listsDiff(state({ gold: gold('1701') }), state({ gold: gold('900') }));
    expect(diff.goldOther.map(move => [move.field, move.was, move.is])).toEqual([['date', '1701', '900']]);
    expect(movedNothing(diff)).toBe(false);
  });

  it('counts the tops of a kind that went live as gained, and of one switched off as lost', () => {
    const live = state().kinds;
    const off = state({ kinds: live.slice(1), misses: [] });
    expect(listsDiff(off, state()).gained.map(move => [move.name, move.from])).toEqual([['Eiffel Tower', 'the kind is not live'], ['Ostankino Tower', 'the kind is not live']]);
    expect(listsDiff(off, state()).kinds).toEqual([{ name: 'Towers', entries: 3, before: 0, after: 2 }]);
    expect(listsDiff(state(), off).lost).toHaveLength(2);
  });

  const lists = state().lists;
  it.each([
    ['another survey entry', { lists: { ...lists, surveys: { ...lists.surveys, 'rome/pantheon': 'e' } } }, 'survey rome/pantheon'],
    ['an entry that names another item', { lists: { ...lists, surveys: { ...lists.surveys, 'rome/trevi': 'other' } } }, 'survey rome/trevi'],
    ['another top in a list of the same length', { lists: { ...lists, tops: [...TOPS.slice(0, 2), top('skytree', 'Tokyo Skytree', 80)] } }, 'top towers/ostankino, top towers/skytree'],
    ['an edited gold city', { lists: { ...lists, gold: { rome: 'other' } } }, 'gold rome'],
    ['another copy of Wikidata', { origin: { ...state().origin, wikidata: '2026-12-14' } }, 'other copies of Wikidata'],
  ])('refuses two states read over %s, whose difference would not be the rule\'s', (_, over, why) => {
    expect(() => listsDiff(state(), state(over))).toThrow(NotComparableError);
    expect(() => listsDiff(state(), state(over))).toThrow(why);
  });

  it('compares what both ask alike where other data is allowed, and names what it left out', () => {
    const after = state({
      origin: { ...state().origin, wikidata: '2026-12-14' },
      lists: { surveys: { ...lists.surveys, 'rome/trevi': 'other', 'rome/pantheon': 'e' }, tops: TOPS.slice(1), gold: { rome: 'other' } },
      surveys: [survey('sacre-coeur', { verdict: 'held' }), ...state().surveys.slice(1, 3), survey('trevi', { region: 'rome', verdict: 'missing_live' }), survey('pantheon', { region: 'rome' })],
      misses: [], gold: { rome: [statement('trevi', 'type', 'differ')] },
    });
    const diff = listsDiff(state(), after, true);
    expect(diff.lost.map(move => move.name)).toEqual(['sacre-coeur']);
    expect([diff.gained, diff.goldLost]).toEqual([[], []]);
    expect(diff.apart).toEqual(['gold rome', 'survey rome/pantheon', 'survey rome/trevi', 'top towers/cn-tower']);
    const text = renderListsDiff(diff, state(), after);
    expect(text).toContain('may be the data\'s doing');
    expect(text).toContain('Not compared, since the lists do not ask it alike: gold rome,');
  });
});

describe('the gold\'s lines of a city', () => {
  it('hold every subject, found or not, and every compared field', () => {
    const field = { name: 'kinds', goldClass: 'strict', counts: {}, cases: [{ gold: 'trevi', outcome: 'agree', goldSays: 'x', catalogueSays: 'x' }] };
    const report = {
      city: 'rome', kinds: field, fields: [],
      alignment: {
        found: [{ gold: { key: 'rome/trevi' }, catalogue: { name: 'Trevi Fountain' } }],
        otherShape: [{ gold: { key: 'rome/forum' }, why: 'held as a part' }],
        missing: [{ gold: { key: 'rome/lost' }, near: [] }],
      },
    } as unknown as CityReport;
    expect(goldLines(report).map(line => [line.subject, line.field, line.outcome])).toEqual([
      ['trevi', 'subject', 'agree'], ['forum', 'subject', 'differ'], ['lost', 'subject', 'only in the gold'], ['trevi', 'kinds', 'agree'],
    ]);
  });
});
