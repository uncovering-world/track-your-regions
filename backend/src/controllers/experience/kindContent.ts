/**
 * What a kind alone wrote on a part of a World Heritage site, when the kind
 * leaves the part for a place of its own or comes back (#1944, ADR-0144,
 * ADR-0301).
 *
 * Archaeology wrote on the Danish Trelleborg the website of the museum at the
 * Swedish one, and that it lies in ruins. No run writes either on a part in no
 * kind, so nothing would correct them. When the last kind leaves, all of it
 * goes with it: the names in other languages, the tags and the kind's own
 * metadata (`clearKindFields`), who made the place, whom it commemorates and
 * what it depicts, and the periods the kind's source dated it with. A part
 * that still holds a kind keeps all of it, as `clearKindFields` says why.
 *
 * What a curator claimed or decided stays on the part, and is not copied.
 *
 * The fields are on the new place already, made as a copy of the part
 * (`insertSeparatedExperience`), and the rows are copied here. So the undo of
 * the separation gives both back from the folded place in its own transaction,
 * and the part does not wait for the kind's next run. The periods of one kind
 * alone need nothing: they follow their record.
 */

import type { PoolClient } from 'pg';
import { SUBJECT_LINES, SUBJECT_LINE_FIELDS } from '@tyr/shared/commemorates';
import type { Maker } from '@tyr/shared/makers';
import { clearKindFields, returnKindFields, type LockedExperience } from '../../db/experienceWriter.js';
import { placeMakers, writeMakers } from '../../db/makerWriter.js';
import { clearSourcePeriods, copySourcePeriods } from '../../db/placePeriodsWriter.js';
import { placeSubjectLines, writeSubjectLines, type HeldLines } from '../../db/subjectWriter.js';
import { metadataOfSource } from '../../services/sync/fieldFamilies.js';

/** A place's makers and subject lines, with the claims that say which of them are a curator's. */
interface PlaceRows {
  claims: string[];
  makers: Maker[];
  lines: HeldLines;
}

async function rowsOf(client: PoolClient, place: LockedExperience): Promise<PlaceRows> {
  const { rows } = await client.query<{ claims: string[] }>('SELECT curated_fields AS claims FROM experiences WHERE id = $1', [place.id]);
  return { claims: rows[0].claims, makers: await placeMakers(client, place.id), lines: await placeSubjectLines(client, place.id) };
}

/** The lines the sources' runs named, and no curator claimed. */
const linesOfSources = ({ claims, lines }: PlaceRows, sourceIds: readonly number[]) =>
  SUBJECT_LINES.filter(line => lines[line]?.sourceIds.every(id => sourceIds.includes(id)) && !claims.includes(SUBJECT_LINE_FIELDS[line]));

/** Copy what the sources' runs wrote on `from` to `to`, where it holds none of it and no curator claimed it on either. */
async function copyRows(client: PoolClient, from: LockedExperience, to: LockedExperience, sourceIds: readonly number[]): Promise<void> {
  const brought = await rowsOf(client, from);
  const held = await rowsOf(client, to);
  // A maker's row names no source: on a part in one kind, who made it is that kind's word.
  if (held.makers.length === 0 && !held.claims.includes('makers') && !brought.claims.includes('makers')) {
    await writeMakers(client, to, brought.makers);
  }
  const lines = linesOfSources(brought, sourceIds).filter(line => !held.lines[line] && !held.claims.includes(SUBJECT_LINE_FIELDS[line]));
  await writeSubjectLines(client, to, Object.fromEntries(lines.map(line => [line, { value: brought.lines[line]!.value, sourceId: brought.lines[line]!.sourceIds[0] }])));
  for (const sourceId of sourceIds) await copySourcePeriods(client, from, to, sourceId);
}

/** The metadata the sources' own runs write; null where none of them writes a kind's (`metadataOfSource`). */
function metadataOf(sourceIds: readonly number[]): string[] | null {
  const written = sourceIds.map(metadataOfSource).filter(keys => keys !== null);
  return written.length === 0 ? null : [...new Set(written.flat())];
}

/** The kinds of `sourceIds` left `part` for the place `own`: where they were the part's last, what they alone wrote goes there. */
export async function takeKindContentOff(client: PoolClient, part: LockedExperience, own: LockedExperience, sourceIds: readonly number[]): Promise<void> {
  const metadata = metadataOf(sourceIds);
  if (metadata === null || !(await clearKindFields(client, part, metadata))) return;
  await copyRows(client, part, own, sourceIds);
  const left = await rowsOf(client, part);
  if (!left.claims.includes('makers')) await writeMakers(client, part, []);
  await writeSubjectLines(client, part, Object.fromEntries(
    linesOfSources(left, sourceIds).map(line => [line, { value: null, sourceId: left.lines[line]!.sourceIds[0] }]),
  ));
  for (const sourceId of sourceIds) await clearSourcePeriods(client, part, sourceId);
}

/** The kinds of `sourceIds` came back to `part` from the place `folded`: what they wrote comes with them, where the part holds none. */
export async function bringKindContentBack(client: PoolClient, part: LockedExperience, folded: LockedExperience, sourceIds: readonly number[]): Promise<void> {
  const metadata = metadataOf(sourceIds);
  if (metadata === null || !(await returnKindFields(client, part, folded, metadata))) return;
  await copyRows(client, folded, part, sourceIds);
}
