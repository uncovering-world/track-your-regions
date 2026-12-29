/**
 * Fields of a work inside a place, wherever one is sent: its article, and whose
 * copy of a print or a cast its picture shows at a museum (#1733), which
 * `controllers/experience/shownPicture.ts` reads off the museum's link.
 */

import { z } from 'zod/v4';
import { ImageCredit } from './imageCredit.js';

export const PicturedCopy = z.enum(['own', 'another']).describe(
  'Only on a print or a cast that several museums hold a copy of (#1733): whether the picture shows the copy of this'
  + ' museum, or another one. The Rijksmuseum shows its own Great Wave; the MAK shows the picture every museum shares.',
);

export const SharedPicture = z.strictObject({ image_url: z.string().nullable(), image_credit: ImageCredit.nullable() }).describe(
  'Only where the picture is the museum\'s own copy\'s: the one the other museums show, which is what a correction of the work changes.',
);

export const WorkArticle = z.string().nullable().describe(
  'The Wikipedia article a work links, as the last works run chose it (#1608, #2717): English where it has one, else'
  + ' in another edition, which its host names. Null where it has none or no run has read it.',
);
