/**
 * The review over all the cities (#3473): each difference under the first cause that takes it, the groups owed a
 * cause apart from single records, a reading that keeps its day while nothing moved, and the check that a complete
 * city was read.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { findingsFileSchema, type Finding } from './fileSchema.js';
import { FINDINGS_FILE, FINDINGS_READ_FILE, findingsProblems } from './findings.js';
import { owedACause, readingOf, renderReview, review, type Difference } from './review.js';

const difference = (subject: string, over: Partial<Difference> = {}): Difference => ({
  city: subject.split('/')[0]!, subject, sort: 'place', kinds: ['places-of-worship'], live: true,
  field: 'name', outcome: 'differ', gold: 'Byodo-in', catalogue: 'Byōdō-in Temple', ...over,
});

const names: Finding = { cause: 'names', finding: 'a label', verdict: 'asked', issues: [7], match: [{ field: 'name', outcome: ['differ'] }] };
const brackets: Finding = {
  cause: 'brackets', finding: 'a town in brackets', verdict: 'accepted', reason: 'it tells two places apart',
  match: [{ field: 'name', outcome: ['differ'], catalogue: '(' }],
};

const COMPLETE = ['kyoto', 'rome'];

describe('review', () => {
  it('gives a difference to the first cause that takes it', () => {
    const two = [difference('kyoto/byodo-in'), difference('rome/church-of-the-gesu', { catalogue: 'Church of the Gesù (Rome)' })];
    const causes = (findings: Finding[]) => review(two, findings).causes.map((one) => one.differences.map((held) => held.subject));
    expect(causes([brackets, names])).toEqual([['rome/church-of-the-gesu'], ['kyoto/byodo-in']]);
    expect(causes([names, brackets])).toEqual([['kyoto/byodo-in', 'rome/church-of-the-gesu'], []]);
  });

  it.each<[string, Finding['match'][number], string[]]>([
    ['the kinds', { field: 'found', outcome: ['missing'], kinds: ['art-museums'] }, ['rome/a']],
    ['a kind only proposed', { field: 'found', outcome: ['missing'], live: false }, ['rome/b']],
    ['the sort', { field: 'found', outcome: ['missing'], sort: 'work' }, ['rome/c']],
    ['named subjects', { field: 'found', outcome: ['missing'], subjects: ['rome/b', 'rome/c'] }, ['rome/b', 'rome/c']],
    ['the gold\'s words', { field: 'found', outcome: ['missing'], gold: 'fresco' }, ['rome/c']],
    ['every part of it at once', { field: 'found', outcome: ['missing'], live: true, sort: 'work' }, ['rome/c']],
    ['the outcome', { field: 'found', outcome: ['other shape'] }, []],
  ])('selects by %s', (_name, selector, expected) => {
    const missing = { field: 'found', outcome: 'missing' as const, gold: '', catalogue: '' };
    const held = review([
      difference('rome/a', { ...missing, kinds: ['art-museums', 'architecture'] }),
      difference('rome/b', { ...missing, kinds: ['neighbourhoods'], live: false }),
      difference('rome/c', { ...missing, kinds: ['notable-works'], sort: 'work', gold: 'fresco' }),
    ], [{ ...names, match: [selector] }]);
    expect(held.causes[0]!.differences.map((one) => one.subject)).toEqual(expected);
  });

  it('owes a cause to five differences in two cities, and leaves fewer, or one city\'s own, as single records', () => {
    const rome = [1, 2, 3, 4].map((n) => difference(`rome/${n}`));
    expect(owedACause(review(rome, []))).toEqual([]);
    expect(owedACause(review([...rome, difference('rome/5')], []))).toEqual([]);
    expect(owedACause(review([...rome, difference('kyoto/1')], [])).map((group) => group.name)).toEqual(['name, differ']);
    expect(owedACause(review([...rome, difference('kyoto/1')], [names]))).toEqual([]);
  });
});

describe('the reading', () => {
  const read = review([difference('kyoto/a'), difference('kyoto/a', { field: 'type' }), difference('rome/b')], [names]);

  it('counts a cause by its facts, subjects and cities, and what has none', () => {
    expect(readingOf(read, COMPLETE, '2026-12-23')).toEqual({
      read: '2026-12-23', cities: COMPLETE, causes: { names: { facts: 2, subjects: 2, cities: { kyoto: 1, rome: 1 } } }, without_cause: 1,
    });
  });

  it('keeps its day while every count is the same, and takes the new one when a count moved', () => {
    const last = readingOf(read, COMPLETE, '2026-12-23');
    expect(readingOf(read, COMPLETE, '2027-01-05', last).read).toBe('2026-12-23');
    expect(readingOf(review([difference('kyoto/a')], [names]), COMPLETE, '2027-01-05', last).read).toBe('2027-01-05');
  });

  it('says what moved since, a cause that closed included', () => {
    const last = readingOf(read, ['rome'], '2026-12-23');
    const none = renderReview(review([], [names, brackets]), COMPLETE, last);
    expect(none).toContain('New cities: kyoto.');
    expect(none).toContain('| names | #7 | 0 | closed, was 2 |');
    expect(none).toContain('| brackets | accepted | 0 | new |');
    expect(renderReview(read, COMPLETE, last)).toContain('| names | #7 | 2 | — | 2 | 2 | kyoto/a, rome/b |');
  });
});

describe('findingsProblems', () => {
  let folder: string;
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'findings-')); });
  afterEach(() => { rmSync(folder, { recursive: true, force: true }); });

  const written = (findings: unknown, last?: unknown): string[] => {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file of the test's own temporary folder
    writeFileSync(join(folder, FINDINGS_FILE), JSON.stringify(findings));
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- same
    if (last) writeFileSync(join(folder, FINDINGS_READ_FILE), JSON.stringify(last));
    else rmSync(join(folder, FINDINGS_READ_FILE), { force: true });
    return findingsProblems(folder, COMPLETE, new Set(['rome/pantheon']));
  };
  const counted = { facts: 1, subjects: 1, cities: { rome: 1 } };
  const last = { read: '2026-12-23', cities: COMPLETE, causes: { names: counted }, without_cause: 0 };

  it('passes the causes read over every complete city', () => {
    expect(written([names], last)).toEqual([]);
  });

  it('names a complete city that was not read', () => {
    expect(written([names], { ...last, cities: ['rome'] })).toEqual([expect.stringMatching(/^kyoto: the city is complete.*\/gold-review/)]);
    expect(written([names])).toEqual([expect.stringMatching(/^kyoto: /), expect.stringMatching(/^rome: /)]);
  });

  it('names a cause not counted, one counted and gone, one written twice, and a subject that is none', () => {
    expect(written([names, brackets], last)).toEqual([expect.stringContaining('brackets is not in the last reading')]);
    expect(written([], last)).toEqual([expect.stringContaining('names is no cause')]);
    expect(written([names, names], last)).toEqual([expect.stringContaining('names is written twice')]);
    expect(written([{ ...names, match: [{ field: 'name', outcome: ['differ'], subjects: ['rome/nowhere'] }] }], last)).toEqual([expect.stringContaining('rome/nowhere')]);
  });

  it.each<[string, unknown]>([
    ['an asked cause without an issue', { ...names, issues: [] }],
    ['an accepted one without a reason', { ...brackets, reason: '' }],
    ['a selector with a word it does not know', { ...names, match: [{ field: 'name', outcome: ['differ'], city: 'rome' }] }],
    ['an outcome that is none', { ...names, match: [{ field: 'name', outcome: ['agree'] }] }],
  ])('refuses %s', (_name, finding) => {
    expect(findingsFileSchema.safeParse([finding]).success).toBe(false);
    expect(written([finding], last).length).toBeGreaterThan(0);
  });
});
