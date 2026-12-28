/**
 * One kind a place is offered in (ADR-0084), as the place's own read, the
 * search and a region's list carry it: its type there, how well known it is
 * there and what the kind calls it.
 */

import { z } from 'zod/v4';
import { CHECK_VALUES } from '../../db/schema.generated.js';

const SourceMembership = z.enum(CHECK_VALUES.experiences.source_membership);

export const PlaceKind = z.strictObject({
  kind_id: z.number().int(),
  kind_name: z.string(),
  kind_priority: z.number().int().describe("The kind's display order."),
  type: z.string().nullable().describe('The type within this kind, which is the membership\'s (#1253). Null where the kind has no types.'),
  source_id: z.number().int().describe('The source that brought the place into this kind.'),
  external_id: z.string().describe('The id that source knows the place by, such as a Wikidata item (ADR-0084).'),
  source_membership: SourceMembership.describe(
    "Whether this kind's source still lists the place (#1289): `former` where a curator recorded it as delisted in this"
    + ' kind — a World Heritage Site UNESCO delisted — while the place itself may still be listed by another kind.',
  ),
  fame: z.number().nullable().optional().describe(
    'How well known the place is: its readers a year, Wikivoyage editions and Wikipedia editions, multiplied. It'
    + ' orders the places of one kind and means nothing beside another kind\'s. A region\'s list carries it'
    + ' and orders a kind\'s group by it; null where the kind declares no crowding rule, or where the place has not been'
    + ' measured yet.',
  ),
  place_name: z.string().optional().describe(
    'What the place is called in this kind, only where that is not its own name: in Famous people\'s places a place'
    + ' with no name but what happened there is called by it, "Ada Lovelace: lived here" (ADR-0331).',
  ),
}).describe('One kind a place is offered in. A place belongs to no kind, and none of its kinds is the primary one (ADR-0084).');
export type PlaceKind = z.infer<typeof PlaceKind>;

/**
 * One kind a place is offered in, as a region's list carries it: what its row,
 * its pin's colours and its group's order read. The id the kind's source knows
 * the place by is the place's own read's (`PlaceKind`, #657).
 */
export const ListedKind = PlaceKind.omit({ external_id: true })
  .describe('One kind a place is offered in, as a region\'s list carries it. None of its kinds is the primary one (ADR-0084).');
export type ListedKind = z.infer<typeof ListedKind>;
