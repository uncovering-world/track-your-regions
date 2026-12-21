/**
 * The series check's question as the review queue's card reads it, and a
 * curator's answer and its take-back (#2126, ADR-0218 decisions 3 and 9):
 * `controllers/experience/seriesQuestions.ts` reads the card and
 * `seriesAnswers.ts` answers it.
 */

import { z } from 'zod/v4';
import { CHECK_VALUES } from '../../db/schema.generated.js';
import { placementTogether } from '../placementTogether.js';
import { placement } from './curation.js';
import { PartPlace } from './parts.js';

const item = z.string().describe('A Wikidata item, "Q741051".');
const metres = z.number().nullable();

export const SeriesQuestion = z.strictObject({
  item: item.nullable().describe("The place's own Wikidata item, the one its kind's record knows it by."),
  askedAt: z.iso.datetime({ offset: true }).describe('When the check first asked it.'),
  readAt: z.iso.datetime({ offset: true }).describe('When the check last read its item: what the card shows is that read.'),
  parts: z.number().int().describe('How many parts Wikidata names for its item, by P527 on it and P361 on them.'),
  hasCandidates: z.boolean().optional().describe('A full snapshot is available for this question.'),
  partsNamed: z.array(z.strictObject({ item, label: z.string().nullable() }))
    .describe('Those parts by name where Wikidata names five or fewer; empty otherwise.'),
  partsSpreadM: metres.describe('How far apart the two farthest parts with a coordinate lie; null under two.'),
  nearestPartM: metres.describe('How far its pin lies from the nearest part with a coordinate.'),
  ownSpreadM: metres.describe('How far apart its own coordinates lie at their best rank, none ended, where it states two or more and none names the part it applies to.'),
  groupClass: z.strictObject({ item, label: z.string().nullable() }).nullable()
    .describe('The group class its item states directly: a sculpture series, a group of buildings.'),
  readAsGroup: z.number().nullable().describe(
    "Jev's confidence that the place is a group of separate places, where the check asks it by that reading alone "
    + '(#3308): no signal of Wikidata asks it. Null where Wikidata asks it, or the reading no longer stands.'),
  members: z.array(z.strictObject({
    place: PartPlace,
    item: item.nullable().describe('The Wikidata item this place is known by.'),
    distanceM: metres.describe('How far it lies from the pin of the place asked about.'),
    inScope: z.boolean().describe('The caller may make it a part: their scope reaches it as a place.'),
  })).describe('The catalogue places among those parts, nearest first: what a group of places is offered as its parts.'),
}).describe('A place the series check asks about: one place, or a group of places? (#2126).');
export type SeriesQuestion = z.infer<typeof SeriesQuestion>;

export const SeriesCandidates = z.strictObject({
  version: z.string(),
  candidates: z.array(z.strictObject({
    item, label: z.string().nullable(), latitude: z.number().nullable(), longitude: z.number().nullable(),
    memberId: z.number().int().nullable(), reason: z.string().nullable(),
  })),
});
export type SeriesCandidates = z.infer<typeof SeriesCandidates>;

export const SeriesQuestionAnswered = z.strictObject({
  experienceId: z.number().int(),
  answer: z.enum(CHECK_VALUES.experience_series_proposals.answer),
  members: z.array(z.number().int()).describe('The places made its parts, for a group of places.'),
  mergeId: z.number().int().nullable()
    .describe('The merge the same place ran, which its Undo in the history takes back and asks again; null for the other answers.'),
  ...placement.shape,
}).superRefine(placementTogether).describe('A series question answered.');
export type SeriesQuestionAnswered = z.infer<typeof SeriesQuestionAnswered>;

export const SeriesAnswerTakenBack = z.strictObject({
  experienceId: z.number().int(),
  withdrawn: z.number().int().describe('How many of the parts the answer made left it again.'),
  shapeRestored: z.boolean().describe('The shape the answer pinned was taken back, so the place stands as its sources say.'),
  ...placement.shape,
}).superRefine(placementTogether).describe('A series answer taken back: the question is asked again.');
export type SeriesAnswerTakenBack = z.infer<typeof SeriesAnswerTakenBack>;
