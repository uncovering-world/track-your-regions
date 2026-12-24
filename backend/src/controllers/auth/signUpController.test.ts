/**
 * What the sign-up handlers say and log when something fails, and how their
 * routes are declared; what they do is `signUpFlow.db.test.ts`.
 */

import { inspect } from 'node:util';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/authService.js', () => ({
  checkBreachedPassword: vi.fn(async () => 0), hashPassword: vi.fn(async () => 'hash'), generateTokenPair: vi.fn(), toPublicUser: vi.fn(),
  REFRESH_TOKEN_EXPIRY_DAYS: 7,
}));
vi.mock('../../services/signUpLinks.js', () => ({ writeSignUpLink: vi.fn(), signUpLinkEmail: vi.fn(), finishSignUp: vi.fn() }));
vi.mock('../../services/emailService.js', () => ({ sendSignUpEmail: vi.fn(async () => {}), sendAccountExistsEmail: vi.fn(async () => {}) }));

import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { registerLimiter, signUpLinkLimiter } from '../../middleware/rateLimiter.js';
import { authRoutes } from '../../routes/authRoutes.js';
import { checkBreachedPassword, generateTokenPair, hashPassword } from '../../services/authService.js';
import { sendAccountExistsEmail, sendSignUpEmail } from '../../services/emailService.js';
import { finishSignUp, signUpLinkEmail, writeSignUpLink } from '../../services/signUpLinks.js';

const EMAIL = 'traveller@example.org';
const FINISH = { token: 'f'.repeat(64), displayName: 'Ana', password: 'a long enough password' };

async function post(path: string, body: unknown) {
  const res = { status: vi.fn(), json: vi.fn(), cookie: vi.fn() };
  res.status.mockReturnValue(res);
  await answerRoute(routeAt(authRoutes, path, 'post'), { body }, res);
  return { status: res.status.mock.calls[0]?.[0] ?? 200, body: res.json.mock.calls[0]?.[0], cookies: res.cookie.mock.calls };
}

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.clearAllMocks();
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('asking to sign up', () => {
  it.each([
    ['a free address', 'token', sendSignUpEmail],
    ['a taken one', null, sendAccountExistsEmail],
  ])('logs that the mail server refused the letter to %s, not whose letter it was', async (_what, token, send) => {
    vi.mocked(writeSignUpLink).mockResolvedValue(token);
    vi.mocked(send).mockRejectedValueOnce(Object.assign(
      new Error(`Recipient command failed: 550 <${EMAIL}>: Recipient address rejected`), { code: 'EENVELOPE', rejected: [EMAIL] },
    ));
    expect(await post('/register', { email: EMAIL })).toEqual({ status: 200, body: { message: 'Check your email' }, cookies: [] });
    const lines = inspect(logged.mock.calls);
    expect(lines).toContain('EENVELOPE');
    expect(lines).not.toContain(EMAIL);
  });

  it('says that no letter went where the database does not answer, and sends none', async () => {
    vi.mocked(writeSignUpLink).mockRejectedValue(new Error('connection lost'));
    expect(await post('/register', { email: EMAIL })).toMatchObject({ status: 500, body: { error: expect.stringMatching(/could not send the letter/) } });
    expect(sendSignUpEmail).not.toHaveBeenCalled();
    expect(sendAccountExistsEmail).not.toHaveBeenCalled();
  });
});

describe('finishing a sign-up', () => {
  it('neither hashes a password nor looks one up for a link that is dead', async () => {
    vi.mocked(signUpLinkEmail).mockResolvedValue(null);
    expect((await post('/finish-sign-up', FINISH)).status).toBe(400);
    expect(checkBreachedPassword).not.toHaveBeenCalled();
    expect(hashPassword).not.toHaveBeenCalled();
  });

  it('says that the account is made where only the session could not start', async () => {
    vi.mocked(signUpLinkEmail).mockResolvedValue(EMAIL);
    vi.mocked(finishSignUp).mockResolvedValue({ user: { id: 7 } as never });
    const said = { status: 500, body: { error: 'Your account is made, but we could not sign you in. Sign in with your new password.' }, cookies: [] };
    vi.mocked(generateTokenPair).mockRejectedValueOnce(new Error('connection lost'));
    expect(await post('/finish-sign-up', FINISH)).toMatchObject(said);
    vi.mocked(generateTokenPair).mockResolvedValueOnce(null);
    expect(await post('/finish-sign-up', FINISH)).toMatchObject(said);
  });

  it('answers a failure of the database as its own, and not as a dead link', async () => {
    vi.mocked(signUpLinkEmail).mockRejectedValue(new Error('connection lost'));
    expect((await post('/finish-sign-up', FINISH)).status).toBe(500);
    expect((await post('/sign-up-link', { token: FINISH.token })).status).toBe(500);
  });
});

it('declares each route public, limited, and kept by no cache', () => {
  const declared = (path: string) => { const { access, cache, limiter } = routeAt(authRoutes, path, 'post'); return { access, cache, limiter }; };
  expect(declared('/register')).toEqual({ access: 'public', cache: 'no-store', limiter: registerLimiter });
  expect(declared('/sign-up-link')).toEqual({ access: 'public', cache: 'no-store', limiter: signUpLinkLimiter });
  expect(declared('/finish-sign-up')).toEqual({ access: 'public', cache: 'token', limiter: signUpLinkLimiter });
  for (const gone of ['/verify-email', '/resend-verification']) expect(authRoutes.map(route => route.path)).not.toContain(gone);
});
