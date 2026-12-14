import { describe, expect, it, vi, beforeEach } from 'vitest';

const { findUserByEmail, createUser, generateAccessToken } = vi.hoisted(() => ({
  findUserByEmail: vi.fn(),
  createUser: vi.fn(),
  generateAccessToken: vi.fn(() => 'TOKEN'),
}));
vi.mock('../services/authService.js', () => ({ findUserByEmail, createUser, generateAccessToken }));

import { BUILD_ADMIN_EMAIL, buildToken } from './buildToken.js';

beforeEach(() => {
  findUserByEmail.mockReset();
  createUser.mockReset();
  generateAccessToken.mockClear();
});

describe('buildToken', () => {
  it('creates the build account as a verified admin with no way to sign in, then mints its token', async () => {
    findUserByEmail.mockResolvedValue(null);
    createUser.mockResolvedValue({ id: 7, role: 'admin', authProvider: null });
    expect(await buildToken()).toBe('TOKEN');
    expect(createUser).toHaveBeenCalledWith({ email: BUILD_ADMIN_EMAIL, displayName: 'Build', emailVerified: true, role: 'admin' });
    expect(createUser.mock.calls[0][0]).not.toHaveProperty('passwordHash');
    expect(generateAccessToken).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }));
  });

  it('finds the account on a later call and creates none', async () => {
    findUserByEmail.mockResolvedValue({ id: 7, role: 'admin', authProvider: null });
    expect(await buildToken()).toBe('TOKEN');
    expect(createUser).not.toHaveBeenCalled();
  });

  it.each([
    ['a user', { id: 3, role: 'user', authProvider: null }],
    ['an admin who signs in', { id: 3, role: 'admin', authProvider: 'local' }],
  ])('refuses an account of the address that is %s, and mints nothing', async (_what, user) => {
    findUserByEmail.mockResolvedValue(user);
    await expect(buildToken()).rejects.toThrow(/not the build's account/);
    expect(generateAccessToken).not.toHaveBeenCalled();
  });
});
