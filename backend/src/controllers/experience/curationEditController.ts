/**
 * A curator's edit of a place's fields: the body parsed and checked, the update
 * built, the audit row written, all under the place's lock.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ExperienceEditResult } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { badRequest, createError, notFound } from '../../middleware/errorHandler.js';
import type { editExperienceBodySchema, idParamSchema } from '../../types/index.js';
import type { UserRole } from '../../types/auth.js';
import { resolveExperienceScope } from './experienceScope.js';
import { METADATA_CLAIM_PREFIX } from '../../services/sync/changeSet.js';
import { creditForOneImage, type ImageCredit } from '../../services/sync/imageCredit.js';
import { userAgent } from '../../config/userAgent.js';
import {
  isStorableHttpUrl, isDisplayablePictureUrl, STORABLE_HTTP_URL_MESSAGE, DISPLAYABLE_PICTURE_URL_MESSAGE,
} from '../../types/urlSafety.js';
import { lockExperience, pinShape, updateExperienceColumns, type LockedExperience } from '../../db/experienceWriter.js';
import type { CheckValue } from '../../db/schema.generated.js';
import { followTheirRecords } from '../../db/partFieldsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS, shownMembershipSql } from '../../db/membership.js';
import { TODAY } from '../../db/readDays.js';
import { setTypeOnSourceMembership, typeClaimedBy } from './membershipWriter.js';
import { followLives } from './lifeFollow.js';
import { refusalFor } from './curatedUrlRefusal.js';
import { heldSettledDetails, settleHeldByEdit } from './heldSettledByEdit.js';
import { recordConflictRefusals, releaseConflictRefusals } from './conflictDecisions.js';
import { CURATED_KEY_BY_FIELD } from '../../services/sync/changeSet.js';
import { ADDRESS_LINE } from './shownAddress.js';
import { HELD_CREDIT_FIELD } from '@tyr/shared/pictures';
import {
  CURATOR_COMMEMORATION, lifeOf, SUBJECT_LINE_FIELDS, SUBJECT_LINES, type CommemoratedSubject, type Commemorates, type SubjectLine,
} from '@tyr/shared/commemorates';
import {
  changeNamesOf, releasedBy, requireAsLeft, restoresDetail, standingOtherwise, valuesOf, withPins, type FieldValues, type Restoration,
  type StandsNow,
} from './editRestoration.js';
import { isSubjectOnBothLines, placeSubjectLines, writeSubjectLines, type HeldLines } from '../../db/subjectWriter.js';
import { MAKERS_FIELD, type Maker } from '@tyr/shared/makers';
import { placeMakers, withHeldArticles, writeMakers } from '../../db/makerWriter.js';

type IdParams = z.output<typeof idParamSchema>;

interface FieldUpdate {
  column: string;
  bodyKey: string;
  value: unknown;
}

interface EditPayload {
  updates: FieldUpdate[];
  websiteUrl: string | undefined;
  wikipediaUrl: string | undefined;
  hasWebsiteUpdate: boolean;
  hasWikipediaUpdate: boolean;
  /** Whether the description is an edit of UNESCO's text, undefined where the edit does not say (ADR-0149). */
  descriptionAdapted: boolean | undefined;
  /** The curator's list of whom the place commemorates, whole, undefined where the edit does not touch it (#2144). */
  commemorates: CommemoratedSubject[] | undefined;
  /** What the marker says, in the curator's words for the stone's, undefined where the edit does not touch it (ADR-0277). */
  inscription: string | undefined;
  /** The curator's list of the figures the work depicts, whole, undefined where the edit does not touch it (#2421). */
  depicts: CommemoratedSubject[] | undefined;
  /** The curator's list of the place's makers, whole, undefined where the edit does not touch it (#2651). */
  makers: Maker[] | undefined;
  /** What the place is on the ground, the curator's word, undefined where the edit does not touch it (ADR-0218). */
  shape: PlaceShapeWord | undefined;
  /**
   * Whose picture the *new* one is, resolved before the write.
   *
   * `undefined` when the edit does not touch the image at all; `null` when it
   * does and nobody could be named. Both matter: a credit belongs to one
   * photograph, so an edit that replaces the photograph must replace the credit
   * with it. Left alone, the card would go on naming the person who took the
   * picture the curator just removed — worse than naming nobody, because it is
   * a false claim about a real person.
   */
  imageCredit?: ImageCredit | null;
  /** The edit whose old values this one puts back, on a take-back from its row (#958). */
  restoring?: Restoration;
}

const EDIT_FIELD_MAP: Record<string, string> = {
  name: 'name',
  description: 'description',
  subtitle: 'subtitle',
  type: 'type',
  imageUrl: 'image_url',
  tags: 'tags',
  address: 'address',
};

/** Whether the edit hands the address back to the sources: null, where `''` is the curator's word that there is none. */
const handsAddressBack = (payload: Pick<EditPayload, 'updates'>): boolean =>
  payload.updates.some(u => u.column === 'address' && u.value === null);

function parseEditPayload(body: Record<string, unknown>): EditPayload {
  const updates: FieldUpdate[] = [];
  for (const [bodyKey, column] of Object.entries(EDIT_FIELD_MAP)) {
    if (body[bodyKey] !== undefined) {
      updates.push({ column, bodyKey, value: body[bodyKey] });
    }
  }
  const websiteUrl = body.websiteUrl as string | undefined;
  const wikipediaUrl = body.wikipediaUrl as string | undefined;
  return {
    updates,
    websiteUrl,
    wikipediaUrl,
    hasWebsiteUpdate: websiteUrl !== undefined,
    hasWikipediaUpdate: wikipediaUrl !== undefined,
    descriptionAdapted: body.descriptionAdapted as boolean | undefined,
    commemorates: body.commemorates as CommemoratedSubject[] | undefined,
    depicts: body.depicts as CommemoratedSubject[] | undefined,
    inscription: body.inscription as string | undefined,
    makers: body.makers as Maker[] | undefined,
    shape: body.shape as PlaceShapeWord | undefined,
  };
}

function validateEditPayload(payload: EditPayload): string | null {
  const { websiteUrl, wikipediaUrl, updates, hasWebsiteUpdate, hasWikipediaUpdate } = payload;
  const imageUrl = updates.find(u => u.column === 'image_url')?.value;
  const refusal = refusalFor(websiteUrl, isStorableHttpUrl, STORABLE_HTTP_URL_MESSAGE)
    ?? refusalFor(wikipediaUrl, isStorableHttpUrl, STORABLE_HTTP_URL_MESSAGE)
    ?? refusalFor(imageUrl, isDisplayablePictureUrl, DISPLAYABLE_PICTURE_URL_MESSAGE);
  if (refusal) return refusal;
  const hasMetadataUpdate = hasWebsiteUpdate || hasWikipediaUpdate || payload.descriptionAdapted !== undefined
    || payload.commemorates !== undefined || payload.depicts !== undefined || payload.makers !== undefined
    || payload.shape !== undefined || payload.inscription !== undefined;
  if (updates.length === 0 && !hasMetadataUpdate) {
    return 'No fields to update';
  }
  return null;
}

/**
 * The metadata keys this edit writes, or null where it writes none.
 *
 * Every key here is also claimed by the caller, from these same names: a value a
 * curator put in metadata and a run that may overwrite it are the two halves of
 * one decision, and they went out of step once already — the credit for a
 * picture the curator replaced.
 */
function metadataPatchOf(payload: EditPayload): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  if (payload.hasWebsiteUpdate) patch.website = payload.websiteUrl || null;
  if (payload.hasWikipediaUpdate) patch.wikipediaUrl = payload.wikipediaUrl || null;
  if (payload.inscription !== undefined) patch.inscription = payload.inscription || null;
  // Written in the same statement as the image itself, so no moment exists in
  // which the row holds one photograph and another photographer's name.
  if (payload.imageCredit !== undefined) patch.imageCredit = payload.imageCredit;
  // The curator's word on whose text the description is (ADR-0149): an edit of
  // UNESCO's keeps the credit as an adaptation, their own carries none. Claimed
  // like a website, so a run keeps it, and a `null` is a decision too.
  if (payload.descriptionAdapted !== undefined) patch.descriptionAdaptedFrom = payload.descriptionAdapted ? 'unesco' : null;
  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * The value a curator's list of subjects is stored as, or undefined where the
 * edit does not touch it. A role travels with its subject (#2485), and one left
 * empty is stored as none, the shape a subject without a role always had. So do
 * who they were (#3363) and what a famous person did at their marker, where the
 * list says it (ADR-0279).
 */
function curatorList(subjects: CommemoratedSubject[] | undefined): Commemorates | undefined {
  if (subjects === undefined) return undefined;
  return {
    via: CURATOR_COMMEMORATION,
    subjects: subjects.map(({ item, label, articleUrl, description, role, acts, near, fromYear, untilYear }) => ({
      item, label, articleUrl, ...(description ? { description } : {}), ...(role ? { role } : {}), ...(acts ? lifeOf({ acts, near, fromYear, untilYear }) : {}),
    })),
  };
}

/**
 * The subject lines this edit writes, each the curator's whole list (#2144,
 * #2421). An empty list is a line with no subjects, the curator's word that
 * the place commemorates nobody or the work shows no named figure, which the
 * claim on it keeps through every run.
 */
function editedLines(payload: Pick<EditPayload, 'commemorates' | 'depicts'>): Partial<Record<SubjectLine, Commemorates>> {
  const lines: Partial<Record<SubjectLine, Commemorates>> = {};
  for (const line of SUBJECT_LINES) {
    const list = curatorList(payload[line]);
    if (list) lines[line] = list;
  }
  return lines;
}

/**
 * What the row holds for a column the edit sets.
 *
 * An emptied box arrives as `''` — the dialog sends a field only when it
 * changed, and taking the value away is a change — and is stored as NULL,
 * which is what every other writer says for "nothing": the manual create's
 * `|| null`, the picture repair's `SET image_url = NULL`, a run whose source
 * states no picture. The catalogue holds no `''` in any of these columns, the
 * source index is partial on `IS NOT NULL`, and the audit row names the same
 * value the row holds (#696).
 */
function clearedToNull(value: unknown): unknown {
  return value === '' ? null : value ?? null;
}

/**
 * The columns an edit sets, and the claim set it leaves, for
 * `updateExperienceColumns`: the writer binds the id as `$1`, so these bind
 * from `$2`.
 */
function buildUpdateQuery(
  payload: EditPayload,
  existingCurated: string[],
): { assignments: string[]; values: unknown[]; newCurated: string[] } {
  const { updates } = payload;
  const setClauses: string[] = [];
  const values: unknown[] = [];
  let paramIdx = 2;

  for (const upd of updates) {
    setClauses.push(`${upd.column} = $${paramIdx}`);
    if (upd.column === 'tags') {
      values.push(upd.value ? JSON.stringify(upd.value) : null);
    } else {
      values.push(clearedToNull(upd.value));
    }
    paramIdx++;
  }
  // A curator's address is one line and no source's, so what goes with a source's leaves in the same statement:
  // its English line, which is shown first, and where it was read, which the map's credit follows (ADR-0312).
  if (updates.some(u => u.column === 'address')) {
    setClauses.push('address_en = NULL', 'address_origin = NULL', 'address_read_from = NULL');
  }

  const patch = metadataPatchOf(payload);
  if (patch) {
    setClauses.push(`metadata = COALESCE(metadata, '{}'::jsonb) || $${paramIdx}::jsonb`);
    values.push(JSON.stringify(patch));
    paramIdx++;
  }

  const curatedFieldNames = [
    ...updates.map(u => u.column),
    // `imageCredit` alone is claimed only when it holds a value: a claimed
    // `null` would be permanent, so one Commons lookup that timed out would
    // leave a real photograph uncredited for good — and nothing overwrites the
    // gap meanwhile, because a run writes no credit for a picture it does not
    // own. The other two are the opposite: **clearing** a website or a Wikipedia
    // link is a decision, and leaving it unclaimed would have the next run write
    // the source's value straight back over it.
    ...Object.entries(patch ?? {})
      .filter(([key, value]) => key !== 'imageCredit' || (value !== null && value !== undefined))
      .map(([key]) => `${METADATA_CLAIM_PREFIX}${key}`),
    ...Object.keys(editedLines(payload)).map((line) => SUBJECT_LINE_FIELDS[line as SubjectLine]),
    // The makers' list, the empty one too: the curator's word that the place names none.
    ...(payload.makers !== undefined ? [MAKERS_FIELD] : []),
  ];
  // The database shows the records' address again as the claim goes (`address_follows_claim()`).
  // So does a field an undone edit was the first to claim, whose old value is written for one no source derives (#958).
  const released = [...releasedBy(payload.restoring), ...(handsAddressBack(payload) ? ['address'] : [])];
  const newCurated = [...new Set([...existingCurated, ...curatedFieldNames])].filter(field => !released.includes(field));
  setClauses.push(`curated_fields = $${paramIdx}::varchar[]`);
  values.push(newCurated);

  return { assignments: setClauses, values, newCurated };
}

/**
 * What the audit row says this edit changed.
 *
 * Every metadata key the write touches is named here, off the same patch the
 * write is built from rather than a second hand-kept list. The credit is why
 * that matters: an edit that replaces a picture also permanently claims
 * `metadata.imageCredit`, so a log naming only `image_url` would hand back a
 * claim whose provenance the trail cannot explain — and the photographer whose
 * name was replaced would be unrecoverable from it.
 */
/** The source of the membership a place is shown under (`shownMembershipSql`), undefined where it has none. */
async function shownMembershipSource(
  db: Pick<typeof pool, 'query'>, experienceId: number,
): Promise<number | undefined> {
  return (await db.query<{ source_id: number }>(
    `SELECT m.source_id FROM ${MEMBERSHIPS} m WHERE m.id = ${shownMembershipSql('$1::int', TODAY)}`, [experienceId],
  )).rows[0]?.source_id;
}

/**
 * The source of the membership a type edit writes, or undefined where the edit
 * changes no type or the place has no membership. The type within the kind is
 * the membership's (ADR-0084): the edit writes the membership the place is
 * shown under, where the dialog read it, and is that membership's source's
 * curators' to give, as every answer about one membership is (#1893). Read
 * once, so the membership the scope was asked about is the one written.
 */
async function typeEditSource(
  payload: { updates: { column: string }[] }, userId: number, userRole: UserRole, experienceId: number,
): Promise<number | undefined> {
  if (!payload.updates.some(u => u.column === 'type')) return undefined;
  const source = await shownMembershipSource(pool, experienceId);
  if (source !== undefined && !(await resolveExperienceScope(userId, userRole, experienceId, source)).permitted) {
    throw createError('You do not have curator permissions for the kind whose type this edits', 403);
  }
  return source;
}

function buildEditAuditDetails(
  payload: EditPayload,
  existing: Record<string, unknown>,
  lines: HeldLines,
  makers: readonly Maker[],
  after?: FieldValues,
): Record<string, { old: unknown; new: unknown }> {
  const details: Record<string, { old: unknown; new: unknown }> = {};
  for (const upd of payload.updates) {
    details[upd.column] = { old: existing[upd.column], new: clearedToNull(upd.value) };
  }
  const existingMetadata = existing.metadata as Record<string, unknown> | null | undefined;
  for (const [key, value] of Object.entries(metadataPatchOf(payload) ?? {})) {
    details[`${METADATA_CLAIM_PREFIX}${key}`] = {
      old: existingMetadata?.[key] ?? null,
      new: value ?? null,
    };
  }
  for (const [line, value] of Object.entries(editedLines(payload)) as Array<[SubjectLine, Commemorates]>) {
    details[SUBJECT_LINE_FIELDS[line]] = { old: lines[line]?.value ?? null, new: value };
  }
  if (payload.makers !== undefined) details[MAKERS_FIELD] = { old: listOrNull(makers), new: listOrNull(payload.makers) };
  if (payload.shape !== undefined) details.shape = { old: existing.shape ?? null, new: payload.shape };
  // What a source gives now stands over the old value written for a field handed back to it.
  if (after) for (const field of releasedBy(payload.restoring)) if (details[field]) details[field].new = after(field);
  return details;
}

/** The place's fields once a take-back let its claims go, whose standing refusals go with them; of any other edit, nothing. */
async function handedBack(
  client: PoolClient, lock: LockedExperience, restoring: Restoration | undefined,
): Promise<{ after?: FieldValues; stands: StandsNow[] }> {
  if (!restoring) return { stands: [] };
  await releaseConflictRefusals(client, lock, changeNamesOf(releasedBy(restoring)));
  const after = valuesOf((await client.query(`SELECT ${EDITED_COLUMNS} FROM experiences WHERE id = $1`, [lock.id])).rows[0]);
  return { after, stands: standingOtherwise(restoring, after) };
}

/**
 * Refuses to hand back an address no curator holds: the place shows its
 * sources' already, and the write would take that away with no claim let go to
 * bring it back.
 */
function requireOwnAddress(payload: EditPayload, claimed: readonly string[]): void {
  if (handsAddressBack(payload) && !claimed.includes('address')) {
    throw createError('This place shows the address its sources give already. Nothing was saved.', 409);
  }
}

/** The address the place shows once handed back, for the trail; nothing where the edit does not hand it back. */
async function addressHandedBack(
  client: PoolClient, lock: LockedExperience, payload: EditPayload, before: Record<string, unknown>,
): Promise<{ address?: { old: unknown; new: unknown; handedBack: true } }> {
  if (!handsAddressBack(payload)) return {};
  const { rows } = await client.query<{ address: string | null }>(
    `SELECT ${ADDRESS_LINE} AS address FROM experiences WHERE id = $1`, [lock.id],
  );
  return { address: { old: before.address ?? null, new: rows[0]?.address ?? null, handedBack: true } };
}

/** A list as the trail and the changeset write one: null where it is empty. */
const listOrNull = <T>(list: readonly T[]): T[] | null => (list.length > 0 ? [...list] : null);

/** The changeset's name for each column an edit writes: `image_url` is the object's `imageUrl`. */
const FIELD_BY_COLUMN = new Map(Object.entries(CURATED_KEY_BY_FIELD).map(([field, column]) => [column, field]));

/**
 * Each field the edit writes, by the name a run's changeset gives it, with the
 * value the row now holds: what a held proposal for that field is answered
 * against (`settleHeldByEdit`). The picture's credit is answered with the
 * picture there, and is named only where the edit resolved one.
 */
function editedFields(payload: EditPayload): Map<string, unknown> {
  const edited = new Map<string, unknown>(
    payload.updates.map(u => [FIELD_BY_COLUMN.get(u.column) ?? u.column, clearedToNull(u.value)]),
  );
  if (payload.hasWebsiteUpdate) edited.set('metadata.website', payload.websiteUrl || null);
  if (payload.hasWikipediaUpdate) edited.set('metadata.wikipediaUrl', payload.wikipediaUrl || null);
  if (payload.inscription !== undefined) edited.set('metadata.inscription', payload.inscription || null);
  if (payload.imageCredit) edited.set(HELD_CREDIT_FIELD, payload.imageCredit);
  for (const [line, value] of Object.entries(editedLines(payload)) as Array<[SubjectLine, Commemorates]>) {
    edited.set(SUBJECT_LINE_FIELDS[line], value);
  }
  if (payload.makers !== undefined) edited.set(MAKERS_FIELD, listOrNull(payload.makers));
  // A field handed back to its source answers no proposal of that source.
  for (const field of changeNamesOf(releasedBy(payload.restoring))) edited.delete(field);
  return edited;
}

/**
 * Write the curator's lines under the lock, as the curator's (#2421). A subject
 * stands on one line, and the one-line index refuses a list that names whom
 * the other line already holds: a list of figures sent alone may name whom the
 * place commemorates. The refusal names the subject, in the curator's words.
 */
async function writeEditedLines(
  client: PoolClient, lock: LockedExperience, payload: Pick<EditPayload, 'commemorates' | 'depicts'>,
): Promise<void> {
  const lines = Object.fromEntries(Object.entries(editedLines(payload))
    .map(([line, value]) => [line, { value, sourceId: CURATOR_SOURCE_ID }]));
  try {
    await writeSubjectLines(client, lock, lines);
  } catch (error) {
    if (!isSubjectOnBothLines(error)) throw error;
    throw badRequest(oneLineRefusal(error, payload));
  }
}

/**
 * Write the curator's makers whole under the lock, where the edit sets them
 * (#2651), each maker with an item linked to the article the place holds for
 * it (#2712).
 */
async function writeEditedMakers(client: PoolClient, lock: LockedExperience, makers: Maker[] | undefined): Promise<void> {
  if (makers !== undefined) await writeMakers(client, lock, await withHeldArticles(client, lock.id, makers));
}

/**
 * A curator who corrects a marker's inscription has read the map's and turned it
 * down (ADR-0279), so the next run does not ask them to take the cut text back;
 * a mapper's later change still does. Nothing where the inscription was already
 * a curator's, whose standing answer stays.
 */
async function refuseReplacedInscription(
  client: PoolClient, lock: LockedExperience, userId: number, inscription: string | undefined, before: Record<string, unknown>,
): Promise<void> {
  const read = (before.metadata as Record<string, unknown> | null)?.inscription;
  const claimed = (before.curated_fields as string[] | null)?.includes('metadata.inscription');
  if (inscription === undefined || claimed || typeof read !== 'string') return;
  await recordConflictRefusals(client, lock, userId, [{ field: 'metadata.inscription', proposed: read }]);
}

/** A shape a curator may choose: the four words of `experiences.shape`. */
type PlaceShapeWord = CheckValue<'experiences', 'shape'>;

/**
 * The row's checks that refuse a shape with no coordinate to stand at: the pin a
 * point must have (checked first, by name) and the coordinate it must hold.
 */
const GROUND_CHECKS = new Set(['experiences_pin_follows_shape', 'experiences_shape_holds']);

/**
 * Pin the curator's shape under the lock (ADR-0218 decision 3) and refuse what
 * the ground cannot hold: a World Heritage site with components stays shown by
 * its parts and a work cast more than once by its casts whatever is chosen,
 * which the trigger answers by keeping `none`;
 * and a place with no coordinate to stand at cannot be shown at one, which the
 * row's check refuses; and a place with parts that another place was merged
 * into is never shown by its parts alone, which would make it a serial object
 * under a merge (ADR-0218 decision 13). Each refusal rolls the whole edit back. Answers the
 * fields the curator holds after it, the coordinate it claimed among them.
 */
async function writeChosenShape(
  client: PoolClient, lock: LockedExperience, shape: PlaceShapeWord | undefined, curatorId: number,
): Promise<string[]> {
  if (shape === undefined) return [];
  let held: Awaited<ReturnType<typeof pinShape>>;
  try {
    held = await pinShape(client, lock, shape, curatorId);
  } catch (error) {
    if (!GROUND_CHECKS.has(String((error as { constraint?: unknown }).constraint))) throw error;
    throw badRequest('This place holds no coordinate to show it at. Nothing was saved.');
  }
  if (held.shape !== shape) {
    throw badRequest(held.castGroup
      ? 'A work cast more than once is shown by its casts. Nothing was saved.'
      : 'A World Heritage site with components is shown by its parts. Nothing was saved.');
  }
  if (held.mergedOnto) {
    throw createError('Another place was merged into this place, and a place shown only by its parts is never merged. Undo that merge from its history first. Nothing was saved.', 409);
  }
  return held.curatedFields;
}

/** The words of the one-line refusal, naming the subject the index found on both lines where the edit lists it. */
export function oneLineRefusal(error: unknown, payload: Pick<EditPayload, 'commemorates' | 'depicts'>): string {
  const item = /\(\d+, (Q\d+)\)/.exec(String((error as { detail?: unknown }).detail ?? ''))?.[1];
  const label = [...payload.commemorates ?? [], ...payload.depicts ?? []].find((subject) => subject.item === item)?.label;
  return `${label ?? 'A subject'} would be listed under both Commemorates and Depicts. Nothing was saved: list it under one of them.`;
}

/**
 * Edit an experience's fields
 * PATCH /api/experiences/:id/edit
 * Body: { name?, description?, subtitle?, type?, imageUrl?, tags?, websiteUrl?, wikipediaUrl?, descriptionAdapted?, commemorates?, inscription?, depicts?, makers?, shape?, address? }
 * An empty string clears the field: the column is stored as NULL, and the
 * clearing is claimed like any other edit (`clearedToNull`). A null `address`
 * hands the field back to the place's sources.
 *
 * Updates curated_fields so syncs won't overwrite curator edits.
 * Logs old/new values to curation_log, under a region the caller has scope
 * over — see `resolveExperienceScope` (`experienceScope.ts`).
 */
export async function editExperience(
  { params: { id: experienceId }, body, caller }: {
    params: IdParams; body: z.output<typeof editExperienceBodySchema>; caller: Express.User;
  },
): Promise<ExperienceEditResult> {
  const { curatedFields } = await writeEdit(experienceId, body, caller);
  return { success: true, experienceId, curatedFields };
}

/** The columns an edit reads under its lock: what its trail reports as `old`, and the claims it adds to. */
const EDITED_COLUMNS = `curated_fields, name, description, subtitle, image_url, tags, metadata, shape, ${ADDRESS_LINE} AS address`;

/**
 * Write an edit with its scope check, its lock and its history row: a curator's
 * from the place's dialog, or one that puts back the old values of the edit
 * `restoring` names (`editTakeBackController.ts`). Answers the fields the
 * curator holds after it, and of a take-back the ones whose sources give
 * another value now.
 */
export async function writeEdit(
  experienceId: number, body: z.output<typeof editExperienceBodySchema>, caller: Express.User, restoring?: Restoration,
): Promise<{ curatedFields: string[]; stands: StandsNow[] }> {
  const userId = caller.id;
  const userRole = caller.role;

  const payload: EditPayload = { ...parseEditPayload(body), restoring };
  const validationError = validateEditPayload(payload);
  if (validationError) {
    throw badRequest(validationError);
  }

  const expResult = await pool.query(
    `SELECT id, name, description, subtitle, image_url, tags, metadata, curated_fields
     FROM experiences WHERE id = $1`,
    [experienceId],
  );
  if (expResult.rows.length === 0) {
    throw notFound('Experience not found');
  }
  const existing = expResult.rows[0];

  const { permitted, logRegionId } = await resolveExperienceScope(
    userId,
    userRole,
    experienceId,
    'place',
  );
  if (!permitted) {
    throw createError('You do not have curator permissions for this experience', 403);
  }

  const typeSource = await typeEditSource(payload, userId, userRole, experienceId);

  // Outside the transaction, because it is a request to somebody else's server
  // and a lock held across one is a lock held for as long as they feel like
  // taking. Answers null for anything that is not a Commons file or does not
  // come back inside five seconds; the write below is the same either way.
  const imageUpdate = payload.updates.find((u) => u.column === 'image_url');
  if (imageUpdate) {
    payload.imageCredit = await creditForOneImage(
      typeof imageUpdate.value === 'string' ? imageUpdate.value : null,
      // A curator is waiting on this save, so the header carries no bot marker,
      // unlike the same read inside a run (#864).
      userAgent(),
    );
  }

  // `pool.query('BEGIN')` does NOT pin a connection — each call checks out
  // an arbitrary idle client from pg.Pool, so BEGIN, the UPDATE, the audit
  // INSERT, and COMMIT/ROLLBACK can run on different clients (no real
  // transaction). Use pool.connect() to bind everything to one client.
  const client = await pool.connect();
  let unusable: Error | undefined;
  let newCurated: string[];
  let stands: StandsNow[] = [];
  try {
    await client.query('BEGIN');

    // Re-read under the lock everything this transaction depends on. The read
    // above answers 404 and scope and is outside any transaction, so by now it
    // may be stale in two ways: an accept-source releasing a claim between the
    // two would be undone here, the union putting back a key it had just
    // removed; and the `old` values in the audit row would name a version that
    // was already gone when the edit was written.
    const locked = await lockExperience<typeof existing>(
      client, experienceId, EDITED_COLUMNS,
    );
    // A row deleted since the read above has nothing to lock and nothing to
    // edit: 404, as the read would have answered a moment later. The catch
    // below rolls the transaction back.
    if (!locked) throw notFound('Experience not found');
    const linesBefore = await placeSubjectLines(client, locked.lock.id);
    const makersBefore = await placeMakers(client, locked.lock.id);
    const before: Record<string, unknown> = { ...locked.row };
    const claimsBefore = (before.curated_fields as string[]) || [];
    await requireAsLeft(client, restoring, { rowPlaceId: experienceId, placeId: experienceId }, { values: valuesOf(before), claims: claimsBefore }, caller);
    requireOwnAddress(payload, claimsBefore);
    // The type within the kind is the membership's (ADR-0084), claimed there:
    // for a type edit the shown membership read above, whose source's scope the
    // edit passed; otherwise the shown one, for whether its type is claimed.
    const typeEdit = payload.updates.find(u => u.column === 'type');
    const placePayload = { ...payload, updates: payload.updates.filter(u => u.column !== 'type') };
    const shownSource = typeSource ?? await shownMembershipSource(client, experienceId);
    // A type edit is about the membership it writes; the place's own fields are about no one kind.
    let typeMembership: { id: number; kindId: number } | undefined;
    if (typeEdit && shownSource !== undefined) {
      const typeWrite = await setTypeOnSourceMembership(
        client, locked.lock, shownSource, clearedToNull(typeEdit.value), 'add',
      );
      before.type = typeWrite?.old ?? null;
      typeMembership = typeWrite?.membership;
    }
    const built = buildUpdateQuery(placePayload, claimsBefore);
    newCurated = built.newCurated;
    await writeEditedLines(client, locked.lock, payload);
    await writeEditedMakers(client, locked.lock, payload.makers);
    if (placePayload.updates.length > 0 || metadataPatchOf(placePayload) !== null
        || Object.keys(editedLines(placePayload)).length > 0 || payload.makers !== undefined) {
      await updateExperienceColumns(client, locked.lock, built.assignments, built.values);
      // A part named for its article, or a site's part named for the site, is
      // named anew with what the edit changed (`followTheirRecords`).
      await followTheirRecords(client, locked.lock, null);
    }
    // A place named by what happened there is named and typed anew with whom it is about (ADR-0281).
    const followed = await followLives(client, locked.lock, payload.commemorates !== undefined || typeEdit !== undefined);
    // After the columns, whose write sets `curated_fields` as it stood before
    // this edit: the shape's write may claim the coordinate it gives up, and
    // would otherwise lose that claim to it.
    newCurated = [...new Set([...newCurated, ...await writeChosenShape(client, locked.lock, payload.shape, userId)])];
    if (shownSource !== undefined && await typeClaimedBy(client, locked.lock, shownSource)) {
      newCurated = [...newCurated, 'type'];
    }
    // The held proposal for a field the curator has just set is answered by
    // this edit (#2293), so the card no longer offers a value already ruled on.
    const heldSettled = await settleHeldByEdit(
      client, locked.lock, userId, editedFields(payload), typeEdit ? shownSource : undefined,
    );
    await refuseReplacedInscription(client, locked.lock, userId, payload.inscription, before);
    const { after, ...handed } = await handedBack(client, locked.lock, restoring);
    stands = handed.stands;
    const written = {
      ...buildEditAuditDetails(payload, before, linesBefore, makersBefore, after), ...await addressHandedBack(client, locked.lock, payload, before),
    };
    const details = {
      ...withPins(written, claimsBefore, newCurated), ...followed, ...heldSettledDetails(heldSettled),
      ...restoresDetail(restoring, stands),
    };
    await logCurationAct(client, {
      experienceId, curatorId: userId, action: 'edited', regionId: logRegionId, membership: typeMembership, details,
    });
    await client.query('COMMIT');
  } catch (error) {
    // A client whose ROLLBACK also failed must be destroyed, not pooled: it
    // would otherwise carry an open transaction into the next request.
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }

  return { curatedFields: newCurated, stands };
}
