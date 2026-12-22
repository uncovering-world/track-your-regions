import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askJevChoices, JEV_MODEL, jevConfigured, type JevChoiceOutcome } from '../../jev/jevClient.js';
import { ACTS_QUESTION_VERSION } from '../../jev/actsQuestion.js';
import type { ListedPerson } from '../../famousPeople/people.js';
import { readActs } from './acts.js';
import type { ActsStore, AskedActs, KeptActs } from './actsStore.js';
import { pairKey } from './askPairs.js';
import type { ChosenMarker } from './choice.js';

vi.mock('../../jev/jevClient.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../jev/jevClient.js')>(),
  jevConfigured: vi.fn(),
  askJevChoices: vi.fn(),
}));

const CEZANNE: ListedPerson = { wikidata: 'Q35548', name: 'Paul Cézanne', list: 'world' };
const SIGNAC: ListedPerson = { wikidata: 'Q151573', name: 'Paul Signac', list: 'local' };
const VILLA = 'Dans cette maison ont vécu et travaillé\nPaul Cézanne, Paul Signac';

/** The Villa des Arts in Paris, which names both painters. */
const villa = (...people: ListedPerson[]) => ({
  marker: { ref: 'node/14006785902', inscription: VILLA, people: [CEZANNE, SIGNAC] },
  lives: people.map(person => ({ person, confidence: 0.9 })),
}) as unknown as ChosenMarker;

const NO_YEARS = { fromYear: null, untilYear: null };

function storeOf(held: KeptActs[] = []): ActsStore & { asked: AskedActs[] } {
  const asked: AskedActs[] = [];
  return { asked, kept: vi.fn().mockResolvedValue(held), keep: async (one) => { asked.push(one); } };
}

const said = (...acts: string[]): Record<string, JevChoiceOutcome> => Object.fromEntries(
  ['born', 'lived', 'studied', 'worked', 'died', 'near']
    .map(key => [key, { choice: acts.includes(key) ? 'yes' : 'no', confidence: 0.9, probabilities: {} }]),
);
const answer = (answers: Record<string, JevChoiceOutcome>) => ({ answers, model: JEV_MODEL, inputTokens: 1180 });

beforeEach(() => {
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoices).mockResolvedValue(answer(said('lived', 'worked')));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.resetAllMocks(); vi.restoreAllMocks(); });

describe('what each person did at a chosen marker (ADR-0279)', () => {
  it('asks once per life the marker brought, and keeps the whole answer', async () => {
    const store = storeOf();
    const read = await readActs([villa(CEZANNE)], { store });
    // Signac's life was not read there, so nothing is asked of him.
    expect(askJevChoices).toHaveBeenCalledTimes(1);
    expect(read).toEqual({ byPair: new Map([[pairKey('Q35548', VILLA), { acts: ['lived', 'worked'], near: false, ...NO_YEARS }]]), why: null, unread: 0 });
    expect(store.asked).toEqual([{
      person: 'Q35548', inscription: 'Dans cette maison ont vécu et travaillé Paul Cézanne, Paul Signac', question: ACTS_QUESTION_VERSION, model: JEV_MODEL,
      reading: { acts: ['lived', 'worked'], near: false, ...NO_YEARS }, answers: said('lived', 'worked'), inputTokens: 1180,
    }]);
  });

  it('asks nothing that a kept answer holds', async () => {
    const store = storeOf([{ person: 'Q35548', inscription: VILLA.replaceAll('\n', ' '), reading: { acts: ['worked'], near: false, ...NO_YEARS } }]);
    const read = await readActs([villa(CEZANNE, SIGNAC)], { store });
    expect(store.kept).toHaveBeenCalledWith(['Q35548', 'Q151573'], ACTS_QUESTION_VERSION, JEV_MODEL);
    expect(askJevChoices).toHaveBeenCalledTimes(1);
    expect(read.byPair.get(pairKey('Q35548', VILLA))).toEqual({ acts: ['worked'], near: false, ...NO_YEARS });
  });

  it('leaves a person unread where one answer was refused, kept for its cost, and where the call failed', async () => {
    const store = storeOf();
    vi.mocked(askJevChoices)
      .mockResolvedValueOnce(answer({ ...said('lived'), near: { refused: true } }))
      .mockRejectedValueOnce(new Error('Jev answered 500'));
    expect(await readActs([villa(CEZANNE, SIGNAC)], { store })).toEqual({ byPair: new Map(), why: 'failed', unread: 2 });
    expect(store.asked).toMatchObject([{ person: 'Q35548', reading: null, inputTokens: 1180 }]);
  });

  it('keeps an answer under the model Jev says gave it, not the one asked', async () => {
    const store = storeOf();
    vi.mocked(askJevChoices).mockResolvedValue({ ...answer(said('lived')), model: 'jev-other' });
    await readActs([villa(CEZANNE)], { store });
    expect(store.asked).toMatchObject([{ model: 'jev-other' }]);
  });

  it('counts whom it left unread where Jev is not configured', async () => {
    vi.mocked(jevConfigured).mockReturnValue(false);
    expect(await readActs([villa(CEZANNE, SIGNAC)], { store: storeOf() })).toEqual({ byPair: new Map(), why: 'not-configured', unread: 2 });
    expect(askJevChoices).not.toHaveBeenCalled();
  });
});
