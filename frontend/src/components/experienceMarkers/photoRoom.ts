/**
 * Where a place's photograph finds room on the map by the streets (ADR-0353 decision 4): beside its dot or its
 * house, on the first side where it covers nothing a traveller reads. The best known place asks first.
 */

import { extractImageUrl } from '../../utils/imageUrl';
import { pointPicture } from '../../utils/pointPicture';
import type { MarkerData } from './buildMarkers';

/** From here a street is as wide as a finger, and houses stand apart. */
export const PHOTOS_FROM = 16;
/** A photograph, its paper edge included, in pixels. */
export const PHOTO = { width: 92, height: 70 } as const;
/** From the edge of what it shows to the photograph, with the corner of paper that points there. */
const GAP = 8;
/** The least room between two photographs, and round one. */
const AIR = 4;
const DOT = 7;
/** Ground drawn larger than this either way has its photograph on it, since no side of it is near. */
const LARGE = 170;

export type Side = 'above' | 'below' | 'right' | 'left' | 'on';
const SIDES: readonly Side[] = ['above', 'below', 'right', 'left'];

/** On the screen, in pixels. */
export interface Frame { left: number; top: number; right: number; bottom: number }
interface Spot { x: number; y: number }
export type Project = (at: [longitude: number, latitude: number]) => Spot;

/** A photograph that has its room: `offset` leads from the place's point to the photograph's middle. */
export interface PhotoShown { pin: MarkerData; url: string; side: Side; offset: [number, number] }

/** The picture a pin may show: its own. A part without one would show the whole site's, which is not what stands there. */
export function photoOf(pin: MarkerData): string | null {
  const { imageUrl, pictureOfObject } = pointPicture(pin.experience, pin.location);
  if (pin.location?.approximate || (pictureOfObject && pin.words.isPart)) return null;
  return extractImageUrl(imageUrl);
}

export const isLarge = ({ left, top, right, bottom }: Frame) => right - left > LARGE || bottom - top > LARGE;

/** What a ground takes up on the screen, from all four of its corners: the map may be turned. */
export function frameOfGround([west, south, east, north]: readonly number[], project: Project): Frame {
  const corners = [project([west, north]), project([east, north]), project([east, south]), project([west, south])];
  const [xs, ys] = [corners.map(({ x }) => x), corners.map(({ y }) => y)];
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

/** What a pin's place takes up on the screen: its dot, and its ground where it has one. */
export function frameOf({ longitude, latitude, ground }: MarkerData, project: Project): Frame {
  const { x, y } = project([longitude, latitude]);
  const dot = { left: x - DOT, top: y - DOT, right: x + DOT, bottom: y + DOT };
  if (!ground) return dot;
  const { left, top, right, bottom } = frameOfGround(ground.extent, project);
  return { left: Math.min(dot.left, left), top: Math.min(dot.top, top), right: Math.max(dot.right, right), bottom: Math.max(dot.bottom, bottom) };
}

/** The middle of a photograph on a side of its place. */
function middleOn(side: Side, { x, y }: Spot, frame: Frame): Spot {
  switch (side) {
    case 'above': return { x, y: frame.top - GAP - PHOTO.height / 2 };
    case 'below': return { x, y: frame.bottom + GAP + PHOTO.height / 2 };
    case 'right': return { x: frame.right + GAP + PHOTO.width / 2, y };
    case 'left': return { x: frame.left - GAP - PHOTO.width / 2, y };
    case 'on': return { x, y };
  }
}

const roomOf = ({ x, y }: Spot): Frame => ({
  left: x - PHOTO.width / 2 - AIR, top: y - PHOTO.height / 2 - AIR, right: x + PHOTO.width / 2 + AIR, bottom: y + PHOTO.height / 2 + AIR,
});
const meet = (a: Frame, b: Frame) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * The photographs there is room for. `isFree` says whether a photograph of a pin would cover nothing in a frame.
 * One shown already keeps its side while that is free, so a photograph does not hop about as the map is moved.
 */
export function placePhotos(
  pins: readonly MarkerData[], project: Project, isFree: (room: Frame, pin: MarkerData) => boolean, was: readonly PhotoShown[] = [],
): PhotoShown[] {
  const before = new Map(was.map(({ pin, side }) => [pin.id, side]));
  const taken: Frame[] = [];
  const shown = new Set<string>();
  return pins.flatMap((pin) => {
    const url = photoOf(pin);
    if (!url || shown.has(url)) return [];
    const point = project([pin.longitude, pin.latitude]);
    const frame = frameOf(pin, project);
    const sides = isLarge(frame) ? ['on' as const] : [before.get(pin.id), ...SIDES].filter(side => side && side !== 'on') as Side[];
    for (const side of sides) {
      const middle = middleOn(side, point, frame);
      const room = roomOf(middle);
      if (taken.some(other => meet(other, room)) || !isFree(room, pin)) continue;
      taken.push(room);
      shown.add(url);
      return [{ pin, url, side, offset: [Math.round(middle.x - point.x), Math.round(middle.y - point.y)] }];
    }
    return [];
  });
}

/** The best known first, as the list has them. */
export function inOrder(pins: readonly MarkerData[], bestFirst: readonly { id: number }[]): MarkerData[] {
  const rank = new Map(bestFirst.map((place, index) => [place.id, index]));
  const rankOf = (pin: MarkerData) => Math.min(...pin.experienceIds.map(id => rank.get(id) ?? bestFirst.length));
  return pins.map(pin => ({ pin, rank: rankOf(pin) })).sort((a, b) => a.rank - b.rank).map(({ pin }) => pin);
}
