/**
 * Who a picture is credited to (ADR-0043), as an answer sends it beside the
 * picture: whole, and as a region's list and pins send it.
 */

import { z } from 'zod/v4';

// The line under a picture: a Commons file credits a photographer and a licence
// with a URL, and every half of that can be missing from the file page.
export const ImageCredit = z.strictObject({
  author: z.string().nullable().describe('The photographer or uploader, as plain text.'),
  license: z.string().nullable().describe('The licence in the words its own name uses: "CC BY-SA 3.0", "Public domain".'),
  licenseUrl: z.string().nullable(),
  detailsUrl: z.string().nullable()
    .describe("The file page or the site's own page for the object: where the full terms are."),
  attributionRequired: z.boolean().nullable().optional()
    .describe('Whether the licence asks for the author to be named (Commons\' `AttributionRequired`): false for public'
      + ' domain and CC0, which show no credit. Absent on a credit stored before it was read, and null where Commons'
      + ' did not say; the licence\'s name decides then.'),
}).describe('Who a picture is credited to, as `ImageCreditLine` draws it (ADR-0043, ADR-0182).');
export type ImageCredit = z.infer<typeof ImageCredit>;

/**
 * A credit as a region's list and pins send it, the reads that answer for a
 * whole region (#657): without `detailsUrl` where it is the Commons page of the
 * picture beside it (`commonsFilePage`, `@tyr/shared/pictures`), which the web
 * puts back from that picture, and with it otherwise.
 */
export const ListedImageCredit = ImageCredit.extend({
  detailsUrl: ImageCredit.shape.detailsUrl.optional().describe(
    "The file page or the site's own page for the object: where the full terms are. Absent where it is the Commons"
    + ' page of the picture the credit is beside, which a reader derives from that picture (`commonsFilePage`).',
  ),
}).describe('Who a picture is credited to, as a region\'s list and pins send it (#657).');
export type ListedImageCredit = z.infer<typeof ListedImageCredit>;

export const ImageShape = z.number().positive().optional().describe(
  'The picture\'s width over its height, to two decimals, so that a list can lay it out whole before it has loaded'
  + ' (#3700): 0.67 for a photograph taken upright. Absent where nobody has read it, and where there is no picture.',
);
