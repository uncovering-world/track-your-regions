/**
 * What UNESCO's dataset says of a site's inscription, as the run's reading of
 * it (`heritageWrites.ts`, #2648): the criteria, the area,
 * the listing from the year of inscription, and the open stay on the List of World Heritage in
 * Danger, beside the stays Wikidata states (`heritageStatements.ts`).
 *
 * The dataset (`whc001`) leaves criterion (vi) out of every record, both
 * `criteria_txt` and `cultural_criteria`, measured on 2026-11-29: Seville's
 * Cathedral, Alcázar and Archivo de Indias reads (i)(ii)(iii) where the List
 * gives (i)(ii)(iii)(vi), and Auschwitz Birkenau and the Hiroshima Peace
 * Memorial, inscribed under (vi) alone, read none. So the criteria are the
 * dataset's, with (vi) added where the site's own Wikidata items state it
 * (`withSixth`, `heritageWrites.ts`).
 */

import { criteriaOfText, type HeritageCriterion } from '@tyr/shared/heritage';
import type { HeritagePeriod } from '../../db/heritageWriter.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import { parseDangerListing } from './dangerListing.js';
import { withSixth, type HeritageReading } from './heritageWrites.js';
import type { UnescoApiRecord } from './types.js';

/** A year as a date the dataset states, read from where it stands in a field ("1987", 1987). */
function yearDate(value: unknown): SourcedDate | null {
  const year = /\b(\d{4})\b/.exec(String(value ?? ''))?.[1];
  return year ? { year: Number(year), month: null, day: null, span: null, circa: false, property: null, statement: null } : null;
}

/**
 * The inscribed area in hectares, to the four places the dataset gives (the
 * Rietveld Schröder House, 0.0075 ha), or null where none is given: the
 * dataset's 0.0 for the Struve Geodetic Arc, and for 84 other sites on
 * 2026-11-29, is no area (the schema refuses one of 0).
 */
export function areaOf(value: unknown): number | null {
  const area = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(area) && area > 0 ? Math.round(area * 10_000) / 10_000 : null;
}

/**
 * A list field of the dataset, in whichever shape the portal sends it.
 *
 * Since 2026-10-20 the dataset writes a list as JSON text, `["FR", "BE"]` for
 * `iso_codes`, and the portal can split a text field on its commas into an
 * array, so a list comes as `['["France"', '"Belgium"]']`, each piece trimmed.
 * The pieces are joined again on ", " and the JSON read as the list it is. The
 * forms before it, "FR,ES" and ["FR","ES"], are still read. JSON text that is
 * not a list throws, so the site fails by name rather than carrying a wrong
 * country.
 */
export function parseDelimitedField(value: unknown): string[] {
  const text = Array.isArray(value) ? value.map(String).join(', ') : value;
  if (typeof text === 'string' && text.trimStart().startsWith('[')) {
    const list: unknown = JSON.parse(text);
    if (!Array.isArray(list)) throw new Error('Country list is not a list');
    return list.map(entry => String(entry).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(',').map(c => c.trim()).filter(Boolean);
  }
  if (Array.isArray(value)) {
    return value.map(String);
  }
  return [];
}

/**
 * The states parties the dataset gives for a site (`iso_codes`), as ISO 3166-1 alpha-2 codes in
 * upper case, or null where it gives none: the list's own view of where the site is, which the
 * site's record keeps as the registry's countries of those keys (`reported_countries`,
 * `sourceCountries.ts`, ADR-0232 decision 5). Seville {ES}; the Struve Geodetic Arc ten.
 */
export function statesPartiesOf(record: UnescoApiRecord): string[] | null {
  const codes = [...new Set(parseDelimitedField(record.iso_codes).map((code) => code.toUpperCase()))]
    .filter((code) => /^[A-Z]{2}$/.test(code));
  return codes.length > 0 ? codes : null;
}

/**
 * The run's reading of one site. `inDanger` is the run's own answer from both
 * of the dataset's fields (`isInDanger`), its year from the dated one: Aleppo,
 * "Y 2013". `stated` and `statedCriteria` are what the site's Wikidata items
 * state (`historyOfSite`), null where the subset is not built.
 */
export function heritageReadingOf(
  record: UnescoApiRecord, inDanger: boolean, stated: readonly HeritagePeriod[] | null,
  statedCriteria: readonly HeritageCriterion[] | null = null,
): HeritageReading {
  const since = parseDangerListing(record.danger_list)?.since ?? null;
  return {
    criteria: withSixth(criteriaOfText(record.criteria_txt), statedCriteria),
    areaHa: areaOf(record.area_hectares),
    listing: { from: yearDate(record.date_inscribed), ended: false, until: null, ending: null },
    openStay: inDanger ? { from: since === null ? null : yearDate(since), ended: false, until: null } : null,
    stated,
  };
}
