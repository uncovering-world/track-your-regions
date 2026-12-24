/** What the specs of a whole way into an account send its requests with; `*Flow.db.test.ts` only. */

import type { Route } from '../../api/route.js';
import { answer, routeAt } from '../../api/routeTesting.js';
import { authRoutes } from '../../routes/authRoutes.js';

export interface FlowAnswer { status: number; body: Record<string, unknown>; cookies: Record<string, string> }

/** Sends the body to an auth route, as `user` where it asks for one, and answers its status, its body and the cookies it set. */
export async function post(path: string, body: unknown, user?: Pick<Express.User, 'id'>): Promise<FlowAnswer> {
  const given: FlowAnswer = { status: 200, body: {}, cookies: {} };
  const res = {
    status(code: number) { given.status = code; return res; },
    json(value: Record<string, unknown>) { given.body = value; return res; },
    cookie(name: string, value: string) { given.cookies[name] = value; return res; },
    clearCookie() { return res; },
  };
  const route: Route = routeAt(authRoutes, path, 'post');
  // The login reads the body from the request, as passport's strategy does.
  const direct = path === '/login' ? { ...route, handler: (input: never) => route.handler(input, { req: { body } as never, res: res as never }) } : route;
  await answer(direct as Route, { body, user: user as Express.User }, res);
  return given;
}
