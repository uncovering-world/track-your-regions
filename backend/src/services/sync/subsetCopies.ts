import { proposeFindSites } from './findSiteProposals.js';
import { proposeStatedSuccessors } from './successorProposals.js';
import { refreshWebsiteLanguages } from './websiteLanguages.js';
import { refreshWikipediaEditions } from './wikipediaEditions.js';

/**
 * The copies a real run takes from the local Wikidata subset for readers and
 * curators, never the run's own work: every edition of the articles the catalogue
 * now links (#2209) and the languages the shown websites stand in (#1799), for a
 * reader's languages, and, for a curator, the sites the finds with no place of
 * discovery stand on (#2242) and the places Wikidata says replaced one another (#3022). A failure of any is logged and its table keeps what
 * the last run left; a dry run writes nothing.
 */
export async function keepSubsetCopies(dryRun: boolean, logPrefix: string): Promise<void> {
  if (dryRun) return;
  await refreshWikipediaEditions().then((kept) => {
    if (kept) console.log(`${logPrefix} Kept ${kept.editions} Wikipedia editions of ${kept.items} items`);
  }).catch((error: unknown) => {
    console.error('%s Keeping the Wikipedia editions failed:', logPrefix, error);
  });
  await refreshWebsiteLanguages().then((kept) => {
    if (kept) console.log(`${logPrefix} Kept ${kept.addresses} addresses of ${kept.places} places' websites in several languages`);
  }).catch((error: unknown) => {
    console.error('%s Keeping the websites\' languages failed:', logPrefix, error);
  });
  await proposeFindSites().then((proposed) => {
    if (proposed) console.log(`${logPrefix} Proposed ${proposed} finds' sites`);
  }).catch((error: unknown) => {
    console.error('%s Proposing the finds\' sites failed:', logPrefix, error);
  });
  await proposeStatedSuccessors().then((proposed) => {
    if (proposed) console.log(`${logPrefix} Proposed ${proposed} pairs of a place and what replaced it`);
  }).catch((error: unknown) => {
    console.error('%s Proposing what replaced a place failed:', logPrefix, error);
  });
}
