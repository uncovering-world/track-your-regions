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
  movedMetres: z.number().nullable().describe('How far the marker moved by it, 0 where it stayed; null where the place had none or has none now.'),
  drawn: z.boolean().describe('Whether the place shows an outline now: false after a removal, and after a hand back where no source draws one.'),
}).describe("A curator's word on a place's outline, written.");
export type OutlineAnswered = z.infer<typeof OutlineAnswered>;

export const OutlineStanding = z.strictObject({
  objects: z.array(z.strictObject({
    object: z.string().describe("'way/1155256213', 'Data:Ayutthaya.map'."),
    called: z.string().nullable().describe("What it is called on its map, or what it is where it has no name: 'an unnamed wall'; null where neither is known."),
  })).describe('What the outline was drawn from.'),
  holdsMarker: z.boolean().describe('Whether the marker stands where it does because of the outline: on it, where neither a source nor a curator puts it.'),
}).describe("What a curator is told of a place's outline.");
export type OutlineStanding = z.infer<typeof OutlineStanding>;

export const OutlineRemoval = z.strictObject({
  movesMetres: z.number().nullable().describe('How far the marker moves once the outline is taken off, 0 where it stays; null where it cannot be taken off, or where the place is then shown by its parts.'),
  refusal: z.string().nullable().describe('Why it cannot be taken off, or null.'),
}).describe('What taking the outline off would do. Nothing is kept of it.');
export type OutlineRemoval = z.infer<typeof OutlineRemoval>;
