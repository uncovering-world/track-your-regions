/**
 * The address a place shows (ADR-0312), as its reads select it and send it: a
 * region's list, its tail and the place's own read alike. Which address that is
 * the database derives (`settle_shown_addresses()`, `db/init/20-addresses.sql`).
 */

import type { PlaceAddress } from '../../api/responses/placeAddress.js';
import { claimedSql } from '../../db/claims.js';

/** The columns as `shownAddressSql` selects them. */
export interface AddressRow {
  address: string | null;
  address_en: string | null;
  address_from_map: boolean;
  address_typed: boolean;
}

/** The one line a reader is shown of the row's address, for the trail of an edit. */
export const ADDRESS_LINE = 'coalesce(address_en, address)';

export const shownAddressSql = (place: string): string =>
  `${place}.address, ${place}.address_en, ${place}.address_origin IS NOT DISTINCT FROM 'osm' AS address_from_map,
   ${claimedSql(place, 'address')} AS address_typed`;

/** The address as an answer carries it: no key at all on a place with none, and the mark of a curator's word on it, "none" too. */
export function addressOf(
  { address, address_en, address_from_map, address_typed }: AddressRow,
): { address?: PlaceAddress; address_typed?: true } {
  const typed = address_typed ? { address_typed: true as const } : {};
  if (!address) return typed;
  return {
    ...typed,
    address: { text: address, ...(address_en ? { text_en: address_en } : {}), ...(address_from_map ? { from_map: true as const } : {}) },
  };
}
