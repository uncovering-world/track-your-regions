/**
 * The portraits a read shows beside the people it names (ADR-0313): a region's
 * list, once a person whatever the number of their places, and a place's own
 * read, with each person. They are held by the person
 * (`db/init/21-person-portraits.sql`) and written by the runs of Famous
 * people's places.
 */

import type { ImageCredit } from '../../api/responses/imageCredit.js';
import type { CommemoratedSubject, ListedPersonPortrait, PersonPortrait } from '../../api/responses/placePeople.js';
import { pool } from '../../db/index.js';
import type { PersonPortraitsRow } from '../../db/schema.generated.js';
import { creditOf, listedCreditOf } from './experienceAnswerRows.js';

type PortraitRow = Pick<PersonPortraitsRow, 'item' | 'image_url'> & { image_credit: ImageCredit };

/** The portrait of each of `people` who has one, by their item; nothing is asked where nobody is named. */
async function portraitsOf(people: readonly string[]): Promise<Map<string, PersonPortrait>> {
  if (people.length === 0) return new Map();
  const { rows } = await pool.query<PortraitRow>(
    'SELECT item, image_url, image_credit FROM person_portraits WHERE item = ANY($1::text[])', [[...new Set(people)]],
  );
  return new Map(rows.map(({ item, image_url, image_credit }) => [item, { image_url, image_credit: creditOf(image_credit)! }]));
}

/** The portraits of a list's people as its answer carries them: no key at all where nobody has one. */
export async function listedPortraits(
  rows: readonly { marked_lives?: readonly { qid: string }[] }[],
): Promise<{ portraits?: Record<string, ListedPersonPortrait> }> {
  const portraits = await portraitsOf(rows.flatMap(row => row.marked_lives ?? []).map(({ qid }) => qid));
  if (portraits.size === 0) return {};
  return {
    portraits: Object.fromEntries([...portraits].map(([qid, { image_url, image_credit }]) => [
      qid, { image_url, image_credit: listedCreditOf(image_credit, image_url)! },
    ])),
  };
}

/** The people a card says did something there (`acts`), each with their portrait where they have one. */
export async function withPortraits<S extends CommemoratedSubject>(subjects: readonly S[]): Promise<(S & { portrait?: PersonPortrait })[]> {
  const portraits = await portraitsOf(subjects.filter(({ acts }) => acts).map(({ qid }) => qid));
  return subjects.map((subject) => {
    const portrait = subject.acts && portraits.get(subject.qid);
    return portrait ? { ...subject, portrait } : subject;
  });
}
