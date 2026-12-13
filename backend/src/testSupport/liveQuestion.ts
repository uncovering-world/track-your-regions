/**
 * The live lane's harness (#1200): one question a source run asks, asked once
 * against the real service and read by the run's own reader.
 *
 * A case ends one of four ways, and the lane's summary keeps them apart:
 * - **asked**: the service answered and the reader read what the case expects;
 * - **could not ask**: the service turned the question away (a 429, a 5xx, a
 *   request that never got an answer) until the reader gave up. The case is
 *   skipped, not failed, since that says nothing about the question;
 * - **not what the reader expects**: the service answered and the reader, or
 *   the case's check of what it read, refused it. This is what the lane exists
 *   to find, such as a missing parameter or an answer that changed shape;
 * - **not asked**: an earlier case it reads from did not answer.
 *
 * Which of the middle two a failure is, is read off the wire and not off the
 * reader's words: every request a case sends is recorded, and a failure whose
 * last request was turned away could not ask. A reader's words differ from one
 * retry loop to the next, its last error on a 503 is often the 503 itself, and
 * a reader may retry an answer it cannot read (UNESCO's `MalformedUnescoBody`),
 * which a message alone would take for a busy service. A reader that swallows a
 * failed request and answers with nothing, as a run wants
 * (`fetchWorldHeritageFacts`, `fetchCommonsCredits`), is read the same way, and
 * its warning goes into the summary as what it said.
 */

import { appendFileSync } from 'node:fs';
import type { TestContext } from 'vitest';
import { vi } from 'vitest';
import { WaitBudget } from '../services/sync/sourceRetry.js';

/**
 * How long one case may wait for a service that asks it to. A run waits up to
 * fifteen minutes; a weekly check that a question still reads waits two, and a
 * service busy for longer than that is reported as busy.
 */
export const LIVE_WAIT_BUDGET_MS = 120_000;

type Outcome = 'asked' | 'could not ask' | 'not what the reader expects' | 'not asked';

interface Row {
  service: string;
  question: string;
  outcome: Outcome;
  detail: string;
}

const rows: Row[] = [];

export interface LiveQuestion {
  /** The service and host, as `docs/tech/external-services.md` names it. */
  service: string;
  /** The question, in the words a red result should say. */
  question: string;
}

/** One request a case sent: the status it was answered with, or why it got none. */
type Exchange = { host: string; status: number } | { host: string; error: string };

/** A request the service turned away for now: too many, a server error, or no answer at all. */
function turnedAway(exchange: Exchange): boolean {
  return 'error' in exchange || exchange.status === 429 || exchange.status >= 500;
}

function said(exchange: Exchange): string {
  return 'error' in exchange
    ? `${exchange.host} gave no answer (${exchange.error})`
    : `${exchange.host} answered ${exchange.status}`;
}

function hostOf(input: unknown): string {
  try {
    return new URL(input instanceof Request ? input.url : String(input)).host;
  } catch {
    return String(input);
  }
}

function messageOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = error.cause instanceof Error ? ` (${error.cause.message})` : '';
  return `${error.message}${cause}`;
}

/**
 * The response, with a body that records a read cut off after the headers
 * (a dropped connection, the reader's own timeout) as an exchange with no
 * answer: a 200 whose body never arrived is no answer the reader could judge.
 * The answer's `url` and `redirected` are kept, since a reader may read them.
 */
function watchingBody(response: Response, host: string, exchanges: Exchange[]): Response {
  if (!response.body) return response;
  const source = response.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await source.read();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (error) {
        exchanges.push({ host, error: `the body was cut off after ${response.status}: ${messageOf(error)}` });
        controller.error(error);
      }
    },
    cancel(reason) { return source.cancel(reason); },
  });
  const watched = new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  Object.defineProperties(watched, { url: { value: response.url }, redirected: { value: response.redirected } });
  return watched;
}

/** Records every request sent through the global `fetch`, which every sender of a run calls at the time it asks. */
function recordExchanges(): { exchanges: Exchange[]; restore: () => void } {
  const exchanges: Exchange[] = [];
  const send = globalThis.fetch;
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const host = hostOf(input);
    try {
      const response = await send(input, init);
      exchanges.push({ host, status: response.status });
      return watchingBody(response, host, exchanges);
    } catch (error) {
      exchanges.push({ host, error: messageOf(error) });
      throw error;
    }
  });
  return { exchanges, restore: () => spy.mockRestore() };
}

/**
 * Asks `question` with a fresh budget, then hands the answer to `read`, the
 * case's assertions. Answers what was read, or skips the case when the service
 * could not be asked; a refused answer fails the case with the question named.
 */
export async function askLive<T>(
  ctx: TestContext,
  question: LiveQuestion,
  ask: (budget: WaitBudget) => Promise<T>,
  read: (answer: T) => void,
): Promise<T> {
  const warnings: string[] = [];
  const warn = vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
    process.stderr.write(`${args.map(String).join(' ')}\n`);
  });
  const { exchanges, restore } = recordExchanges();
  let failure: unknown = null;
  let answer: T | undefined;
  try {
    answer = await ask(new WaitBudget(LIVE_WAIT_BUDGET_MS));
    read(answer);
  } catch (error) {
    failure = error;
  } finally {
    restore();
    warn.mockRestore();
  }
  if (failure === null) {
    rows.push({ ...question, outcome: 'asked', detail: '' });
    return answer as T;
  }
  const last = exchanges.at(-1);
  const detail = [last ? `last request: ${said(last)}` : 'no request sent', messageOf(failure), ...warnings].join(' | ');
  if (last && turnedAway(last)) {
    rows.push({ ...question, outcome: 'could not ask', detail });
    return ctx.skip(`could not ask ${question.service}: ${detail}`);
  }
  rows.push({ ...question, outcome: 'not what the reader expects', detail });
  throw new Error(`${question.service}, ${question.question}: ${detail}`, { cause: failure });
}

/** Skips a case whose input an earlier case was to read, saying which. */
export function needs<T>(ctx: TestContext, question: LiveQuestion, value: T | null | undefined, from: string): T {
  if (value !== null && value !== undefined) return value;
  rows.push({ ...question, outcome: 'not asked', detail: `needs ${from}, which did not answer` });
  return ctx.skip(`not asked: needs ${from}`);
}

/** A table cell: the backslash first, so the pipe's escape is not read as text. */
const cell = (text: string) => text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s+/g, ' ').slice(0, 300);

/**
 * The lane's report: one row per question, printed, and appended to the job's
 * step summary when the lane runs on GitHub Actions.
 */
export function reportLiveQuestions(): void {
  const lines = [
    '| Service | Question | Result | What it said |',
    '|---|---|---|---|',
    ...rows.map((row) => `| ${cell(row.service)} | ${cell(row.question)} | ${row.outcome} | ${cell(row.detail)} |`),
  ];
  console.log(lines.join('\n'));
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, `## The live questions of the source runs\n\n${lines.join('\n')}\n`);
}
