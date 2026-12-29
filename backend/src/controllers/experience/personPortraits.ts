/**
 * The portraits a read shows beside the people it names (ADR-0313): a region's
 * list, once a person whatever the number of their places, and a place's own
 * read, with each person. They are held by the person
 * (`db/init/21-person-portraits.sql`) and written by the runs of Famous
 * people's places and by a curator (ADR-0316), whose "no portrait" is read
 * here as every absence is: the person's initials stand in its place.
 */

import type { ImageCredit } from '../../api/responses/imageCredit.js';
import type { CommemoratedSubject, LeadingLife, ListedPersonPortrait, PersonPortrait, PortraitChoice } from '../../api/responses/placePeople.js';
import { pool } from '../../db/index.js';
import { namesALifeSql } from '../../db/lifeSubjects.js';
import { MEMBERSHIPS, membershipAdmittedSql } from '../../db/membership.js';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { PersonPortraitsRow } from '../../db/schema.generated.js';
import { creditOf, listedCreditOf } from './experienceAnswerRows.js';

type PortraitRow = Pick<PersonPortraitsRow, 'item'> & { image_url: string; image_credit: ImageCredit };

/** The portrait of each of `people` who has one, by their item; nothing is asked where nobody is named. */
async function portraitsOf(people: readonly string[]): Promise<Map<string, PersonPortrait>> {
  if (people.length === 0) return new Map();
  const { rows } = await pool.query<PortraitRow>(
    'SELECT item, image_url, image_credit FROM person_portraits WHERE item = ANY($1::text[]) AND image_url IS NOT NULL', [[...new Set(people)]],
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

/**
 * The person a place of Famous people's places names first, their portrait and how many more it names
 * (#3836), for a card drawn off no list; null where that person has none.
 */
export async function firstLifeOf(placeId: number): Promise<LeadingLife | null> {
  const { rows: [first] } = await pool.query<{ item: string; label: string; others: number }>(
    `SELECT s.item, s.label, (count(*) OVER () - 1)::int AS others
       FROM experience_subjects s
      WHERE s.experience_id = $1 AND ${namesALifeSql('s')}
        AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} lm
                     WHERE lm.experience_id = s.experience_id AND lm.kind_id = ${FAMOUS_PEOPLES_PLACES_KIND_ID} AND ${membershipAdmittedSql('lm')})
      ORDER BY s.ordinal LIMIT 1`, [placeId],
  );
  const portrait = first && (await portraitsOf([first.item])).get(first.item);
  return portrait ? { label: first.label, others: first.others, portrait } : null;
}

/**
 * Which of `people` have a portrait a curator chose, or none by a curator's
 * word, and the place it was chosen from (ADR-0316): the act is in that place's
 * history alone, so a curator at another of the person's places is told where
 * to read it. A place merged since is the one that stayed, down a chain of
 * merges, whose history holds the act.
 */
async function portraitChoicesOf(people: readonly string[]): Promise<Map<string, PortraitChoice>> {
  if (people.length === 0) return new Map();
  const { rows } = await pool.query<{ item: string; id: number | null; name: string | null }>(
    `WITH RECURSIVE chosen AS (
       SELECT p.item, e.id, e.name, e.merged_into_id, 0 AS depth
         FROM person_portraits p LEFT JOIN experiences e ON e.id = p.chosen_at_id
        WHERE p.item = ANY($1::text[]) AND p.chosen_by_curator
       UNION ALL
       SELECT chosen.item, e.id, e.name, e.merged_into_id, chosen.depth + 1
         FROM chosen JOIN experiences e ON e.id = chosen.merged_into_id
        WHERE chosen.depth < 16
     )
     SELECT item, id, name FROM chosen WHERE merged_into_id IS NULL`, [people],
  );
  return new Map(rows.map(({ item, id, name }) => [item, { place: id === null || name === null ? null : { id, name } }]));
}

/**
 * The people a card says did something there (`acts`), each with their portrait
 * where they have one and, for a curator, whether a curator chose it.
 */
export async function withPortraits<S extends CommemoratedSubject>(
  subjects: readonly S[], { forCurator }: { forCurator: boolean },
): Promise<(S & { portrait?: PersonPortrait; portrait_choice?: PortraitChoice })[]> {
  const people = subjects.filter(({ acts }) => acts).map(({ qid }) => qid);
  const portraits = await portraitsOf(people);
  const choices = forCurator ? await portraitChoicesOf(people) : new Map<string, PortraitChoice>();
  return subjects.map((subject) => {
    if (!subject.acts) return subject;
    const portrait = portraits.get(subject.qid);
    const choice = choices.get(subject.qid);
    return { ...subject, ...(portrait ? { portrait } : {}), ...(choice ? { portrait_choice: choice } : {}) };
  });
}
