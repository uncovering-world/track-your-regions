/**
 * The review queue's question about a famous work no place is known to show
 * (#1751, ADR-0345): `controllers/experience/unplacedWorks.ts` reads the card.
 */

import { z } from 'zod/v4';
import { ImageCredit } from './imageCredit.js';

export const UnplacedWorkCard = z.strictObject({
  id: z.number().int().describe("The question's number in the queue's `order`: below zero, since it is about no place."),
  item: z.string().describe('The work\'s Wikidata item: "Q204221", the Book of Kells.'),
  name: z.string(),
  type: z.string().describe('What the work is: "illuminated manuscript".'),
  makers: z.array(z.string()),
  imageUrl: z.string().nullable(),
  imageCredit: ImageCredit.nullable(),
  wikipedias: z.number().int().describe('How many Wikipedias have an article about it.'),
  statedAt: z.array(z.string()).describe('Where Wikidata says it is, by name; empty where it says nothing.'),
  sourceName: z.string().describe('The source whose run collected it.'),
  askedAt: z.iso.datetime({ offset: true }),
}).describe('A famous work the catalogue knows no place for: where is it shown? (#1751).');
export type UnplacedWorkCard = z.infer<typeof UnplacedWorkCard>;

export const WorkVenueCandidates = z.strictObject({
  candidates: z.array(z.strictObject({
    item: z.string().describe('The Wikidata item: "Q2570077", the Grand Egyptian Museum.'),
    label: z.string(),
    description: z.string().nullable(),
    placeId: z.number().int().nullable().describe('The offered catalogue place the item names; null where the catalogue holds none.'),
    placeName: z.string().nullable(),
  })),
}).describe('The places a name finds on Wikidata, each with whether the catalogue holds it (#1751).');
export type WorkVenueCandidates = z.infer<typeof WorkVenueCandidates>;

export const UnplacedWorkAnswered = z.strictObject({
  item: z.string(),
  answer: z.enum(['shown_at', 'not_one_object', 'nowhere']),
  placeId: z.number().int().nullable().describe('The place the work hangs at now; null for the answers that place it nowhere.'),
  placeName: z.string().nullable(),
}).describe('Where a famous work is shown, answered (#1751).');
export type UnplacedWorkAnswered = z.infer<typeof UnplacedWorkAnswered>;
