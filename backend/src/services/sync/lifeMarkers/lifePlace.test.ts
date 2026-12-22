import { describe, expect, it } from 'vitest';
import { CURATOR_COMMEMORATION, MAP_SUBJECT, type CommemoratedSubject, type Commemorates, type LifeAct } from '@tyr/shared/commemorates';
import { livesAfter, madeOf, type HeldLifePlace } from './lifePlace.js';

const pelin = (acts?: LifeAct[]): CommemoratedSubject => ({ item: 'Q1', label: 'Elin Pelin', articleUrl: null, ...(acts ? { acts, near: false } : {}) });
const line = (via: Commemorates['via'], ...subjects: CommemoratedSubject[]): Commemorates => ({ via, subjects });
const held = (over: Partial<HeldLifePlace> = {}): HeldLifePlace => ({
  sourceId: 14, name: 'Elin Pelin plaque', nameLocal: { en: 'Elin Pelin plaque', bg: 'Елин Пелин' }, type: 'memorial', keepsName: false, livesClaimed: false, lives: null, ...over,
});

describe('what the lives make of a place (ADR-0281)', () => {
  it('names it and files it under the first act, found under each', () => {
    expect(madeOf(null, [pelin(['died', 'lived'])])).toEqual({ name: 'Elin Pelin: lived and died here', nameLocal: { en: 'Elin Pelin: lived and died here' }, type: 'residence', types: ['residence', 'place-of-death'] });
    expect(madeOf(held(), [pelin([])])).toMatchObject({ name: 'Elin Pelin: spent time here', type: null, types: [] });
  });

  it('keeps a name a curator holds, and files it by the acts all the same', () => {
    expect(madeOf(held({ keepsName: true }), [pelin(['died'])])).toMatchObject({
      name: 'Elin Pelin plaque', nameLocal: { en: 'Elin Pelin plaque', bg: 'Елин Пелин' }, type: 'place-of-death',
    });
  });

  it('keeps both where a curator says the place marks nobody', () => {
    expect(madeOf(held({ type: 'residence' }), [])).toMatchObject({ name: 'Elin Pelin plaque', type: 'residence' });
  });

  it('reads a curator’s own list, or the acts held where the run read none', () => {
    const read = line(MAP_SUBJECT, pelin(['died']));
    expect(livesAfter(held({ livesClaimed: true, lives: line(CURATOR_COMMEMORATION, pelin(['lived'])) }), read)).toEqual([pelin(['lived'])]);
    expect(livesAfter(held({ lives: line(MAP_SUBJECT, pelin(['lived'])) }), read)).toEqual([pelin(['died'])]);
    expect(livesAfter(held({ lives: line(MAP_SUBJECT, pelin(['lived'])) }), line(MAP_SUBJECT, pelin()))).toEqual([pelin(['lived'])]);
    expect(livesAfter(null, line(MAP_SUBJECT, pelin()))).toEqual([pelin()]);
  });
});
