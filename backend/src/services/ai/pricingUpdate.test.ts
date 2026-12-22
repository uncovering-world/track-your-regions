/**
 * The price list an admin reads in from LiteLLM (#3389): one odd entry leaves
 * out itself alone, and a list that is no list leaves the stored prices as
 * they are. No file is written here: `fs`'s write is a mock.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Fs from 'fs';

const writeFileSync = vi.hoisted(() => vi.fn());
vi.mock('fs', async (importOriginal) => ({ ...await importOriginal<typeof Fs>(), writeFileSync }));

import { updatePricingFromRemote } from './pricingService.js';

const sold = { litellm_provider: 'openai', mode: 'chat' };

function listed(list: unknown): void {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(list))));
}

beforeEach(() => {
  writeFileSync.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the price list', () => {
  it('is written from the entries that fit, the odd ones left out', async () => {
    listed({
      odd: { ...sold, input_cost_per_token: 'ask us', output_cost_per_token: 0.00001 },
      'gpt-4o': { ...sold, input_cost_per_token: 0.0000025, output_cost_per_token: 0.00001 },
    });
    await updatePricingFromRemote();
    const [, csv] = writeFileSync.mock.calls[0] as [string, string];
    expect(csv).toContain('gpt-4o,USD_per_1M_tokens,2.5,,10');
    expect(csv).not.toContain('odd');
  });

  it('is not written where the answer is no list', async () => {
    listed(['gpt-4o']);
    await expect(updatePricingFromRemote()).rejects.toThrow(/^LiteLLM's price list answered with a shape/);
    expect(writeFileSync).not.toHaveBeenCalled();
  });
});
