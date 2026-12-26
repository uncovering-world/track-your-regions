/**
 * One line of the search index of Wikimedia Commons' files
 * (`searchIndex/pages.ts`, ADR-0332), as the build of the copy reads it. A page
 * with no file is none: a redirect to one has a line of its own. Neither is a
 * file that is no picture a card may show, a recording or a scanned book.
 */

import { namesAPictureFile } from '@tyr/shared/pictures';
import { ofPages, pageOf, type Page } from '../searchIndex/pages.js';
import type { DumpShape } from '../shapeCheck.js';

export interface GeoPoint { lat: number; lon: number }

/** A picture file, with everything the copy keeps of it. */
export interface IndexedFile {
  /** Its title on Commons, without the namespace: "Finca Vigía 01.jpg". */
  title: string;
  /** Every category it is filed in, the hidden ones too, as a reader reads them. */
  categories: string[];
  /** Where it was taken, or where what it shows stands; null where Commons says neither. */
  point: GeoPoint | null;
  /** The Wikidata items it says it depicts. */
  depicts: string[];
  mime: string;
  width: number;
  height: number;
  bytes: number;
  /** The Wikidata items of its licences: CC BY-SA 4.0 is Q18199165. Empty where only the page's text says one. */
  licences: string[];
  /** The item of its copyright status, "public domain" among them, which a file with no licence may state. */
  copyrightStatus: string | null;
}

/** The items a file's statements give a property: `P180=Q42`, and `P180=Q42[P518=Q1]` with a qualifier. */
function itemsOf(statements: readonly unknown[], property: string): string[] {
  const starts = `${property}=`;
  const items = statements.flatMap((said) => {
    if (typeof said !== 'string' || !said.startsWith(starts)) return [];
    const [value] = said.slice(starts.length).split('[');
    return /^Q[1-9]\d*$/.test(value) ? [value] : [];
  });
  return [...new Set(items)];
}

interface Coordinate { coord?: { lat?: unknown; lon?: unknown }; globe?: unknown; primary?: unknown }

/** The point a page gives as its own, else its first; none of another globe, since Commons places photographs of the Moon too. */
function pointOf(value: unknown): GeoPoint | null {
  const given = (Array.isArray(value) ? value as Coordinate[] : []).filter(({ globe }) => globe === 'earth' || globe == null);
  const { lat, lon } = (given.find(({ primary }) => primary === true) ?? given[0])?.coord ?? {};
  if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter(each => typeof each === 'string') : []);

/** The picture file a line of the index holds, or null where it holds none. */
export function fileOfLine(line: string): IndexedFile | null {
  const page = pageOf(line);
  if (page === null || typeof page.title !== 'string' || typeof page.file_mime !== 'string') return null;
  if (!namesAPictureFile(encodeURIComponent(page.title))) return null;
  const statements = Array.isArray(page.statement_keywords) ? page.statement_keywords : [];
  return {
    title: page.title, categories: strings(page.category), point: pointOf(page.coordinates), depicts: itemsOf(statements, 'P180'),
    mime: page.file_mime, width: Number(page.file_width), height: Number(page.file_height), bytes: Number(page.file_size),
    licences: itemsOf(statements, 'P275'), copyrightStatus: itemsOf(statements, 'P6216')[0] ?? null,
  };
}

/** A page's own count of its statements stands where the statements do, so one without the other is a field that moved. */
const statementsStand = ({ statement_keywords: said, statement_count: count }: Page): boolean =>
  (count === undefined ? said === undefined : Array.isArray(said));

/**
 * What the build leans on, checked on a file's first pages before anything is
 * kept (`shapeChecked`). An index that renamed a field would otherwise read as
 * one whose photographs are filed nowhere. A page is some 8 KB, held back until
 * judged.
 */
export const FILE_SHAPE: DumpShape = {
  sample: 2000,
  tolerance: 0.05,
  rules: [
    {
      missing: "a file's title, type or size is not where the build reads it",
      holds: ofPages(page => typeof page.title === 'string' && typeof page.file_mime === 'string'
        && [page.file_width, page.file_height, page.file_size].every(Number.isInteger)),
    },
    {
      missing: "a file's categories, point or statements are not where the build reads them",
      holds: ofPages(page => Array.isArray(page.category) && Array.isArray(page.coordinates) && statementsStand(page)),
    },
  ],
};
