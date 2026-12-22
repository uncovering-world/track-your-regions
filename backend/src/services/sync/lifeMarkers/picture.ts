/**
 * The picture a marker's OpenStreetMap object names, where it is a file on
 * Wikimedia Commons (ADR-0043): `wikimedia_commons=File:…`, else `image` naming
 * a Commons file by its title, its page or its address. A title copied from an
 * address may still be percent-encoded. A category is no one
 * picture, and an image on any other host is none we may show. Of several
 * parted by semicolons the first that counts is taken.
 */

import { commonsFileName } from '../imageCredit.js';
import { pictureUrl } from '../subset/values.js';
import { isCommonsPictureUrl } from '../../../types/urlSafety.js';
import type { LifeMarker } from './candidates.js';

const FILE_PAGE_HOSTS = new Set(['commons.wikimedia.org', 'commons.m.wikimedia.org']);

/**
 * A title with its percent escapes read. MediaWiki allows none in a title, so
 * `%28` is always "(", and a title a lone percent stands in is itself.
 */
function decoded(title: string): string {
  try {
    return decodeURIComponent(title);
  } catch {
    return title;
  }
}

/** The file a page of Commons is about, or null for any other address. */
function fileOfPage(value: string): string | null {
  let page: URL;
  try {
    page = new URL(value);
    if (!FILE_PAGE_HOSTS.has(page.hostname)) return null;
    return fileOfTitle(decodeURIComponent(page.pathname.replace(/^\/wiki\//, '')));
  } catch {
    return null;
  }
}

/** The file a title names: `File:Ada Lovelace plaque.jpg`, in either case of its prefix. */
function fileOfTitle(value: string): string | null {
  return /^file:/i.test(value) ? decoded(value.slice('file:'.length)).replaceAll('_', ' ').trim() || null : null;
}

/** A tag's value parted by semicolons: a title may hold a comma, and never a semicolon in what the map writes. */
const partsOf = (value: string | null): string[] => (value ?? '').split(';').map(part => part.trim()).filter(Boolean);

/** The marker's picture as the catalogue stores one, or null. */
export function pictureOf(marker: Pick<LifeMarker, 'wikimediaCommons' | 'image'>): string | null {
  for (const part of [...partsOf(marker.wikimediaCommons), ...partsOf(marker.image)]) {
    const file = fileOfTitle(part) ?? commonsFileName(part) ?? fileOfPage(part);
    const url = file === null ? null : pictureUrl(file);
    if (url !== null && isCommonsPictureUrl(url)) return url;
  }
  return null;
}
