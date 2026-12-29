/**
 * One place's picture and its credit, for the world map's hover card (#927).
 *
 * The world layer's points carry no picture: a URL and a credit per point
 * across the viewport would be most of the marker read, and the picture is the
 * object's, shared by every place of a serial site. Measured on the development
 * catalogue on 2026-11-04, a central-European box holds 2,564 objects with a
 * picture, about 315 characters of URL and credit each: some 800 kB before
 * compression beside a 33 kB marker read. So the card asks for the one object
 * the pointer rests on, here, and the marker read does not grow.
 *
 * The card is on one pin, and a serial site's part has a picture of its
 * own (ADR-0156): the Church of the Intercession on the Nerl is not its site's
 * montage. So the read names the pin's place too (`placeId`) and answers its
 * own picture beside the object's, by the rule every pin read uses
 * (`pinPictureSql`); the web picks between them with `pointPicture`, as a
 * region's card does, and says when the picture is the whole site's.
 *
 * A place is a part only where the object shows it as one of its places: the
 * object's own pin is the object (Timbuktu), so it answers no part, and the
 * card shows the place's picture without calling it the whole site's.
 *
 * A stranger reads only what a reader is offered (`readableByIdSql`, as the
 * object's other reads): a refused or unread place answers 404, and a point
 * the object does not show a reader answers no part.
 */

import type { z } from 'zod/v4';
import type { ExperiencePicture } from '../../api/responses/experiences.js';
import type { experiencePictureQuerySchema, idParamSchema } from '../../types/index.js';
import { pool } from '../../db/index.js';
import { readableByIdSql } from '../../db/readerPredicates.js';
import { pinPictureSql, placePinsSql } from '../../db/placePins.js';
import { notFound } from '../../middleware/errorHandler.js';
import { firstLifeOf } from './personPortraits.js';

type Picture = Omit<ExperiencePicture, 'part' | 'life'>;

export async function getExperiencePicture(
  { params: { id }, query: { placeId } }: {
    params: z.output<typeof idParamSchema>;
    query: z.output<typeof experiencePictureQuerySchema>;
  },
): Promise<ExperiencePicture> {
  const result = await pool.query<Picture>(
    `SELECT e.image_url, e.metadata->'imageCredit' AS image_credit
       FROM experiences e
      WHERE e.id = $1 AND ${readableByIdSql('false')}`,
    [id],
  );
  const row = result.rows[0];
  if (!row) throw notFound('Experience not found');
  return {
    image_url: row.image_url ?? null,
    image_credit: row.image_credit ?? null,
    life: await firstLifeOf(id),
    part: placeId === undefined || placeId === id ? null : await partPicture(id, placeId),
  };
}

/** The part's own picture, where the object shows a reader that place among its places. */
async function partPicture(objectId: number, placeId: number): Promise<Picture | null> {
  const result = await pool.query<Picture>(
    `SELECT ${pinPictureSql('lf')}
       FROM ${placePinsSql()} pp
       JOIN experiences lf ON lf.id = pp.pin_id
      WHERE pp.place_id = $1 AND pp.pin_id = $2`,
    [objectId, placeId],
  );
  const part = result.rows[0];
  return part ? { image_url: part.image_url ?? null, image_credit: part.image_credit ?? null } : null;
}
