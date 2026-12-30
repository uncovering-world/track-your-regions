/**
 * What a curator's correction of a place's outline answers (#2471, ADR-0354):
 * the outline an object draws, before it is kept, and the word once written.
 */

import { z } from 'zod/v4';
import { AnchorPoint, MultiPolygon } from './experiences.js';
import { ShownOutline } from './placeOutline.js';

export const OutlinePreview = z.strictObject({
  origin: ShownOutline.shape.origin,
  object: z.string().describe("The object, as it would be kept: 'way/1155256213', 'Data:Ayutthaya.map'."),
  name: z.string().nullable().describe('What its service calls it, in English where it can; null where it has no name.'),
  licence: ShownOutline.shape.licence,
  areaKm2: z.number(),
  distanceKm: z.number().nullable().describe("How far the outline is from the place's coordinate, 0 where it holds it; null for a place with none."),
  pin: AnchorPoint.nullable().describe('That coordinate, [lng, lat]: of an area that stands on its outline, the point its records give.'),
  geometry: MultiPolygon.describe('The outline, simplified past 5,000 vertices.'),
}).describe('The outline a curator named, read and not yet kept.');
export type OutlinePreview = z.infer<typeof OutlinePreview>;

export const OutlineAnswered = z.strictObject({
  placeId: z.number().int(),
  drawn: z.boolean().describe('Whether the place shows an outline now: false after a removal, and after a hand back where no source draws one.'),
}).describe("A curator's word on a place's outline, written.");
export type OutlineAnswered = z.infer<typeof OutlineAnswered>;
