/**
 * The group suggestions' bodies are bounded where they feed the model's prompt
 * (#2929): the groups a region is divided into and a description per group.
 * The most children one region holds is New South Wales's 153 in the
 * development catalogue, so a body naming that many passes, and one past the
 * bound is refused before the model is asked.
 */

import { describe, expect, it } from 'vitest';
import { suggestGroupBodySchema, suggestGroupsBatchBodySchema } from './index.js';

const groups = (n: number) => Array.from({ length: n }, (_, i) => `Local government area ${i + 1}`);
const described = (names: string[], text = 'A council area of the Sydney basin.') =>
  Object.fromEntries(names.map(name => [name, text]));

const single = (availableGroups: string[], groupDescriptions?: Record<string, string>) => ({
  regionPath: 'Australia > New South Wales > Blacktown', regionName: 'Blacktown',
  availableGroups, parentRegion: 'New South Wales', groupDescriptions,
});
const batch = (availableGroups: string[], groupDescriptions?: Record<string, string>) => ({
  regions: [{ path: '', name: 'Blacktown' }],
  availableGroups, parentRegion: 'New South Wales', groupDescriptions,
});

describe.each([
  ['a single suggestion', suggestGroupBodySchema, single],
  ['a batch of suggestions', suggestGroupsBatchBodySchema, batch],
] as const)('%s', (_label, schema, body) => {
  it('takes the groups and descriptions of the region with the most children, and up to the bound', () => {
    expect(schema.safeParse(body(groups(153), described(groups(153)))).success).toBe(true);
    expect(schema.safeParse(body(groups(500), described(groups(500)))).success).toBe(true);
  });

  it('refuses one group past the bound', () => {
    expect(schema.safeParse(body(groups(501))).success).toBe(false);
  });

  it('refuses one description past the bound', () => {
    expect(schema.safeParse(body(groups(1), described(groups(501)))).success).toBe(false);
  });

  it('refuses a description or a group name past its length', () => {
    expect(schema.safeParse(body(groups(1), { [groups(1)[0]]: 'a'.repeat(1001) })).success).toBe(false);
    expect(schema.safeParse(body(groups(1), { ['a'.repeat(501)]: 'A council area.' })).success).toBe(false);
  });
});
