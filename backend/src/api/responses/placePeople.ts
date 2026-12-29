/**
 * The people a place's card names (#2144, #2651): whom or what it
 * commemorates or depicts, and who made it, each with the item and the
 * article the card links the name to, and a famous person's portrait; and
 * which of a work's makers are named by attribution alone.
 */

import { z } from 'zod/v4';
import { LIFE_ACTS } from '@tyr/shared/commemorates';
import { MAKER_ROLES } from '@tyr/shared/makers';
import { ImageCredit, ListedImageCredit } from './imageCredit.js';

/** When a famous person was at the place their marker marks (ADR-0280). */
const LIFE_YEARS = {
  from_year: z.number().int().optional().describe(
    'Beside `acts`: the year they were first there, where the inscription, or a curator, says it. George Frideric Handel: 1723.'
    + ' The same as `until_year` where one year is named.',
  ),
  until_year: z.number().int().optional().describe('Beside `acts`: the year they were last there. George Frideric Handel: 1759.'),
};

export const CommemoratedSubject = z.strictObject({
  qid: z.string().describe('The subject\'s Wikidata item.'),
  label: z.string(),
  article_url: z.string().nullable().describe(
    'Its Wikipedia article: the English one, or on a famous person\'s place one in another language where there is no English one. Null where it has none.',
  ),
  description: z.string().optional().describe(
    'Who they were, as Wikidata\'s short English description says it (#3363): `Austrian dramatist and poet (1791-1872)` of Franz Grillparzer.'
    + ' Absent where none is known, which is so of most subjects of a monument: only the famous people\'s run and a curator\'s search read it.',
  ),
  role: z.string().nullable().describe(
    'The form the work shows it in, without "as" (#2485): the Neptune Fountain shows the Rhine as `women`. Null where none is said.',
  ),
  acts: z.array(z.enum(LIFE_ACTS)).optional().describe(
    'Only on a marker of a famous person\'s life (ADR-0277): what its inscription, or a curator, says they did there, in'
    + ' the order of a life. Elin Pelin `lived`, `worked` and `died` at his house in Sofia. Empty where it says none of'
    + ' these, or where that is not read yet. Absent on every other place.',
  ),
  near: z.boolean().optional().describe(
    'Beside `acts`: whether they did it near the marker rather than at it. Charles Dickens lived near his plaque in Portsmouth.',
  ),
  ...LIFE_YEARS,
}).describe('One person or event a place commemorates (#2144), or a person or figure a work depicts (#2404, #2436).');
export type CommemoratedSubject = z.infer<typeof CommemoratedSubject>;

export const MarkedLife = z.strictObject({
  qid: z.string().describe(
    'The person\'s Wikidata item, as `CommemoratedSubject` names it: what a list puts one person\'s places together by,'
    + ' since two people may share a name. Franz Schubert: Q7312.',
  ),
  label: z.string().describe('The person.'),
  who: z.string().optional().describe(
    'Who they were (#3363), the `description` of the place\'s own read without the years of their life in brackets, which would'
    + ' stand beside the years they were there: `Austrian dramatist and poet`. Absent where none is known.',
  ),
  acts: z.array(z.enum(LIFE_ACTS)).describe('What they did there, in the order of a life. Empty where the marker says none of these.'),
  near: z.boolean(),
  ...LIFE_YEARS,
}).describe(
  'One person whose life a place was part of: a row\'s type filters read the acts, and the line under its name who they were'
  + ' and the years (ADR-0280, ADR-0281), which tell apart the homes of Kurt Gödel in Vienna.',
);
export type MarkedLife = z.infer<typeof MarkedLife>;

export const PersonPortrait = z.strictObject({
  image_url: z.string().describe('A file on Wikimedia Commons: the image the person\'s Wikidata item states, or another a curator chose (ADR-0316).'),
  image_credit: ImageCredit,
}).describe('A famous person\'s portrait (ADR-0313): the person\'s own picture and not a place\'s, so the same one at each of their places.');
export type PersonPortrait = z.infer<typeof PersonPortrait>;

export const ListedPersonPortrait = PersonPortrait.extend({ image_credit: ListedImageCredit })
  .describe('A famous person\'s portrait as a region\'s list sends it: its credit without the file page a reader derives (#657).');
export type ListedPersonPortrait = z.infer<typeof ListedPersonPortrait>;

export const LeadingLife = z.strictObject({
  label: z.string().describe('The person the place\'s words name first.'),
  others: z.number().int().describe('How many more people the place names.'),
  portrait: PersonPortrait,
}).describe('Whose face stands for a place of a famous person\'s life, for a card drawn off no list (#3836).');
export type LeadingLife = z.infer<typeof LeadingLife>;

export const PortraitChoice = z.strictObject({
  place: z.strictObject({ id: z.number().int(), name: z.string() }).nullable().describe(
    'The place it was chosen from, by the name it has now: the one that stayed, where that place was merged into another. Null where it was deleted since.',
  ),
}).describe('A curator chose the person\'s portrait, or that they are shown with none (ADR-0316). No run changes it.');
export type PortraitChoice = z.infer<typeof PortraitChoice>;

export const PersonPortraitResult = z.strictObject({
  success: z.literal(true),
  item: z.string().describe('The person\'s Wikidata item.'),
  portrait: PersonPortrait.nullable().describe(
    'What readers see of the person now, at each of their places. Null where they are shown with their initials: a curator said'
    + ' so, or the portrait is Wikidata\'s again and the copy held of it states none.',
  ),
}).describe('What a curator\'s choice of a famous person\'s portrait did (ADR-0316).');
export type PersonPortraitResult = z.infer<typeof PersonPortraitResult>;

export const PersonKnownWorldwide = z.literal(true).describe(
  'Only on a place of a famous person\'s life, whichever of its kinds the row is under, that names one of the world list\'s people (ADR-0277 decision 2): Ada'
  + ' Lovelace\'s plaque in London. It says how widely the person is known, not the plaque.',
);

export const PlaceMaker = z.strictObject({
  qid: z.string().nullable().describe('The maker\'s Wikidata item; null for a maker a curator named by hand.'),
  label: z.string(),
  role: z.enum(MAKER_ROLES).describe('The part they played (`@tyr/shared/makers`): made it, designed it, engineered it, or cast this copy.'),
  article_url: z.string().nullable().describe(
    'The maker\'s English Wikipedia article, which the card links the name to (#2712): Gian Lorenzo Bernini\'s on Saint Peter\'s'
    + ' Square. Null for a maker with no item, or whose item has no English article.',
  ),
  attributed: z.boolean().describe('Named by attribution alone (ADR-0320): Sōami at Shōren-in.'),
}).describe('One person or firm who made a place, in the role they had (#2651).');
export type PlaceMaker = z.infer<typeof PlaceMaker>;

/** A work's makers in doubt, beside its `artists`. */
export const AttributedArtists = z.array(z.string())
  .describe('Those of the makers the source or a curator holds by attribution alone (ADR-0320): Francisco Goya for The Colossus.');

export const InscriptionTyped = z.boolean().describe(
  'Only where a curator typed what a famous person\'s marker says (`metadata.inscription`, ADR-0279): their text is shown'
  + ' as it is, where one read off OpenStreetMap has the mapper\'s marks for a line break and may be cut at 255 characters.',
);
