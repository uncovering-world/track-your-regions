import { describe, expect, it } from 'vitest';
import { levelsLine, limitLine, readTranscript, spendIn, spendLine, weightOf } from './session-spend.mjs';

const now = Date.parse('2026-12-26T12:00:00Z');
const answer = (over = {}) => JSON.stringify({
  type: 'assistant', requestId: 'r1', timestamp: '2026-12-26T11:30:00Z',
  message: { model: 'claude-opus-5-6', usage: { input_tokens: 0, output_tokens: 1_000_000 } }, ...over,
});
const read = async (lines, over = {}) => ({ session: 'abcdef0123', helper: false, ...await readTranscript(lines), ...over });

describe('session-spend', () => {
  it('weighs an answer at list price, a cache write by how long it is kept', () => {
    expect(weightOf('claude-opus-5-6', { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6 })).toBeCloseTo(24.2);
    expect(weightOf('claude-opus-5-6', { cache_creation_input_tokens: 2e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } })).toBeCloseTo(13);
    expect(weightOf('claude-new-9', { output_tokens: 1 })).toBeNull();
  });

  it('counts an answer written in several lines once, by its last', async () => {
    const half = answer({ message: { model: 'claude-opus-5-6', usage: { output_tokens: 500_000 } } });
    const { answers } = await read([half, answer()]);
    expect(answers).toHaveLength(1);
    expect(answers[0].usage.output_tokens).toBe(1_000_000);
  });

  it('passes over a line cut in half and what is no answer', async () => {
    const { answers, name } = await read(['utf8 tail" "usage"', '{"type":"user","message":{"content":"\\"usage\\""}}', '{"customTitle":"Map"}']);
    expect(answers).toEqual([]);
    expect(name).toBe('Map');
  });

  it('gives a session its helpers\' weight, and leaves out what is older', async () => {
    const own = await read(['{"customTitle":"Map"}', answer(), answer({ requestId: 'old', timestamp: '2026-12-26T06:00:00Z' })]);
    const helper = await read([answer()], { helper: true });
    const { rows, total } = spendIn([own, helper], 5, now);
    expect(total).toBeCloseTo(40);
    expect(rows).toEqual([{ name: 'Map', weight: 40, helpers: 20 }]);
    expect(spendLine(5, { rows, total, unpriced: 0 })).toBe('last 5 h, weight 40: Map 100% (its helpers 50% of that)');
  });

  it('says when a model has no price rather than counting it as nothing', async () => {
    const spend = spendIn([await read([answer({ message: { model: 'claude-new-9', usage: {} } })])], 5, now);
    expect(spendLine(5, spend)).toMatch(/nothing; 1 answers of a model with no price/);
  });

  describe('the levels of the roles', () => {
    const checked = { on: '2026-12-20', models: ['claude-opus-5-6'] };
    const using = (model, over = {}) => read([answer({ message: { model, usage: {} }, ...over })]);

    it('asks for a check when a session uses a model they were not checked for', async () => {
      const known = [await using('claude-opus-5-6'), await using('claude-opus-5-6-20261221'), await using('claude-opus-5-6[1m]'), await using('<synthetic>')];
      expect(levelsLine(known, now, checked)).toBeNull();
      expect(levelsLine([...known, await using('claude-opus-5-65'), await using('claude-opus-6')], now, checked)).toMatch(/not checked for claude-opus-5-65, claude-opus-6, see/);
    });

    it('passes over a new model nobody used in the last day', async () => {
      expect(levelsLine([await using('claude-opus-6', { timestamp: '2026-12-24T11:30:00Z' })], now, checked)).toBeNull();
    });

    it('asks for one after three months all the same', () => {
      expect(levelsLine([], Date.parse('2027-03-22T00:00:00Z'), checked)).toBeNull();
      expect(levelsLine([], Date.parse('2027-03-23T00:00:00Z'), checked)).toMatch(/last checked 93 days ago/);
    });
  });

  it('says how old a limit\'s figure is, and never shows one from before a reset', () => {
    const at = now - 10 * 60_000;
    expect(limitLine('seven_day', { used_percentage: 98, resets_at: now / 1000 + 7200 }, at, now)).toBe('seven_day: 98% used, told 10 min ago, resets in 2.0 h');
    expect(limitLine('seven_day', { used_percentage: 98, resets_at: now / 1000 - 60 }, at, now)).toBe('seven_day: has reset since its last figure');
  });
});
