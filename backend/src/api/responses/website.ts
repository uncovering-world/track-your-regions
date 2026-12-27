/**
 * A place's official website at an address for each of its languages (#1799):
 * what the reads of a place and of a site's parts send of `experience_websites`.
 */

import { z } from 'zod/v4';

/** One address of a place's official website and the languages it is in (#1799). */
export const WebsiteAddress = z.strictObject({
  url: z.string(),
  languages: z.array(z.string()).describe(
    'As Wikimedia writes them: `nl`, `pt-br`, `zh-hans`; `mul` for an address that serves many. One address may be in more than one.',
  ),
}).describe("One address of a place's official website, with the languages it is in.");
export type WebsiteAddress = z.infer<typeof WebsiteAddress>;

/** What a reader's languages choose among; left out where the website stands at one address. */
export const Websites = z.array(WebsiteAddress).describe(
  'Every address the official website shown stands at, the shown one among them, where it has one for each of several'
  + ' languages (#1799): a client opens the first in a language of its reader, and the website shown where there is none.'
  + ' Left out where nothing is to be chosen.',
);
