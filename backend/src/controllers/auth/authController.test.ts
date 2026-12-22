/**
 * The session handlers' refusals, each with the status and sentence the web
 * reads (ADR-0071: answered through their declared routes). The web tells a
 * wrong current password apart from an expired token by its 401: a contract,
 * not wording.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('passport', () => ({
  default: { authenticate: vi.fn() },
}));
vi.mock('../../services/authService.js', () => ({
  findUserById: vi.fn(),
  generateTokenPair: vi.fn(),
  toPublicUser: vi.fn((u: { id: number }) => ({ id: u.id })),
  verifyRefreshToken: vi.fn(),
  rotateRefreshToken: vi.fn(),
  generateAccessToken: vi.fn(),
  getPasswordHash: vi.fn(),
  verifyPassword: vi.fn(),
  checkBreachedPassword: vi.fn(async () => 0),
  hashPassword: vi.fn(async () => 'new hash'),
  REFRESH_TOKEN_EXPIRY_DAYS: 7,
}));
vi.mock('../../services/accountPassword.js', () => ({ changePasswordFrom: vi.fn() }));
vi.mock('../../services/accountDeletion.js', () => ({ waitingAccount: vi.fn() }));

import passport from 'passport';
import {
  findUserById, generateAccessToken, generateTokenPair, getPasswordHash, rotateRefreshToken, verifyPassword, verifyRefreshToken,
} from '../../services/authService.js';
import { changePasswordFrom } from '../../services/accountPassword.js';
import { waitingAccount } from '../../services/accountDeletion.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { authRoutes } from '../../routes/authRoutes.js';

/** The declared routes these specs answer through (ADR-0071). */
const postLogin = routeAt(authRoutes, '/login', 'post');
const postRefresh = routeAt(authRoutes, '/refresh', 'post');
const postExchangeCode = routeAt(authRoutes, '/exchange-code', 'post');
const postChangePassword = routeAt(authRoutes, '/change-password', 'post');

const mocked = <T>(fn: T) => fn as unknown as ReturnType<typeof vi.fn>;

function makeRes() {
  const res = { status: vi.fn(), json: vi.fn(), cookie: vi.fn(), clearCookie: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

/** The local strategy's verdict, as passport hands it to the handler's callback. */
function strategyAnswers(user: Express.User | false, checked: object = { verifiedHash: 'hash' }): void {
  mocked(passport.authenticate).mockImplementation((_name: string, _opts: unknown, callback: (err: null, u: unknown, c: object) => void) => () => callback(null, user, checked));
}

const LOGIN = { body: { email: 'traveller@example.org', password: 'long enough' } };
const CALLER = { id: 7, uuid: 'u', role: 'user' } as Express.User;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('login', () => {
  it('answers every refusal of the strategy with one sentence, whatever it was', async () => {
    strategyAnswers(false);
    const res = makeRes();
    await answerRoute(postLogin, { ...LOGIN }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid email or password' });
  });
});

describe('a sign-in whose session could not start', () => {
  it('is answered as a wrong password is where the password was changed since, and says nothing of a deletion', async () => {
    strategyAnswers({ id: 7 } as Express.User);
    mocked(findUserById).mockResolvedValue({ id: 7 });
    mocked(generateTokenPair).mockResolvedValue(null);
    mocked(getPasswordHash).mockResolvedValue('another hash');
    const res = makeRes();
    await answerRoute(postLogin, { ...LOGIN }, res);
    expect(generateTokenPair).toHaveBeenCalledWith({ id: 7 }, 'hash', expect.any(Number));
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid email or password' });
    expect(waitingAccount).not.toHaveBeenCalled();
  });

  it('is not tried where the strategy named no hash for the session to ask for', async () => {
    strategyAnswers({ id: 7 } as Express.User, {});
    const res = makeRes();
    await answerRoute(postLogin, { ...LOGIN }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(generateTokenPair).not.toHaveBeenCalled();
  });

  it('answers that the account changed where it no longer waits to be erased either', async () => {
    strategyAnswers({ id: 7 } as Express.User);
    mocked(findUserById).mockResolvedValue({ id: 7, emailVerified: true, authProvider: 'local' });
    mocked(generateTokenPair).mockResolvedValue(null);
    mocked(waitingAccount).mockResolvedValue(null);
    mocked(getPasswordHash).mockResolvedValue('hash');
    const res = makeRes();
    await answerRoute(postLogin, { ...LOGIN }, res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.cookie).not.toHaveBeenCalled();
  });
});

describe('refresh', () => {
  it('makes the access token first, naming no sign-in, and hands it to nobody where the account starts no session', async () => {
    mocked(verifyRefreshToken).mockResolvedValue({ userId: 7, familyId: 'f' });
    mocked(findUserById).mockResolvedValue({ id: 7 });
    mocked(rotateRefreshToken).mockResolvedValue(null);
    const res = makeRes();
    await expect(postRefresh.handler({ params: undefined, query: undefined, body: undefined }, {
      req: { cookies: { 'tyr-refresh-token': 'live' } } as never, res: res as never,
    })).rejects.toMatchObject({ statusCode: 401 });
    expect(mocked(generateAccessToken).mock.calls).toEqual([[{ id: 7 }]]);
    expect(mocked(generateAccessToken).mock.invocationCallOrder[0]).toBeLessThan(mocked(rotateRefreshToken).mock.invocationCallOrder[0]);
    expect(res.clearCookie).toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('refuses a request with no refresh token', async () => {
    const res = makeRes();
    await answerRoute(postRefresh, {}, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'No refresh token provided' });
  });

  it('reads the refresh token from the cookie alone, never from a body', async () => {
    const res = makeRes();
    await expect(postRefresh.handler({ params: undefined, query: undefined, body: undefined }, {
      req: { cookies: {}, body: { refreshToken: 'live' } } as never, res: res as never,
    })).rejects.toMatchObject({ statusCode: 401, message: 'No refresh token provided' });
    expect(mocked(verifyRefreshToken)).not.toHaveBeenCalled();
  });

  it('clears the cookie of a token it refuses, so the web stops offering it', async () => {
    mocked(verifyRefreshToken).mockResolvedValue(null);
    const res = makeRes();
    await expect(postRefresh.handler({ params: undefined, query: undefined, body: undefined }, {
      req: { cookies: { 'tyr-refresh-token': 'stale' } } as never, res: res as never,
    })).rejects.toMatchObject({ statusCode: 401, message: 'Invalid or expired refresh token' });
    expect(res.clearCookie).toHaveBeenCalledWith('tyr-refresh-token', expect.objectContaining({ path: '/api/auth' }));
  });
});

describe('exchange-code', () => {
  it('refuses a code nobody issued', async () => {
    const res = makeRes();
    await answerRoute(postExchangeCode, { body: { code: 'f'.repeat(64) } }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Invalid or expired authorization code' });
  });

  it('refuses a request that carries no code before any lookup', async () => {
    await expect(answerRoute(postExchangeCode, { body: {} }, makeRes())).rejects.toThrow();
  });
});

describe('change-password', () => {
  it('answers a wrong current password 401, which the web reads apart from an expired token', async () => {
    mocked(getPasswordHash).mockResolvedValue('hash');
    mocked(verifyPassword).mockResolvedValue(false);
    const res = makeRes();
    await answerRoute(postChangePassword, {
      body: { currentPassword: 'wrong', newPassword: 'a new long one' }, user: CALLER,
    }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Current password is incorrect' });
  });

  it('answers the same where another password was chosen while this one was being hashed, and issues no token', async () => {
    mocked(getPasswordHash).mockResolvedValue('hash');
    mocked(verifyPassword).mockResolvedValue(true);
    mocked(changePasswordFrom).mockResolvedValue(false);
    const res = makeRes();
    await answerRoute(postChangePassword, {
      body: { currentPassword: 'right until now', newPassword: 'a new long one' }, user: CALLER,
    }, res);
    expect(changePasswordFrom).toHaveBeenCalledWith(7, 'hash', 'new hash');
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ error: 'Current password is incorrect' });
    expect(generateTokenPair).not.toHaveBeenCalled();
  });

  it('refuses an account that signs in through a provider', async () => {
    mocked(getPasswordHash).mockResolvedValue(null);
    const res = makeRes();
    await answerRoute(postChangePassword, {
      body: { currentPassword: 'x', newPassword: 'a new long one' }, user: CALLER,
    }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ error: 'Password change is not available for OAuth accounts' });
  });
});
