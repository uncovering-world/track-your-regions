/**
 * A hand placement a region edit moved, as the review queue's card reads it,
 * and the curator's answer (#2652, ADR-0219 decisions 6 and 7):
 * `controllers/experience/handPlacements.ts` builds both.
 */

import { z } from 'zod/v4';
import { REGION_CHANGE_ACTS } from '@tyr/shared/regionChanges';

/** A timestamp as the wire carries it: an ISO string, from a `Date` or from PostgreSQL's JSON. */
const timestamp = z.iso.datetime({ offset: true });

/** The names of the divisions a region holds, the first few, and how many there are. */
const HeldNames = z.strictObject({
  names: z.array(z.string()).describe('The divisions\' names, alphabetical, at most twelve.'),
  ids: z.array(z.number().int()).describe('Their ids, in the order of `names`: two divisions may share a name.'),
  total: z.number().int().describe('How many divisions it holds in all.'),
});

export const HandPlacement = z.strictObject({
  regionId: z.number().int().describe('The region the placement is on now, S: what "Keep it in" keeps.'),
  regionName: z.string(),
  worldViewName: z.string().describe('The world view of the region.'),
  placedAt: timestamp.describe('When a curator placed the record by hand.'),
  addedByCurator: z.boolean().describe('The record itself was added by a curator, not brought by a source (`experiences.is_manual`).'),
  formerRegionName: z.string().describe('The region it was placed in: "Senegal".'),
  change: z.strictObject({
    act: z.enum(REGION_CHANGE_ACTS),
    decidedAt: timestamp,
  }).nullable().describe('The edit that moved it, by an admin; null where the region stayed and its drawn outline changed.'),
  formerHolds: HeldNames.describe('What the former region held when the edit was made; none for a region drawn by hand.'),
  nowHolds: HeldNames.extend({
    added: z.array(z.number().int()).describe('The ids of those the former region did not hold.'),
  }).describe('What the region it is on holds now.'),
  offers: z.array(z.strictObject({
    id: z.number().int(),
    name: z.string(),
    holds: HeldNames.describe('Its regions\' names and ids where it has any, else its divisions\'.'),
  })).describe('The regions offered instead: those under it, then those above it, each one that holds ground now and that the curator may place the record in.'),
  otherViews: z.array(z.strictObject({
    worldViewName: z.string(),
    regionId: z.number().int(),
    regionName: z.string(),
  })).describe('Where every other world view lists the record now, the smallest region in each that still holds it, neither removed from nor refused there; kept until the answer, which may change it.'),
}).describe('A hand placement whose region an edit changed, asked of a curator (ADR-0219 decisions 6 and 7).');
export type HandPlacement = z.infer<typeof HandPlacement>;

export const HandPlacementAnswered = z.strictObject({
  experienceId: z.number().int(),
  regionId: z.number().int().nullable().describe('Where readers find the record in the asked view after the answer: the region kept or moved to; on Leave out, the asked region where its own ground still puts it there, else null.'),
}).describe('A hand placement answered.');
export type HandPlacementAnswered = z.infer<typeof HandPlacementAnswered>;
