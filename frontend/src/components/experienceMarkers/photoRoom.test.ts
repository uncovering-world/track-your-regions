import { describe, expect, it } from 'vitest';
import type { MarkerData } from './buildMarkers';
import { type Frame, frameOfGround, inOrder, PHOTO, placePhotos, type Project } from './photoRoom';

/** A street plan of a pixel to a hundred-thousandth of a degree. */
const project: Project = ([lng, lat]) => ({ x: (lng - 12) * 1e5, y: (42 - lat) * 1e5 });
const at = (x: number, y: number) => ({ longitude: 12 + x / 1e5, latitude: 42 - y / 1e5 });

const pin = (id: number, x: number, y: number, more: Partial<Record<'image' | 'extent' | 'location' | 'words', unknown>> = {}) => ({
  id: `${id}-null`, experienceId: id, experienceIds: [id], locationId: null, ...at(x, y),
  experience: { id, name: `Place ${id}`, image_url: more.image === undefined ? `https://upload.wikimedia.org/wikipedia/commons/a/ab/${id}.jpg` : more.image },
  words: more.words ?? { title: `Place ${id}`, under: null, isPart: false }, location: more.location ?? null,
  ...(more.extent ? { ground: { extent: more.extent } } : {}),
}) as unknown as MarkerData;

const PANTHEON = pin(1, 400, 400);
const anywhere = () => true;
const sides = (pins: MarkerData[], isFree: (room: Frame, pin: MarkerData) => boolean = anywhere, was?: ReturnType<typeof placePhotos>) =>
  placePhotos(pins, project, isFree, was).map(photo => [photo.pin.experienceId, photo.side]);

describe('placePhotos', () => {
  it('stands over its dot, and on the next side where a name is in the way', () => {
    expect(sides([PANTHEON])).toEqual([[1, 'above']]);
    // The fountain's name above the Pantheon, and a street's below it.
    const isFree = ({ top, bottom }: Frame) => top > 330 && bottom < 470;
    expect(sides([PANTHEON], isFree)).toEqual([[1, 'right']]);
    expect(sides([PANTHEON], () => false)).toEqual([]);
  });

  it('keeps the side it was on while that is free', () => {
    const was = placePhotos([PANTHEON], project, ({ top }) => top > 330);
    expect(was[0].side).toBe('below');
    expect(sides([PANTHEON], anywhere, was)).toEqual([[1, 'below']]);
  });

  it('gives the better known its room first, and lets no two lie over each other', () => {
    const beside = pin(2, 420, 400);
    expect(sides([PANTHEON, beside])).toEqual([[1, 'above'], [2, 'below']]);
    expect(sides([beside, PANTHEON])).toEqual([[2, 'above'], [1, 'below']]);
  });

  it('stands clear of a house drawn as itself, and on ground too large to stand beside', () => {
    const [{ longitude: west, latitude: north }, { longitude: east, latitude: south }] = [at(350, 340), at(450, 460)];
    const [photo] = placePhotos([pin(1, 400, 400, { extent: [west, south, east, north] })], project, anywhere);
    expect(400 + photo.offset[1] + PHOTO.height / 2).toBeLessThan(340);
    const [{ longitude: left, latitude: top }, { longitude: right, latitude: bottom }] = [at(200, 200), at(600, 600)];
    expect(placePhotos([pin(1, 400, 400, { extent: [left, bottom, right, top] })], project, anywhere)[0]).toMatchObject({ side: 'on', offset: [0, 0] });
  });

  it('shows one picture once, and none for a place without one, placed only roughly, or a part that has only its site’s', () => {
    // The Hofburg and Heldenplatz have one photograph between them.
    const [hofburg, square] = [pin(1, 400, 400, { image: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Heldenplatz.jpg' }), pin(2, 900, 900, { image: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Heldenplatz.jpg' })];
    expect(sides([hofburg, square])).toEqual([[1, 'above']]);
    expect(sides([
      pin(1, 100, 100, { image: null }), pin(2, 400, 400, { location: { approximate: 'whole-minute' } }),
      pin(3, 900, 900, { location: {}, words: { title: 'A part', under: 'Its site', isPart: true } }),
    ])).toEqual([]);
  });
});

describe('frameOfGround', () => {
  it('is the same room on a map turned half round, and a wider one on a map turned by an eighth', () => {
    const [ground, wide] = [[0, 0, 100, 100], 100 * Math.SQRT2];
    const turned = (angle: number): Project => ([x, y]) => ({ x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) });
    const size = ({ left, top, right, bottom }: Frame) => [Math.round(right - left), Math.round(bottom - top)];
    expect([0, Math.PI, Math.PI / 4].map(angle => size(frameOfGround(ground, turned(angle))))).toEqual([[100, 100], [100, 100], [Math.round(wide), Math.round(wide)]]);
  });
});

describe('inOrder', () => {
  it('puts the best known first, and a place outside the list last', () => {
    const pins = [pin(9, 0, 0), pin(2, 0, 0), PANTHEON];
    expect(inOrder(pins, [{ id: 1 }, { id: 2 }]).map(({ experienceId }) => experienceId)).toEqual([1, 2, 9]);
  });
});
