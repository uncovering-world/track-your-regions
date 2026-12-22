/**
 * The auth routes as a spec answers them, under the real `AuthProvider`, for
 * a flow whose point is what the tab holds afterwards: who is signed in, and
 * with which token.
 */

import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import type { PublicUser } from '../api/auth';
import { AuthProvider } from '../hooks/useAuth';

/** What a route answers: a status and its body, or no answer at all. */
export type Answer = readonly [status: number, body: unknown] | 'unreachable';

export interface Call { route: string; body: unknown; authorization: string | null; url: string }

/** Answers each call by its entry (`POST /login`), read as the call is made, or with a 401, and keeps every call. */
export function authServer(answers: Record<string, Answer>): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit = {}) => {
    const route = `${init.method ?? 'GET'} ${new URL(input).pathname.replace('/api/auth', '')}`;
    calls.push({
      route, url: input, authorization: new Headers(init.headers).get('Authorization'),
      body: typeof init.body === 'string' ? JSON.parse(init.body) as unknown : undefined,
    });
    const answer = answers[route] ?? [401, { error: 'Invalid or expired token' }];
    if (answer === 'unreachable') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(answer[1]), { status: answer[0], headers: { 'Content-Type': 'application/json' } });
  }));
  return calls;
}

/** Keeps back the answer of the calls whose path ends so, once made, until `release` is called. */
export function holdAnswer(path: string) {
  const answered = fetch;
  const held: (() => void)[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const answer = await answered(input, init);
    if (input.endsWith(path)) await new Promise<void>((resolve) => { held.push(resolve); });
    return answer;
  }));
  return { made: () => held.length > 0, release: () => held.forEach(release => release()) };
}

const part = (value: object) => btoa(JSON.stringify(value)).replaceAll('=', '');

/** An access token the web can read: only its account and its expiry are looked at. */
export const tokenOf = (sub: number, mark = 'sig') =>
  [part({ alg: 'HS256' }), part({ sub, uuid: `u${sub}`, role: 'user', iat: 0, exp: 4102444800 }), mark].join('.');

export const traveller = (overrides: Partial<PublicUser> = {}): PublicUser => ({
  id: 41,
  uuid: '00000000-0000-0000-0000-000000000041',
  email: 'marta.kowalska@example.org',
  displayName: 'Marta Kowalska',
  role: 'user',
  avatarUrl: null,
  emailVerified: true,
  authProvider: 'local',
  createdAt: '2026-09-01T10:00:00.000Z',
  ...overrides,
});

export const sessionOf = (user: PublicUser, mark?: string) => ({ accessToken: tokenOf(user.id, mark), user });

function Address() {
  const { pathname, search, hash, state } = useLocation();
  return <output aria-label="address">{`${pathname}${search}${hash} ${JSON.stringify(state)}`}</output>;
}

/** The screen in a tab of its own: a fresh query cache, the auth provider, and the address it stands at. */
export function renderTab(screen: ReactNode, at = '/account') {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[at]}>
        <AuthProvider>{screen}</AuthProvider>
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
