/**
 * What the near-places card reads (#1249, #2829): a group of near places the
 * pass proposed as one place, every place alike, and the open pairs that join
 * them, which is what an answer names. A pair one item proposes (#2126) rides
 * in the same list, with what the card reads of it (`SharedItem`).
 */

import { z } from 'zod/v4';
import { ImageCredit } from './experiences.js';
import { SharedItem } from './sharedItem.js';

const timestamp = z.iso.datetime({ offset: true });

const WholeOfPlace = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  ref: z.string().nullable().describe('The line the World Heritage list gives the place in its site, "1262-007"; null for a part no list names.'),
  kinds: z.array(z.string()).describe("The names of the kinds the whole is in, in display order."),
}).describe('The whole a place is a part of (#1250).');

export const MergeGroupPlace = z.strictObject({
  id: z.number().int(),
  name: z.string().describe('The name the place is shown by on a row, a cast by its work\'s too (#2939).'),
  kinds: z.array(z.string()).describe('The names of the kinds the place is in, in display order.'),
  partOf: WholeOfPlace.nullable().describe('The whole it is a part of; null for none, and for a cast whose shown name names its work.'),
  imageUrl: z.string().nullable(),
  imageCredit: ImageCredit.nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  wikidataItem: z.string().nullable().describe("The Wikidata item the place's memberships make it, or a part's record's."),
  itemClaimed: z.boolean().describe(
    'Whether the place claims that item as its own (ADR-0143 decision 2), or only carries it, as several components carry their ensemble\'s (#2194).',
  ),
  wikidataLabel: z.string().nullable().describe("The item's label in the local Wikidata subset, English first (#1970)."),
  wikidataDescription: z.string().nullable().describe('Its description there.'),
  nearestM: z.number().int().nullable().describe("From the place's pin to the nearest pin of another place of the group, in metres; null where it has none."),
}).describe('One place of the group, every one alike (#2829).');
export type MergeGroupPlace = z.infer<typeof MergeGroupPlace>;

export const MergeGroupPair = z.strictObject({
  proposalId: z.number().int().describe('What an answer names.'),
  placeA: z.number().int().describe('One place of the pair, the lower id.'),
  placeB: z.number().int().describe('The other.'),
  distanceM: z.number().int().describe("Between the two places' nearest offered points, in metres."),
  nameSimilarity: z.number().describe('The best trigram similarity between any two of their folded names, 0 to 1.'),
  exact: z.boolean().describe('One and the same folded name within fifty metres: what a batch accept makes one place.'),
  reachM: z.number().int().describe('The distance the pass found the pair under: 300 m, or a property\'s area radius up to 3 km.'),
  foundBy: z.enum(['similar', 'words', 'outline', 'shared_item']).describe(
    'Which rule found the pair: names alike (#1652), one outline (#2125), or one item a place made of parts holds (#2126).',
  ),
  matchedWords: z.array(z.string()).nullable().describe(
    'For a pair the words rule found: the words it stood on, folded as the rule reads them (#2194). Null otherwise.',
  ),
  sharedItem: SharedItem.nullable().describe("For a pair one item proposes: what the card reads of it, the card's place its kind's place; null otherwise."),
  proposedAt: timestamp,
}).describe('An open pair: two places proposed as one place (#1249, ADR-0046 decision 2).');
export type MergeGroupPair = z.infer<typeof MergeGroupPair>;

export const MergeGroup = z.strictObject({
  places: z.array(MergeGroupPlace).describe("The group's places by id; empty on a card that asks only about pairs one item proposes."),
  pairs: z.array(MergeGroupPair).describe(
    "The group's open pairs, the most alike first, then the pairs one item proposes that the card's place is the kind's place of.",
  ),
  spreadM: z.number().int().nullable().describe('The farthest two pins of the group apart, in metres; null for fewer than two pins.'),
}).describe('A group of near places, joined by the open pairs between them (#2829).');
export type MergeGroup = z.infer<typeof MergeGroup>;
