/**
 * The day a missing card offers as the end of a site's listing (#2648): where
 * the place holds a membership of a kind whose list is kept outside the
 * catalogue (World Heritage), its former ends that listing, and the card offers
 * the day Wikidata states the site's designation ended (Liverpool – Maritime
 * Mercantile City, 21 July 2021), read from the local subset as the card is
 * built (`listingEndsOf`), with the item's label, the name of the page the
 * card links. The curator may pick it, give another day, or none.
 */

import { MEMBERSHIPS } from '../../db/membership.js';
import { listKeptOutsideSql } from '../../db/readDays.js';
import { listingEndsOf, type ListingEndOffer } from '../../services/sync/heritageStatements.js';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { termsOf } from '../../services/sync/subset/entities.js';

/** The offer as the card reads it: the day, and the label of the item that states it, or null where the subset holds none. */
type LabelledOffer = ListingEndOffer & { label: string | null };

/**
 * The reference of the place's listed membership of a kind kept outside the
 * catalogue, as `text`, or NULL; also NULL where the place holds another kind,
 * since the place's card answers every membership at once and "removed from
 * the List" says nothing of Cologne Cathedral as a place of worship.
 */
export function keptListingSiteSql(experience = 'e'): string {
  return `(SELECT k.external_id FROM ${MEMBERSHIPS} k
            WHERE k.experience_id = ${experience}.id AND k.source_id = ${UNESCO_SOURCE_ID} AND ${listKeptOutsideSql('k')}
              AND k.source_membership = 'present'
              AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} o
                               WHERE o.experience_id = k.experience_id AND o.kind_id IS NOT NULL AND o.id <> k.id)
            ORDER BY k.id LIMIT 1)`;
}

/** Each row with the offer its former would end a listing with, where it would end one. */
export async function withListingEndOffers<Row extends { kept_listing_site?: string | null }>(
  rows: Row[],
): Promise<Array<Omit<Row, 'kept_listing_site'> & { listing_end_offer?: { wikidata: LabelledOffer | null } }>> {
  const sites = [...new Set(rows.flatMap((row) => (row.kept_listing_site ? [row.kept_listing_site] : [])))];
  const offers = await listingEndsOf(sites).catch(() => new Map<string, ListingEndOffer>());
  const terms = await termsOf([...new Set([...offers.values()].map((offer) => offer.item))])
    .catch(() => new Map<string, { label: string | null }>());
  const labelled = (offer: ListingEndOffer | undefined): LabelledOffer | null =>
    (offer ? { ...offer, label: terms.get(offer.item)?.label ?? null } : null);
  return rows.map(({ kept_listing_site: site, ...row }) => (
    site ? { ...row, listing_end_offer: { wikidata: labelled(offers.get(site)) } } : row
  ));
}
