import { describe, expect, it } from 'vitest';
import { kindOfObject } from './outlineObjectNames.js';

describe('what an object with no name is (#3883)', () => {
  it.each<[Record<string, string>, string | null]>([
    [{ historic: 'archaeological_site', archaeological_site: 'settlement' }, 'archaeological site'],
    [{ building: 'yes', barrier: 'wall' }, 'wall'],
    [{ historic: 'yes', building: 'church' }, 'church'],
    [{ building: 'yes' }, 'building'],
    [{ historic: 'yes' }, 'historic place'],
    [{ heritage: '1', type: 'multipolygon' }, null],
    [{ tourism: 'Come and see! http://a.example' }, null],
  ])('of %j is %s', (tags, kind) => {
    expect(kindOfObject(tags)).toBe(kind);
  });
});
