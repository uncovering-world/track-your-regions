import { describe, expect, it } from 'vitest';
import { displayNameOf, leadingNameOf } from './displayName';

describe('displayNameOf', () => {
  it('answers the name, trimmed', () => {
    expect(displayNameOf('  Ada Lovelace ')).toBe('Ada Lovelace');
  });

  it.each([
    ['missing', null],
    ['undefined', undefined],
    ['empty', ''],
    ['spaces', '   '],
  ])('answers null for a %s name, so the caller\'s fallback applies', (_name, value) => {
    expect(displayNameOf(value)).toBeNull();
  });
});

describe('leadingNameOf', () => {
  it('begins with a capital where the account is deleted, and leaves a person\'s name as they wrote it', () => {
    expect(leadingNameOf('a deleted account')).toBe('A deleted account');
    expect(leadingNameOf(' nikolay ')).toBe('nikolay');
    expect(leadingNameOf(null)).toBeNull();
  });
});
