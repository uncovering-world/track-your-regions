/**
 * A curator's word on a famous person's portrait (ADR-0316): this picture, no
 * portrait, or Wikidata's again. Wikidata states a stamp for Yulii Khariton, on
 * which his face is hard to see.
 *
 * The portrait is the person's and not the place's, as a work is not one
 * museum's (`workEditController.ts`): the caller names the place they are
 * curating, its scope is asked, and the person must be one whose life that
 * place was part of. What they say there holds at each of the person's places.
 */

import type { z } from 'zod/v4';
import type { PersonPortraitResult } from '../../api/responses/placePeople.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { namesALifeSql } from '../../db/lifeSubjects.js';
import {
  choosePortrait, givePortraitBack, type CreditedPicture, type PersonPortrait, type PortraitHeld,
} from '../../db/personPortraitWriter.js';
import { createError, notFound } from '../../middleware/errorHandler.js';
import { creditForSave } from '../../services/sync/commonsCredits.js';
import type { ImageCredit } from '../../services/sync/imageCredit.js';
import { portraitStatedOf } from '../../services/sync/places/personPortraits.js';
import type { personPortraitBodySchema, personPortraitParamsSchema } from '../../types/personPortraitSchemas.js';
import { creditOf } from './experienceAnswerRows.js';
import { resolveExperienceScope } from './experienceScope.js';

type Said = z.output<typeof personPortraitBodySchema>;

/** What the caller's word comes to, with the credit of its picture: a curator's choice, or what the copy of Wikidata states. */
type Portrait = { chosen: CreditedPicture | null } | { stated: PersonPortrait | null };

async function portraitSaid(item: string, said: Said): Promise<Portrait> {
  if (said.show === 'wikidata') return { stated: await portraitStatedOf(item) };
  if (said.show === 'none') return { chosen: null };
  return { chosen: { image_url: said.imageUrl, image_credit: await creditForSave(said.imageUrl) } };
}

/** The name the place gives the person, or a 404 where it is no place of their life: a monument to them is none. */
async function personOfPlace(db: Pick<typeof pool, 'query'>, experienceId: number, item: string): Promise<string> {
  const { rows } = await db.query<{ label: string }>(
    `SELECT s.label FROM experience_subjects s WHERE s.experience_id = $1 AND s.item = $2 AND ${namesALifeSql('s')}`, [experienceId, item],
  );
  if (rows.length === 0) throw notFound('This place does not name that person as one whose life it was part of');
  return rows[0].label;
}

/** A portrait as the place's history keeps it: its picture and whether a curator chose it, null for a person with none. */
const logged = (held: PortraitHeld | null) => held && { imageUrl: held.image_url, chosen: held.chosen_by_curator };

export async function setPersonPortrait(
  { params: { id: experienceId, item }, body, caller }: {
    params: z.output<typeof personPortraitParamsSchema>; body: Said; caller: Express.User;
  },
): Promise<PersonPortraitResult> {
  await personOfPlace(pool, experienceId, item);
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);

  // Before the transaction, since it may ask Commons whose picture it is, and
  // no lock is held for as long as Commons takes.
  const portrait = await portraitSaid(item, body);
  const picture = 'chosen' in portrait ? portrait.chosen : portrait.stated;

  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    // The place before the person's row, as a work's venue goes before the work.
    const locked = await lockExperience(client, experienceId);
    if (!locked) throw notFound('Experience not found');
    // Asked again under the lock: the list may have changed while Commons was asked.
    const person = await personOfPlace(client, experienceId, item);
    let before: PortraitHeld | null;
    if ('chosen' in portrait) {
      before = await choosePortrait(client, item, portrait.chosen, experienceId);
    } else {
      before = await givePortraitBack(client, item, portrait.stated);
      if (before === null) throw createError(`The portrait of ${person} is Wikidata's already. Nothing was saved.`, 409);
    }
    const after = 'chosen' in portrait
      ? { image_url: portrait.chosen?.image_url ?? null, chosen_by_curator: true }
      : portrait.stated && { image_url: portrait.stated.image_url, chosen_by_curator: false };
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, action: 'portrait_changed', regionId: logRegionId,
      details: { item, person, portrait: { old: logged(before), new: logged(after) } },
    });
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }

  return {
    success: true, item,
    portrait: picture && { image_url: picture.image_url, image_credit: creditOf(picture.image_credit as ImageCredit)! },
  };
}
