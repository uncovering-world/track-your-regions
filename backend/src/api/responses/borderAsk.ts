/**
 * The border ask's card and its answer (#2999): a point place near another
 * leaf of the base-layer world view, asked which side of the line it is on.
 */

import { z } from 'zod/v4';
import { CHECK_VALUES } from '../../db/schema.generated.js';
import { placement } from './curation.js';
import { placementTogether } from '../placementTogether.js';

const Leaf = z.strictObject({
  regionId: z.number().int(),
  name: z.string(),
  country: z.string().nullable().describe('The leaf\'s country under the neutral point of view; null where the point of view names none.'),
  layer: z.string().describe('The world view the leaf is read from, the base layer\'s.'),
});

export const BorderAsk = z.strictObject({
  latitude: z.number(),
  longitude: z.number(),
  approximate: z.enum(CHECK_VALUES.source_records.reported_location_rough).nullable().describe(
    'Why the point is approximate, which widens its reach by 1,000 m: given to the whole minute, or given for several places. Null for a point given finer.',
  ),
  sharedWith: z.array(z.string()).describe('The other places standing on the same point, where it is one given for several: Drobeta\'s and Trajan\'s Bridge\'s.'),
  pointSource: z.strictObject({ id: z.number().int(), name: z.string() }).nullable().describe('The source whose record gives the place this point, whose next run would move a point no curator claimed; null where a curator claimed it.'),
  reachM: z.number().describe('How near another leaf the point may lie before it is asked: 400 m, or 1,400 m for an approximate point.'),
  leaf: Leaf.nullable().describe('The leaf the point lies in.'),
  near: z.array(Leaf.extend({ metres: z.number().int().describe('From the point to the leaf, in whole metres.') }))
    .describe('Every other leaf within reach, nearest first.'),
}).describe('A point place near another leaf of the base-layer world view, asked which side it is on (#2999).');
export type BorderAsk = z.infer<typeof BorderAsk>;

export const BorderAnswered = placement.extend({
  experienceId: z.number().int(),
  answer: z.enum(CHECK_VALUES.experience_border_answers.answer),
}).superRefine(placementTogether).describe(
  'A border ask answered: the place stands where its point is, its point was moved, or the line is reported as drawn off. No answer places the place in a region.',
);
export type BorderAnswered = z.infer<typeof BorderAnswered>;
