/**
 * The photos of Commons a run gives the places its source names no picture of
 * (#3463, ADR-0337): Famous people's markers and Famous people's houses read
 * them here alike. The rule is `placePhoto.ts`'s and the photos are the kept
 * copy's (`photoStore.ts`); their credits a run asks Commons for, since the copy
 * holds none, and a photo whose credit names nobody is not written.
 *
 * A place that shows any other picture is offered none: a curator's own, the
 * view a curator chose, or another source's, as the picture of the World
 * Heritage site a house also is. Nor is a photo a curator refused for the place.
 * A house another kind reads by the same Wikidata item is offered none either:
 * every record of an item takes what a run reads of it (ADR-0085), so the photo
 * would stand as the item's picture, and the other kind's run, which finds none
 * on the item, would ask a curator whether to take it off.
 *
 * The copy is cut around places with no picture, so a place given one is held to
 * by a mark on its record (`record_rule_reads.photo`): by it the next build looks
 * around the place again (`commonsFiles/sought.ts`), and a run that finds the
 * place not looked for leaves the photo it holds.
 */

import { pool } from '../../../db/index.js';
import { claimedSql } from '../../../db/claims.js';
import { MEMBERSHIPS, sourcePlacesSql } from '../../../db/membership.js';
import type { ExperiencesRow, RecordRuleReadsRow } from '../../../db/schema.generated.js';
import { SUBJECT_LINE_FIELDS } from '@tyr/shared/commemorates';
import { readFamousPeople, type ListedPerson } from '../../famousPeople/people.js';
import { creditNames, creditToWrite, type ImageCredit, type StoredCredit } from '../imageCredit.js';
import type { PlacePhotosTally } from '../types.js';
import { namesOfPeople } from './personNames.js';
import { pictureOfFile } from './photoLives.js';
import { photoOfPlace } from './placePhoto.js';
import { photosBeside } from './photoStore.js';

/** A place a run writes without a picture: its id in the source, the point the source gives, and the items of its people. */
export interface WithoutPicture {
  ref: string;
  lon: number;
  lat: number;
  people: readonly string[];
}

/** A photo as a run writes it: its title on Commons, and its address. */
export interface PlacePhoto {
  file: string;
  imageUrl: string;
}

/** The photos of a run's places by their id in the source, and how many the copy was not looked through for. */
export interface PlacePhotos {
  byRef: ReadonlyMap<string, PlacePhoto>;
  unread: number;
}

export const NO_PLACE_PHOTOS: PlacePhotos = { byRef: new Map(), unread: 0 };

/** What the catalogue holds of a place a source knows. */
interface HeldPlace {
  ref: string;
  /** Its name in the copy's list of points. */
  sought: string;
  lon: number | null;
  lat: number | null;
  /** The point its source gave at the last run. */
  reported_lon: number | null;
  reported_lat: number | null;
  image_url: ExperiencesRow['image_url'];
  /** Whether its picture is a curator's, or the view of another source a curator chose. */
  chosen: boolean;
  /** Whether another kind reads the place by the same item. */
  shared: boolean;
  /** The photo of the copy it was given. */
  photo: RecordRuleReadsRow['photo'];
  /** The addresses of the pictures a curator refused for it. */
  refused: string[];
  /** The people a curator named of it, where the list is theirs. */
  people: string[] | null;
}

async function heldPlaces(sourceId: number, refs: readonly string[]): Promise<Map<string, HeldPlace>> {
  const { rows } = await pool.query<HeldPlace>(
    `SELECT m.external_id AS ref, 'place/' || e.id AS sought, ST_X(e.pin) AS lon, ST_Y(e.pin) AS lat,
            ST_X(m.reported_location) AS reported_lon, ST_Y(m.reported_location) AS reported_lat, e.image_url,
            ${claimedSql('e', 'image_url')} OR EXISTS (
              SELECT 1 FROM experience_view_choices c
               WHERE c.experience_id = e.id AND c.field = 'imageUrl' AND c.chosen_membership_id <> m.id) AS chosen,
            EXISTS (SELECT 1 FROM ${MEMBERSHIPS} o
                     WHERE o.experience_id = e.id AND o.id <> m.id AND o.kind_id IS NOT NULL AND o.external_id = m.external_id) AS shared,
            r.photo,
            ARRAY(SELECT d.value #>> '{}' FROM experience_held_decisions d
                   WHERE d.experience_id = e.id AND d.record_id IS NULL AND d.treasure_id IS NULL
                     AND d.field = 'imageUrl' AND d.answer = 'refused') AS refused,
            CASE WHEN ${claimedSql('e', SUBJECT_LINE_FIELDS.commemorates)} THEN ARRAY(
              SELECT s.item FROM experience_subjects s
               WHERE s.experience_id = e.id AND s.line = 'commemorates' AND s.item IS NOT NULL) END AS people
       FROM ${sourcePlacesSql('e', 'm')}
       LEFT JOIN record_rule_reads r ON r.record_id = m.id
      WHERE m.source_id = $1 AND m.external_id = ANY($2::text[])`,
    [sourceId, refs],
  );
  return new Map(rows.map(row => [row.ref, row]));
}

/** The place's photos, where the copy was looked through for where it stands; undefined where it was not. */
function photosOf<P>({ ref, lon, lat }: WithoutPicture, held: HeldPlace | undefined, beside: ReadonlyMap<string, P>): P | undefined {
  // A place that moved since the last run is written at another point than the one looked around.
  const stands = held?.reported_lon === lon && held.reported_lat === lat;
  return beside.get(ref) ?? (held && stands ? beside.get(held.sought) : undefined);
}

/** Whether the place is to be given no photo: it shows a picture that is none of the copy's, or another kind reads its item. */
const takesNone = ({ image_url, chosen, shared, photo }: HeldPlace): boolean =>
  chosen || shared || (image_url !== null && (photo === null || image_url !== pictureOfFile(photo)));

/** The photos the copy holds for the places a run of `sourceId` writes without a picture. */
export async function photosOfPlaces(sourceId: number, places: readonly WithoutPicture[]): Promise<PlacePhotos> {
  const held = await heldPlaces(sourceId, places.map(({ ref }) => ref));
  const open = places.filter(({ ref }) => {
    const place = held.get(ref);
    return place === undefined || !takesNone(place);
  });
  const beside = await photosBeside(open.flatMap((place) => {
    const known = held.get(place.ref);
    const own = { ref: place.ref, lon: place.lon, lat: place.lat };
    return known && known.lon !== null && known.lat !== null ? [own, { ref: known.sought, lon: known.lon, lat: known.lat }] : [own];
  }));
  const listed = readFamousPeople();
  const peopleOf = (place: WithoutPicture): ListedPerson[] =>
    (held.get(place.ref)?.people ?? place.people).flatMap(item => listed.get(item) ?? []);
  const names = await namesOfPeople(open.flatMap(peopleOf));
  const byRef = new Map<string, PlacePhoto>();
  let unread = 0;
  for (const place of open) {
    const known = held.get(place.ref);
    const photos = photosOf(place, known, beside);
    if (!photos) unread += 1;
    const file = photos
      ? photoOfPlace(
        peopleOf(place).map(({ wikidata, name }) => names.get(wikidata) ?? [name]),
        photos.filter(photo => !known?.refused.includes(pictureOfFile(photo.file) ?? '')),
      )
      : known?.photo ?? null;
    const imageUrl = file === null ? null : pictureOfFile(file);
    if (file !== null && imageUrl !== null) byRef.set(place.ref, { file, imageUrl });
  }
  return { byRef, unread };
}

/**
 * A picture with its credit, or neither: a file may be gone from Commons, and a
 * picture whose author nobody could name is not shown (ADR-0043), so the link to
 * the file's page is no credit here. The credit the place already holds for the
 * file stands where Commons did not answer.
 */
export function creditedPicture(
  { imageUrl }: { imageUrl: string | null }, credits: ReadonlyMap<string, ImageCredit>, stored: StoredCredit | undefined,
): { imageUrl: string | null; credit: { imageCredit?: ImageCredit | null } } {
  const credit = creditToWrite(imageUrl === null ? undefined : credits.get(imageUrl), stored, imageUrl);
  // A curator's own picture keeps its credit, and is not the run's to weigh.
  if (stored?.imageClaimed) return { imageUrl, credit };
  return credit.imageCredit && creditNames(credit.imageCredit) ? { imageUrl, credit } : { imageUrl: null, credit: {} };
}

/** What the run made of those photos once their credits are read, for its closing line. */
export function placePhotosTally(
  { byRef, unread }: PlacePhotos, credits: ReadonlyMap<string, ImageCredit>, stored: ReadonlyMap<string, StoredCredit>,
): PlacePhotosTally {
  const given = [...byRef].filter(([ref, photo]) => creditedPicture(photo, credits, stored.get(ref)).imageUrl !== null).length;
  return { given, unread };
}
