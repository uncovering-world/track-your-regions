/**
 * What `GET /api/site` answers (ADR-0066): the deployment's own details, which
 * the privacy page and the legal notice show as text (#1177).
 *
 * Each exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema:
 * a strict object, so no other setting can leave with these. Imports are held
 * to the list in the header of `curation.ts` beside this file, which also says why.
 */

import { z } from 'zod/v4';

export const SiteDetails = z.strictObject({
  operatorName: z.string().nullable().describe('Who runs this deployment. Null where it names nobody, and then it has no legal notice.'),
  operatorAddress: z.string().nullable().describe('Their postal address, as the deployment wrote it.'),
  operatorEmail: z.string().nullable().describe('The address a visitor writes to about their data.'),
  hostLogDays: z.number().int().nullable().describe('How many days the host keeps its log of requests: 0 where it keeps none, null where the deployment does not say.'),
}).describe('Who runs this deployment and how long its host keeps a log.');
export type SiteDetails = z.infer<typeof SiteDetails>;
