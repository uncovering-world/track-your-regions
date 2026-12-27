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
 *
 * How wide and how high a picture is comes in the same answer and is kept in
 * `picture_shapes` (#3700), so a file replaced on Commons under its own name has
 * its new shape once its credit is renewed. A picture with a credit and no shape
 * is taken from our own copy of the Commons files, else asked about again.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../db/index.js';
import type { CommonsCreditsRow } from '../../db/schema.generated.js';
import { userAgent } from '../../config/userAgent.js';
import {
  askCommonsCredits, canonicalFileName, commonsFileName, creditForOneImage, creditToWrite, resent, type ImageCredit, type PictureShape,
} from './imageCredit.js';
import { leavingLiveRequests } from '../liveRequests.js';
import type { SourceWait } from './sourceRetry.js';
import type { SyncProgress } from './types.js';
import { delay, SPARQL_DELAY_MS, SPARQL_WAIT_BUDGET_MS, WaitBudget, waitMessage, WIKIDATA_USER_AGENT } from './wikidataUtils.js';

/** An answer older than this is asked for again, a few each run. */
export const CREDIT_KEPT_DAYS = 90;
/** How many old answers one run renews: five requests. */
export const CREDITS_RENEWED_PER_RUN = 250;
/** How many pictures one run asks about again for their shape alone: twenty requests. */
export const SHAPES_READ_PER_RUN = 1000;
/** How many of the run's requests stay for what it reads later: a shape is asked for only out of what is over. */
const LEFT_BY_SHAPES = 25;

/** How many of each a run has asked about so far: a run that asks twice, for its places and for its people, asks no more than one that asks once. */
const askedAgainInRun = new WeakMap<SyncProgress, { old: number; shapeless: number }>();

type Held = Pick<CommonsCreditsRow, 'image_url'> & { credit: ImageCredit | null; old: boolean; shapeless: boolean };

async function readHeld(urls: readonly string[]): Promise<Held[]> {
  const { rows } = await pool.query<Held>(
    `SELECT image_url, credit, read_at < now() - make_interval(days => $2) AS old,
            credit IS NOT NULL AND NOT EXISTS (SELECT 1 FROM picture_shapes s WHERE s.image_url = c.image_url) AS shapeless
       FROM workbench.commons_credits c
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

async function keepShapes(shapes: ReadonlyMap<string, PictureShape>): Promise<void> {
  if (shapes.size === 0) return;
  const said = [...shapes.values()];
  await pool.query(
    `INSERT INTO picture_shapes (image_url, width, height)
     SELECT * FROM unnest($1::text[], $2::int[], $3::int[])
     ON CONFLICT (image_url) DO UPDATE SET width = EXCLUDED.width, height = EXCLUDED.height
      WHERE (picture_shapes.width, picture_shapes.height) IS DISTINCT FROM (EXCLUDED.width, EXCLUDED.height)`,
    [[...shapes.keys()], said.map(({ width }) => width), said.map(({ height }) => height)],
  );
}

/** The shapes our own copy of the Commons files holds, for the pictures that have none yet: nobody is asked for those. */
async function shapesFromOurCopy(urls: readonly string[]): Promise<void> {
  await pool.query(
    `INSERT INTO picture_shapes (image_url, width, height)
     SELECT a.image_url, f.width, f.height
       FROM unnest($1::text[], $2::text[]) AS a(image_url, title)
       JOIN workbench.commons_files f ON f.title = a.title
      WHERE f.width > 0 AND f.height > 0
     ON CONFLICT (image_url) DO NOTHING`,
    [urls, urls.map((url) => canonicalFileName(commonsFileName(url)!))],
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

  await shapesFromOurCopy(wanted);
  const held = await readHeld(wanted);
  const known = new Map(held.map(({ image_url, credit }) => [image_url, credit && resent(credit)]));
  const unread = wanted.filter((url) => !known.has(url));
  const before = askedAgainInRun.get(progress) ?? { old: 0, shapeless: 0 };
  const old = held.filter((each) => each.old).slice(0, CREDITS_RENEWED_PER_RUN - before.old);
  const shapeless = held.filter((each) => each.shapeless && !each.old).slice(0, SHAPES_READ_PER_RUN - before.shapeless);
  askedAgainInRun.set(progress, { old: before.old + old.length, shapeless: before.shapeless + shapeless.length });
  const renewed = old.map(({ image_url }) => image_url);

  if (unread.length + renewed.length > 0) progress.statusMessage = 'Asking Commons who took the pictures...';
  const shapes = new Map<string, PictureShape>();
  const ask = (pictures: string[]) => askCommonsCredits(pictures, {
    userAgent: WIKIDATA_USER_AGENT,
    budget,
    isCancelled: () => progress.cancel,
    onWait: (wait) => {
      if (onWait) onWait(wait, budget);
      else progress.statusMessage = waitMessage('Commons', wait, budget);
    },
    pause: () => delay(SPARQL_DELAY_MS),
    onShape: (url, shape) => { shapes.set(url, shape); },
  });
  const answers = await ask([...unread, ...renewed]);
  if (shapeless.length > 0) {
    const again = await leavingLiveRequests(() => LEFT_BY_SHAPES, () => ask(shapeless.map(({ image_url }) => image_url)));
    for (const [url, credit] of again) answers.set(url, credit);
  }
  await keep(answers);
  await keepShapes(shapes);

  const readNow = unread.filter((url) => answers.has(url)).length;
  const renewedNow = renewed.filter((url) => answers.has(url)).length;
  console.log(`[Image Credit] ${wanted.length} pictures: ${known.size} read before, ${readNow} read now, `
    + `${renewedNow} renewed, ${unread.length - readNow} still unread`);
  return new Map([...known, ...answers].filter((entry): entry is [string, ImageCredit] => entry[1] !== null));
}

/**
 * The credit of a picture a curator just chose (`creditForOneImage`), its shape
 * kept with it: a run asks about its source's pictures, never about theirs. They
 * wait on the save, so the User-Agent carries no bot marker (#864).
 */
export async function creditOfChosen(imageUrl: string | null | undefined): Promise<ImageCredit | null> {
  const shapes = new Map<string, PictureShape>();
  const credit = await creditForOneImage(imageUrl, userAgent(), { onShape: (url, shape) => { shapes.set(url, shape); } });
  await keepShapes(shapes);
  return credit;
}

/**
 * The credit of one Commons picture for a curator who waits on a save: the one
 * read before, else Commons asked once and briefly (`creditForOneImage`), else
 * the file's own page. There is always one to store.
 */
export async function creditForSave(imageUrl: string): Promise<ImageCredit> {
  const [held] = await readHeld([imageUrl]);
  const read = held?.credit ? resent(held.credit) : await creditOfChosen(imageUrl);
  if (read && !held?.credit) await keep(new Map([[imageUrl, read]]));
  // A Commons picture always has a credit to write.
  return creditToWrite(read ?? undefined, undefined, imageUrl).imageCredit!;
}
