/**
 * What the handlers of a forgotten password say and log when something fails,
 * and how their routes are declared; what they do is
 * `passwordResetFlow.db.test.ts`.
 */

import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/authService.js', () => ({
  checkBreachedPassword: vi.fn(async () => 0), hashPassword: vi.fn(async () => 'hash'), REFRESH_TOKEN_EXPIRY_DAYS: 7,
}));
vi.mock('../../services/accountPassword.js', () => ({ writeResetLink: vi.fn(), resetLinkEmail: vi.fn(), resetPasswordByLink: vi.fn() }));
vi.mock('../../services/emailService.js', () => ({
  sendPasswordResetEmail: vi.fn(async () => {}), sendNoPasswordEmail: vi.fn(async () => {}), sendNoAccountEmail: vi.fn(async () => {}),
}));

import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { forgotPasswordLimiter, passwordResetLinkLimiter } from '../../middleware/rateLimiter.js';
import { authRoutes } from '../../routes/authRoutes.js';
import { resetLinkEmail, resetPasswordByLink, writeResetLink, type ResetAsked } from '../../services/accountPassword.js';
import { checkBreachedPassword, hashPassword } from '../../services/authService.js';
import { sendNoAccountEmail, sendNoPasswordEmail, sendPasswordResetEmail } from '../../services/emailService.js';

const EMAIL = 'traveller@example.org';
const RESET = { token: 'f'.repeat(64), password: 'a long enough password' };

async function post(path: string, body: unknown) {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  await answerRoute(routeAt(authRoutes, path, 'post'), { body }, res);
  return { status: res.status.mock.calls[0]?.[0] ?? 200, body: res.json.mock.calls[0]?.[0] };
}

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('asking for a new password', () => {
  it.each<[string, ResetAsked, typeof sendNoAccountEmail]>([
    ['with a link', { found: 'password', token: 'token' }, sendPasswordResetEmail as never],
    ['that names a provider', { found: 'provider', provider: 'google' }, sendNoPasswordEmail as never],
    ['that there is no account', { found: 'nobody' }, sendNoAccountEmail],
  ])('logs that the mail server refused the letter %s, not whose letter it was', async (_what, asked, send) => {
    vi.mocked(writeResetLink).mockResolvedValue(asked);
    vi.mocked(send).mockRejectedValueOnce(Object.assign(
      new Error(`Recipient command failed: 550 <${EMAIL}>: Recipient address rejected`), { code: 'EENVELOPE', rejected: [EMAIL] },
    ));
    expect(await post('/forgot-password', { email: EMAIL })).toEqual({ status: 200, body: { message: 'Check your email' } });
    const lines = inspect(logged.mock.calls);
    expect(lines).toContain('EENVELOPE');
    expect(lines).not.toContain(EMAIL);
  });

  it('says that no letter went where the database does not answer, and sends none', async () => {
    vi.mocked(writeResetLink).mockRejectedValue(new Error('connection lost'));
    expect(await post('/forgot-password', { email: EMAIL })).toMatchObject({ status: 500, body: { error: expect.stringMatching(/could not send the letter/) } });
    for (const send of [sendPasswordResetEmail, sendNoPasswordEmail, sendNoAccountEmail]) expect(send).not.toHaveBeenCalled();
  });
});

describe('choosing another password', () => {
  it('neither hashes a password nor looks one up for a link that is dead', async () => {
    vi.mocked(resetLinkEmail).mockResolvedValue(null);
    expect((await post('/reset-password', RESET)).status).toBe(400);
    expect(checkBreachedPassword).not.toHaveBeenCalled();
    expect(hashPassword).not.toHaveBeenCalled();
  });

  it('says that the link is dead where it was used up while the password was being hashed', async () => {
    vi.mocked(resetLinkEmail).mockResolvedValue(EMAIL);
    vi.mocked(resetPasswordByLink).mockResolvedValue(false);
    expect(await post('/reset-password', RESET)).toMatchObject({ status: 400, body: { code: 'PASSWORD_RESET_LINK_DEAD' } });
  });

  it('answers a failure of the database as its own, and not as a dead link', async () => {
    vi.mocked(resetLinkEmail).mockRejectedValue(new Error('connection lost'));
    expect((await post('/reset-password', RESET)).status).toBe(500);
    expect((await post('/password-reset-link', { token: RESET.token })).status).toBe(500);
    vi.mocked(resetLinkEmail).mockResolvedValue(EMAIL);
    vi.mocked(resetPasswordByLink).mockRejectedValue(new Error('connection lost'));
    expect(await post('/reset-password', RESET)).toEqual({ status: 500, body: { error: 'We could not change your password. Try again in a few minutes.' } });
  });
});

it('declares each route public, limited, and kept by no cache', () => {
  const declared = (path: string) => { const { access, cache, limiter } = routeAt(authRoutes, path, 'post'); return { access, cache, limiter }; };
  expect(declared('/forgot-password')).toEqual({ access: 'public', cache: 'no-store', limiter: forgotPasswordLimiter });
  for (const path of ['/password-reset-link', '/reset-password']) {
    expect(declared(path)).toEqual({ access: 'public', cache: 'no-store', limiter: passwordResetLinkLimiter });
  }
});
