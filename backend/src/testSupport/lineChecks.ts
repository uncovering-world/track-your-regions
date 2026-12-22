/** What the specs of the check stand on: a wiki's plain leads, a model's answers about a line and a store in memory. */

import { vi } from 'vitest';
import type { DedicationModel } from '../services/ai/leadDedicationModels.js';
import { PlainLeads, type PlainLead } from '../services/sync/plainLeads.js';
import { lineCheck, lineKey, type KeptLineAnswer, type LineAnswerKey, type LineAnswerStore, type LineCheck, type LineVerdict } from '../services/sync/places/lineCheck.js';

/** Wikipedia's plain leads: these by title (`host:title` on another edition than English), and those whose read failed. */
export function plainLeadsOf(leads: Record<string, PlainLead | null>, failed: readonly string[] = []) {
  return vi.fn(async (titles: string[], host?: string) => {
    const out = new PlainLeads();
    for (const title of titles) {
      const key = host && host !== 'en' ? `${host}:${title}` : title;
      if (failed.includes(key)) out.failed.add(title);
      else out.set(title, leads[key] ?? null);
    }
    return out;
  });
}

/** What a model says of each subject by its label; a label it is told nothing of fits. */
export type Verdicts = Record<string, LineVerdict>;

/** The answer to a line's question by these verdicts, or null where the question is another one. */
export function lineAnswer(user: string, verdicts: Verdicts): unknown {
  if (!user.includes('The line says it commemorates:')) return null;
  const asked = [...user.matchAll(/^(\d+)\. <<<(.*)>>>$/gm)];
  return { answers: asked.map(([, number, label]) => ({ number: Number(number), verdict: verdicts[label] ?? 'fits', subject: '', evidence: '' })) };
}

/** A model that checks lines by these verdicts. */
export const lineModel = (model: string, verdicts: Verdicts = {}): DedicationModel => ({
  model, ask: vi.fn(async ({ user }) => lineAnswer(user, verdicts)), logUsage: vi.fn(async () => undefined),
});

/** The lines a model was asked about, each as its labels. */
export const linesAsked = (model: DedicationModel): string[][] => vi.mocked(model.ask).mock.calls
  .filter(([{ user }]) => lineAnswer(user, {}) !== null)
  .map(([{ user }]) => [...user.matchAll(/^\d+\. <<<(.*)>>>$/gm)].map(([, label]) => label));

/** A store in memory. */
export function memoryLines(): LineAnswerStore & { rows: Map<string, KeptLineAnswer> } {
  const rows = new Map<string, KeptLineAnswer>();
  return {
    rows,
    kept: vi.fn(async () => new Map(rows)),
    keep: vi.fn(async (key: LineAnswerKey, answer: KeptLineAnswer) => { rows.set(lineKey(key), answer); }),
  };
}

/** A run's check with these models. */
export const checkWith = (models: readonly DedicationModel[], store: LineAnswerStore = memoryLines(), settled: readonly string[] = []): LineCheck =>
  lineCheck({ models, store: { kept: async () => new Map(), keep: async () => undefined } }, store, new Set(settled));
