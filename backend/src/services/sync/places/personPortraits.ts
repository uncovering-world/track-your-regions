/**
 * The portraits of the people Famous people's places name (ADR-0313), brought
 * up to date at the end of a run of either of its sources, the markers and the
 * houses. A picture is the person's and not the place's, so whoever's run it
 * is, everybody a place names is read, those a curator named among them.
 *
 * The pictures come from the kept copy of Wikidata and nothing is asked of
 * Wikidata itself. A person the copy does not hold, and everybody where no copy
 * is held, keeps what they have: only a copy that holds the person and states
 * no portrait of them takes one away. Whose the pictures are is read as every
 * run reads it (`commonsCredits.ts`), so Commons is asked once about each file,
 * and a file it has not answered about is credited by its own page
 * (`creditToWrite`, ADR-0303 decision 5).
 *
 * A picture is no change of a place in the run's report, as who a person was is
 * none (ADR-0290 decision 4), and it waits for no curator. A person whose
 * portrait a curator chose is not read at all (ADR-0316).
 */

import { pool } from '../../../db/index.js';
import { namesALifeSql } from '../../../db/lifeSubjects.js';
import { dropPortraits, dropPortraitsOfNobodyNamed, writePortraits, type PersonPortrait } from '../../../db/personPortraitWriter.js';
import type { PersonPortraitsRow } from '../../../db/schema.generated.js';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';
import { creditForSave, creditsForRun } from '../commonsCredits.js';
import { creditToWrite, type ImageCredit } from '../imageCredit.js';
import { heldOrPicked } from '../heldValues.js';
import type { SyncRunContext } from '../syncContract.js';
import type { SyncProgress } from '../types.js';
import { portraitsOf, type PortraitChoice } from './portraitChoice.js';

/**
 * Everybody a place names as whose life it was part of, which is whom a card
 * gives a line and a list a head, but those whose portrait a curator chose:
 * nothing read of them would be written, so Commons is not asked about it.
 */
async function peopleOfPlaces(): Promise<string[]> {
  const { rows } = await pool.query<{ item: string }>(
    `SELECT DISTINCT s.item FROM experience_subjects s
      WHERE ${namesALifeSql('s')}
        AND NOT EXISTS (SELECT 1 FROM person_portraits p WHERE p.item = s.item AND p.chosen_by_curator)`,
  );
  return rows.map(({ item }) => item);
}

type HeldPortrait = Pick<PersonPortraitsRow, 'item'> & { image_url: string; image_credit: ImageCredit };

async function heldPortraits(): Promise<Map<string, HeldPortrait>> {
  const { rows } = await pool.query<HeldPortrait>('SELECT item, image_url, image_credit FROM person_portraits WHERE NOT chosen_by_curator');
  return new Map(rows.map(row => [row.item, row]));
}

/**
 * The portraits the copy of Wikidata states of each person, equally good ones
 * and the one to take first (`portraitsOf`), none where it states none, and no
 * entry for a person it does not hold. Read off the
 * entities and not their claims' table, which keeps no order of an item's
 * statements and does not tell a person with no picture from one not held.
 */
async function portraitsStated(people: readonly string[]): Promise<Map<string, PortraitChoice[]>> {
  const { rows } = await pool.query<{ id: string; pictures: CompactStatement[] | null }>(
    "SELECT id, entity->'claims'->'P18' AS pictures FROM wikidata_entities WHERE id = ANY($1::text[])", [people],
  );
  return new Map(rows.map(({ id, pictures }) => [id, portraitsOf(pictures ?? [])]));
}

/** The credit of a portrait: the one just read, the one held for the same file, or the file's own page. */
function creditOfPortrait(imageUrl: string, read: ImageCredit | undefined, held: HeldPortrait | undefined): ImageCredit {
  const stored = held && { credit: held.image_credit, hasCredit: true, imageUrl: held.image_url, imageClaimed: false };
  // A chosen portrait is a Commons picture, which always has a credit to write.
  return creditToWrite(read, stored, imageUrl).imageCredit!;
}

/**
 * The portrait the copy of Wikidata states of one person, for a curator who
 * gives theirs back to the runs: picked anew, read at once and not with the next run, and
 * nothing is asked of Wikidata. Null where the copy states none or does not
 * hold the person.
 */
export async function portraitStatedOf(item: string): Promise<PersonPortrait | null> {
  const [stated] = (await portraitsStated([item])).get(item) ?? [];
  if (!stated) return null;
  return { item, image_url: stated.imageUrl, statement: stated.statement, image_credit: await creditForSave(stated.imageUrl) };
}

/** Brings the portraits up to date with the places and the copy of Wikidata; a preview writes nothing and asks nothing. */
export async function refreshPortraits(progress: SyncProgress, { dryRun }: Pick<SyncRunContext, 'dryRun'>): Promise<void> {
  if (dryRun) return;
  const people = await peopleOfPlaces();
  const held = await heldPortraits();
  // The portrait held stays while the item states it as equally good (ADR-0341).
  const stated = new Map([...await portraitsStated(people)].map(([item, portraits]) => {
    const before = held.get(item);
    return [item, heldOrPicked('portrait', portraits[0] ?? null, portraits, before && { imageUrl: before.image_url })] as const;
  }));
  const credits = await creditsForRun([...stated.values()].map(portrait => portrait?.imageUrl), progress);
  const written = await writePortraits(pool, [...stated].flatMap(([item, portrait]) => (portrait ? [{
    item, image_url: portrait.imageUrl, statement: portrait.statement,
    image_credit: creditOfPortrait(portrait.imageUrl, credits.get(portrait.imageUrl), held.get(item)),
  }] : [])));
  const dropped = await dropPortraits(pool, [...held.keys()].filter(item => stated.get(item) === null)) + await dropPortraitsOfNobodyNamed(pool);
  console.log(`[Portraits] ${people.length} people named by places, ${stated.size} in the copy of Wikidata: ${written} portraits written, ${dropped} taken away`);
}
