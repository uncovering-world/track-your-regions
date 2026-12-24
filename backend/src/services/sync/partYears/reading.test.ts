import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../jev/jevClient.js', async (actual) => ({
  ...(await actual<typeof import('../../jev/jevClient.js')>()), jevConfigured: vi.fn(() => true), askJevChoices: vi.fn(),
}));

import { askJevChoices, JEV_MODEL } from '../../jev/jevClient.js';
import type { KeptAnswer } from '../../jev/partYearQuestion.js';
import { countingLiveRequests } from '../../liveRequests.js';
import type { DecisionYears } from '../decisionYears.js';
import type { Openings } from '../places/articleOpenings.js';
import { LeadsRead } from '../places/warNarrowing.js';
import type { HeldStart } from './heldStart.js';
import { planSite, readPartYears, startsOf } from './reading.js';
import type { PartYearStore } from './readingStore.js';
import type { ExtendedSite } from './sites.js';

/** What dates the parts of an extended site, and in which order (#3562, ADR-0322). */

const EXTENDED: DecisionYears = { inscribed: 1984, later: [2005] };
const EARLIER = { y1984: 0.98 };
const LATER = { y2005: 0.98 };

/** The parts numbered `refs`, with what their records hold and what was read of each. */
function site(refs: readonly string[], { lost = false, held = {} }: { lost?: boolean; held?: Record<string, Partial<HeldStart>> } = {}): ExtendedSite {
  return {
    site: '320', place: 320, name: 'Works of Antoni Gaudí', url: null, articles: [{ wiki: 'enwiki', title: 'Works' }], lost_parts: lost,
    parts: refs.map((ref, at) => ({
      record: at + 1, ref: `320${ref}`, listed: `Part ${ref}`, name: `Part ${ref}`, lon: null, lat: null, articles: [], url: null,
      held: { year: null, with_site: false, basis: null, settled: false, ...held[ref] }, seen_year: 2026, seen_at: '2026-12-01',
    })),
  };
}

/** Each part's start, as `1984 number`, by its number. */
function dated(of: ExtendedSite, decisions: DecisionYears, read: readonly KeptAnswer[] | null = null): Record<string, string> {
  const answers = read && new Map(read.map((answer, at) => [at + 1, answer] as const));
  return Object.fromEntries(startsOf(planSite(of, decisions), answers)
    .map(({ part, start }) => [part.ref.slice(3), start === 'not-known' ? start : `${start.year} ${start.basis}`]));
}

describe('a site an original part has left', () => {
  it('gives none of the parts left the inscription\'s year against the articles', () => {
    expect(dated(site(['-002', '-003'], { lost: true }), EXTENDED, [LATER, LATER])).toEqual({ '-002': '2005 article', '-003': '2005 article' });
    expect(dated(site(['-002'], { lost: true }), EXTENDED, [LATER])).toEqual({ '-002': '2005 article' });
  });

  it('nor by the numbers: the one part left under the older suffix goes to the articles', () => {
    const three: DecisionYears = { inscribed: 1978, later: [2008, 2013] };
    const refs = ['bis-002', 'ter-003'];
    expect(dated(site(refs), three)).toEqual({ 'bis-002': '1978 number', 'ter-003': '2013 number' });
    expect(dated(site(refs, { lost: true }), three)).toEqual({ 'bis-002': 'not-known', 'ter-003': '2013 number' });
    expect(dated(site(refs, { lost: true }), three, [{ y2008: 0.98 }, null])).toEqual({ 'bis-002': '2008 article', 'ter-003': '2013 number' });
  });

  it('nor where a curator dated the other', () => {
    const settled = { '-002': { year: 2005, settled: true } };
    expect(dated(site(['-002', '-003'], { held: settled }), EXTENDED, [LATER, LATER])['-003']).toBe('not-known');
  });
});

describe('a year a run settled before', () => {
  const again: DecisionYears = { inscribed: 1984, later: [2005, 2027] };

  it.each([['with the numbers untouched', ['-007', 'bis-008']], ['with every part renumbered', ['ter-007', 'ter-008']]])(
    'by the numbers stands when UNESCO decides on the site again, %s', (_how, [first, second]) => {
      const held = { [first]: { year: 1984, basis: 'number' as const }, [second]: { year: 2005, basis: 'number' as const } };
      expect(dated(site([first, second], { held }), again)).toEqual({ [first]: '1984 number', [second]: '2005 number' });
    });

  it('by an arrival stays one where the number says it too', () => {
    const held = { 'bis-008': { year: 2005, basis: 'arrival' as const } };
    expect(dated(site(['-007', 'bis-008'], { held }), EXTENDED)).toEqual({ '-007': '1984 number', 'bis-008': '2005 arrival' });
  });

  it('is worked out anew once UNESCO names it no more', () => {
    const held = { 'bis-008': { year: 2004, basis: 'number' as const } };
    expect(dated(site(['-007', 'bis-008'], { held }), EXTENDED)['bis-008']).toBe('2005 number');
  });
});

describe('a year a curator set', () => {
  it('is the part\'s start as it stands, whatever the numbers and the articles say', () => {
    const held = { '-002': { year: 1984, settled: true } };
    expect(dated(site(['-001', '-002'], { held }), EXTENDED, [EARLIER, LATER])).toEqual({ '-001': '1984 article', '-002': '1984 null' });
    const against = { 'bis-008': { year: 1984, settled: true } };
    expect(dated(site(['-007', 'bis-008'], { held: against }), EXTENDED)['bis-008']).toBe('1984 null');
    expect(dated(site(['-007', 'bis-008'], { held: { 'bis-008': { settled: true } } }), EXTENDED)['bis-008']).toBe('not-known');
  });

  it('is not UNESCO\'s, and then says nothing of the neighbours', () => {
    const held = { '-002': { year: 1999, settled: true } };
    expect(dated(site(['-001', '-002', '-003'], { held }), EXTENDED, [EARLIER, null, LATER]))
      .toEqual({ '-001': '1984 article', '-002': '1999 null', '-003': '2005 article' });
  });
});

describe('the reading', () => {
  const jev = vi.mocked(askJevChoices);
  const plans = [planSite(site(['-001', '-002']), EXTENDED)];
  let kept: Map<string, readonly KeptAnswer[]>;
  const store: PartYearStore = { kept: async () => kept, keep: async ({ key, answers }) => { kept.set(key, answers); } };
  const wikipedia = vi.fn<Openings>();
  /** The door as it answers a title it did not get to. */
  const unreached = (titles: readonly string[]) => {
    const read = new LeadsRead();
    titles.forEach((title) => read.failed.add(title));
    return read;
  };
  beforeEach(() => {
    kept = new Map();
    wikipedia.mockReset().mockImplementation(async (titles) => {
      const read = new LeadsRead();
      titles.forEach((title) => read.set(title, { wikitext: 'The site was inscribed in 1984 and extended in 2005.', revid: 1 }));
      return read;
    });
    jev.mockReset().mockResolvedValue({
      model: JEV_MODEL, inputTokens: 900,
      answers: { p0: { choice: 'y1984', confidence: 1, probabilities: EARLIER }, p1: { choice: 'y2005', confidence: 1, probabilities: LATER } },
    });
  });

  it('asks once, of all the site\'s parts together, and answers a later run from what is kept', async () => {
    const read = await readPartYears(plans, { door: wikipedia, store });
    expect(read).toMatchObject({ why: null, silent: new Set() });
    expect([...read.bySite.get('320')!.values()]).toEqual([expect.objectContaining(EARLIER), expect.objectContaining(LATER)]);
    expect(await readPartYears(plans, { door: wikipedia, store })).toEqual(read);
    expect(jev).toHaveBeenCalledTimes(1);
  });

  it('asks nothing of a part a curator dated', async () => {
    jev.mockResolvedValue({ model: JEV_MODEL, inputTokens: 500, answers: { p0: { choice: 'y1984', confidence: 1, probabilities: EARLIER } } });
    const held = { '-002': { year: 2005, settled: true } };
    const read = await readPartYears([planSite(site(['-001', '-002'], { held }), EXTENDED)], { door: wikipedia, store });
    expect([...read.bySite.get('320')!.keys()]).toEqual([1]);
    expect(Object.keys(jev.mock.calls[0][1])).toEqual(['p0']);
  });

  it('says so where Jev refused some of a site\'s parts, the others standing', async () => {
    jev.mockResolvedValue({ model: JEV_MODEL, inputTokens: 900, answers: { p0: { choice: 'y1984', confidence: 1, probabilities: EARLIER } } });
    const read = await readPartYears(plans, { door: wikipedia, store });
    expect([read.why, ...read.bySite.get('320')!.values()]).toEqual(['failed', expect.objectContaining(EARLIER), null]);
  });

  it('stops asking where Jev refuses every part of site after site, each kept for its cost', async () => {
    jev.mockResolvedValue({ model: JEV_MODEL, inputTokens: 900, answers: { p0: { refused: true }, p1: { refused: true } } });
    const many = Array.from({ length: 40 }, (_one, at) => planSite({ ...site(['-001', '-002']), site: String(at), name: `Site ${at}` }, EXTENDED));
    const read = await readPartYears(many, { door: wikipedia, store });
    expect([read.why, read.bySite.size]).toEqual(['failed', 0]);
    expect(jev.mock.calls.length).toBeLessThan(many.length);
    expect(kept.size).toBe(jev.mock.calls.length);
  });

  it('tells why an article was not read: Wikipedia, the run\'s own share of requests, or a Cancel', async () => {
    wikipedia.mockImplementation(async (titles) => unreached(titles));
    const why = async (isCancelled?: () => boolean) => (await readPartYears(plans, { door: wikipedia, store, isCancelled })).why;
    expect(await why()).toBe('articles');
    expect(await countingLiveRequests(() => why(), 0)).toBe('requests');
    expect(await why(() => true)).toBe('cancelled');
    expect(jev).not.toHaveBeenCalled();
  });

  it('says that a Cancel stopped the asking, its articles read', async () => {
    const read = await readPartYears(plans, { door: wikipedia, store, isCancelled: () => true });
    expect([read.why, read.bySite.size, jev.mock.calls.length]).toEqual(['cancelled', 0, 0]);
  });

  it('knows a site with no article of it as one nothing says anything of', async () => {
    wikipedia.mockResolvedValue(new LeadsRead());
    expect(await readPartYears(plans, { door: wikipedia, store })).toMatchObject({ why: null, silent: new Set(['320']) });
  });
});
