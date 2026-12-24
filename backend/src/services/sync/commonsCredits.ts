/**
 * Whose the pictures of a run are, answered from what was read before
 * (`workbench.commons_credits`, `db/init/18-commons-credits.sql`, ADR-0303).
 *
 * Every run that writes pictures asks here and nowhere else. Commons is asked
 * about a picture nobody has read yet, and then about a few of the oldest
 * answers: a photographer can correct a licence or a name, seldom. A pass over
 * an unchanged catalogue used to ask about some 17,000 files, each time for the
 * answer it had.
 *
 * A picture still unanswered when the run ends, because Commons did not answer
 * or the run had sent its share of requests (`liveRequests.ts`), is absent from
 * the result, and `creditToWrite` decides what the row says then. The next run
 * asks about it first.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../db/index.js';
import type { CommonsCreditsRow } from '../../db/schema.generated.js';
import { userAgent } from '../../config/userAgent.js';
import { askCommonsCredits, commonsFileName, creditForOneImage, creditToWrite, resent, type ImageCredit } from './imageCredit.js';
import type { SourceWait } from './sourceRetry.js';
import type { SyncProgress } from './types.js';
import { delay, SPARQL_DELAY_MS, SPARQL_WAIT_BUDGET_MS, WaitBudget, waitMessage, WIKIDATA_USER_AGENT } from './wikidataUtils.js';

/** An answer older than this is asked for again, a few each run. */
export const CREDIT_KEPT_DAYS = 90;
/** How many old answers one run renews: five requests. */
export const CREDITS_RENEWED_PER_RUN = 250;

/** How many each run has renewed so far: a run that asks twice, for its places and for its people, renews no more than one that asks once. */
const renewedInRun = new WeakMap<SyncProgress, number>();

type Held = Pick<CommonsCreditsRow, 'image_url'> & { credit: ImageCredit | null; old: boolean };

async function readHeld(urls: readonly string[]): Promise<Held[]> {
  const { rows } = await pool.query<Held>(
    `SELECT image_url, credit, read_at < now() - make_interval(days => $2) AS old
       FROM workbench.commons_credits
      WHERE image_url = ANY($1::text[])
      ORDER BY read_at, image_url`,
    [urls, CREDIT_KEPT_DAYS],
  );
  return rows;
}

async function keep(answers: ReadonlyMap<string, ImageCredit | null>): Promise<void> {
  if (answers.size === 0) return;
  await pool.query(
    `INSERT INTO workbench.commons_credits (image_url, credit, read_at)
     SELECT a.image_url, a.credit::jsonb, now() FROM unnest($1::text[], $2::text[]) AS a(image_url, credit)
     ON CONFLICT (image_url) DO UPDATE SET credit = EXCLUDED.credit, read_at = EXCLUDED.read_at`,
    [[...answers.keys()], [...answers.values()].map((credit) => credit && JSON.stringify(credit))],
  );
}

/** The credits of a run's pictures by their address, those Commons states none for left out. */
export async function creditsForRun(
  urls: Iterable<string | null | undefined>,
  progress: SyncProgress,
  { budget = new WaitBudget(SPARQL_WAIT_BUDGET_MS), onWait }: { budget?: WaitBudget; onWait?: (wait: SourceWait, budget: WaitBudget) => void } = {},
): Promise<Map<string, ImageCredit>> {
  const wanted = [...new Set([...urls].filter((url): url is string => commonsFileName(url) !== null))];
  if (wanted.length === 0) return new Map();

  const held = await readHeld(wanted);
  const known = new Map(held.map(({ image_url, credit }) => [image_url, credit && resent(credit)]));
  const unread = wanted.filter((url) => !known.has(url));
  const before = renewedInRun.get(progress) ?? 0;
  const renewed = held.filter(({ old }) => old).slice(0, CREDITS_RENEWED_PER_RUN - before).map(({ image_url }) => image_url);
  renewedInRun.set(progress, before + renewed.length);

  if (unread.length + renewed.length > 0) progress.statusMessage = 'Asking Commons who took the pictures...';
  const answers = await askCommonsCredits([...unread, ...renewed], {
    userAgent: WIKIDATA_USER_AGENT,
    budget,
    isCancelled: () => progress.cancel,
    onWait: (wait) => {
      if (onWait) onWait(wait, budget);
      else progress.statusMessage = waitMessage('Commons', wait, budget);
    },
    pause: () => delay(SPARQL_DELAY_MS),
  });
  await keep(answers);

  const readNow = unread.filter((url) => answers.has(url)).length;
  const renewedNow = renewed.filter((url) => answers.has(url)).length;
  console.log(`[Image Credit] ${wanted.length} pictures: ${known.size} read before, ${readNow} read now, `
    + `${renewedNow} renewed, ${unread.length - readNow} still unread`);
  return new Map([...known, ...answers].filter((entry): entry is [string, ImageCredit] => entry[1] !== null));
}

/**
 * The credit of one Commons picture for a curator who waits on a save: the one
 * read before, else Commons asked once and briefly (`creditForOneImage`), else
 * the file's own page. There is always one to store.
 */
export async function creditForSave(imageUrl: string): Promise<ImageCredit> {
  const [held] = await readHeld([imageUrl]);
  const read = held?.credit ? resent(held.credit) : await creditForOneImage(imageUrl, userAgent());
  if (read && !held?.credit) await keep(new Map([[imageUrl, read]]));
  // A Commons picture always has a credit to write.
  return creditToWrite(read ?? undefined, undefined, imageUrl).imageCredit!;
}
