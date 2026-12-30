/**
 * What the pair card reads of a pair one Wikidata item proposes (#2126,
 * ADR-0218 decision 14), beside a pair's own fields (`MergeGroupPair` in `mergeGroup.ts`).
 */

import { z } from 'zod/v4';
import { ImageCredit } from './imageCredit.js';

const SharedItemPart = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  ref: z.string().nullable().describe("Its line on the whole's list, '441-001', where a list names it."),
  distanceM: z.number().int().nullable().describe("From the card's place's pin to the part's, in metres; null where either has none."),
  holdsPin: z.boolean().describe("The part's outline holds the card's place's pin."),
  sameOutline: z.boolean().describe('The part and the card\'s place show the one outline.'),
  imageUrl: z.string().nullable(),
  imageCredit: ImageCredit.nullable(),
}).describe("One part of the place made of parts: its line, and where it stands to the card's place.");

export const SharedItem = z.strictObject({
  item: z.string().describe('The Wikidata item both hold: the kind\'s place on its record, the whole as referring.'),
  label: z.string().nullable().describe("The item's label in the local Wikidata subset, English first."),
  description: z.string().nullable().describe('Its description there.'),
  wholeId: z.number().int(),
  wholeName: z.string(),
  wholeKinds: z.array(z.string()).describe('The kinds the place made of parts is in, in display order.'),
  wholeRef: z.string().nullable().describe('Its World Heritage number, which its UNESCO page is named by; null for a whole no list gives.'),
  placeHasPin: z.boolean().describe("Whether the card's place has a pin."),
  placeAreaKm2: z.number().nullable().describe("The area of the outline the card's place shows, in km²; null for none."),
  placeOutline: z.string().nullable().describe("The object that outline was read from: OpenStreetMap's 'way/257071487', or a Commons file 'Data:Ayutthaya.map'."),
  placeOutlineLicence: z.string().nullable().describe('The licence that Commons file states, by its code; null for OpenStreetMap\'s.'),
  partsSpreadM: z.number().int().nullable().describe("The farthest two of the whole's parts apart, in metres."),
  parts: z.array(SharedItemPart).describe('The parts of the whole, read or not, by their line, then by name.'),
  partsInKind: z.number().int().describe("How many of those parts the card's place's own kinds hold too."),
  partsInKindWaiting: z.number().int().describe('How many of those wait for a curator.'),
}).describe('A kind\'s place and a place made of parts that hold one Wikidata item (#2126, ADR-0218 decision 14).');
