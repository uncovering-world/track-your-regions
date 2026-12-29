import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { added, faultOf, kindsOf, lineOf, main, parse, updated } from './wikidata-finding.mjs';

const TODAY = '2026-12-29';
const ship = { item: 'Q1711677', name: 'Khufu ship', property: 'P276', says: null, right: 'Grand Egyptian Museum', evidence: 'https://example.org/ship', by: 'a session' };
const temple = { ...ship, item: 'Q1', name: 'Temple', property: 'P625', says: '39.88, 116.41', right: null };

describe('wikidata-finding: a line', () => {
  it('passes with everything said, whether Wikidata is silent, wrong or only contradicted', () => {
    expect(faultOf(lineOf(ship, TODAY))).toBeNull();
    expect(faultOf(lineOf(temple, TODAY))).toBeNull();
    expect([ship, { ...ship, says: 'Cairo' }, temple, { ...ship, right: null }, { ...ship, settled: TODAY }].map((one) => kindsOf(lineOf(one, TODAY)))).toEqual([['missing'], ['wrong'], ['undecided'], ['missing', 'undecided'], ['settled']]);
  });

  it.each([
    ['item', { item: 'Khufu ship' }], ['property', { property: 'location' }], ['says', { says: undefined }], ['right', { right: undefined }],
    ['known from', { evidence: ' ' }], ['who found it', { by: undefined }], ['already', { says: 'x', right: 'x' }],
  ])('is refused where its %s is missing or no such thing', (word, over) => {
    expect(faultOf(lineOf({ ...ship, ...over }, TODAY))).toContain(word);
  });

  it('is kept back where it rests on OpenStreetMap alone, and not where another source says it too', () => {
    const osm = 'https://www.openstreetmap.org/way/1';
    expect(lineOf({ ...ship, evidence: osm }, TODAY).keep).toContain('OpenStreetMap');
    expect(lineOf({ ...ship, evidence: `${osm} https://example.org/ship` }, TODAY).keep).toBeNull();
    expect(lineOf({ ...ship, keep: 'our own call' }, TODAY).keep).toBe('our own call');
  });
});

describe('wikidata-finding: the list', () => {
  it('keeps a finding once, and two on one property where Wikidata says two things', () => {
    const { list } = added([], [ship, { ...ship, says: 'Cairo' }], TODAY);
    expect(list).toHaveLength(2);
    const again = added(list, [{ ...ship, right: 'elsewhere' }], TODAY);
    expect([again.list.length, again.already.length]).toEqual([2, 1]);
  });

  it('takes none of several where one is at fault', () => {
    expect(() => added([], [ship, { ...temple, by: '' }], TODAY)).toThrow('finding 2: says who found it');
  });

  it('changes the one finding meant', () => {
    const { list } = added([], [ship, temple], TODAY);
    expect(kindsOf(updated(list, { item: 'Q1', property: 'P625' }, { right: '39.88, 116.40' })[1])).toEqual(['wrong']);
    expect(() => updated(list, { item: 'Q2', property: 'P625' }, {})).toThrow('no finding');
    expect(() => updated(added(list, [{ ...ship, says: 'Cairo' }], TODAY).list, { item: 'Q1711677', property: 'P276' }, {})).toThrow('2 findings');
  });
});

it('works out again whether a finding may be passed on when its evidence changes, and leaves a reason given by hand', () => {
  const osm = 'https://www.openstreetmap.org/way/1';
  const keepAfter = (given, change) => updated(added([], [given], TODAY).list, { item: given.item, property: given.property }, change)[0].keep;
  expect(keepAfter(ship, { evidence: osm })).toContain('OpenStreetMap');
  expect(keepAfter({ ...ship, evidence: osm }, { evidence: `${osm} https://example.org/ship` })).toBeNull();
  expect(keepAfter({ ...ship, keep: 'our own call' }, { evidence: osm })).toBe('our own call');
  expect(keepAfter(ship, { keep: 'our own call' })).toBe('our own call');
});

describe('wikidata-finding: the command', () => {
  let dir;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'findings-')); vi.spyOn(console, 'log').mockImplementation(() => {}); });
  afterEach(() => { rmSync(dir, { recursive: true }); vi.restoreAllMocks(); });
  const stored = () => parse(readFileSync(join(dir, 'wikidata-findings.jsonl'), 'utf8'));
  const run = (...args) => main(args, { dir, today: TODAY });

  it('writes a line, then settles it', () => {
    run('add', '--item', ship.item, '--property', 'P276', '--silent', '--right', ship.right, '--evidence', ship.evidence, '--by', 'me');
    expect(stored()).toMatchObject([{ item: ship.item, says: null, right: ship.right, found: TODAY, settled: null }]);
    run('update', '--item', ship.item, '--property', 'P276', '--settled');
    expect(stored()[0].settled).toBe(TODAY);
    run('check');
  });

  it('writes nothing where the line is refused, and lets the next one write', () => {
    expect(() => run('add', '--item', ship.item, '--property', 'P276', '--silent', '--evidence', 'x', '--by', 'me')).toThrow('--undecided');
    run('add', '--item', ship.item, '--property', 'P276', '--silent', '--undecided', '--evidence', 'x', '--by', 'me');
    expect(stored()).toHaveLength(1);
  });

  it('waits for another writer', () => {
    const lock = join(dir, 'wikidata-findings.jsonl.lock');
    mkdirSync(lock);
    const wait = vi.spyOn(Atomics, 'wait').mockImplementation(() => { rmSync(lock, { recursive: true }); return 'timed-out'; });
    run('add', '--item', ship.item, '--property', 'P276', '--silent', '--undecided', '--evidence', 'x', '--by', 'me');
    expect([wait.mock.calls.length, stored().length]).toEqual([1, 1]);
  });
});
