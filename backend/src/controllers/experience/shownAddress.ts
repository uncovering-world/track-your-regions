/**
 * The address a place shows (ADR-0312), as its reads select it and send it: a
 * region's list, its tail and the place's own read alike. Which address that is
 * the database derives (`settle_shown_addresses()`, `db/init/20-addresses.sql`).
 */

import type { PlaceAddress } from '../../api/responses/placeAddress.js';

/** The columns as `shownAddressSql` selects them. */
export interface AddressRow {
  address: string | null;
  address_en: string | null;
  address_from_map: boolean;
}

export const shownAddressSql = (place: string): string =>
  `${place}.address, ${place}.address_en, ${place}.address_origin IS NOT DISTINCT FROM 'osm' AS address_from_map`;

/** The address as an answer carries it: no key at all on a place with none. */
export function addressOf({ address, address_en, address_from_map }: AddressRow): { address?: PlaceAddress } {
  if (!address) return {};
  return {
    address: { text: address, ...(address_en ? { text_en: address_en } : {}), ...(address_from_map ? { from_map: true as const } : {}) },
  };
}
