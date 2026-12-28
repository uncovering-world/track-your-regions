/**
 * Keeps the runner under the backend's own limit, 60 public reads a minute
 * (docs/tech/rate-limiting.md): a page is opened only once the reads of the
 * last minute leave room for its own.
 */
const LIMIT = 60;
const WINDOW_MS = 60_000;
/** As many reads as a page asks for in the seconds after it is opened, with some to spare. */
const ROOM = 35;

export function createPace({ now = Date.now, wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) } = {}) {
  const asked = [];

  /** How long until at most `LIMIT - ROOM` of the reads lie within the last minute. */
  function untilRoom() {
    const over = asked.filter((at) => at > now() - WINDOW_MS);
    if (over.length <= LIMIT - ROOM) return 0;
    return over[over.length - (LIMIT - ROOM) - 1] + WINDOW_MS - now();
  }

  return {
    untilRoom,
    untilThereIsRoom: () => wait(untilRoom()),
    aMinute: () => wait(WINDOW_MS),
    /** Counts what a page asks of the backend, and notes whether it was ever turned away. */
    watch(page) {
      let turnedAway = false;
      page.on('request', (request) => { if (request.url().includes('/api/')) asked.push(now()); });
      page.on('response', (response) => { if (response.status() === 429) turnedAway = true; });
      return { isTurnedAway: () => turnedAway };
    },
  };
}
