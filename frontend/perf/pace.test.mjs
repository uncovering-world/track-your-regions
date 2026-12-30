import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { askUntilAnswered, createPace } from './pace.mjs';

const request = (url) => ({ url: () => url });

describe('createPace', () => {
  it('waits until the reads of the last minute leave room for a page', () => {
    let clock = 0;
    const page = new EventEmitter();
    const pace = createPace({ now: () => clock });
    pace.watch(page);
    for (let read = 0; read < 30; read += 1) {
      clock = read * 1000;
      page.emit('request', request('http://localhost:5181/api/experiences'));
      page.emit('request', request('http://localhost:5181/tiles/ground/1/0/0'));
    }
    // Thirty reads, a second apart: a page may follow once five of them are a minute old.
    expect(pace.untilRoom()).toBe(4000 + 60_000 - 29_000);
    clock = 64_000;
    expect(pace.untilRoom()).toBe(0);
  });

  it('notes a page that was turned away', () => {
    const page = new EventEmitter();
    const watched = createPace().watch(page);
    page.emit('response', { status: () => 200 });
    expect(watched.isTurnedAway()).toBe(false);
    page.emit('response', { status: () => 429 });
    expect(watched.isTurnedAway()).toBe(true);
  });
});

describe('askUntilAnswered', () => {
  const asking = (...answers) => {
    const waits = [];
    const lines = [];
    const asked = askUntilAnswered('/wv/2', async () => answers.shift(), {
      log: (line) => lines.push(line), wait: async (ms) => { waits.push(ms); },
    });
    return { asked, waits, lines, left: answers };
  };

  it('asks once where the backend answered', async () => {
    const { asked, waits, left } = asking('first', 'second');
    expect(await asked).toBe('first');
    expect(waits).toEqual([]);
    expect(left).toEqual(['second']);
  });

  it('leaves a refused load out and asks again a minute later', async () => {
    const { asked, waits, lines } = asking(null, 'second');
    expect(await asked).toBe('second');
    expect(waits).toEqual([60_000]);
    expect(lines).toEqual(['/wv/2: the backend turned a request away for asking too often, waiting a minute']);
  });

  it('gives up after three refusals and names the limit', async () => {
    const { asked, waits } = asking(null, null, null, 'fourth');
    await expect(asked).rejects.toThrow(/\/wv\/2: .*\(429\), 3 times in a row.*60 public reads a minute/);
    expect(waits).toEqual([60_000, 60_000]);
  });
});
