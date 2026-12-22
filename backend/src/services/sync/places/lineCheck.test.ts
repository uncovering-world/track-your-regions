/**
 * The check of a *Commemorates* line against its article (#3365, ADR-0295).
 * The places, their lines and the verdicts are the measurement's of
 * 2026-12-22: the Vaillancourt Fountain in San Francisco, named after its
 * sculptor; the Karl Marx Monument in Chemnitz, whose *commemorates* names the
 * Karl Marx Year; the Marx-Engels-Forum in Berlin. The leads are their first
 * words. No model and no wiki is asked.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn(async () => ({ rows: [] })) } }));

import { pool } from '../../../db/index.js';
import { AISpendingLimitReached } from '../../ai/spendingLimit.js';
import { UNTRUSTED_DATA_RULE } from '../../ai/openaiShared.js';
import {
  answersOf, checkLines, droppedOf, drops, lineCheckTally, lineKey, lineQuestion, LINE_CALLS_PER_RUN, LINE_QUESTION_VERSION, MOST_SUBJECTS, type LineCheck, type LineToCheck,
} from './lineCheck.js';
import { lineAnswerStore } from './lineCheckStore.js';
import { checkWith, lineModel, linesAsked, memoryLines, plainLeadsOf } from '../../../testSupport/lineChecks.js';

const FOUNTAIN = 'Q3076099';
const FORUM = 'Q31752';
const VAILLANCOURT = { item: 'Q2861981', label: 'Armand Vaillancourt' };
const MARX = { item: 'Q9061', label: 'Karl Marx' };
const ENGELS = { item: 'Q34787', label: 'Friedrich Engels' };

const LEADS = {
  'Vaillancourt Fountain': { text: 'Vaillancourt Fountain is a large fountain in San Francisco. It was designed by the Québécois artist Armand Vaillancourt.', revid: 11 },
  'Marx-Engels-Forum': { text: 'Marx-Engels-Forum is a public park in Berlin featuring a statue of Karl Marx and Friedrich Engels.', revid: 12 },
};
const fountain: LineToCheck = { qid: FOUNTAIN, name: 'Vaillancourt Fountain', title: 'Vaillancourt Fountain', subjects: [VAILLANCOURT] };
const forum: LineToCheck = { qid: FORUM, name: 'Marx-Engels Forum', title: 'Marx-Engels-Forum', subjects: [MARX, ENGELS] };
const EN = { wiki: 'enwiki' };
const REFUSED = { 'Armand Vaillancourt': 'not_this' } as const;

const checking = (check: LineCheck, lines: LineToCheck[] = [fountain], picked = false, plainLeads = plainLeadsOf(LEADS)) =>
  checkLines(lines, EN, picked, { plainLeads }, check);

describe('the question', () => {
  it('names the place, its subjects by number and the lead, each fenced as data', () => {
    const { system, user } = lineQuestion('Marx-Engels Forum >>>', forum.subjects, LEADS['Marx-Engels-Forum'].text);
    expect(system.startsWith("You check one line on a traveller's card")).toBe(true);
    expect(system.endsWith(UNTRUSTED_DATA_RULE)).toBe(true);
    expect(user).toMatch(/^Place: <<<Marx-Engels Forum *>>>\nThe line says it commemorates:\n1\. <<<Karl Marx>>>\n2\. <<<Friedrich Engels>>>\n\nText:\n<<</);
    expect(user.endsWith(`${LEADS['Marx-Engels-Forum'].text}>>>`)).toBe(true);
  });

  it('is answered only by one verdict of the list for every subject', () => {
    const one = (number: number, verdict = 'fits') => ({ number, verdict, subject: '', evidence: 'x'.repeat(900) });
    expect(answersOf({ answers: [one(2), one(1, 'silent')] }, forum.subjects)?.map((a) => [a.item, a.verdict])).toEqual([[MARX.item, 'silent'], [ENGELS.item, 'fits']]);
    expect(answersOf({ answers: [one(1), one(2)] }, forum.subjects)?.[0].evidence).toHaveLength(500);
    expect(answersOf({ answers: [one(1)] }, forum.subjects)).toBeNull();
    expect(answersOf({ answers: [one(1), one(1), one(2)] }, forum.subjects)).toBeNull();
    expect(answersOf({ answers: [one(1), one(2, 'maybe')] }, forum.subjects)).toBeNull();
    expect(answersOf(null, forum.subjects)).toBeNull();
    expect(answersOf({ answers: 'none' }, forum.subjects)).toBeNull();
  });
});

describe('a verdict', () => {
  it('drops a statement\'s or a category\'s subject where one model refuses it and the other agrees it does not hold (decision 2)', () => {
    expect(drops(['not_this', 'not_this'], false)).toBe(true);
    expect(drops(['says_nothing', 'not_this'], false)).toBe(true);
    expect(drops(['narrower', 'says_nothing'], false)).toBe(true);
    expect(drops(['not_this', 'fits'], false)).toBe(false);
    expect(drops(['not_this', 'silent'], false)).toBe(false);
    expect(drops(['narrower', 'narrower'], false)).toBe(false);
    // One model alone is not two: nothing is dropped on it.
    expect(drops(['not_this'], false)).toBe(false);
  });

  it('drops the lead step\'s own pick where either model refuses it (decision 3)', () => {
    expect(drops(['fits', 'not_this'], true)).toBe(true);
    expect(drops(['says_nothing', 'silent'], true)).toBe(true);
    expect(drops(['narrower', 'silent'], true)).toBe(false);
    expect(drops(['fits', 'fits'], true)).toBe(false);
  });

  it('is read subject by subject', () => {
    const said = (marx: 'fits' | 'not_this', engels: 'fits' | 'not_this') => [
      { item: ENGELS.item, verdict: engels, subject: '', evidence: '' }, { item: MARX.item, verdict: marx, subject: '', evidence: '' },
    ];
    expect([...droppedOf(forum.subjects, [said('fits', 'not_this'), said('not_this', 'not_this')], false)]).toEqual([ENGELS.item]);
  });
});

describe('checking the lines of a run', () => {
  it('drops the sculptor the Vaillancourt Fountain is named after, and keeps both of the Marx-Engels-Forum', async () => {
    const models = [lineModel('claude', REFUSED), lineModel('gpt', REFUSED)];
    const check = checkWith(models);
    const outcomes = await checking(check, [fountain, forum]);
    expect([...outcomes.get(FOUNTAIN)!.dropped]).toEqual([VAILLANCOURT.item]);
    expect(outcomes.get(FORUM)).toEqual({ read: true, dropped: new Set() });
    // The whole line is one question of each model.
    for (const model of models) expect(linesAsked(model)).toEqual([['Armand Vaillancourt'], ['Karl Marx', 'Friedrich Engels']]);
    expect(lineCheckTally(check)).toEqual({ checked: 2, dropped: 1, unread: 0 });
    expect(check.dropped).toEqual(new Map([[FOUNTAIN, new Set([VAILLANCOURT.item])]]));
  });

  it('asks nothing again while the article and the line stand, whatever the line\'s order, and asks again once either changed', async () => {
    const store = memoryLines();
    await checking(checkWith([lineModel('claude'), lineModel('gpt')], store), [forum]);
    expect([...store.rows.keys()]).toEqual(['claude', 'gpt'].map((model) => lineKey({ title: 'Marx-Engels-Forum', items: [MARX.item, ENGELS.item], model })));
    const again = [lineModel('claude'), lineModel('gpt')];
    await checking(checkWith(again, store), [{ ...forum, subjects: [ENGELS, MARX] }]);
    expect(again[0].ask).not.toHaveBeenCalled();
    await checking(checkWith(again, store), [{ ...forum, subjects: [MARX] }]);
    expect(again[0].ask).toHaveBeenCalledTimes(1);
    const later = { 'Marx-Engels-Forum': { ...LEADS['Marx-Engels-Forum'], revid: 13 } };
    await checking(checkWith(again, store), [forum], false, plainLeadsOf(later));
    expect(again[0].ask).toHaveBeenCalledTimes(2);
  });

  it('leaves a line unread where a model gives no answer, keeps none, and stands by its answer about an earlier revision', async () => {
    const store = memoryLines();
    const silent = { ...lineModel('gpt'), ask: vi.fn(async () => null) };
    const check = checkWith([lineModel('claude', REFUSED), silent], store);
    expect((await checking(check)).get(FOUNTAIN)).toEqual({ read: false, dropped: new Set() });
    expect([...store.rows.keys()]).toEqual([lineKey({ title: 'Vaillancourt Fountain', items: [VAILLANCOURT.item], model: 'claude' })]);
    expect(lineCheckTally(check)).toEqual({ checked: 0, dropped: 0, unread: 1 });

    await store.keep({ wiki: 'enwiki', title: 'Vaillancourt Fountain', items: [VAILLANCOURT.item], model: 'gpt' },
      { revid: 10, answers: [{ item: VAILLANCOURT.item, verdict: 'not_this', subject: '', evidence: '' }] });
    expect([...(await checking(checkWith([lineModel('claude', REFUSED), silent], store))).get(FOUNTAIN)!.dropped]).toEqual([VAILLANCOURT.item]);
  });

  it('leaves a line unread where its lead could not be fetched, and takes it as read where the article has none', async () => {
    const models = [lineModel('claude', REFUSED), lineModel('gpt', REFUSED)];
    const check = checkWith(models);
    expect((await checking(check, [fountain], false, plainLeadsOf({}, ['Vaillancourt Fountain']))).get(FOUNTAIN)?.read).toBe(false);
    expect((await checking(checkWith(models), [fountain], false, plainLeadsOf({}))).has(FOUNTAIN)).toBe(false);
    expect(models[0].ask).not.toHaveBeenCalled();
    expect([...check.unread]).toEqual([FOUNTAIN]);
  });

  it('makes no call once the spending limit refused one, and still reads the answers it holds', async () => {
    const store = memoryLines();
    await checking(checkWith([lineModel('claude'), lineModel('gpt')], store), [forum]);
    const limited = { ...lineModel('claude'), ask: vi.fn(async () => { throw new AISpendingLimitReached('month'); }) };
    const other = lineModel('gpt', REFUSED);
    const check = checkWith([limited, other], store);
    // The limit is reached on the first line: the lines after it are not asked about.
    const more = Array.from({ length: 9 }, (_, i) => ({ ...fountain, qid: `Q90000000${i}` }));
    for (const line of [fountain, ...more]) await checking(check, [line]);
    const outcomes = await checking(check, [forum]);
    expect(limited.ask).toHaveBeenCalledTimes(1);
    expect(outcomes.get(FORUM)?.read).toBe(true);
    expect(lineCheckTally(check)).toEqual({ checked: 1, dropped: 0, unread: 10, limited: 'month' });
  });

  it('asks no more than a run may, and leaves the rest for the next one', async () => {
    const store = memoryLines();
    const models = [lineModel('claude'), lineModel('gpt')];
    const check = checkWith(models, store);
    check.calls = LINE_CALLS_PER_RUN - 2;
    await checking(check, [fountain]);
    expect(check.spent).toBeUndefined();
    expect((await checking(check, [forum])).get(FORUM)?.read).toBe(false);
    expect(models.map((model) => vi.mocked(model.ask).mock.calls.length)).toEqual([1, 1]);
    expect(lineCheckTally(check)).toEqual({ checked: 1, dropped: 0, unread: 1, spent: true });
    // An answer already kept is read all the same, and the next run asks about the other.
    expect((await checking(check, [fountain])).get(FOUNTAIN)?.read).toBe(true);
    expect((await checking(checkWith(models, store), [forum])).get(FORUM)?.read).toBe(true);
  });

  it('stops asking a model the provider no longer serves', async () => {
    const gone = { ...lineModel('gpt'), ask: vi.fn(async () => { throw Object.assign(new Error('no such model'), { status: 404 }); }) };
    const check = checkWith([lineModel('claude'), gone]);
    await checking(check);
    await checking(check, [forum]);
    expect(gone.ask).toHaveBeenCalledTimes(1);
    expect(check.reader.unavailable).toEqual({ model: 'gpt', reason: 'no such model' });
  });

  it('asks nothing about a line a curator settled, nor one of more subjects than were measured', async () => {
    const models = [lineModel('claude', REFUSED), lineModel('gpt', REFUSED)];
    const plainLeads = plainLeadsOf(LEADS);
    expect((await checking(checkWith(models, memoryLines(), [FOUNTAIN]), [fountain], false, plainLeads)).size).toBe(0);
    const crowd = { ...forum, subjects: Array.from({ length: MOST_SUBJECTS + 1 }, (_, i) => ({ item: `Q90${i}`, label: `Person ${i}` })) };
    // What was said of the place's line before is not said of this one.
    const check = checkWith(models);
    check.checked.add(crowd.qid);
    expect((await checking(check, [crowd], false, plainLeads)).size).toBe(0);
    expect([...check.checked]).toEqual([]);
    expect(plainLeads).not.toHaveBeenCalled();
    expect(models[0].ask).not.toHaveBeenCalled();
  });

  it('stops asking on a Cancel, and leaves the rest unread', async () => {
    const models = [lineModel('claude'), lineModel('gpt')];
    const check = checkWith(models);
    check.reader.isCancelled = () => true;
    expect((await checking(check)).get(FOUNTAIN)?.read).toBe(false);
    expect(models[0].ask).not.toHaveBeenCalled();
  });
});

describe('the kept answers', () => {
  it('are written under the line\'s set of items and this version of the question', async () => {
    const answers = [{ item: ENGELS.item, verdict: 'fits' as const, subject: '', evidence: '' }];
    await lineAnswerStore.keep({ wiki: 'enwiki', title: 'Marx-Engels-Forum', items: [MARX.item, ENGELS.item], model: 'gpt' }, { revid: 12, answers });
    const [sql, params] = vi.mocked(pool.query).mock.calls.at(-1)! as unknown as [string, unknown[]];
    expect(sql).toMatch(/INSERT INTO workbench\.subject_line_checks/);
    expect(params).toEqual(['enwiki', 'Marx-Engels-Forum', [ENGELS.item, MARX.item], 'gpt', LINE_QUESTION_VERSION, 12, JSON.stringify(answers)]);
  });
});
