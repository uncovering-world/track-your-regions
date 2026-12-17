import { describe, expect, it } from 'vitest';
import { completionMessage, computeFinalStatus } from './runLog.js';
import { makeProgress } from './syncOrchestrator.fixtures.js';

const NO_SKIPS = { withdrawal: null, admissionSweep: null };
const RETIRED = { step: 'dedications from article leads', setting: 'Dedication from a lead', model: 'gpt-5-mini', unread: 570 };

describe('a run whose model its provider no longer serves (#3086)', () => {
  it('ends partial, not success, with no item in error', () => {
    expect(computeFinalStatus(makeProgress({ unavailableModel: RETIRED }), NO_SKIPS)).toBe('partial');
    expect(computeFinalStatus(makeProgress({}), NO_SKIPS)).toBe('success');
  });

  it('says on its closing line which step read nothing, how much it left and where another model is picked', () => {
    const line = completionMessage(makeProgress({ unavailableModel: RETIRED }), 'partial', NO_SKIPS);
    expect(line).toMatch(/^Complete \(partial\): /);
    expect(line).toMatch(/\. The provider no longer serves gpt-5-mini, so 570 places were left for the next run of dedications from article leads\. Pick another model for "Dedication from a lead" in AI Settings\.$/);
  });

  it('says a code change picks another where the model is named in the code, not in AI Settings', () => {
    const line = completionMessage(makeProgress({ unavailableModel: { ...RETIRED, model: 'claude-haiku-5-5', setting: null } }), 'partial', NO_SKIPS);
    expect(line).toMatch(/\. The provider no longer serves claude-haiku-5-5, so 570 places were left for the next run of dedications from article leads\. That model is named in the code, not in AI Settings, so a code change picks another\.$/);
    expect(line).not.toMatch(/AI Settings\.$/);
  });

  it('says nothing of it where every model answered', () => {
    expect(completionMessage(makeProgress({}), 'success', NO_SKIPS)).not.toMatch(/no longer serves/);
  });
});
