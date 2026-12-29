/**
 * A curator's correction to one work: what it is called, who made it, when, and
 * which photograph it is shown by.
 *
 * The third answer for a work, and it arrives with the makers becoming a list
 * (#720). Storing every creator the source names removes the churn that was
 * ordering — 22 of the attributions museum run 64 rewrote were the same people
 * in another order — and leaves behind the entries that were never orderings at
 * all: *Borghese Gladiator* reads Nicolas Cordier, who restored an arm in the
 * 17th century, where Agasias of Ephesus carved it; *Salvator Mundi* reads
 * "Leonardeschi"; *The Stolen Kiss* reads Marguerite Gérard where the Hermitage
 * says Fragonard with her participation. Those are judgements, and until now a
 * curator holding one had nowhere to put it: the gate's two answers are "take
 * the source's" and "keep what is here", and neither says *this instead*.
 *
 * Its own file on `placeCorrectionController`'s precedent: a different table, a
 * different lock, and one rule that has no counterpart on a point — the reach,
 * below.
 */

import { correctedMade } from '@tyr/shared/lifetime';
import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { WorkEditResult } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { createError, notFound } from '../../middleware/errorHandler.js';
import type { workEditParamsSchema } from '../../types/index.js';
import type { editWorkBodySchema } from '../../types/workSchemas.js';
import { resolveExperienceScope } from './experienceScope.js';
import { placedLinkSql } from '../../db/readerPredicates.js';
import { creditOfChosen } from '../../services/sync/commonsCredits.js';
import type { ImageCredit } from '../../services/sync/imageCredit.js';
import type { FieldChange } from '../../services/sync/changeSet.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { releasedBy, requireAsLeft, restoresDetail, valuesOf, withPins, type Restoration } from './editRestoration.js';
import { correctCopy, correctWork, lockCopy, lockWork, type HeldMakers, type StoredCopy, type StoredWork } from './workWriter.js';

/**
 * What a curator may claim on a work — the whole `treasures.curated_fields`
 * vocabulary.
 *
 * The picture is one of them, and it is written here only because the credit is
 * written beside it — ADR-0049, which narrows ADR-0040 decision 6. That one
 * withheld the picture for this very reason, before the answering was built: a
 * hosted picture carries a credit (ADR-0043), the credit beside a work is
 * `metadata.imageCredit`, and a URL replaced without it would print one
 * photographer's name under another's photograph, which is the one thing that
 * feature promises never to do. So the two are resolved and written together
 * below, the way `editExperience` has always done it for an object.
 *
 * There is no separate claim on the credit, as there is on an experience. On a
 * work `image_url` protects both: `treasureWriter`'s upsert keeps the row's own
 * `metadata` whenever `'image_url' = ANY(curated_fields)`, so a second key would be
 * one nothing reads and one more thing for `accept-source` to have to release.
 */
type Claim = WorkEditResult['claimed'][number];

/** The one claim that is on the museum's link and not on the work: the picture of its own copy of a print (`copy_curated`, #3823). */
const COPY_CLAIM = 'copy_image_url';

/** The fields a request sent, as the claims it makes. */
function claimsOf(sent: { name?: unknown; artists?: unknown; made?: unknown; picture?: unknown; copyPicture?: unknown }): Claim[] {
  const claims: Claim[] = [];
  if (sent.name !== undefined) claims.push('name');
  if (sent.artists !== undefined) claims.push('artists');
  if (sent.made !== undefined) claims.push('made');
  if (sent.picture !== undefined) claims.push('image_url');
  if (sent.copyPicture !== undefined) claims.push(COPY_CLAIM);
  return claims;
}

/** The makers' entry of the trail, none where the edit left them: the lists before and after, with who of each was held by attribution where anybody was. */
function makersEdit(before: StoredWork, sent: HeldMakers | undefined): { artists?: Pick<FieldChange, 'old' | 'new' | 'attributed'> } {
  if (!sent) return {};
  const { artists, attributed } = sent;
  const marks = { old: before.attributed_artists, new: attributed };
  return { artists: { old: before.artists, new: artists, ...(marks.old.length > 0 || marks.new.length > 0 ? { attributed: marks } : {}) } };
}

/** A picture as a form sends it: `''` is "no picture", and undefined an edit that does not touch it. */
const pictureOf = (sent: string | undefined): string | null | undefined => (sent === undefined ? undefined : (sent || null));

/** Whose photograph a new picture is (`creditOfChosen`); null where the edit touches none. */
const creditOf = async (picture: string | null | undefined): Promise<ImageCredit | null> => (picture === undefined ? null : creditOfChosen(picture));

/** The museum's copy an edit of its picture is about, refused where the work is no print that several museums hold. */
async function copyToCorrect(client: PoolClient, lock: LockedExperience, treasureId: number, picture: string | null | undefined): Promise<StoredCopy | null> {
  if (picture === undefined) return null;
  const copy = await lockCopy(client, lock, treasureId);
  if (!copy) throw createError('Only a print or a cast that several museums hold has a picture for each museum', 409);
  return copy;
}

/** What a curator holds before the edit: the work's fields, and the picture of the museum's copy where the edit is about it. */
const claimsHeld = (work: StoredWork, copy: StoredCopy | null): string[] =>
  [...(work.curated_fields ?? []), ...(copy?.copy_curated ? [COPY_CLAIM] : [])];

/** The copy's entry of the trail, none where the edit left its picture. */
const copyEdit = (copy: StoredCopy | null, picture: string | null | undefined): { copy_image_url?: Pick<FieldChange, 'old' | 'new'> } =>
  (copy && picture !== undefined ? { [COPY_CLAIM]: { old: copy.copy_image_url, new: picture } } : {});

/** Write the picture of the museum's copy where the edit sends one, held by a curator unless the edit takes that back. */
async function writeCopy(
  client: PoolClient, lock: LockedExperience, treasureId: number, picture: string | null | undefined, credit: ImageCredit | null, held: readonly string[],
): Promise<void> {
  if (picture !== undefined) await correctCopy(client, lock, treasureId, { picture, credit, curated: held.includes(COPY_CLAIM) });
}

/** The claims this edit adds, kept in the order the column already holds. */
function withClaims(stored: string[], added: Claim[]): string[] {
  const next = new Set(stored);
  for (const claim of added) next.add(claim);
  return [...next];
}

export async function editWork(
  { params: { id: experienceId, treasureId }, body, caller }: {
    params: z.output<typeof workEditParamsSchema>; body: z.output<typeof editWorkBodySchema>; caller: Express.User;
  },
): Promise<WorkEditResult> {
  return writeWorkEdit(experienceId, treasureId, body, caller);
}

/**
 * Write a correction with its scope check, its locks and its history row: a
 * curator's, or one that puts back the old values of the correction `restoring`
 * names. No column of a work is derived from its sources, so a field handed back
 * holds the old value until the next run writes its own.
 */
export async function writeWorkEdit(
  experienceId: number, treasureId: number,
  { name, artists, attributedArtists = [], made: madeDay, imageUrl, copyImageUrl }: z.output<typeof editWorkBodySchema>, caller: Express.User,
  restoring?: Restoration,
): Promise<WorkEditResult> {
  const userId = caller.id;
  const userRole = caller.role;
  // `''` is how a form says "no picture" — the same reading `editExperience`
  // gives it (#696). `undefined` still means the edit does not touch the
  // picture at all, and the two must not collapse: one drops a photograph and
  // its credit, the other leaves both alone.
  const picture = pictureOf(imageUrl);
  const copyPicture = pictureOf(copyImageUrl);

  // **The work is judged through the experience the curator came from.**
  //
  // A work hangs in more than one museum — that is what `experience_treasures`
  // is for — so it carries no scope of its own, and "the experience holding it"
  // is not a single row to look up. The caller names which museum they are
  // curating, the link is what proves the work is there, and the scope is that
  // museum's. The reach that follows is real and is ADR-0025's, not this
  // endpoint's: a work is passed once, globally, so a correction made from one
  // museum is the row every other museum holding it carries too. Publishing a held
  // field already works this way.
  //
  // A link the source has stopped placing here proves nothing (ADR-0044): the
  // museum's list no longer shows the work, so its scope no longer reaches it,
  // and whichever museum still holds the work is where the edit belongs.
  const found = await pool.query(
    `SELECT 1
       FROM experience_treasures et
      WHERE et.experience_id = $1 AND et.treasure_id = $2
        AND ${placedLinkSql('et')}`,
    [experienceId, treasureId],
  );
  if (found.rows.length === 0) {
    throw notFound('Work not found in this experience');
  }
  // The work is shown by the place as a whole, whichever kind placed it.
  const { permitted, logRegionId } = await resolveExperienceScope(
    userId, userRole, experienceId, 'place',
  );
  if (!permitted) {
    throw createError('You do not have curator permissions for this experience', 403);
  }

  // What this edit claims, decided once: the transaction writes it onto the row
  // and the response reports it, and the two must be the same list.
  const claims = claimsOf({ name, artists, made: madeDay, picture, copyPicture });

  // Whose photograph each new one is, asked before the transaction opens: it is
  // a request to somebody else's server, and a lock held across one is a lock
  // held for as long as Commons feels like taking. `null` for anything that is
  // not a Commons file, that answers nothing inside five seconds, or for a
  // picture being removed — and a `null` written is the point rather than a
  // failure to write: a credit belongs to one photograph, so the row must not
  // go on naming whoever took the one this edit replaced.
  // A curator's save, not a run: no bot marker on this one (#864).
  const [credit, copyCredit] = await Promise.all([creditOf(picture), creditOf(copyPicture)]);

  const makers = artists && { artists, attributed: attributedArtists };
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');

    // **The object first, then the work** — `OBJECT_LOCK`'s rule (`db/locks.ts`).
    // The audit row below reaches `experiences` whatever this handler names, so a
    // transaction that took the work first would hold one row and wait for the
    // other; taken in two orders, two writers on one museum close a cycle and
    // Postgres resolves it by failing one of them with a 500.
    const locked = await lockExperience(client, experienceId);
    // The catch below rolls the transaction back.
    if (!locked) throw notFound('Experience not found');

    // Then the work's own row, since a work is shared by every venue that holds
    // it and this venue's lock does not keep another venue's curator off it
    // (`workWriter.ts`). Everything this transaction depends on is read under
    // it: the claim set it adds to, and the values the trail reports as `old`.
    // The set is re-read rather than carried from the scope query because
    // `accept-source` takes keys back off a claim set, and one landing between
    // an unlocked read and this write would be undone by the rewrite below.
    const before = await lockWork(client, locked.lock, treasureId);
    if (!before) throw notFound('Work not found in this experience');
    const copy = await copyToCorrect(client, locked.lock, treasureId, copyPicture);
    const claimsBefore = claimsHeld(before, copy);
    await requireAsLeft(client, restoring, { rowPlaceId: experienceId, treasureId }, { values: valuesOf({ ...before, ...copy }), claims: claimsBefore }, caller);
    const released = releasedBy(restoring);
    const curatedFields = withClaims(claimsBefore, claims).filter(claim => !released.includes(claim));

    // Asked of the date held, since an end the curator left as it was keeps its span and circa.
    const made = madeDay && correctedMade(before.made, madeDay);
    if (madeDay && !made) throw createError('The last date is before the first', 400);

    await writeCopy(client, locked.lock, treasureId, copyPicture, copyCredit, curatedFields);
    if (claims.some(claim => claim !== COPY_CLAIM)) {
      await correctWork(client, locked.lock, treasureId, {
        name, makers, made, picture, credit,
        curatedFields: curatedFields.filter(claim => claim !== COPY_CLAIM),
      });
    }

    // Only the keys this edit actually changed. The queue's claim attribution
    // asks `details ? '<column>'` to find who claimed a field, so a key present
    // and null would make a rename answer for the attribution — naming a
    // curator who never touched it.
    await logCurationAct(client, {
      experienceId, curatorId: userId, action: 'work_edited', regionId: logRegionId,
      details: {
        treasureId,
        ...withPins({
          ...(name === undefined ? {} : { name: { old: before.name, new: name } }),
          ...makersEdit(before, makers),
          ...(made === undefined ? {} : { made: { old: before.made, new: made } }),
          // Under the column's name, as its three neighbours are: the trail is
          // read by asking whether it names a column. The credit is not a second
          // entry — it has no claim of its own here and moved as part of this one.
          ...(picture === undefined
            ? {}
            : { image_url: { old: before.image_url, new: picture } }),
          ...copyEdit(copy, copyPicture),
        }, claimsBefore, curatedFields),
        ...restoresDetail(restoring),
      },
    });
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }

  // What a later run will no longer touch, so a caller can see what the edit
  // took ownership of rather than having to read it back — and, where the
  // picture changed, who was named under it. That one is answered rather than
  // promised: a Commons file whose credit request timed out is stored with a
  // `null`, and a screen that assumed a name would show the picture as
  // credited to nobody without saying that is what happened.
  return {
    success: true,
    treasureId,
    claimed: claims,
    imageCredit: picture === undefined ? undefined : credit,
    copyImageCredit: copyPicture === undefined ? undefined : copyCredit,
  };
}
