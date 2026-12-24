import { describe, expect, it } from 'vitest';
import type { CoverageExpectation, CoverageKind } from './files.js';
import { rankMissingKinds, renderMissingKinds } from './missingKinds.js';
import { staleness } from '../../scripts/rankMissingKinds.js';
import { rankedKinds } from '@tyr/shared/missingKinds';

/** The rule of the order (ADR-0307, #2016), on kinds the surveys ask for. */

const kind = (slug: string, extra: Partial<CoverageKind> = {}): CoverageKind => ({
  slug, name: slug, form: 'place', definition: 'A kind.', status: 'proposed', experience_kind_id: null, issue: null, vision: null, in_venue: false, ...extra,
});
let made = 0;
const entry = (kinds: string[], extra: Partial<CoverageExpectation> = {}): CoverageExpectation => {
  made += 1;
  return {
    slug: `e${made}`, name: `Entry ${made}`, aliases: [], type: 'place', kinds, wikidata: null, same_as: [], unesco: null, venue: null,
    sources: 2, sitelinks: null, lat: null, lon: null, note: '', ...extra,
  };
};
/** `demand` entries of a kind, spread over `regions` regions. */
const lists = (...asked: { slug: string; demand: number; regions?: number }[]) => {
  const out = new Map<string, CoverageExpectation[]>(['rome', 'kyoto', 'cairo', 'delhi'].map(region => [region, []]));
  for (const { slug, demand, regions = 3 } of asked) {
    for (let n = 0; n < demand; n += 1) [...out.values()][n % regions].push(entry([slug]));
  }
  return out;
};
const order = (kinds: CoverageKind[], expectations: Map<string, CoverageExpectation[]>) =>
  rankMissingKinds({ kinds, expectations }).ranked.map(row => row.kind.slug);

describe('the order of the missing kinds', () => {
  it('puts the most asked for first, then the one more regions ask for', () => {
    expect(order([kind('markets'), kind('beaches'), kind('towns')], lists(
      { slug: 'towns', demand: 12, regions: 3 }, { slug: 'markets', demand: 12, regions: 4 }, { slug: 'beaches', demand: 30 },
    ))).toEqual(['beaches', 'markets', 'towns']);
  });

  it('counts no entry a live kind holds', () => {
    const expectations = lists({ slug: 'architecture', demand: 3 }, { slug: 'markets', demand: 4 });
    for (const list of expectations.values()) list.push(entry(['architecture', 'towers']), entry(['architecture', 'towers']));
    const { ranked } = rankMissingKinds({ kinds: [kind('architecture'), kind('markets'), kind('towers', { status: 'live', experience_kind_id: 7 })], expectations });
    expect(ranked.map(row => [row.kind.slug, row.entries])).toEqual([['markets', 4], ['architecture', 3]]);
  });

  it('puts a kind an existing pipeline fits ahead only within a tenth of the demand, and says whom it passed', () => {
    const kinds = [kind('hotels'), kind('parks', { pipeline: 'place-pass' }), kind('museums', { pipeline: 'place-pass' })];
    const { ranked } = rankMissingKinds({ kinds, expectations: lists({ slug: 'hotels', demand: 20 }, { slug: 'parks', demand: 18 }, { slug: 'museums', demand: 17 }) });
    expect(ranked.map(row => [row.kind.slug, row.reason])).toEqual([
      ['parks', 'reuse: ahead of hotels, whose demand is within 10 %'], ['hotels', 'demand'], ['museums', 'demand'],
    ]);
  });

  it('leaves off a kind of fewer than three regions and one another kind covers, each with its reason', () => {
    const kinds = [kind('casinos'), kind('pagodas', { covered_by: 'worship' }), kind('worship', { name: 'Places of worship', status: 'live', experience_kind_id: 4 }), kind('markets')];
    const { ranked, leftOff } = rankMissingKinds({ kinds, expectations: lists({ slug: 'casinos', demand: 9, regions: 2 }, { slug: 'pagodas', demand: 8 }, { slug: 'markets', demand: 3 }) });
    expect(ranked.map(row => row.kind.slug)).toEqual(['markets']);
    expect(leftOff.map(row => [row.kind.slug, row.reason])).toEqual([
      ['casinos', 'asked for in 2 regions, fewer than 3'], ['pagodas', 'Places of worship covers it'],
    ]);
  });
});

describe('a kind the product will not have (ADR-0319)', () => {
  it('stands off the order with its reason, and passes nobody', () => {
    const kinds = [kind('restaurants', { status: 'declined' }), kind('cafes')];
    const { ranked, leftOff } = rankMissingKinds({ kinds, expectations: lists({ slug: 'restaurants', demand: 30 }, { slug: 'cafes', demand: 4 }) });
    expect(ranked.map(row => row.kind.slug)).toEqual(['cafes']);
    expect(leftOff.map(row => [row.kind.slug, row.entries, row.reason])).toEqual([['restaurants', 30, 'declined: the product will not have it']]);
  });
});

describe('the committed file', () => {
  const kinds = [kind('food', { form: 'food', waits_for: 1676, issue: 1677 }), kind('markets', { name: 'Markets | bazaars' })];
  const expectations = lists({ slug: 'food', demand: 9 }, { slug: 'markets', demand: 4 });
  const text = renderMissingKinds(rankMissingKinds({ kinds, expectations }));

  it('names the next kind that can be built, past one that waits for a model', () => {
    expect(rankedKinds(text)).toEqual(['food', 'markets']);
    expect(text).toContain('The next kind that can be built: **Markets | bazaars**.');
    expect(text).toMatch(/^\| 1 \| food `food` \|.*\[#1677\].*\[#1676\].*\| demand \|$/m);
  });

  it('is stale by its own text: a corrected point turns nothing red, a refiled entry says which kinds moved', () => {
    const corrected = new Map([...expectations].map(([region, list]) => [region, list.map(one => ({ ...one, lat: 1, lon: 2, note: 'Moved.' }))]));
    expect(staleness(text, renderMissingKinds(rankMissingKinds({ kinds, expectations: corrected })))).toEqual([]);

    const now = renderMissingKinds(rankMissingKinds({ kinds, expectations: lists({ slug: 'food', demand: 9 }, { slug: 'markets', demand: 14 }) }));
    expect(staleness(text, now).join('\n')).toMatch(/kinds:rank -- --write[\s\S]*(markets went from place 2 to 1|food went from place 1 to 2)[\s\S]*\/coverage-check kinds/);
    const counted = renderMissingKinds(rankMissingKinds({ kinds, expectations: lists({ slug: 'food', demand: 10 }, { slug: 'markets', demand: 4 }) }));
    expect(staleness(text, counted).join('\n')).toContain('No kind changed its place');
  });
});
