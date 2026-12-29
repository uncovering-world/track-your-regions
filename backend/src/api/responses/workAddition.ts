/** What a curator reads and does to add a work to a place by hand (#3741). */

import { z } from 'zod/v4';
import { MadeDate } from './experiences.js';
import { ImageCredit } from './imageCredit.js';

export const WorkCandidates = z.strictObject({
  held: z.array(z.strictObject({
    treasureId: z.number().int(),
    name: z.string(),
    type: z.string(),
    makers: z.array(z.string()),
    item: z.string().nullable().describe('Its Wikidata item; null for a work a curator typed in.'),
    shownAt: z.array(z.string()).describe('The places it is at now, by name.'),
    here: z.boolean().describe('Already among the works of the place asked about.'),
  })).describe('The works the catalogue holds by that name, those Wikidata found too first, then the best known.'),
  items: z.array(z.strictObject({
    item: z.string().describe('The Wikidata item: "Q12418", the Mona Lisa.'),
    label: z.string(),
    description: z.string().nullable().describe('What Wikidata says of it in a line, else what it is: "painting".'),
    notWork: z.enum(['living', 'namesakes', 'body']).nullable()
      .describe('Why it cannot be added: a person or an animal, a page that lists what shares a name, or a museum, a company or a band. Only for an item asked for by its id.'),
  })).nullable().describe('What the name finds on Wikidata and the catalogue does not hold as a work; null where Wikidata did not answer.'),
}).describe('The works a name finds, for a curator who adds one to a place (#3741).');
export type WorkCandidates = z.infer<typeof WorkCandidates>;

export const WorkItemFacts = z.strictObject({
  item: z.string(),
  name: z.string(),
  type: z.string().describe('What Wikidata says it is: "statue".'),
  makers: z.array(z.string()),
  attributedMakers: z.array(z.string()).describe('Those of them held by attribution alone.'),
  made: MadeDate.nullable(),
  imageUrl: z.string().nullable(),
  imageCredit: ImageCredit.nullable(),
}).describe('What Wikidata says of one work, for the form a curator adds it with (#3741).');
export type WorkItemFacts = z.infer<typeof WorkItemFacts>;

export const WorkAdded = z.strictObject({
  treasureId: z.number().int(),
  name: z.string(),
}).describe('A work added to a place by hand (#3741).');
export type WorkAdded = z.infer<typeof WorkAdded>;
