import { describe, expect, it } from 'vitest';
import { partOfPin } from './partOfPin';

describe('partOfPin', () => {
  const struve = [{ id: 11, name: 'Tartu' }, { id: 12, name: 'Hammerfest' }];
  const maman = [{ id: 21, name: 'Bilbao' }, { id: 22, name: 'Ottawa' }, { id: 23, name: 'London' }, { id: 24, name: 'Minato' }];

  it("opens the station a pin of a whole stands for, with the whole's card", () => {
    expect(partOfPin(struve, 12, false)).toEqual({ id: 12, name: 'Hammerfest' });
  });

  it('opens the work itself from a pin of any of its casts, never the cast on its own', () => {
    expect(partOfPin(maman, 21, true)).toBeNull();
  });

  it("selects a museum from its one pin, and opens nothing for a place the object no longer shows", () => {
    expect(partOfPin([{ id: 31, name: 'Louvre' }], 31, false)).toBeNull();
    expect(partOfPin(struve, 99, false)).toBeNull();
  });
});
