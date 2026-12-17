/**
 * The copies' schedules a build holds while it runs (ADR-0195). With
 * `BUILD_DUMPS_FROM=local` every stage that builds or reads the copies turns
 * each schedule off at its start, since a build the dump worker queues by
 * itself reads the host's newest (`holdSchedules` in `runs.mjs`). The interval
 * each had is kept in the build's record, so a run killed still knows it, and
 * the run gives it back when it ends, finished or failed (`giveBackSchedules`). A copy whose
 * schedule was already off is held by no one and stays off, and one an admin
 * set again while the build ran is left as the admin set it.
 */

/**
 * Keep in `record` the interval `dump` had before the build turned it off. A
 * hold is only ever of a schedule that is on, so a later one (the after-run
 * stage's, after an admin set it again) keeps the interval it found.
 */
export function holdSchedule(record, dump, everyDays, title) {
  record.heldSchedules ??= {};
  record.heldSchedules[dump] = { everyDays, title };
}

/** The schedules `record` holds, as `title (every N days)`. */
export function heldSchedules(record) {
  return Object.values(record.heldSchedules ?? {}).map(({ everyDays, title }) => `${title} (every ${everyDays} days)`);
}

/**
 * Set every schedule `record` holds and finds still off to the interval it
 * had, one at a time, and let it go from the record once set, so a call that
 * fails leaves it held for the next run; the record is saved once, at the end,
 * and a save that fails is answered as `unsaved`, apart from what was given back. One an
 * admin set again while the build ran is let go as it stands. Answers what was
 * given back and what is still held, each as `title (every N days)`.
 */
export async function giveBackSchedules(api, record, save) {
  const given = [];
  const failed = [];
  const held = Object.entries(record.heldSchedules ?? {});
  const now = held.length ? new Map((await api.call('dumps')).dumps.map((entry) => [entry.key, entry.keeps?.schedule?.everyDays ?? null])) : new Map();
  for (const [dump, { everyDays, title }] of held) {
    const line = `${title} (every ${everyDays} days)`;
    try {
      if (now.get(dump) === null) await api.call('setSchedule', { params: { dump }, body: { everyDays } });
    } catch (error) {
      failed.push(`${line}: ${error.message}`);
      continue;
    }
    if (now.get(dump) === null) given.push(line);
    delete record.heldSchedules[dump];
  }
  if (record.heldSchedules && Object.keys(record.heldSchedules).length === 0) delete record.heldSchedules;
  // One save at the end: a schedule set back stays given back even if the record cannot be written.
  let unsaved = null;
  if (held.length) {
    try {
      save();
    } catch (error) {
      unsaved = error.message;
    }
  }
  return { given, failed, unsaved };
}
