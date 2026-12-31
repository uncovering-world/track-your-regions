import { describe, expect, it } from 'vitest';
import { why } from '@tyr/shared/admission';
import type { ReadershipDoor } from '../readershipDoor.js';
import type { PoolWork } from './queries.js';
import type { TierWork } from './tier1.js';
import { whyVenueOut } from './whyVenueOut.js';

/** The Amsterdam Museum and its best known works under the line, as a run could read them (#3887). */
const AMSTERDAM = 'Q1820897';
const work = (qid: string, label: string, sitelinks: number) => ({ qid, label, sitelinks }) as PoolWork;
const LESSON = work('Q1', 'The Anatomy Lesson of Dr. Deijman', 13);
const PORTRAIT = work('Q2', 'A Portrait', 9);
const door = (over: Partial<ReadershipDoor> = {}): ReadershipDoor => ({ opened: new Map(), bar: 100_000.4, exit: 66_000, ...over });
const read = (d: ReadershipDoor | null, works: TierWork[] = []) => ({ door: d, tierWorks: new Map(works.map((one) => [one.qid, one])) });

describe('why a museum is out', () => {
  it('names its best known works, their editions and the line, and what the door read', () => {
    expect(whyVenueOut(AMSTERDAM, [PORTRAIT, LESSON], read(door({ views: new Map([['Q1', 21_000]]) })))).toEqual(why('no-famous-work', {
      works: [LESSON.label, PORTRAIT.label], editions: [13, 9], line: 22, readers: [21_000, 0], bar: 100_000,
    }));
  });

  it('says a museum the run places no work at has none', () => {
    expect(whyVenueOut(AMSTERDAM, [], read(null))).toEqual(why('no-famous-work', { works: [], editions: [], line: 22 }));
  });

  it('names the other place that shows the work enough people read about, never the museum itself', () => {
    const shown = (items: string[]) => door({ views: new Map([['Q1', 150_000]]), readEnough: new Set(['Q1']), shownAt: new Map([['Q1', [{ name: 'Rijksmuseum', items }]]]) });
    expect(whyVenueOut(AMSTERDAM, [LESSON], read(shown(['Q190804'])))).toEqual(
      why('work-shown-elsewhere', { item: 'Q1', work: LESSON.label, at: 'Rijksmuseum', readers: 150_000 }));
    expect(whyVenueOut(AMSTERDAM, [LESSON], read(shown([AMSTERDAM]))).code).toBe('no-famous-work');
    // A work too few read about would bring nobody in, wherever it is shown.
    const littleRead = door({ views: new Map([['Q1', 99_000]]), shownAt: new Map([['Q1', [{ name: 'Rijksmuseum', items: ['Q190804'] }]]]) });
    expect(whyVenueOut(AMSTERDAM, [LESSON], read(littleRead)).code).toBe('no-famous-work');
  });

  it('says a famous work in too many places brings none of them in', () => {
    const print = work('Q3', 'A Famous Print', 40);
    const tier: TierWork = { qid: 'Q3', sitelinks: 40, venues: [AMSTERDAM, 'Q11', 'Q12'] };
    expect(whyVenueOut(AMSTERDAM, [LESSON, print], read(null, [tier]))).toEqual(
      why('work-held-widely', { item: 'Q3', work: print.label, holders: 3, most: 2 }));
  });
});
