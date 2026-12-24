/**
 * A place's outline is drawn in the colour of its kind, refined by its type only
 * for World Heritage (#814): no place takes another kind's colour.
 */

import { describe, it, expect } from 'vitest';
import { experienceColor } from './kindColors';

const WORLD_HERITAGE = 1;
const PUBLIC_ART = 3;
const ARCHAEOLOGY = 5;
/** Every kind `db/init/` seeds but World Heritage, by id. */
const OTHER_KINDS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

describe('experienceColor', () => {
  it('never lends a kind another kind\'s colour, nor the one of a kind it does not know', () => {
    const colours = [
      ...['cultural', 'natural', 'mixed'].map(type => experienceColor(WORLD_HERITAGE, type)),
      ...OTHER_KINDS.map(kind => experienceColor(kind, null)),
      experienceColor(99, null),
    ];
    expect(new Set(colours).size).toBe(colours.length);
    expect(experienceColor(undefined, null)).toBe(experienceColor(99, null));
  });

  it('gives a kind one colour whatever the type: a dig and the museum that shows its finds', () => {
    expect(experienceColor(ARCHAEOLOGY, 'site')).toBe(experienceColor(ARCHAEOLOGY, 'museum'));
    expect(experienceColor(PUBLIC_ART, 'fountain')).toBe(experienceColor(PUBLIC_ART, 'sculpture'));
  });

  it('reads a World Heritage site with no type as a cultural one', () => {
    expect(experienceColor(WORLD_HERITAGE, null)).toBe(experienceColor(WORLD_HERITAGE, 'cultural'));
  });

  it('lets a type name its kind where no kind id came with it', () => {
    expect(experienceColor(undefined, 'natural')).toBe(experienceColor(WORLD_HERITAGE, 'natural'));
  });
});
