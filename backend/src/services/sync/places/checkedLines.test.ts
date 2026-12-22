/**
 * What a place's line comes to once the check has dropped a subject of it
 * (#3365, ADR-0295 decision 4), through `readCommemorates`. The places, their
 * claims and the verdicts are the development catalogue's and the
 * measurement's of 2026-12-22: the Vaillancourt Fountain in San Francisco
 * (Q3076099) is *named after* Armand Vaillancourt (Q2861981), who made it; the
 * Karl Marx Monument in Chemnitz (Q315569) *commemorates* the Karl Marx Year
 * (Q50814119) and depicts Karl Marx (Q9061); the Vendôme Column (Q1111051)
 * depicts Napoleon (Q517) and was raised to the battle of Austerlitz
 * (Q134114); the Tomb of the Unknown Soldier in Moscow (Q2075146) is narrowed
 * from World War II (Q362) to the Eastern Front (Q189266); the
 * Marx-Engels-Forum (Q31752) is named after Marx and Engels (Q34787). The
 * leads are written for the test in the shape of a lead.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../subset/commemorates.js', async (actual) => ({ ...(await actual<object>()), subsetSubjectClaims: vi.fn(), subsetSubjectKinds: vi.fn() }));
vi.mock('../subset/kit.js', async (actual) => ({ ...(await actual<object>()), subsetEnglishArticles: vi.fn(async () => new Map()) }));
vi.mock('./ownLanguage.js', async (actual) => ({ ...(await actual<object>()), fetchOwnLanguageArticles: vi.fn(async () => new Map()) }));

import { subsetSubjectClaims, subsetSubjectKinds } from '../subset/commemorates.js';
import { subsetOnlyDoor } from '../subset/reader.js';
import type { DedicationModel } from '../../ai/leadDedicationModels.js';
import { checkWith, lineAnswer, linesAsked, plainLeadsOf, type Verdicts } from '../../../testSupport/lineChecks.js';
import { readCommemorates, readingOfPlace, type CommemorationPlace, type CommemorationWiki, type SubjectClaims, type SubjectKind } from './commemorates.js';
import type { Lead } from './warNarrowing.js';

const FOUNTAIN = 'Q3076099';
const VAILLANCOURT = 'Q2861981';
const MARX_MONUMENT = 'Q315569';
const MARX_YEAR = 'Q50814119';
const MARX = 'Q9061';
const ENGELS = 'Q34787';
const VENDOME = 'Q1111051';
const NAPOLEON = 'Q517';
const AUSTERLITZ = 'Q134114';
const MOSCOW_TOMB = 'Q2075146';
const EASTERN_FRONT = 'Q189266';
const WW2 = 'Q362';
const FORUM = 'Q31752';
const CHRIST = 'Q302';

const NOT: Omit<SubjectKind, 'label'> = { human: false, event: false, holy: false, classical: false, war: false, occurrence: false, figure: false, group: false, span: null };
const KINDS = new Map<string, SubjectKind>([
  [VAILLANCOURT, { ...NOT, label: 'Armand Vaillancourt', human: true }],
  [MARX_YEAR, { ...NOT, label: 'Karl Marx Year', event: true }],
  [MARX, { ...NOT, label: 'Karl Marx', human: true }],
  [ENGELS, { ...NOT, label: 'Friedrich Engels', human: true }],
  [NAPOLEON, { ...NOT, label: 'Napoleon', human: true }],
  [AUSTERLITZ, { ...NOT, label: 'Battle of Austerlitz', event: true, occurrence: true }],
  [WW2, { ...NOT, label: 'World War II', event: true, occurrence: true, war: true, span: { from: 19390901, to: 19450902 } }],
  [EASTERN_FRONT, { ...NOT, label: 'Eastern Front', event: true, occurrence: true, span: { from: 19410622, to: 19450509 } }],
  [CHRIST, { ...NOT, label: 'Jesus Christ', human: true, holy: true }],
]);
const claims = (over: Partial<SubjectClaims>): SubjectClaims => ({ commemorates: [], mainSubjects: [], namedAfter: [], depicts: [], significantEvents: [], ...over });
const place = (qid: string, label: string): CommemorationPlace => ({ qid, label, articleUrl: `https://en.wikipedia.org/wiki/${label.replace(/ /g, '_')}` });

const ITEMS: Record<string, string> = { 'Battle of Austerlitz': AUSTERLITZ, 'Eastern Front (World War II)': EASTERN_FRONT };
const LEADS: Record<string, string> = {
  'Colonne Vendôme': 'The column was raised by Napoleon to commemorate the [[Battle of Austerlitz]].',
  'Tomb of the Unknown Soldier (Moscow)': 'A memorial dedicated to the Soviet soldiers killed on the [[Eastern Front (World War II)]].',
};

/** English Wikipedia with `LEADS`, the same in plain words, and these titles unread in them. */
const wiki = (failed: string[] = []): CommemorationWiki => ({
  categories: vi.fn(async () => new Map()),
  articleItems: vi.fn(async (titles: string[]) => new Map(titles.flatMap((t) => (ITEMS[t] ? [[t, { item: ITEMS[t], redirected: false }] as const] : [])))),
  leads: vi.fn(async (titles: string[]) => new Map<string, Lead>(titles.flatMap((t) => (LEADS[t] ? [[t, { wikitext: LEADS[t], revid: 1 }] as const] : [])))),
  plainLeads: vi.fn(async (titles: string[]) => plainLeadsOf(Object.fromEntries(titles.map((t) => [t, { text: `The lead of ${t}.`, revid: 1 }])), failed)(titles)),
});

/** A model that checks a line by `verdicts` and names the only link of a lead as its dedication. */
const model = (id: string, verdicts: Verdicts): DedicationModel => ({
  model: id,
  ask: vi.fn(async ({ user, schema }) => {
    const checked = lineAnswer(user, verdicts);
    if (checked) return checked;
    const [link] = (schema as { properties: { link: { enum: string[] } } }).properties.link.enum;
    return { stated: link !== 'none', link, subject_text: '', year: '', evidence: '' };
  }),
  logUsage: vi.fn(async () => undefined),
});

/** The readings of these places where both models give these verdicts. */
async function read(places: CommemorationPlace[], verdicts: Verdicts, door = wiki(), settled: string[] = []) {
  const models = [model('claude', verdicts), model('gpt', verdicts)];
  const check = checkWith(models, undefined, settled);
  const readings = await readCommemorates(places, subsetOnlyDoor(), door, check.reader, check);
  const lineOf = (qid: string) => { const line = readings.get(qid)?.commemorates; return line ? [line.via, ...line.subjects.map((s) => s.label)] : null; };
  const shownOf = (qid: string) => readings.get(qid)?.depicts?.subjects.map((s) => s.label) ?? null;
  return { readings, check, asked: linesAsked(models[0]), lineOf, shownOf, models };
}

beforeEach(() => {
  vi.mocked(subsetSubjectKinds).mockImplementation(async (ids) => new Map(ids.flatMap((id) => (KINDS.has(id) ? [[id, KINDS.get(id)!] as const] : []))));
  vi.mocked(subsetSubjectClaims).mockResolvedValue(new Map([
    [FOUNTAIN, claims({ namedAfter: [VAILLANCOURT] })],
    [MARX_MONUMENT, claims({ commemorates: [MARX_YEAR], depicts: [MARX] })],
    [VENDOME, claims({ depicts: [NAPOLEON] })],
    [MOSCOW_TOMB, claims({ commemorates: [WW2] })],
    [FORUM, claims({ namedAfter: [MARX, ENGELS], depicts: [MARX, ENGELS] })],
  ]));
});

describe('a line the check took a subject off', () => {
  it('names nobody where no later step does: the Vaillancourt Fountain', async () => {
    const { readings, check, lineOf } = await read([place(FOUNTAIN, 'Vaillancourt Fountain')], { 'Armand Vaillancourt': 'not_this' });
    expect(lineOf(FOUNTAIN)).toBeNull();
    expect([...check.dropped.get(FOUNTAIN)!]).toEqual([VAILLANCOURT]);
    // Read, and read as nobody: the line the place holds goes.
    expect(readings.unread.has(FOUNTAIN)).toBe(false);
  });

  it('is answered by the next step that names someone, which is checked in its turn: the Karl Marx Monument', async () => {
    const { asked, lineOf, shownOf } = await read([place(MARX_MONUMENT, 'Karl Marx Monument')], { 'Karl Marx Year': 'not_this' });
    expect(lineOf(MARX_MONUMENT)).toEqual(['depicts', 'Karl Marx']);
    expect(asked).toEqual([['Karl Marx Year'], ['Karl Marx']]);
    // Said on one line and not on both.
    expect(shownOf(MARX_MONUMENT)).toBeNull();
  });

  it('is answered by the lead step last, and the subject it lost is what the work shows: the Vendôme Column', async () => {
    const { asked, lineOf, shownOf } = await read([place(VENDOME, 'Colonne Vendôme')], { Napoleon: 'not_this' });
    expect(lineOf(VENDOME)).toEqual(['lead', 'Battle of Austerlitz']);
    expect(asked).toEqual([['Napoleon'], ['Battle of Austerlitz']]);
    expect(shownOf(VENDOME)).toEqual(['Napoleon']);
  });

  it('is read again as its war where what the war was narrowed to is refused: the Unknown Soldier in Moscow', async () => {
    const { asked, lineOf } = await read([place(MOSCOW_TOMB, 'Tomb of the Unknown Soldier (Moscow)')], { 'Eastern Front': 'not_this' });
    expect(lineOf(MOSCOW_TOMB)).toEqual(['commemorates', 'World War II']);
    expect(asked).toEqual([['Eastern Front'], ['World War II']]);
  });

  it('keeps the subjects it was left with, unasked again: the Marx-Engels-Forum, were Engels refused', async () => {
    const { asked, lineOf, shownOf } = await read([place(FORUM, 'Marx-Engels-Forum')], { 'Friedrich Engels': 'not_this' });
    expect(lineOf(FORUM)).toEqual(['named-after', 'Karl Marx']);
    expect(asked).toEqual([['Karl Marx', 'Friedrich Engels']]);
    expect(shownOf(FORUM)).toEqual(['Friedrich Engels']);
  });

  it('leaves a scene a scene: four of five figures left are no dedication', () => {
    const five = [NAPOLEON, MARX, ENGELS, VAILLANCOURT, CHRIST];
    const scene = claims({ depicts: five });
    const kinds = new Map([...KINDS, [CHRIST, { ...KINDS.get(CHRIST)!, holy: false }]]);
    const filed = { memorials: [], concerning: [], statues: [], statueCategories: 0 };
    expect(readingOfPlace(scene, filed, kinds, new Map(), 'A scene', { dropped: new Set([NAPOLEON]) }).commemorates).toBeNull();
  });

  it('is widened by no statement that names the subject the category lost', () => {
    // Filed under Marx's memorials alone, and named after both (#2456), were Engels refused.
    const filed = { memorials: [MARX], concerning: [], statues: [], statueCategories: 0 };
    const both = claims({ namedAfter: [MARX, ENGELS] });
    expect(readingOfPlace(both, filed, KINDS, new Map()).commemorates?.subjects).toHaveLength(2);
    expect(readingOfPlace(both, filed, KINDS, new Map(), 'Forum', { dropped: new Set([ENGELS]) }).commemorates).toMatchObject({ via: 'memorials-category', subjects: [{ item: MARX }] });
  });
});

describe('a line the check could not read', () => {
  it('leaves the place unread and asks no later step, and shows whom the work shows', async () => {
    const { readings, check, lineOf, shownOf, models } = await read([place(VENDOME, 'Colonne Vendôme')], {}, wiki(['Colonne Vendôme']));
    expect([...readings.unread]).toEqual([VENDOME]);
    expect([...readings.unreadLeads]).toEqual([VENDOME]);
    expect([...check.unread]).toEqual([VENDOME]);
    expect([lineOf(VENDOME), shownOf(VENDOME)]).toEqual([null, ['Napoleon']]);
    expect(models[0].ask).not.toHaveBeenCalled();
  });

  it('retypes no statue as religious for want of an answer', async () => {
    vi.mocked(subsetSubjectClaims).mockResolvedValue(new Map([[VENDOME, claims({ commemorates: [NAPOLEON], depicts: [CHRIST] })]]));
    const { readings } = await read([place(VENDOME, 'Colonne Vendôme')], {}, wiki(['Colonne Vendôme']));
    expect(readings.get(VENDOME)?.religious).toBeUndefined();
  });
});

describe('a line the check does not ask about', () => {
  it('is taken as the step read it: a curator\'s, and one of a place with no English article', async () => {
    const noArticle = { ...place(FORUM, 'Marx-Engels-Forum'), articleUrl: null };
    const { asked, lineOf } = await read([place(FOUNTAIN, 'Vaillancourt Fountain'), noArticle], { 'Armand Vaillancourt': 'not_this' }, wiki(), [FOUNTAIN]);
    expect(asked).toEqual([]);
    expect(lineOf(FOUNTAIN)).toEqual(['named-after', 'Armand Vaillancourt']);
    expect(lineOf(FORUM)).toEqual(['named-after', 'Karl Marx', 'Friedrich Engels']);
  });
});
