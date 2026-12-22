/**
 * Why an answer to a group of near places cannot be written at all (#2829),
 * read before anything is written: each pair is its own act, so an answer
 * whose acts the catalogue cannot hold together would stop halfway, some of
 * its merges standing and the rest refused.
 */

import { pool } from '../../db/index.js';
import { sharesAWholeSql } from './partWriter.js';
import { placeInSentence } from '@tyr/shared/commemorates';

/** What the refusals read of an answer: its pair, what it says, and the part it names. */
export interface AnswerRead {
  proposalId: number;
  answer: string;
  partId?: number;
}

interface PairPlaces {
  place_a: number;
  place_b: number;
}

/** The places the answer's *one place* answers make one, as one cluster each, named by its lowest id. */
interface OneClusters {
  find(id: number): number;
  /** Every place a *one place* answer names. */
  places: Set<number>;
}

function oneClusters(answers: readonly AnswerRead[], pairs: ReadonlyMap<number, PairPlaces>): OneClusters {
  const root = new Map<number, number>();
  const find = (id: number): number => {
    const up = root.get(id) ?? id;
    return up === id ? id : find(up);
  };
  const places = new Set<number>();
  for (const answer of answers) {
    const pair = pairs.get(answer.proposalId);
    if (answer.answer !== 'one' || !pair) continue;
    const [a, b] = [find(pair.place_a), find(pair.place_b)];
    if (a !== b) root.set(Math.max(a, b), Math.min(a, b));
    places.add(pair.place_a).add(pair.place_b);
  }
  return { find, places };
}

/**
 * A place the answer makes one with another and also the whole of a part, or
 * a part of a place it makes one with. A place shown only by its parts is
 * never merged, and a place another was merged into takes no first part that
 * makes it one (`partsBarMerge`, `serialRefusal`), so where the part would
 * make the whole a serial object neither order of the writes would carry the
 * answer through: Old Riga the same place as the Historic Centre of Riga and
 * the Town Hall Square a part of Old Riga. Read before anything is written,
 * the answer is refused whatever the whole's shape.
 */
async function partAndOneRefusal(
  answers: readonly AnswerRead[], pairs: ReadonlyMap<number, PairPlaces>, clusters: OneClusters,
): Promise<string | null> {
  for (const answer of answers) {
    const pair = pairs.get(answer.proposalId);
    if (answer.answer !== 'part_of' || answer.partId === undefined || !pair) continue;
    // A part that is neither place of its pair is that answer's own refusal, read in its turn.
    if (answer.partId !== pair.place_a && answer.partId !== pair.place_b) continue;
    const whole = answer.partId === pair.place_a ? pair.place_b : pair.place_a;
    if (!clusters.places.has(whole) && clusters.find(whole) !== clusters.find(answer.partId)) continue;
    const named = await pool.query<{ name: string }>('SELECT name FROM experiences WHERE id = $1', [whole]);
    const name = named.rows[0]?.name ?? 'A place';
    return `${placeInSentence(name, 'start')} cannot be one place with another and have a part in the same answer. Save one of the two first.`;
  }
  return null;
}

/**
 * Two parts of one whole the answer makes one place, through any chain of
 * *one place* answers. Two parts of one whole stay two places (`partsBarMerge`,
 * ADR-0203), so the second merge would be refused once the first stood:
 * Dzordzor Chapel the same place as both the main chapel and the Baran
 * village, two lines of the Armenian Monastic Ensembles of Iran.
 */
async function partsOfOneWholeRefusal(clusters: OneClusters): Promise<string | null> {
  if (clusters.places.size < 3) return null;
  const read = await pool.query<{ a: number; a_name: string; b: number; b_name: string }>(
    `SELECT a.id AS a, a.name AS a_name, b.id AS b, b.name AS b_name
       FROM experiences a JOIN experiences b ON b.id > a.id
      WHERE a.id = ANY($1::int[]) AND b.id = ANY($1::int[]) AND ${sharesAWholeSql('a.id', 'b.id')}
      ORDER BY a.id, b.id`,
    [[...clusters.places]],
  );
  const both = read.rows.find(row => clusters.find(row.a) === clusters.find(row.b));
  if (!both) return null;
  return `${placeInSentence(both.a_name, 'start')} and ${placeInSentence(both.b_name)} are parts of one whole, and two parts of one whole stay two places: `
    + 'make only one of them one place with another.';
}

/** Why the answer cannot be written at all, or null, read over its answers to the card's open pairs. */
export async function wholeAnswerRefusal(answers: readonly AnswerRead[]): Promise<string | null> {
  if (!answers.some(answer => answer.answer === 'one')) return null;
  const read = await pool.query<PairPlaces & { id: number }>(
    'SELECT id, place_a, place_b FROM experience_merge_proposals WHERE id = ANY($1::int[])',
    [answers.map(answer => answer.proposalId)],
  );
  const pairs = new Map(read.rows.map(row => [row.id, row]));
  const clusters = oneClusters(answers, pairs);
  return await partAndOneRefusal(answers, pairs, clusters) ?? await partsOfOneWholeRefusal(clusters);
}
