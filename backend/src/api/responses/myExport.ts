/**
 * What a traveller downloads as their own data (#591, ADR-0066): the body of
 * `GET /api/users/me/export`, which `frontend/src/api/myExport.ts` calls.
 *
 * A file a person keeps and another tool reads, so everything in it is named
 * rather than numbered, and its shape carries a version. `docs/tech/data-export.md`
 * describes every field and what is left out.
 */

import { MAPS_APPS } from '@tyr/shared/preferences';
import { REGION_VISIT_HOWS } from '@tyr/shared/visits';
import { z } from 'zod/v4';

const moment = z.iso.datetime({ offset: true });
const tripDate = z.string().regex(/^\d{4}(?:-\d\d){0,2}$/).nullable().describe(
  'When, as precisely as the traveller gave it: 2015, 2019-03 or 2022-08-14; null for a trip whose date they do not remember.',
);
const credit = z.string().nullable().describe(
  'Whose work the name or the coordinate is taken from, where its licence asks to be named: "© OpenStreetMap contributors" for a coordinate read off an outline or a line.',
);
const within = z.array(z.string()).describe('The names of the regions above it, from the top of its world view down.');

/** What every visit carries, whatever it is on. */
const visit = {
  markedAt: moment.describe('When the tick was made, not when the traveller was there: that is a trip\'s.'),
  notes: z.string().nullable(),
  rating: z.number().int().nullable().describe('1 to 5.'),
};
const trips = z.array(z.strictObject({ date: tripDate })).describe('Newest first, a trip with no date last.');

export const ExportedVisit = z.discriminatedUnion('on', [
  z.strictObject({
    on: z.literal('place'),
    name: z.string(),
    partOf: z.string().nullable().describe('The site or the work it is a part of: Struve Geodetic Arc for one of its stations.'),
    kinds: z.array(z.string()).describe('The kinds it is listed under today; empty for a part listed under its site.'),
    latitude: z.number().nullable().describe('Null for a site that stands only at its parts.'),
    longitude: z.number().nullable(),
    wikidata: z.string().nullable().describe('Its Wikidata item, by which another tool can match it.'),
    worldHeritage: z.string().nullable().describe('Its number on the World Heritage List, or its component number there.'),
    credit,
    ...visit,
    trips,
  }),
  z.strictObject({
    on: z.literal('work'),
    name: z.string(),
    makers: z.array(z.string()),
    makersByAttribution: z.array(z.string()).describe('Those of the makers who are named by attribution alone.'),
    wikidata: z.string(),
    ...visit,
    trips: z.array(z.strictObject({
      date: tripDate,
      seenAt: z.string().nullable().describe('The place it was seen at; null where the trip names none.'),
    })).describe('Newest first, a trip with no date last.'),
  }),
  z.strictObject({
    on: z.literal('region'),
    name: z.string(),
    within,
    worldView: z.string(),
    how: z.enum(REGION_VISIT_HOWS).describe(
      'counted: the tick counts as this region visited. somewhere: the region holds others and the tick does not say which.'
      + ' closed: the region no longer exists.',
    ),
    movedFrom: z.string().nullable().describe('The region the tick stood on before an edit of the world view moved it.'),
    credit,
    ...visit,
    trips,
  }),
]).describe('One tick of the traveller\'s, on a place, on a work seen or on a region.');
export type ExportedVisit = z.infer<typeof ExportedVisit>;

export const ExportedWorldView = z.strictObject({
  worldView: z.string(),
  credit,
  regions: z.array(z.strictObject({
    name: z.string(),
    within,
    how: z.enum(['counted', 'somewhere']),
  })).describe('In name order under each region above.'),
}).describe('The regions of one world view the traveller\'s visits paint, as its map shows them.');
export type ExportedWorldView = z.infer<typeof ExportedWorldView>;

export const MyExport = z.strictObject({
  format: z.literal('track-your-regions-export'),
  version: z.literal(1),
  exportedAt: moment,
  notIncluded: z.array(z.string()).describe('What the file leaves out on purpose, in words.'),
  account: z.strictObject({
    name: z.string().nullable(),
    email: z.string().nullable(),
    signsInWith: z.array(z.string()),
    memberSince: moment.nullable(),
    settings: z.strictObject({
      mapsApp: z.enum(MAPS_APPS).nullable().describe('Null asks each time.'),
      readingLanguages: z.array(z.string()).nullable().describe('First choice first; null reads the browser\'s.'),
    }),
  }),
  visits: z.array(ExportedVisit).describe('Newest tick first.'),
  regionsVisited: z.array(ExportedWorldView).describe(
    'Read from the visits above for each world view the traveller may open, and kept here for convenience. A view they paint nothing in is not listed.',
  ),
}).describe('Everything the signed-in traveller recorded, by name (#591).');
export type MyExport = z.infer<typeof MyExport>;
