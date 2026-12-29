/**
 * What the *Parts* and *Part of* sections of the curation dialog read and
 * answer (#2118): a place's parts and the wholes it is a part of, each with
 * whose word makes it one, the places a curator may add, and the answer to an
 * add or a take-out.
 */

import { z } from 'zod/v4';
import { CHECK_VALUES } from '../../db/schema.generated.js';
import { ImageCredit } from './imageCredit.js';
import { PeriodDate } from './periods.js';

/**
 * The other parts of a site a Wikidata item holds (`partsAnItemHoldsSql`,
 * #1944): where an item offered to or held by a part has one, it may name
 * something wider than the part, which the card warns about.
 */
export const PartsAnItemHolds = z.array(z.strictObject({
  ref: z.string().describe("The other part's reference on the World Heritage List."),
  name: z.string().describe("The other part's name."),
})).describe('The other parts of the site the item holds, in reference order; empty where it holds none.');

/** A place as a row of the section or of its search shows it. */
export const PartPlace = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  subtitle: z.string().nullable(),
  kind_name: z.string().nullable().describe('The kind the place stands in, first by display order; null for a place in no kind of its own.'),
  waiting: z.boolean().describe('Every kind the place stands in waits for a curator: no reader is shown it yet.'),
  image_url: z.string().nullable(),
  image_credit: ImageCredit.nullable().describe('Whose photograph the picture is, shown with it.'),
  longitude: z.number().nullable(),
  latitude: z.number().nullable(),
});

/** The curator's word on the pair, where there is one. */
const CuratorWord = z.strictObject({
  admission: z.enum(CHECK_VALUES.source_records.admission)
    .describe('admitted: a curator made the place a part; refused: a curator keeps it out while a source names it.'),
  answered_at: z.string().nullable(),
  by_you: z.boolean().describe('The caller gave the word last.'),
  note: z.string().nullable().describe("The curator's own words, kept in both places' histories."),
});

/** When a list line's place was on the World Heritage List (`partListingController.ts`, #2662). */
export const ListLineDates = z.strictObject({
  joined: PeriodDate.nullable().describe('The day it joined; null where that is not known, for the part or for the site it joined with.'),
  with_site: z.boolean().describe('It joined with the site, not by a later extension.'),
  joined_by: z.enum(['arrival', 'number', 'article']).nullable().describe(
    'What a run knew the day by, since UNESCO\'s list does not say it of a part: the list first gave the part as the decision was taken '
    + '(arrival), the part\'s number carries the decision (number), or Jev read it in the site\'s Wikipedia articles (article). '
    + 'Null where a curator set it, and where no run said.',
  ),
  site_joined: PeriodDate.nullable().describe('The first day of the site itself; null where it is not known.'),
  ended: z.boolean().describe('A curator judged it former: the List no longer gives it.'),
  left: PeriodDate.nullable().describe('The day a former part left; null where that is not known, and on a part still listed.'),
  by_curator: z.boolean().describe('A curator set these dates or judged it former, so no run rewrites them.'),
});
export type ListLineDates = z.infer<typeof ListLineDates>;

const PartRow = z.strictObject({
  place: PartPlace,
  in_scope: z.boolean().describe(
    'The caller\'s scope reaches the other place, so the pair is theirs to answer; a place outside it is listed only while readers are offered it.',
  ),
  standing: z.boolean().describe('The place is a part of the whole now; false on a row a curator keeps out.'),
  list: z.strictObject({
    reference: z.string().describe('The reference the World Heritage list gives the line ("383bis-001").'),
    name: z.string().nullable().describe('The name the list gives the line, where it is not the place\'s.'),
    dates: ListLineDates,
  }).nullable().describe("UNESCO's list names the place among the whole's components."),
  statement: z.boolean().describe('A Wikidata statement says the place is a part of the whole.'),
  curator: CuratorWord.nullable(),
});

/** One place a curator may choose: of the search, or of the parts Wikidata names for a confirmed series. */
const PartCandidate = z.strictObject({
  place: PartPlace,
  distance_m: z.number().nullable().describe('Metres from the nearest of the whole\'s parts, or from the place itself.'),
  near_name: z.string().nullable().describe('The part the distance is measured from; null where it is the place itself.'),
  taken: z.enum(['self', 'already', 'loop', 'scope', 'whole', 'one-whole', 'kind', 'waiting']).nullable().describe(
    'Why it cannot be chosen: the place itself, a part (or whole) already (for a list line, a place that holds a line '
    + 'of the list already), a whole of the place at some level, '
    + 'or a place readers are offered outside the caller\'s scope. A place no reader is offered is listed only in scope. '
    + 'For the same place, a place shown only by its parts (whole), which is never merged, a whole or a part of the '
    + 'place at some level (loop), a part of a whole the place is a part of too, '
    + 'or one in a kind the place stands in already. For what stands in the place\'s stead, one no reader is shown yet (waiting).',
  ),
  kept_out: z.boolean().describe('A curator keeps it out of the whole: choosing it puts it back.'),
  also_part_of: z.string().nullable().describe('Another whole it is a part of, which it stays a part of.'),
  named_part: z.boolean().describe(
    'Wikidata names it among the place\'s parts, as the series check read them: "Wikidata says it is a part".',
  ),
});

export const GroupCertification = z.strictObject({ certified: z.boolean() });

export const PlaceParts = z.strictObject({
  certification: GroupCertification.extend({ proposed: z.number().int().nullable(), omitted: z.array(z.string()) }).optional()
    .describe('Only on a complete view of a group eligible for visitor progress.'),
  experienceId: z.number().int(),
  name: z.string(),
  in_kind: z.boolean().describe(
    'The place stands in a kind of its own and its first part makes it a place shown only by its parts: its shape is '
    + 'none already. A point takes the shape of an area with one part, and keeps its item, as an area or a line does.',
  ),
  merged_onto: z.boolean().describe(
    'Another place stands merged into it and its first part makes it a place shown only by its parts, '
    + 'so it takes no first part until the merge is undone.',
  ),
  parts: z.array(PartRow).describe('Its parts, standing first, then the places a curator keeps out.'),
  wholes: z.array(PartRow).describe('The wholes it is a part of, then the ones a curator keeps it out of.'),
  series: z.boolean().describe('A curator made it a group of places: it is shown by its parts, nothing drawn until one is.'),
  offered: z.array(PartCandidate).describe(
    'For a group of places, the catalogue places Wikidata names as its parts that are not yet parts nor kept out, '
    + 'as the series check read them: the places its review card offered. Empty otherwise.',
  ),
}).describe("A place's parts and the wholes it is a part of, with whose word makes each one, for the curator's card (#2118).");
export type PlaceParts = z.infer<typeof PlaceParts>;

export const PartListingCorrected = z.strictObject({
  wholeId: z.number().int(),
  partId: z.number().int(),
  listing: ListLineDates,
}).describe('When a part of a serial site was on the World Heritage List, as a curator corrected it (#2662).');
export type PartListingCorrected = z.infer<typeof PartListingCorrected>;

export const PartCandidates = z.strictObject({
  experienceId: z.number().int(),
  role: z.enum(['part', 'whole', 'line', 'same', 'stead']),
  near: z.boolean().describe('No name was asked: the places nearest the anchor, within a kilometre for parts.'),
  candidates: z.array(PartCandidate),
}).describe(
  'Places a curator may add as a part of a place, or wholes to add it to, nearest first (#2118); or the place it is the same place as (#2126), or that stands in its stead (#3022).',
);
export type PartCandidates = z.infer<typeof PartCandidates>;

export const PartWordAnswered = z.strictObject({
  wholeId: z.number().int(),
  partId: z.number().int(),
  act: z.enum(['added', 'put_back', 'taken_out']).describe(
    'What the word did: a part added, a kept-out place put back, or a part taken out.',
  ),
  standing: z.boolean().describe('Whether the place is a part of the whole now.'),
  keptOut: z.boolean().describe(
    'Taken out while a source still names it: the curator\'s refusal keeps it out, and no run puts it back.',
  ),
  recordId: z.number().int().nullable().describe(
    'The curator\'s record of the pair the word left standing; null where it withdrew the curator\'s record and the sources decide the pair again.',
  ),
  becameWhole: z.boolean().describe('The place was the whole\'s first part: the whole is now a place made of parts.'),
}).describe("A curator's word that a place is a part of a whole, or is taken out of it, from the curation dialog of either place (#2118).");
export type PartWordAnswered = z.infer<typeof PartWordAnswered>;

export const PartLineMoved = z.strictObject({
  wholeId: z.number().int(),
  fromId: z.number().int().describe('The place the line left, now out of the whole.'),
  toId: z.number().int().describe('The place that holds the line now.'),
  reference: z.string().describe('The reference the World Heritage list gives the line ("456-011").'),
  keptOut: z.boolean().describe(
    'Another source still names the place the line left, so a curator\'s refusal keeps it out.',
  ),
  logId: z.number().int().describe('The move\'s history row on the whole, which an Undo names (undoes).'),
}).describe("A World Heritage list line moved from the place that held it to the place it names, in one act (#2527).");
export type PartLineMoved = z.infer<typeof PartLineMoved>;
