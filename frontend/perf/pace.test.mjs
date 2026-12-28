import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { createPace } from './pace.mjs';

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
