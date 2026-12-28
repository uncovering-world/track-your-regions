import { tidyLabel } from '@tyr/shared/labels';
import { z } from 'zod/v4';

/**
 * A name as the catalogue stores one: as a person would type it (#835).
 *
 * Tidied before it is judged — the edges trimmed, a run of whitespace inside
 * collapsed to one space (`tidyLabel`, the rule every importer's writer applies)
 * — so a title of nothing but spaces is refused as empty rather than stored,
 * and what the route's schema parses is what the row will hold. The
 * width is measured on the tidied form, which is never longer. Case, dashes and
 * accents are the curator's own and pass untouched.
 */
export const storedName = (max: number) =>
  z.string().transform(tidyLabel).pipe(z.string().min(1).max(max));
