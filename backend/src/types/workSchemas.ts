/** What a curator says of a work: a correction to one the catalogue holds, and one they add (#3741). */

import { foldLabel } from '@tyr/shared/labels';
import { z } from 'zod/v4';
import { COLUMN_WIDTHS } from '../db/schema.generated.js';
import { workMadeDaySchema } from './curatorActSchemas.js';
import { searchText } from './index.js';
import { TWO_SEARCHED } from './queryPatterns.js';
import { bodyRowIdSchema, rowIdSchema } from './rowId.js';
import { storedName } from './storedName.js';
import { safeImageUrlSchema } from './urlSchemas.js';

/** The world view on screen, in which the museum of a cast is put into a region. */
export const castMuseumQuerySchema = z.object({ worldViewId: rowIdSchema });

/** A Wikidata item's id. */
export const itemSchema = z.string().regex(/^Q[1-9]\d{0,11}$/);

const workFields = {
  name: storedName(COLUMN_WIDTHS.treasures.name).optional(),
  artists: z.array(storedName(COLUMN_WIDTHS.treasures.artists)).max(20).optional(),
  attributedArtists: z.array(storedName(COLUMN_WIDTHS.treasures.artists)).max(20).optional(),
  made: workMadeDaySchema.nullable().optional(),
  imageUrl: safeImageUrlSchema,
};

type Makers = { artists?: string[]; attributedArtists?: string[] };

/**
 * The importer dedupes by entity and by folded label, so a stored list never
 * names the same person twice; without this an edit could store what no run
 * can produce, and `creators()` would render it: "Edward Savage and Edward
 * Savage". Folded, so the check is the same question the importer asks.
 */
const eachMakerOnce = ({ artists = [] }: Makers): boolean => new Set(artists.map(foldLabel)).size === artists.length;
/** Spelled as the list spells it, which is what the table compares. */
const marksAreMakers = ({ artists, attributedArtists = [] }: Makers): boolean => attributedArtists.every((name) => artists?.includes(name));
const TWICE = { message: 'The same maker is named twice' };
const NOT_A_MAKER = { message: 'A maker marked as attributed is not in the list of makers' };

/**
 * A curator's correction to one work: what it is called, who made it, when,
 * and which photograph it is shown by.
 *
 * `artists` is a list because a work often has more than one maker (#720), and
 * an **empty** list is a value a curator can mean — "the source names someone
 * and nobody knows who made this" — which is why it is not folded into absence.
 * Twenty is a bound rather than a judgement: the most any stored work names is
 * the Moon Museum's six, and the Fountain of Cybele's seven among monuments.
 * `attributedArtists` names those of them held by attribution alone (ADR-0320),
 * and comes only with `artists`: absent, every maker sent is certain.
 *
 * `made` accepts null for the same reason: a date withdrawn is an answer. It is a
 * year, or its month, or its day, as precisely as the curator knows it, and never
 * a span or circa (#2651), with the last date beside it where the work is dated to a
 * range (#3354). Its floor is the oldest tools (`EARLIEST_MADE_YEAR`): a
 * curator cannot be refused the Clacton Spear's 400,000 BC the catalogue shows.
 *
 * `imageUrl` is `safeImageUrlSchema`, the same field `editExperienceBodySchema`
 * takes: a Commons file or an `/images/` path we host, normalised to the
 * spelling the drawing side reads. `''` clears the picture. The credit is not
 * in the body and never could be — it belongs to the file and is fetched from
 * Commons for it (`workEditController`). `copyImageUrl` is the picture of the
 * museum's own copy of a print (#3823), by the same rules: `''` says that this
 * museum has none, and shows the shared one.
 */
export const editWorkBodySchema = z.object({ ...workFields, copyImageUrl: safeImageUrlSchema }).refine(
  body => body.name !== undefined || body.artists !== undefined
    || body.made !== undefined || body.imageUrl !== undefined || body.copyImageUrl !== undefined,
  { message: 'Nothing to change: pass a name, the makers, when it was made, a picture, or any of them' },
).refine(eachMakerOnce, TWICE).refine(marksAreMakers, NOT_A_MAKER);

/** A curator's search for a work to add to a place (#3741): a name, a Wikidata id or a link. */
export const workSearchQuerySchema = z.object({
  q: searchText(2, 200).regex(TWO_SEARCHED).transform((text) => text.trim()).pipe(z.string().min(2)),
});

/** One work's facts on Wikidata, for the place it is to be added to. */
export const workItemFactsParamsSchema = z.object({ id: rowIdSchema, item: itemSchema });

/**
 * A work a curator adds to a place (#3741): one the catalogue holds by its id,
 * one Wikidata knows by its item, with only the fields the curator changed, or
 * one typed in, for which a name is enough.
 */
export const addWorkBodySchema = z.strictObject({
  treasureId: bodyRowIdSchema.optional().describe('A work the catalogue holds. Nothing else is sent with it.'),
  item: itemSchema.optional().describe('A Wikidata item. The fields sent with it are the ones the curator changed.'),
  ...workFields,
}).refine((body) => body.treasureId === undefined || Object.values(body).filter((value) => value !== undefined).length === 1, {
  message: 'A work the catalogue holds is added as it is',
}).refine((body) => body.treasureId !== undefined || body.item !== undefined || body.name !== undefined, {
  message: 'Name the work',
}).refine(eachMakerOnce, TWICE)
  .refine(marksAreMakers, NOT_A_MAKER);
