/**
 * What the passes that ask Jev many questions in turn share (#1408, #3370): the
 * cap on one pass's questions, the walk over them, and how an ask's cost is
 * split over its questions (`sharedOut`, a single card's ask too).
 *
 * The walk (`askCardsInTurn`) is that of a component's candidate items
 * (`readOpenCandidates`) and of the pairs of near places (`readOpenPairs`),
 * which ask what their review card asks, card by card, so that a card opened
 * after the pass finds its readings on hand; and of the items the components
 * hold by their own number (`settleHeldItems`), which are on no card and are
 * asked some of one site at a time.
 */

/**
 * The most questions one pass asks Jev (#1408): about a million input tokens,
 * four cents at $0.042 a million, at the 1,046 a component candidate's question
 * of version 6 measured on 2026-12-20 (#3179). A near pair's question is
 * shorter, 605 tokens over the 39 asked of jev-1.16.0 by 2026-12-22.
 */
export const PASS_QUESTIONS = 1000;

/**
 * A pass stops once this many cards in a row have brought no answer: a service
 * that hangs holds each of them for the call's whole timeout, and the run waits.
 */
export const UNANSWERED_IN_A_ROW = 12;

/**
 * What one pass read with Jev: the answers recorded, the open questions left
 * unread for the next pass, and those whose kept answer still stands, since
 * their question has not changed (#3108), so Jev was not asked.
 */
export interface PassReadings {
  read: number;
  left: number;
  kept: number;
}

/** What asking about one card's questions came to: how many were asked, how many answers were recorded, and whether the AI spending limit refused the ask. */
interface CardAsked {
  asked: number;
  read: number;
  atTheLimit: boolean;
}

/**
 * Ask about the cards with an unread question in turn, until the run is
 * cancelled, `PASS_QUESTIONS` questions are asked, the AI spending limit
 * refuses one or `UNANSWERED_IN_A_ROW` cards bring no answer. `ask` asks about at most `room` of a card's questions. A card
 * whose call fails is left for its opening or the next pass. Answers how many
 * answers were recorded, on how many cards, and how many questions are left.
 */
export async function askCardsInTurn<Card extends { unread: number }>(
  cards: readonly Card[],
  run: { isCancelled: () => boolean },
  ask: (card: Card, room: number) => Promise<CardAsked>,
): Promise<{ read: number; cards: number; left: number }> {
  const wanted = cards.filter(card => card.unread > 0);
  const unread = wanted.reduce((sum, card) => sum + card.unread, 0);
  let asked = 0;
  let read = 0;
  let readCards = 0;
  let unanswered = 0;
  for (const card of wanted) {
    if (run.isCancelled() || asked >= PASS_QUESTIONS) break;
    const answered = await ask(card, PASS_QUESTIONS - asked);
    asked += answered.asked;
    read += answered.read;
    if (answered.read > 0) readCards += 1;
    if (answered.asked > 0) unanswered = answered.read > 0 ? 0 : unanswered + 1;
    if (answered.atTheLimit || unanswered >= UNANSWERED_IN_A_ROW) break;
  }
  return { read, cards: readCards, left: Math.max(unread - read, 0) };
}

/**
 * What an ask's calls cost in input tokens, shared out over its questions,
 * whole tokens each, the remainder on the first: the rows added up are what
 * the calls cost.
 */
export function sharedOut(inputTokens: number, count: number): number[] {
  const each = Math.floor(inputTokens / count);
  return Array.from({ length: count }, (_, i) => each + (i === 0 ? inputTokens - each * count : 0));
}
