/**
 * What the rows of a region's list are drawn with, for the ones on screen (#3718).
 * GET /api/experiences/cards?ids=4120,88213
 *
 * Europe's list is five thousand places, and a screen shows some twenty. The
 * lines, the pictures' addresses and their credits were 220 of its 500 kB, so
 * the list says of most places only that there is a picture, and the web asks
 * here for the rows it comes to.
 *
 * The same to every caller, and never more than a reader is offered: a place
 * nobody is shown is left out of the answer, not refused.
 */

import type { z } from 'zod/v4';
import type { PlaceCardsResponse } from '../../api/responses/placeCards.js';
import { pool } from '../../db/index.js';
import { TODAY } from '../../db/readDays.js';
import { placeShownSql } from '../../db/membership.js';
import type { placeCardsQuerySchema } from '../../types/index.js';
import { creditOf, listedCreditOf, type ExperienceListRow } from './experienceAnswerRows.js';

export async function getPlaceCards(
  { query: { ids } }: { query: z.output<typeof placeCardsQuerySchema> },
): Promise<PlaceCardsResponse> {
  const { rows } = await pool.query<Pick<ExperienceListRow, 'id' | 'subtitle' | 'image_url' | 'image_credit'>>(
    `SELECT e.id, e.subtitle, e.image_url, e.metadata->'imageCredit' AS image_credit
       FROM experiences e
      WHERE e.id = ANY($1::int[]) AND ${placeShownSql('e', TODAY)}`,
    [ids],
  );
  return {
    cards: rows.map(({ id, subtitle, image_url, image_credit }) => ({
      id, subtitle, image_url, image_credit: listedCreditOf(creditOf(image_credit), image_url),
    })),
  };
}
