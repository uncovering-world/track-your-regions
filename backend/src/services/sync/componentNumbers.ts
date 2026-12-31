/**
 * Which World Heritage numbers do not give their line the item that states
 * them (#1944): the ones Wikidata gives to another part of the same site
 * (ADR-0298), and the ones whose item was refused for the line (ADR-0301). Some sites are numbered on Wikidata after another list
 * than UNESCO's: Trewavas is 1215-004 of the Cornwall and West Devon Mining
 * Landscape, and the item that states 1215-004 describes the Wendron Mining
 * District. The site's own list shows it, since another of its lines is named
 * like the item and stands nearer to it.
 *
 * Two steps, over the lines of one site whose number one item states:
 *
 * 1. **A number is contradicted** where one other line both answers better to
 *    the item's name (`CLEARLY_BETTER`, `ANSWERS_AT_ALL`) and stands nearer to
 *    the item's point.
 * 2. **One contradicted number puts the site's others in doubt**, since a list
 *    numbered after another is shifted from some line on. There an item is
 *    believed only where no other line stands nearer to it and none answers
 *    better to its name.
 *
 * The second step is asked of a site in doubt only: an item with a rough point
 * is common, and over every site it would mostly refuse right ones (ADR-0298).
 * An item that states no name, or no point, is not judged by it, so one that
 * states neither keeps its number.
 *
 * An item refused for a line, by a curator or by the catalogue, or taken back
 * from it is not given to it by its number, whatever the list says of it. That is an answer about
 * the one line and no sign of a shifted list, so it puts no other line of the
 * site in doubt: Trelleborg's item is the ring fort of a town of the same name
 * in Sweden, and the other Viking fortresses hold their own.
 */

import { distanceMeters } from '@tyr/shared/moves';
import { nameMatch, nameWords } from './nameMatch.js';

/** One line of a site's list, with what the item stating its number says of itself; `item` null where no one item does. */
export interface NumberedLine {
  name: string | null;
  lon: number;
  lat: number;
  /** The longitude the list gives, where `lon` is the run's reading of it from an old meridian: an item may repeat either (ADR-0360). */
  publishedLon?: number;
  item: { label: string | null; points: ReadonlyArray<{ lon: number; lat: number }> } | null;
  /** The item was refused for this line, or taken back from it. */
  refused?: boolean;
}

/** How much more of the item's name another line has to share than the line under its number (`nameMatch`'s *shared*). */
const CLEARLY_BETTER = 0.25;
/** How much of the item's name that other line has to share at the least: under it, neither line is what the item names. */
const ANSWERS_AT_ALL = 0.3;

/** What is asked of the other lines of the site about one line's item. */
interface Rivals {
  /** One line both answers clearly better to the item's name and stands nearer to it. */
  contradicted: boolean;
  /** Some line stands nearer to the item, or answers better to its name. */
  doubtful: boolean;
}

/** Metres from a line, where it stands or where the list gives it, to the nearest point the item states; null where it states none. */
function metresTo(line: NumberedLine, points: ReadonlyArray<{ lon: number; lat: number }>): number | null {
  if (points.length === 0) return null;
  return Math.min(...[line.lon, line.publishedLon ?? line.lon]
    .flatMap(lon => points.map(at => distanceMeters(lon, line.lat, at.lon, at.lat))));
}

function rivalsOf(own: number, lines: readonly NumberedLine[], names: ReadonlyArray<ReadonlySet<string>>): Rivals {
  const { item } = lines[own];
  const rivals: Rivals = { contradicted: false, doubtful: false };
  if (!item) return rivals;
  const sharedBy = (i: number) => nameMatch(item.label, names[i]).shared;
  const ownShared = sharedBy(own);
  const ownMetres = metresTo(lines[own], item.points);
  lines.forEach((line, i) => {
    if (i === own) return;
    const shared = sharedBy(i);
    const metres = metresTo(line, item.points);
    const nearer = ownMetres !== null && metres !== null && metres < ownMetres;
    if (nearer && shared - ownShared >= CLEARLY_BETTER && shared >= ANSWERS_AT_ALL) rivals.contradicted = true;
    if (nearer || shared > ownShared) rivals.doubtful = true;
  });
  return rivals;
}

/** The lines among `lines`, every line of one site's list, whose number is not believed, by their index. */
export function numbersNotBelieved(lines: readonly NumberedLine[]): Set<number> {
  const names = lines.map((line) => nameWords(line.name));
  const rivals = lines.map((_, i) => rivalsOf(i, lines, names));
  const inDoubt = rivals.some((one) => one.contradicted);
  return new Set(lines.flatMap((line, i) => (line.refused || (inDoubt && rivals[i].doubtful) ? [i] : [])));
}
