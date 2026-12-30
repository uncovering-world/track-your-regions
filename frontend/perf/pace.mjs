/**
 * Keeps the runner under the backend's own limit, 60 public reads a minute
 * (docs/tech/rate-limiting.md): a page is opened only once the reads of the
 * last minute leave room for its own.
 */
const LIMIT = 60;
const WINDOW_MS = 60_000;
/** How often one page is asked for before the runner gives up on it. */
const TRIES = 3;
/** As many reads as a page asks for in the seconds after it is opened, with some to spare. */
const ROOM = 35;

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * Asks for a page again, a minute later, where the backend turned a request of
 * it away (429): what loaded then was not the page. `ask` answers null for such
 * a load, and what it measured for any other.
 */
export async function askUntilAnswered(name, ask, { log, wait = sleep }) {
  for (let left = TRIES; left > 0; left -= 1) {
    const measured = await ask();
    if (measured !== null) return measured;
    if (left > 1) {
      log(`${name}: the backend turned a request away for asking too often, waiting a minute`);
      await wait(WINDOW_MS);
    }
  }
  throw new Error(
    `${name}: the backend turned requests away for asking too often (429), ${TRIES} times in a row. `
      + `It answers ${LIMIT} public reads a minute to one address (docs/tech/rate-limiting.md); does something else on this machine ask it too?`,
  );
}

export function createPace({ now = Date.now, wait = sleep } = {}) {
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
    /** Counts what a page asks of the backend, and notes whether it was ever turned away. */
    watch(page) {
      let turnedAway = false;
      page.on('request', (request) => { if (request.url().includes('/api/')) asked.push(now()); });
      page.on('response', (response) => { if (response.status() === 429) turnedAway = true; });
      return { isTurnedAway: () => turnedAway };
    },
  };
}
