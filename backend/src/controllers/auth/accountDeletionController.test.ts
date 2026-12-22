/**
 * Asking for an account to be deleted (#1176, ADR-0282): who may, what each
 * refusal says and with which status, and that the letter never decides the
 * answer. What the request does to the account is `accountDeletion.db.test.ts`'s.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/authService.js', async (importOriginal) => ({
  signedInWithin: (await importOriginal<typeof import('../../services/authService.js')>()).signedInWithin,
  getPasswordHash: vi.fn(), verifyPassword: vi.fn(), REFRESH_TOKEN_EXPIRY_DAYS: 7,
}));
vi.mock('../../db/index.js', () => ({ pool: {}, rollbackQuietly: vi.fn() }));
vi.mock('../../services/accountDeletion.js', () => ({ LastAdminError: class LastAdminError extends Error {}, requestDeletion: vi.fn() }));
vi.mock('../../services/emailService.js', () => ({ sendDeletionEmail: vi.fn() }));

import { LastAdminError, requestDeletion } from '../../services/accountDeletion.js';
import { getPasswordHash, verifyPassword } from '../../services/authService.js';
import { sendDeletionEmail } from '../../services/emailService.js';
import { loginLimiter } from '../../middleware/rateLimiter.js';
import { authRoutes } from '../../routes/authRoutes.js';
import { routeAt } from '../../api/routeTesting.js';
import { deleteAccount } from './accountDeletionController.js';

const ERASED_AFTER = new Date('2027-01-05T10:00:00.000Z');
const CALLER = { id: 7, uuid: 'u', role: 'user' } as Express.User;
const minutesAgo = (minutes: number): number => Date.now() / 1000 - minutes * 60;

const res = { clearCookie: vi.fn() };
const ask = (password?: string, authTime?: number) => deleteAccount(
  { body: { password }, caller: CALLER },
  { req: { jwtPayload: { sub: 7, auth_time: authTime } } as never, res: res as never },
);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requestDeletion).mockResolvedValue({ requestedAt: 'then', erasedAfter: ERASED_AFTER, email: 'traveller@example.org' });
  vi.mocked(sendDeletionEmail).mockResolvedValue();
});

describe('an account with a password', () => {
  beforeEach(() => {
    vi.mocked(getPasswordHash).mockResolvedValue('hash');
    vi.mocked(verifyPassword).mockImplementation(async (password) => password === 'right');
  });

  it('is asked to be deleted with it, and its cookie goes', async () => {
    await expect(ask('right')).resolves.toEqual({ erasedAfter: '2027-01-05T10:00:00.000Z' });
    expect(requestDeletion).toHaveBeenCalledWith(7);
    expect(res.clearCookie).toHaveBeenCalledWith('tyr-refresh-token', expect.objectContaining({ path: '/api/auth' }));
    expect(sendDeletionEmail).toHaveBeenCalledWith('traveller@example.org', ERASED_AFTER);
  });

  it.each([['a wrong one', 'wrong', 401], ['none, however fresh the sign-in', undefined, 400]])('is not with %s', async (_, password, statusCode) => {
    await expect(ask(password, minutesAgo(0))).rejects.toMatchObject({ statusCode });
    expect(requestDeletion).not.toHaveBeenCalled();
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it('spends the sign-in’s own attempts', () => {
    expect(routeAt(authRoutes, '/delete-account', 'post').limiter).toBe(loginLimiter);
    expect(routeAt(authRoutes, '/login', 'post').limiter).toBe(loginLimiter);
  });
});

describe('an account with no password', () => {
  beforeEach(() => { vi.mocked(getPasswordHash).mockResolvedValue(null); });

  it('is asked to be deleted within ten minutes of its sign-in', async () => {
    await expect(ask(undefined, minutesAgo(9))).resolves.toEqual({ erasedAfter: '2027-01-05T10:00:00.000Z' });
  });

  it.each([['eleven minutes after it', minutesAgo(11)], ['by a token a refresh issued, which names no sign-in', undefined]])('is not %s', async (_, authTime) => {
    await expect(ask('anything', authTime)).rejects.toMatchObject({ statusCode: 403, code: 'RECENT_SIGN_IN_REQUIRED' });
    expect(requestDeletion).not.toHaveBeenCalled();
  });
});

describe('the answer', () => {
  beforeEach(() => { vi.mocked(getPasswordHash).mockResolvedValue(null); });

  it('refuses the last admin with why and what to do', async () => {
    vi.mocked(requestDeletion).mockRejectedValue(new LastAdminError());
    await expect(ask(undefined, minutesAgo(1))).rejects.toMatchObject({
      statusCode: 409, code: 'LAST_ADMIN', message: expect.stringContaining('Make another account an administrator first'),
    });
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it('is an ended session where another tab asked first, whose cookie may be of a session since', async () => {
    vi.mocked(requestDeletion).mockResolvedValue(null);
    await expect(ask(undefined, minutesAgo(1))).rejects.toMatchObject({ statusCode: 401 });
    expect(res.clearCookie).not.toHaveBeenCalled();
    expect(sendDeletionEmail).not.toHaveBeenCalled();
  });

  it('does not wait for the letter, nor fail with it, nor log its address', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(sendDeletionEmail).mockReturnValue(new Promise(() => {}));
    await expect(ask(undefined, minutesAgo(1))).resolves.toHaveProperty('erasedAfter');

    vi.mocked(sendDeletionEmail).mockRejectedValue(Object.assign(new Error('550 traveller@example.org refused'), { code: 'EENVELOPE' }));
    await expect(ask(undefined, minutesAgo(1))).resolves.toHaveProperty('erasedAfter');
    await vi.waitFor(() => expect(logged).toHaveBeenCalled());
    expect(JSON.stringify(logged.mock.calls)).toContain('EENVELOPE');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('example.org');
  });

  it('sends no letter to an account with no address', async () => {
    vi.mocked(requestDeletion).mockResolvedValue({ requestedAt: 'then', erasedAfter: ERASED_AFTER, email: null });
    await expect(ask(undefined, minutesAgo(1))).resolves.toHaveProperty('erasedAfter');
    expect(sendDeletionEmail).not.toHaveBeenCalled();
  });
});
