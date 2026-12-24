import { describe, expect, it } from 'vitest';
import {
  changePasswordSchema, finishSignUpSchema, loginSchema, refreshSchema, registerSchema, resetPasswordSchema,
} from './auth.js';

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

  it('refuses a display name of spaces, which would show as a blank curator (#998)', () => {
    expect(chosen('   ').success).toBe(false);
  });

  it('stores the display name trimmed', () => {
    const result = chosen('  Ada Lovelace ');
    expect(result.success && result.data.displayName).toBe('Ada Lovelace');
  });
});

describe('a password a person chooses', () => {
  it.each([
    ['at the end of a sign-up', (password: string) => finishSignUpSchema.safeParse({ token: 't', displayName: 'Ada', password })],
    ['in the account area', (newPassword: string) => changePasswordSchema.safeParse({ currentPassword: 'x', newPassword })],
    ['by the link of a letter', (password: string) => resetPasswordSchema.safeParse({ token: 't', password })],
  ])('is held to its bounds %s', (_where, choose) => {
    expect([7, 8, 128, 129].map(length => choose('x'.repeat(length)).success)).toEqual([false, true, true, false]);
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
