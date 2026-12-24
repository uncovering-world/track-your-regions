/** What a curator may say of a famous person's portrait (ADR-0316). */

import { describe, expect, it } from 'vitest';
import { personPortraitBodySchema, personPortraitParamsSchema } from './personPortraitSchemas.js';

const said = (body: unknown) => personPortraitBodySchema.safeParse(body);

describe('personPortraitBodySchema', () => {
  it('reads the page of a file as the file, spelled as the catalogue stores one', () => {
    expect(said({ show: 'picture', imageUrl: 'https://commons.wikimedia.org/wiki/File:Khariton_1930.jpg' }).data)
      .toEqual({ show: 'picture', imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Khariton%201930.jpg' });
  });

  it.each([
    ['another site', 'https://example.org/khariton.jpg'],
    ['a picture we host', '/images/khariton.jpg'],
    ['no address', ''],
  ])('refuses %s in words a curator reads', (_what, imageUrl) => {
    expect(said({ show: 'picture', imageUrl }).error?.issues.map(({ message }) => message)).toEqual(['A portrait must be a picture on Wikimedia Commons']);
  });

  it('takes none and Wikidata\'s with nothing beside them', () => {
    expect(said({ show: 'none' }).success).toBe(true);
    expect(said({ show: 'wikidata' }).success).toBe(true);
    expect(said({ show: 'none', imageUrl: '' }).success).toBe(false);
    expect(said({ show: 'picture' }).success).toBe(false);
    expect(said({}).success).toBe(false);
  });
});

describe('personPortraitParamsSchema', () => {
  it('names a person by their item alone', () => {
    expect(personPortraitParamsSchema.safeParse({ id: '126', item: 'Q559844' }).success).toBe(true);
    for (const item of ['559844', 'Q0', 'q559844', 'Q559844 ', `Q${'1'.repeat(20)}`]) {
      expect(personPortraitParamsSchema.safeParse({ id: '126', item }).success).toBe(false);
    }
  });
});
