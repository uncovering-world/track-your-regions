/**
 * What the paid questions of one sync run cost, by model (#3439), for the
 * run's row. Two places count here, once a call is paid for: the usage log's
 * writer (`logAIUsage`), which every OpenAI and Anthropic call reaches, and
 * Jev's client, whose spend is on its answers' own rows instead.
 *
 * Outside a run nothing is counted: a curator's click is no run's.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** How many calls a model answered, and what they cost in US dollars. */
export interface ModelSpend {
  calls: number;
  usd: number;
}

/** By the model's id. Empty where a run asked no paid question. */
export type PaidQuestions = Record<string, ModelSpend>;

const running = new AsyncLocalStorage<Map<string, ModelSpend>>();

/** The two spends together, model by model. */
export function togetherPaid(a: PaidQuestions, b: PaidQuestions): PaidQuestions {
  const sum = new Map(Object.entries(a));
  for (const [model, { calls, usd }] of Object.entries(b)) {
    const before = sum.get(model) ?? { calls: 0, usd: 0 };
    sum.set(model, { calls: before.calls + calls, usd: before.usd + usd });
  }
  return Object.fromEntries(sum);
}

/** Do `work` with what it pays for counted together, and apart from any other run's. */
export function countingPaidQuestions<T>(work: () => Promise<T>): Promise<T> {
  return running.run(new Map(), work);
}

/** Count calls that were answered and paid for. */
export function countPaidQuestions(model: string, calls: number, usd: number): void {
  const tally = running.getStore();
  if (!tally) return;
  const before = tally.get(model) ?? { calls: 0, usd: 0 };
  tally.set(model, { calls: before.calls + calls, usd: before.usd + usd });
}

/** What the current run has paid for so far; undefined outside a run. */
export function paidQuestionsOfRun(): PaidQuestions | undefined {
  const tally = running.getStore();
  return tally && Object.fromEntries(tally);
}
