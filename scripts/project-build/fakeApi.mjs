/**
 * What the stages' specs drive a stage with: an admin API answering from
 * handlers, and the context a stage reads its target, steps and notes from.
 */

/** An admin API answering each operation from `handlers`, recording every call as `name params body query`. */
export function fakeApi(handlers) {
  const calls = [];
  return {
    calls,
    async call(name, { params, body, query } = {}) {
      calls.push([name, params, body, query]);
      if (!handlers[name]) throw new Error(`no handler for ${name}`);
      return handlers[name]({ params, body, query });
    },
  };
}

/** A handler answering through each of `answers` in turn, then the last one again. */
export function sequence(...answers) {
  let index = 0;
  return (request) => answers[Math.min(index++, answers.length - 1)](request);
}

/** A stage's context over `api`, for the build's default target unless `target` says otherwise. */
export function ctxOf(api, target = {}) {
  const steps = {};
  const notes = [];
  const held = {};
  let clock = 0;
  return {
    api, steps, notes, held, target: { gate: 'off', dumpsFrom: 'newest', continent: null, ...target },
    log: () => {}, sleep: async () => {}, clock: () => (clock += 1000),
    step: (key) => steps[key], saveStep: (key, data) => { steps[key] = data; }, note: (text) => notes.push(text),
    holdSchedule: (dump, everyDays, title) => { held[dump] = { everyDays, title }; },
  };
}
