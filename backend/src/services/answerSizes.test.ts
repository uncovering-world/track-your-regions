/**
 * The clients that hold the least an answer may be (#3389), given one past
 * its size: a `robots.txt`, a password check, a dump host's small text and an
 * Action API answer. Each is refused by the length it names, so no body of
 * that size is made here.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkBreachedPassword } from './authService.js';
import { fetchText, hostFailure } from './dumps/fetch.js';
import { ANSWER_MEGABYTES } from './outsideAnswer.js';
import { assertRobotsAllow, refreshRobotsForRun } from './robots/robotsSignals.js';
import { actionApiFetch, resetActionApiTurn } from './wikimediaApi.js';

const MB = 1024 * 1024;
const past = (megabytes: number) => new Response('x', { headers: { 'content-length': String(megabytes * MB + 1) } });

const answers = (answer: () => Response) => vi.stubGlobal('fetch', vi.fn(async () => answer()));

beforeEach(() => {
  resetActionApiTurn();
  refreshRobotsForRun();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  refreshRobotsForRun();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('an answer past its size', () => {
  it('of robots.txt reads as a file that could not be read, and the call goes on', async () => {
    const fetchImpl = vi.fn(async () => past(ANSWER_MEGABYTES.robots));
    await expect(assertRobotsAllow('https://a.example/page', { fetchImpl })).resolves.toBeUndefined();
    expect(vi.mocked(console.warn).mock.calls[0].join(' ')).toContain('https://a.example answered with more than 2 MB');
  });

  it('of the password check lets the password pass, as an outage does', async () => {
    answers(() => past(ANSWER_MEGABYTES.breachedPasswords));
    expect(await checkBreachedPassword('password')).toBe(0);
  });

  it('of a dump host\'s text fails the build by the host\'s name, and is no failure of the network to try again', async () => {
    answers(() => past(ANSWER_MEGABYTES.dumpText));
    const error = await fetchText('https://dumps.wikimedia.org/wikidatawiki/').catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ message: 'dumps.wikimedia.org answered with more than 10 MB', kind: 'too-large' });
    expect(hostFailure(error)).toBeNull();
  });

  it('of the Action API ends the request inside the turn, and a caller that reads more says so', async () => {
    answers(() => past(ANSWER_MEGABYTES.actionApi));
    const address = 'https://commons.wikimedia.org/w/api.php?action=query';
    await expect(actionApiFetch(address, {}, {})).rejects.toThrow('Wikimedia Commons answered with more than 10 MB');
    await expect(actionApiFetch(address, {}, { megabytes: ANSWER_MEGABYTES.commonsMap })).resolves.toHaveProperty('status', 200);
  });
});
