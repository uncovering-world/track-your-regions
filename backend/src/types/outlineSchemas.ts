/** What a curator's correction of a place's outline sends (#2471). */

import { z } from 'zod/v4';

/** Room for a page's address with its map position; the object it names is read by `outlineObjectOf`. */
const OBJECT_MAX = 500;
const object = z.string().trim().min(1).max(OBJECT_MAX);

export const outlinePreviewBodySchema = z.object({
  object: object.describe("The object by its id or its page's address: 'way/1155256213', 'Data:Ayutthaya.map'."),
});

export const outlineBodySchema = z.object({
  object: object.nullable().describe('The object whose outline the place shows from now on, read again by the server; null to show none.'),
});
