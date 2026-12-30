/**
 * How an outline a curator took from Wikimedia Commons is credited (ADR-0354
 * decision 4), and the licences one may be taken under.
 *
 * A Commons map file (`Data:….map`) states one licence for itself as a code.
 * These are the ones that let anybody show and change the file with a credit
 * or without one, as ADR-0043 asks of a picture; the server refuses a file
 * that states another or none, and the schema holds none
 * (`record_geometries_licence_free`, `db/init/08-ground.sql`). A `+` after the
 * code is "or any later version".
 *
 * An outline from OpenStreetMap needs no code: it is "© OpenStreetMap
 * contributors", under one licence (ADR-0059).
 */

/** Where an outline was taken from. */
export type OutlineOrigin = 'osm' | 'commons';

/** An outline from Commons, as its credit reads it: the file, and the licence it states. */
export interface CommonsOutline {
  /** The file's page, with its namespace: `Data:Ayutthaya.map`. */
  file: string;
  /** The licence's code: `CC-BY-SA-4.0`. */
  licence: string;
}

const CC = 'https://creativecommons.org/licenses';
const CC_VERSIONS = ['1.0', '2.0', '2.5', '3.0', '4.0'] as const;

/** The licences an outline may be taken under, by the code a file states, each as it is written and where it is read. */
export const OUTLINE_LICENCES: Readonly<Record<string, { label: string; page: string }>> = {
  'CC0-1.0': { label: 'CC0', page: 'https://creativecommons.org/publicdomain/zero/1.0/' },
  ...Object.fromEntries(CC_VERSIONS.flatMap(version => [
    [`CC-BY-${version}`, { label: `CC BY ${version}`, page: `${CC}/by/${version}/` }],
    [`CC-BY-SA-${version}`, { label: `CC BY-SA ${version}`, page: `${CC}/by-sa/${version}/` }],
  ])),
  'ODbL-1.0': { label: 'ODbL 1.0', page: 'https://opendatacommons.org/licenses/odbl/1-0/' },
  'dl-de-zero-2.0': { label: 'DL-DE Zero 2.0', page: 'https://www.govdata.de/dl-de/zero-2-0' },
  'dl-de-by-1.0': { label: 'DL-DE BY 1.0', page: 'https://www.govdata.de/dl-de/by-1-0' },
  'dl-de-by-2.0': { label: 'DL-DE BY 2.0', page: 'https://www.govdata.de/dl-de/by-2-0' },
};

/** A licence as a credit writes it, or null for a code an outline may not be taken under. */
export function outlineLicence(code: string): { label: string; page: string } | null {
  const named = code.replace(/\+$/, '');
  return Object.hasOwn(OUTLINE_LICENCES, named) ? OUTLINE_LICENCES[named] : null;
}

/** A file's page on Commons: its history names who drew it, which is the credit its licence asks for. */
export function commonsDataPage(file: string): string {
  return `https://commons.wikimedia.org/wiki/${encodeURIComponent(file.replace(/ /g, '_')).replace(/^Data%3A/i, 'Data:')}`;
}

/** The credit as one line of plain text, for a file that leaves the site, so with the page's address. */
export function commonsOutlineCredit({ file, licence }: CommonsOutline): string {
  return `Wikimedia Commons, ${file}, ${outlineLicence(licence)?.label ?? licence}, ${commonsDataPage(file)}`;
}
