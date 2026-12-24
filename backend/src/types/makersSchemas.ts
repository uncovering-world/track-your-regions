/**
 * What a curator's list of a place's makers may hold (#2651), for the edit's
 * body (`editExperienceBodySchema`). In a module of its own for the reason
 * `commemoratesSchemas.ts` is: the barrel (`index.ts`) is at the size the
 * development guide allows.
 */

import { z } from 'zod/v4';
import { foldLabel, tidyLabel } from '@tyr/shared/labels';
import { MAKER_ROLES, MAX_MAKERS } from '@tyr/shared/makers';
import { COLUMN_WIDTHS } from '../db/schema.generated.js';

/** The widths of a maker's row (`experience_makers`): the label's is Wikidata's own limit on one. */
const WIDTHS = COLUMN_WIDTHS.experience_makers;

/**
 * One maker: the name as the curator typed it, tidied as every stored name is
 * (`tidyLabel`), the role from `MAKER_ROLES`, and the Wikidata item a run read
 * where the dialog kept it, which it does only while the name is the one the
 * run read. A name typed by hand carries none. `attributed` marks a maker held
 * by attribution alone (ADR-0320), and is left out for a certain one.
 */
const makerSchema = z.strictObject({
  item: z.string().max(WIDTHS.maker_item).regex(/^Q[1-9]\d*$/, 'A maker\'s item is a Wikidata item, Q followed by its number').optional(),
  label: z.string().transform(tidyLabel).pipe(z.string().min(1, 'A maker needs a name').max(WIDTHS.maker_label)),
  role: z.enum(MAKER_ROLES),
  attributed: z.literal(true).optional(),
});

/**
 * The list whole, in its order: what the card will name, an empty list
 * included, which says the place names no maker. One maker holds a role once,
 * by its item and by its name.
 */
export const makersListSchema = z.array(makerSchema).max(MAX_MAKERS).refine(
  (makers) => new Set(makers.map((maker) => `${maker.role}:${foldLabel(maker.label)}`)).size === makers.length
    && new Set(makers.filter((maker) => maker.item).map((maker) => `${maker.role}:${maker.item}`)).size
      === makers.filter((maker) => maker.item).length,
  { message: 'The same maker is named twice in one role' },
);
