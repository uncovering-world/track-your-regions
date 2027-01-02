import { describe, expect, it } from 'vitest';
import type { SourcedDate, SourcedPeriod } from '../../../db/placePeriodsWriter.js';
import { decideLifetime, type LifetimeGate, type LifetimeView, type OtherRoles } from '../lifetimeWrites.js';
import { settleMemberships } from '../standingByRole.js';
import { articleMoves, contradicted, withArticleStart, withHeldArticleStart, type ArticleYear } from './rule.js';

/**
 * The year an article says a place was finished (#3477, ADR-0362), on the Blue
 * Mosque in Istanbul: 1609 by its Wikidata item, the year its works began, and
 * 1617 by its article.
 */

const TODAY = { year: 2027, month: 1, day: 2 };
const ARTICLE = { url: 'https://en.wikipedia.org/wiki/Blue_Mosque,_Istanbul', revision: 1330000001 };
const STATEMENT = 'Q80541$86777F83-2A4F-46AB-A85C-93356FF62E61';
const on = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate => ({
  year, month: null, day: null, span: null, circa: false, property: 'P571', statement: STATEMENT, ...rest,
});
const read = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate => on(year, { property: null, statement: null, article: ARTICLE, ...rest });
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });
const until = (from: SourcedDate | null, end: number): SourcedPeriod =>
  ({ from, ended: true, until: on(end, { property: 'P576' }), ending: 'destroyed', what: null });
const said = (year: number, decade = false): ArticleYear => ({ year, decade, article: ARTICLE });
const built = (...stood: SourcedPeriod[]): LifetimeView => ({ built: true, place: { stood } });
/** The standing of a view once an article says a year. */
const after = (view: LifetimeView, year: ArticleYear) => withArticleStart(view, year, TODAY).place.stood;

describe('the start an article gives', () => {
  it('takes the place of one up to 25 years earlier, and names the article in its statement\'s stead', () => {
    expect(after(built(open(on(1609))), said(1617))).toEqual([open(read(1617))]);
    expect(after(built(open(on(1592))), said(1617))).toEqual([open(read(1617))]);
  });

  it('is taken where the source gives none', () => {
    expect(after(built(), said(1617))).toEqual([open(read(1617))]);
    expect(after(built(open(null)), said(1617))).toEqual([open(read(1617))]);
  });

  it('is not taken 26 years later, where it is often a rebuilding\'s, nor where it is earlier or the same', () => {
    for (const from of [1591, 1617, 1618]) expect(after(built(open(on(from))), said(1617))).toEqual([open(on(from))]);
  });

  it('is a decade where the article says no more, and then not over a year within it', () => {
    expect(after(built(open(on(1870))), said(1880, true))).toEqual([open(read(1880, { span: 'decade' }))]);
    expect(after(built(open(on(1883))), said(1880, true))).toEqual([open(on(1883))]);
  });

  it('is still worded as an opening where the source dates one', () => {
    expect(after(built(open(on(1889, { property: 'P1619' }))), said(1890))).toEqual([open(read(1890, { property: 'P1619' }))]);
  });

  it('moves the standing open today alone: an ended one stays, whatever the article says', () => {
    const ended = [until(on(1809), 1966)];
    expect(after(built(...ended), said(1815))).toEqual(ended);
    const rebuilt = [until(on(1400), 1600), open(on(1609))];
    expect(after(built(...rebuilt), said(1617))).toEqual([rebuilt[0], open(read(1617))]);
  });

  it('leaves everything else of the reading', () => {
    const view: LifetimeView = {
      ...built(open(on(1609))), membership: [open(on(1700))],
      place: { stood: [open(on(1609))], founded: [open(on(1605))], used: [until(on(1617), 1900)] },
    };
    expect(withArticleStart(view, said(1617), TODAY)).toEqual({ ...view, place: { ...view.place, stood: [open(read(1617))] } });
  });

  it('is not taken where the rest of the reading would not hold beside it', () => {
    const views: LifetimeView[] = [
      // In ruins since before it was finished, offered as a museum since then, and an end that is asked.
      { place: { stood: [open(on(1609))], ruined: [until(on(1611), 1620)] } },
      { place: { stood: [open(on(1609))] }, membership: [open(on(1612))] },
      { place: { stood: [open(on(1609))] }, asked: [until(on(1609), 1943)] },
    ];
    for (const view of views) expect(withArticleStart(view, said(1617), TODAY)).toBe(view);
    expect(after(built(open(on(2020))), said(2028))).toEqual([open(on(2020))]);
  });
});

describe('a place whose article was not read', () => {
  const held = [[open(read(1617))]];

  it('keeps the year an earlier run read, by the same rule', () => {
    const unread = { ...built(open(on(1609))), articleUnread: true as const };
    expect(withHeldArticleStart(unread, held, TODAY).place.stood).toEqual([open(read(1617))]);
    // The source moved meanwhile, past what the article's year may replace.
    expect(withHeldArticleStart({ ...unread, place: { stood: [open(on(1500))] } }, held, TODAY).place.stood).toEqual([open(on(1500))]);
  });

  it('and one whose article was read does not', () => {
    const view = built(open(on(1609)));
    expect(withHeldArticleStart(view, held, TODAY)).toBe(view);
  });
});

describe('whether the article alone moves a place', () => {
  const source = [open(on(1609))];
  const article = [open(read(1617))];

  it('does where its start goes to the article\'s year, between two of them, or back to the source\'s', () => {
    expect(articleMoves(source, article)).toBe(true);
    expect(articleMoves([], article)).toBe(true);
    expect(articleMoves(article, [open(read(1616))])).toBe(true);
    expect(articleMoves(article, source)).toBe(true);
    expect(articleMoves(article, [])).toBe(true);
  });

  it('does not where the source moved, or anything else of the list did', () => {
    expect(articleMoves(source, [open(on(1617))])).toBe(false);
    expect(articleMoves(article, [open(on(1500))])).toBe(false);
    expect(articleMoves([open(on(1500))], article)).toBe(false);
    expect(articleMoves(source, [until(read(1617), 1900)])).toBe(false);
    expect(articleMoves([until(on(1400), 1600), source[0]], [until(on(1401), 1600), article[0]])).toBe(false);
    expect(articleMoves(article, article)).toBe(false);
  });
});

describe('the gate over a start an article moves', () => {
  const gate: LifetimeGate = { sourceId: 4, gated: true, held: true };
  const stored = (stood: SourcedPeriod[], decidedBy: number | null = null) => ({ stood: { periods: stood, sourceId: 4, decidedBy } });
  const decide = (held: SourcedPeriod[], view: LifetimeView, roles?: OtherRoles, decidedBy: number | null = null) =>
    decideLifetime(stored(held, decidedBy), view, gate, TODAY, undefined, roles);
  const mosque = built(open(read(1617)));

  it('writes it unasked on a gated source\'s place readers see, and files it as the article\'s', () => {
    const decision = decide([open(on(1609))], mosque);
    expect(decision.write).toEqual({ stood: mosque.place.stood });
    expect(decision.changes).toMatchObject([{ field: 'stood', passedTheGate: 'article-date' }]);
    expect(decision.asked).toEqual([]);
  });

  it('writes the source\'s back unasked where the article no longer says a year', () => {
    const decision = decide([open(read(1617))], built(open(on(1609))));
    expect(decision.changes).toMatchObject([{ field: 'stood', passedTheGate: 'article-date' }]);
    expect(decision.asked).toEqual([]);
  });

  it('asks where an end comes beside it', () => {
    // An earlier standing's end moves with the start: the whole list is asked.
    const decision = decide([until(on(1400), 1600), open(on(1609))], built(until(on(1400), 1603), open(read(1617))));
    expect(decision.write).toEqual({});
    expect(decision.asked).toEqual([{ says: 'stood', ofMembership: false }]);
    expect(decide([open(on(1609))], built(until(read(1617), 1900))).asked).toEqual([{ says: 'stood', ofMembership: false }]);
  });

  it('keeps a curator\'s start', () => {
    const decision = decide([open(on(1609))], mosque, undefined, 11);
    expect([decision.write, decision.changes, decision.asked]).toEqual([{}, [], []]);
  });

  it('takes the kinds that follow the place with it, and not one a curator answered', () => {
    const before = [open(on(1609))];
    expect(decide(before, mosque, { others: [before, []] }).write).toEqual({ stood: mosque.place.stood });
    // The curator's word on another kind holds the place at 1609, and the year is this kind's alone.
    const answered = decide(before, mosque, { others: [before], answered: [before] });
    expect(answered.write).toEqual({});
    expect(answered.role).toEqual(mosque.place.stood);
  });

  it('leaves no kind the earlier start once the place moved', () => {
    const move = {
      placeBefore: [open(on(1609))], placeBy: { sourceId: 4, decidedBy: null }, placeAfter: mosque.place.stood!,
      memberships: [{ kindId: 4, dated: true }, { kindId: 8, dated: true }],
      own: { kindId: 4, standing: mosque.place.stood!, by: { sourceId: 4, decidedBy: null } },
    };
    expect(settleMemberships({ ...move, movedByArticle: true })).toEqual([]);
    expect(settleMemberships(move)).toMatchObject([{ kindId: 8, periods: move.placeBefore }]);
  });
});

describe('an article whose categories name a finishing year too', () => {
  it.each([
    ['none', 1617, false, [], false],
    ['the same', 1617, false, [1617], false],
    ['a year beside it', 1617, false, [1616], false],
    ['one that agrees among others', 1617, false, [1453, 1617], false],
    ['another: Marble Arch, moved by 1851', 1851, false, [1833], true],
    ['one of the decade', 1880, true, [1887], false],
    ['one outside the decade', 1880, true, [1895], true],
  ])('contradicts itself or not: %s', (_what, year, decade, filed, expected) => {
    expect(contradicted({ year, decade }, filed)).toBe(expected);
  });
});
