/**
 * What the row of a separation (`experience_separations`, ADR-0144) says to
 * everyone who reads it: which records left the place, and whether a curator
 * parted them or the catalogue did.
 */

/**
 * The ids of the records the separation `sep` (an alias) took to the new
 * place: the one the row names, and those in further kinds that had joined by
 * the same item and left with it (ADR-0301).
 */
export const separatedRecordsSql = (sep: string): string =>
  `(ARRAY[${sep}.membership_id] || ARRAY(SELECT jsonb_array_elements_text(COALESCE(${sep}.moved -> 'also', '[]'::jsonb))::int))`;

/**
 * Whether the catalogue made the separation `sep` (ADR-0301), which is no
 * curator's word that the two are not one place. Never asked of a missing
 * `separated_by`: a curator whose account is deleted leaves that too.
 */
export const separatedByCatalogueSql = (sep: string): string => `(${sep}.moved ->> 'catalogue' IS NOT NULL)`;
