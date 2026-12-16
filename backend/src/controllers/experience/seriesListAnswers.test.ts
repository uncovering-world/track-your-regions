import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));
vi.mock('./seriesAnswers.js', () => ({ underLocks: vi.fn(), openQuestion: vi.fn(), namesOf: vi.fn() }));
vi.mock('./publishContents.js', () => ({ placeAfterRelease: vi.fn(async () => undefined) }));

import { pool } from '../../db/index.js';
import { seriesSentence } from '../../services/sync/seriesCandidates.js';
import { placeAfterRelease } from './publishContents.js';
import { underLocks } from './seriesAnswers.js';
import { LIST_MIN_OFFERED, LIST_MIN_PERCENT, answerSeriesFromTheList, listAnswers } from './seriesListAnswers.js';

/**
 * The bar the World Heritage list answers a series question by (#3080,
 * ADR-0260): at least ten places offered, at least nine in ten of them listed
 * components of one site. The cases are the development catalogue's of
 * 2026-12-16; the database lane holds what the answer writes
 * (`seriesListAnswers.db.test.ts`).
 */
describe('the bar the World Heritage list answers a group of places by (ADR-0260)', () => {
  it('answers Hadrian\'s Wall, the Upper Germanic-Rhaetian Limes and the Mozu Kofun Group', () => {
    expect(listAnswers(182, 182)).toBe(true);
    expect(listAnswers(220, 220)).toBe(true);
    expect(listAnswers(20, 19)).toBe(true);
  });

  it('leaves Zvartnots, Thebes and Augusta Emerita to a curator: too few places offered', () => {
    expect(listAnswers(3, 3)).toBe(false);
    expect(listAnswers(6, 5)).toBe(false);
    expect(listAnswers(9, 9)).toBe(false);
  });

  it('holds both edges: ten offered, and nine in ten of them', () => {
    expect(LIST_MIN_OFFERED).toBe(10);
    expect(LIST_MIN_PERCENT).toBe(90);
    expect(listAnswers(10, 10)).toBe(true);
    expect(listAnswers(10, 9)).toBe(true);
    expect(listAnswers(10, 8)).toBe(false);
    expect(listAnswers(20, 18)).toBe(true);
    expect(listAnswers(20, 17)).toBe(false);
    expect(listAnswers(182, 163)).toBe(false);
    expect(listAnswers(182, 164)).toBe(true);
  });
});

describe("the series step's clause on the run's card", () => {
  it('says how many groups the list answered, beside what the check asked and took back', () => {
    expect(seriesSentence({ asked: 0, withdrawn: 0, answered: 0 })).toBe('no new place to ask whether it is a group of places');
    expect(seriesSentence({ asked: 2, withdrawn: 0, answered: 3 }))
      .toBe('asked whether 2 places are groups of places, and answered that 3 places are groups of places from the World Heritage list');
    expect(seriesSentence({ asked: 1, withdrawn: 4, answered: 1 }))
      .toBe('asked whether 1 place is a group of places, took back 4 no longer asked, and answered that 1 place is a group of places from the World Heritage list');
    expect(seriesSentence({ asked: 1, withdrawn: 4, answered: 0 })).toBe('asked whether 1 place is a group of places, and took back 4 no longer asked');
  });
});

describe('the list answers each place on its own', () => {
  it('answers the Mozu Kofun Group when the answer to the Limes fails, and places only the group it made', async () => {
    const read = (id: number) => ({ experience_id: id, offered: 20, site_id: 1341, components: Array.from({ length: 20 }, (_, i) => id * 100 + i) });
    vi.mocked(pool.query).mockResolvedValueOnce({ rows: [read(17161), read(17304)] } as never);
    vi.mocked(underLocks)
      .mockRejectedValueOnce(new Error('the database went away'))
      .mockResolvedValueOnce({ result: null });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await answerSeriesFromTheList()).toBe(1);
    expect(vi.mocked(placeAfterRelease).mock.calls.map(([id]) => id)).toEqual([17304]);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
  });
});
