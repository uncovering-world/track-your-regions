import { describe, expect, it, vi } from 'vitest';
import { askCardsInTurn, PASS_QUESTIONS, sharedOut, UNANSWERED_IN_A_ROW } from './jevPass.js';

/** A pass over the open questions of a review's cards (#1408, #3370): what stops it, and what it says is left. */

const going = { isCancelled: () => false };
/** Jev answers whatever a card asks within the room it is given. */
const answered = () => vi.fn(async (card: { unread: number }, room: number) => {
  const asked = Math.min(card.unread, room);
  return { asked, read: asked, atTheLimit: false };
});

describe('a pass that asks Jev card by card', () => {
  it('asks nothing of a card whose every answer is kept', async () => {
    const ask = answered();
    expect(await askCardsInTurn([{ unread: 0 }, { unread: 2 }], going, ask)).toEqual({ read: 2, cards: 1, left: 0 });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('asks no more than the cap, part of a card included, and leaves the rest', async () => {
    const ask = answered();
    const cards = [{ unread: PASS_QUESTIONS - 3 }, { unread: 5 }, { unread: 4 }];
    expect(await askCardsInTurn(cards, going, ask)).toEqual({ read: PASS_QUESTIONS, cards: 2, left: 6 });
    expect(ask.mock.calls.map(([, room]) => room)).toEqual([PASS_QUESTIONS, 3]);
  });

  it('goes on after a card whose call failed, counting its questions as left', async () => {
    const ask = answered();
    ask.mockResolvedValueOnce({ asked: 2, read: 0, atTheLimit: false });
    expect(await askCardsInTurn([{ unread: 2 }, { unread: 3 }], going, ask)).toEqual({ read: 3, cards: 1, left: 2 });
  });

  it('stops once Jev has answered nothing on so many cards in a row, and not on as many apart', async () => {
    const silent = { asked: 1, read: 0, atTheLimit: false };
    const cards = Array.from({ length: 2 * UNANSWERED_IN_A_ROW }, () => ({ unread: 1 }));
    const ask = vi.fn(async () => silent);
    expect(await askCardsInTurn(cards, going, ask)).toEqual({ read: 0, cards: 0, left: cards.length });
    expect(ask).toHaveBeenCalledTimes(UNANSWERED_IN_A_ROW);

    let turn = 0;
    const halting = vi.fn(async () => (++turn === UNANSWERED_IN_A_ROW ? { asked: 1, read: 1, atTheLimit: false } : silent));
    await askCardsInTurn(cards, going, halting);
    expect(halting).toHaveBeenCalledTimes(2 * UNANSWERED_IN_A_ROW);
  });

  it('stops at the AI spending limit\'s first refusal', async () => {
    const ask = answered();
    ask.mockResolvedValueOnce({ asked: 2, read: 0, atTheLimit: true });
    expect(await askCardsInTurn([{ unread: 2 }, { unread: 3 }], going, ask)).toEqual({ read: 0, cards: 0, left: 5 });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('stops between two cards once the run is cancelled', async () => {
    let cancelled = false;
    const ask = answered();
    ask.mockImplementationOnce(async () => { cancelled = true; return { asked: 2, read: 2, atTheLimit: false }; });
    expect(await askCardsInTurn([{ unread: 2 }, { unread: 3 }], { isCancelled: () => cancelled }, ask))
      .toEqual({ read: 2, cards: 1, left: 3 });
  });
});

describe('an ask\'s cost shared out over its questions', () => {
  it('gives whole tokens that add up to the cost, the remainder on the first', () => {
    expect(sharedOut(1001, 3)).toEqual([335, 333, 333]);
  });
});
