/** The deployment's own details, for the privacy page and the legal notice (#1177, ADR-0071). */

import { defineRoute } from '../api/route.js';
import { SiteDetails } from '../api/responses/site.js';
import { siteDetails, type SiteEnv } from '../config/site.js';
import { publicReadLimiter } from '../middleware/rateLimiter.js';

export const siteRoutes = [
  defineRoute({
    method: 'get', path: '/', access: 'public', cache: 'shared-revalidate', limiter: publicReadLimiter,
    summary: 'Say who runs this deployment and how long its host keeps a request log',
    response: SiteDetails,
    handler: async () => siteDetails(process.env as SiteEnv),
  }),
];
