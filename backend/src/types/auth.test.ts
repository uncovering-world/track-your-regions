import { describe, expect, it } from 'vitest';
import { finishSignUpSchema, loginSchema, refreshSchema, registerSchema } from './auth.js';

describe('registerSchema', () => {
  it('takes an address alone, and keeps nothing else it is sent', () => {
    expect(registerSchema.parse({
      email: 'user@example.com',
      password: 'StrongPass123', // gitleaks:allow -- a test password
      displayName: 'Test User',
    })).toEqual({ email: 'user@example.com' });
  });

  it('rejects what is no address', () => {
    expect(registerSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);
  });
});

describe('finishSignUpSchema', () => {
  const chosen = (displayName: string, password = 'StrongPass123') => // gitleaks:allow -- a test password
    finishSignUpSchema.safeParse({ token: 'f'.repeat(64), displayName, password });

  it('rejects a password out of bounds at either end', () => {
    expect(chosen('Ada', 'x'.repeat(7)).success).toBe(false);
    expect(chosen('Ada', 'x'.repeat(8)).success).toBe(true);
    expect(chosen('Ada', 'x'.repeat(129)).success).toBe(false);
  });

  it('refuses a display name of spaces, which would show as a blank curator (#998)', () => {
    expect(chosen('   ').success).toBe(false);
  });

  it('stores the display name trimmed', () => {
    const result = chosen('  Ada Lovelace ');
    expect(result.success && result.data.displayName).toBe('Ada Lovelace');
  });
});

describe('loginSchema', () => {
  it('accepts valid login payload', () => {
    const result = loginSchema.safeParse({
      email: 'user@example.com',
      // eslint-disable-next-line sonarjs/no-hardcoded-passwords -- a schema fixture: the spec asks only that a non-empty password parses
      password: 'any-non-empty',
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty password', () => {
    const result = loginSchema.safeParse({
      email: 'user@example.com',
      password: '',
    });
    expect(result.success).toBe(false);
  });
});

describe('refreshSchema', () => {
  it('accepts non-empty refresh token', () => {
    const result = refreshSchema.safeParse({ refreshToken: 'token' });
    expect(result.success).toBe(true);
  });

  it('rejects empty refresh token', () => {
    const result = refreshSchema.safeParse({ refreshToken: '' });
    expect(result.success).toBe(false);
  });
});
