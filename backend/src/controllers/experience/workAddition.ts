/**
 * A curator adds a work to a place by hand (#3741): one the catalogue holds
 * already, one Wikidata knows, or one typed in. The statues of Rahotep and
 * Nofret stand in the Egyptian Museum in Cairo and no source places them there.
 *
 * What the curator changed of Wikidata's facts is theirs and no run writes over
 * it; the rest is read from the item again as the work is written, so the
 * request never says what Wikidata said. A typed-in work is theirs whole.
 */

import { correctedMade } from '@tyr/shared/lifetime';
import { isCommonsPictureUrl } from '../../types/urlSafety.js';
import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { WorkAdded, WorkCandidates, WorkItemFacts } from '../../api/responses/workAddition.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { inTransaction, pool } from '../../db/index.js';
import { KINDS, MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { offeredLinkSql, venuesSql } from '../../db/readerPredicates.js';
import { COLUMN_WIDTHS } from '../../db/schema.generated.js';
import { createError, failure, notFound } from '../../middleware/errorHandler.js';
import { creditForSave } from '../../services/sync/commonsCredits.js';
import type { idParamSchema } from '../../types/index.js';
import type { addWorkBodySchema, workItemFactsParamsSchema, workSearchQuerySchema } from '../../types/workSchemas.js';
import { pastedItem, SUBJECT_CANDIDATES, wikidataItemsNamed } from './commemorationSearch.js';
import { resolveExperienceScope } from './experienceScope.js';
import { likeParam } from './reviewQueueKeys.js';
import { readNatures, readWorkFacts, UNNAMED_TYPE, type WorkFacts } from './workItemFacts.js';
import { hangWork } from './workPlacement.js';
import type { WorkToPlace } from './workWriter.js';

type AddWorkBody = z.output<typeof addWorkBodySchema>;

/** How many works of the catalogue a search answers, beside every one Wikidata found too. */
const HELD_CANDIDATES = 6;
/** How many hits of Wikidata's are read: people and companies often carry a work's name, and are left out. */
const ITEMS_READ = 20;

const NOT_WORK = {
  living: 'This is a person or an animal, not a work',
  namesakes: 'This is a list of namesakes, not a work',
  body: 'This is a museum, a company or a band, not a work',
};

/** The region the caller's word on the place comes from; refuses a caller with none. */
async function requireScope(id: number, caller: Express.User): Promise<number | null> {
  const exists = await pool.query('SELECT 1 FROM experiences WHERE id = $1', [id]);
  if (exists.rowCount === 0) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, id, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  return logRegionId;
}

/** Wikidata's answer, or null where it gave none in time. */
const answered = <T>(asked: Promise<T>): Promise<T | null> => asked.catch((error: unknown) => {
  console.error('Work search error:', error);
  return null;
});

/** What Wikidata finds, each with why it is no work and, where nothing describes it, what it is. */
async function itemsFound(q: string): Promise<Array<NonNullable<WorkCandidates['items']>[number]>> {
  const hits = await wikidataItemsNamed(q, ITEMS_READ, true);
  const natures = await readNatures(hits);
  return hits.map(({ item, label, description }) => ({
    item, label, description: description ?? natures.get(item)?.type ?? null, notWork: natures.get(item)?.notWork ?? null,
  }));
}

/** GET /api/experiences/:id/works/search?q= */
export async function searchWorksToAdd({ params: { id }, query: { q }, caller }: {
  params: z.output<typeof idParamSchema>; query: z.output<typeof workSearchQuerySchema>; caller: Express.User;
}): Promise<WorkCandidates> {
  await requireScope(id, caller);
  const found = await answered(itemsFound(q));
  const pasted = pastedItem(q);
  const foundItems = [...(found ?? []).map((hit) => hit.item), ...(pasted ? [pasted] : [])];
  // These come first and are never cut: one left out would be offered as if the catalogue did not hold it.
  const { rows } = await pool.query<WorkCandidates['held'][number]>(
    `SELECT t.id AS "treasureId", t.name, t.treasure_type AS type, t.artists AS makers,
            CASE WHEN t.external_id ~ '^Q[1-9][0-9]*$' THEN t.external_id END AS item,
            ARRAY(SELECT venue->>'name' FROM jsonb_array_elements(${venuesSql('t')}) venue) AS "shownAt",
            EXISTS (SELECT 1 FROM experience_treasures et
                     WHERE et.treasure_id = t.id AND et.experience_id = $1 AND ${offeredLinkSql('et')} AND et.refused_at IS NULL) AS here
       FROM treasures t
      WHERE t.name ILIKE ALL($2::text[]) OR t.external_id = ANY($3::text[])
      ORDER BY (t.external_id = ANY($3::text[])) DESC, t.sitelinks_count DESC, t.id LIMIT $4`,
    [id, q.trim().split(/\s+/).map(likeParam), foundItems, HELD_CANDIDATES + foundItems.length],
  );
  const held = new Set(rows.map((work) => work.item));
  return {
    held: rows,
    // One whose link was pasted is shown with what is wrong with it; one a name found is only in the way.
    items: found && found.filter((hit) => !held.has(hit.item) && (pasted !== null || !hit.notWork)).slice(0, SUBJECT_CANDIDATES),
  };
}

/** `text` as wide as its column; Wikidata's class labels can be longer. */
const fit = (text: string, column: keyof typeof COLUMN_WIDTHS.treasures): string => text.slice(0, COLUMN_WIDTHS.treasures[column]);

/** The work's facts, or the answer a curator gets where there are none. */
async function factsFor(item: string): Promise<WorkFacts> {
  const facts = await readWorkFacts(item).catch((error: unknown) => {
    console.error('Work facts error:', error);
    throw failure('Wikidata did not answer. Try again.', 502);
  });
  if (!facts) throw notFound('Wikidata has no named entry by this id');
  if (facts.notWork) throw createError(NOT_WORK[facts.notWork], 400);
  return {
    ...facts, name: fit(facts.name, 'name'), type: fit(facts.type, 'treasure_type'),
    makers: facts.makers.map((maker) => fit(maker, 'artists')), attributedMakers: facts.attributedMakers.map((maker) => fit(maker, 'artists')),
  };
}

/** The credit of a Commons picture; a file we host has none to read. */
const creditFor = async (imageUrl: string | null) => (imageUrl && isCommonsPictureUrl(imageUrl) ? creditForSave(imageUrl) : null);

/** GET /api/experiences/:id/works/items/:item */
export async function getWorkItemFacts({ params: { id, item }, caller }: {
  params: z.output<typeof workItemFactsParamsSchema>; caller: Express.User;
}): Promise<WorkItemFacts> {
  await requireScope(id, caller);
  const { name, type, makers, attributedMakers, made, imageUrl, ...facts } = await factsFor(item);
  return { item: facts.item, name, type, makers, attributedMakers, made, imageUrl, imageCredit: await creditFor(imageUrl) };
}

/** The work a request describes: Wikidata's facts under what the curator wrote, or only the latter. */
export async function describedWork(body: AddWorkBody, curatorId: number): Promise<WorkToPlace> {
  const facts = body.item === undefined ? null : await factsFor(body.item);
  const name = body.name ?? facts?.name;
  if (name === undefined) throw createError('A work needs a name', 400);
  const made = body.made ? correctedMade(facts?.made ?? null, body.made) : null;
  if (body.made && !made) throw createError('The last date is before the first', 400);
  const imageUrl = body.imageUrl === undefined ? facts?.imageUrl ?? null : body.imageUrl || null;
  const claims = [
    ...(body.name === undefined ? [] : ['name']), ...(body.artists === undefined ? [] : ['artists']),
    ...(body.made === undefined ? [] : ['made']), ...(body.imageUrl === undefined ? [] : ['image_url']),
  ];
  return {
    item: facts?.item ?? `curator-${curatorId}-${Date.now()}`,
    name, type: facts?.type ?? UNNAMED_TYPE,
    makers: body.artists ?? facts?.makers ?? [],
    attributedMakers: body.artists ? body.attributedArtists ?? [] : facts?.attributedMakers ?? [],
    made: body.made === undefined ? facts?.made ?? null : made,
    imageUrl, imageCredit: await creditFor(imageUrl),
    sitelinks: facts?.sitelinks ?? 0, wikipediaUrl: facts?.wikipediaUrl ?? null, curatedFields: claims,
  };
}

/** A work the catalogue holds, as the writer takes one; it changes nothing of the work. */
export async function heldWork(client: PoolClient, treasureId: number): Promise<WorkToPlace> {
  const { rows: [work] } = await client.query<WorkToPlace>(
    `SELECT external_id AS item, name, treasure_type AS type, artists AS makers, image_url AS "imageUrl",
            metadata->'imageCredit' AS "imageCredit", sitelinks_count AS sitelinks
       FROM treasures WHERE id = $1`, [treasureId]);
  if (!work) throw notFound('Work not found');
  return work;
}

/**
 * The place's record the work is placed under: one that shows works already
 * before another, then the kind browsed first.
 */
async function membershipOf(client: PoolClient, placeId: number): Promise<{ id: number; kindId: number; sourceId: number } | null> {
  const { rows } = await client.query<{ id: number; kindId: number; sourceId: number }>(
    `SELECT m.id, m.kind_id AS "kindId", m.source_id AS "sourceId"
       FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE m.experience_id = $1 AND ${membershipOfferedSql('m')}
      ORDER BY EXISTS (SELECT 1 FROM experience_treasure_placements p WHERE p.membership_id = m.id) DESC, k.display_priority, m.id
      LIMIT 1`, [placeId]);
  return rows[0] ?? null;
}

/** POST /api/experiences/:id/works */
export async function addWork({ params: { id }, body, caller }: {
  params: z.output<typeof idParamSchema>; body: AddWorkBody; caller: Express.User;
}): Promise<WorkAdded> {
  const regionId = await requireScope(id, caller);
  // Wikidata and Commons are asked before the transaction: no lock waits on somebody else's server.
  const described = body.treasureId === undefined ? await describedWork(body, caller.id) : null;
  return inTransaction(async (client) => {
    const held = await lockExperience(client, id);
    if (!held) throw notFound('Experience not found');
    const membership = await membershipOf(client, id);
    if (!membership) throw failure('Visitors do not see this place yet, so a work cannot be added to it', 409);
    const work = described ?? await heldWork(client, body.treasureId!);
    const { rows: [stored] } = await client.query<{ here: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM experience_treasures et
                       WHERE et.treasure_id = t.id AND et.experience_id = $1 AND ${offeredLinkSql('et')} AND et.refused_at IS NULL) AS here
         FROM treasures t WHERE t.external_id = $2`, [id, work.item]);
    if (stored?.here) throw failure('This work is already here', 409);
    const { workId: treasureId, made } = await hangWork(client, work, {
      lock: held.lock, membership, curatorId: caller.id, regionId, source: { id: membership.sourceId, syncLogId: null },
    });
    // What the curator wrote would be lost: the work in the catalogue keeps its own values. Asked of the
    // write itself, so that one stored a moment ago, from another place's window, is seen too.
    if (described && !made) throw failure('The catalogue already holds this work. Choose it in the search.', 409);
    return { treasureId, name: work.name };
  });
}
