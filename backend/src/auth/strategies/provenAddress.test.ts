import passport from 'passport';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { findUserByEmail, findUserByProvider, createUser } = vi.hoisted(() => ({
  findUserByEmail: vi.fn(), findUserByProvider: vi.fn(), createUser: vi.fn(),
}));
vi.mock('../../services/authService.js', () => ({ findUserByEmail, findUserByProvider, createUser }));
vi.mock('../../services/adminBootstrap.js', () => ({ maybePromoteToAdmin: vi.fn(async () => false) }));

import { configureAppleStrategy } from './apple.js';
import { configureGoogleStrategy } from './google.js';
import { OAUTH_REFUSALS } from './oauthRefusals.js';

/** The account of the person whose address somebody else might name. */
const OWNER = { id: 7, uuid: 'u-7', email: 'owner@example.org', displayName: 'Owner', role: 'user', avatarUrl: null, emailVerified: true };

type Answer = { user: unknown; info: unknown };
type Verify = (...args: unknown[]) => unknown;

/** What the strategy registered with passport does once the provider answered. */
function verifyOf(configure: () => void): Verify {
  const use = vi.spyOn(passport, 'use').mockReturnValue(passport);
  configure();
  return (use.mock.calls[0]![0] as unknown as { _verify: Verify })._verify;
}
const answer = (verify: Verify, ...args: unknown[]): Promise<Answer> => new Promise((resolve, reject) => {
  void verify(...args, (error: unknown, user: unknown, info: unknown) => (error ? reject(error as Error) : resolve({ user, info })));
});

/** An ID token as Apple writes one, but unsigned: nothing here reads the signature. */
const idTokenOf = (claims: object) =>
  [{ alg: 'none' }, claims].map(part => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.') + '.';

const google = (emails: unknown) =>
  answer(verifyOf(configureGoogleStrategy), 'access', 'refresh', { id: 'g-1', displayName: 'Somebody', emails });
const apple = (claims: object | string, body: object = {}) =>
  answer(verifyOf(configureAppleStrategy), { body }, 'access', 'refresh',
    typeof claims === 'string' ? claims : idTokenOf(claims), {});

beforeEach(() => {
  for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'APPLE_CLIENT_ID', 'APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY']) {
    vi.stubEnv(key, 'set for the test');
  }
  findUserByProvider.mockResolvedValue(null);
  findUserByEmail.mockImplementation(async (email: string) => (email === OWNER.email ? OWNER : null));
  createUser.mockImplementation(async (data: object) => ({ ...OWNER, id: 8, ...data }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('the address a provider signs in with', () => {
  it('signs in to the account of an address Google verified', async () => {
    expect((await google([{ value: OWNER.email, verified: true }])).user).toMatchObject({ id: OWNER.id });
  });

  it.each([
    ['says is not verified', [{ value: OWNER.email, verified: false }]],
    ['does not say is verified', [{ value: OWNER.email }]],
    ['does not name', undefined],
  ])('refuses an address Google %s', async (_what, emails) => {
    expect(await google(emails)).toEqual({ user: false, info: { message: OAUTH_REFUSALS.emailNotProven } });
    expect(findUserByEmail).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
  });

  it.each([true, 'true'])('makes an account by the token Apple sent, whose claim reads %j', async (verified) => {
    const { user } = await apple(
      { sub: 'a-1', email: 'new@example.org', email_verified: verified },
      { user: JSON.stringify({ name: { firstName: 'New', lastName: 'Person' } }) },
    );
    expect(user).toMatchObject({ email: 'new@example.org' });
    expect(findUserByProvider).toHaveBeenCalledWith('apple', 'a-1');
    expect(createUser).toHaveBeenCalledWith({ email: 'new@example.org', displayName: 'New Person', authProvider: 'apple', providerId: 'a-1' });
  });

  it.each([
    ['names none', { sub: 'a-1' }],
    ['says it is not verified', { sub: 'a-1', email: OWNER.email, email_verified: 'false' }],
  ])('never takes the address the browser posts, where Apple\'s token %s', async (_what, claims) => {
    expect(await apple(claims, { user: JSON.stringify({ email: OWNER.email }) }))
      .toEqual({ user: false, info: { message: OAUTH_REFUSALS.emailNotProven } });
    expect(findUserByEmail).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
  });

  it('refuses a token that names nobody', async () => {
    expect((await apple('no token')).user).toBe(false);
    expect(findUserByProvider).not.toHaveBeenCalled();
  });
});
