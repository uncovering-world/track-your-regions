/** What is said of somebody held at a castle, a prison or a camp (#3910), on people of the run of 2027-01-02. */
import { describe, expect, it, vi } from 'vitest';
import type { LifeAct } from '@tyr/shared/commemorates';
import type { CaptivityReading } from '../../jev/captivityQuestion.js';
import { actsInCaptivity, captivityUnread } from './captivity.js';
import type { HomeLife } from './choice.js';
import { homeKey } from './homeText.js';

vi.mock('../../../db/index.js', () => ({ pool: {} }));

const ARTICLE = { place: 'Tower of London', text: 'The castle where she was held.' };
const PASSAGES = { place: 'Tower of London (castle; in London, United Kingdom)', text: 'She was taken to the >>>Tower<<<.' };
const PRISONER: CaptivityReading = { captive: true, free: false };
const BOTH: CaptivityReading = { captive: true, free: true };
const NEVER: CaptivityReading = { captive: false, free: true };

const life = (more: Partial<HomeLife>): HomeLife => ({ person: 'Q1', name: 'Somebody', list: 'world', statements: [], article: null, ...more });
const byBiography = life({ biography: { person: 'Q1', acts: [], passages: PASSAGES } });
const byBoth = life({ article: ARTICLE, biography: { person: 'Q1', acts: [], passages: PASSAGES } });

function said(acts: LifeAct[], of: HomeLife, read: { article?: CaptivityReading; passages?: CaptivityReading }, confines = true): string[] | null {
  const captivity = new Map([
    ...(read.article ? [[homeKey('Q1', ARTICLE), read.article] as const] : []), ...(read.passages ? [[homeKey('Q1', PASSAGES), read.passages] as const] : []),
  ]);
  const place = { item: 'Q62378', titles: {}, tomb: false, museum: false, confines, statements: [] };
  const did = actsInCaptivity({ place, life: of, acts: new Set(acts) }, captivity);
  return did && [...did];
}

describe('what somebody did at a place people are held at', () => {
  it('is being held, and no living or working, for a prisoner: Oscar Wilde at Pentonville, Anne Frank at Bergen-Belsen', () => {
    expect(said(['lived', 'worked'], byBiography, { passages: PRISONER })).toEqual(['held']);
    expect(said(['lived', 'died'], byBiography, { passages: PRISONER })).toEqual(['died', 'held']);
  });

  it('is both for who was also there free, by whichever text: Anne Boleyn at the Tower of London', () => {
    expect(said(['lived'], byBiography, { passages: BOTH })).toEqual(['lived', 'held']);
    expect(said(['lived'], byBoth, { article: PRISONER, passages: NEVER })).toEqual(['lived', 'held']);
  });

  it('stays as it was for who was never held: Henry Kissinger at Camp King, and Victoria at Windsor', () => {
    expect(said(['worked'], byBiography, { passages: NEVER })).toEqual(['worked']);
  });

  it('is not said while a text of theirs was not read for it', () => {
    expect(said(['lived'], byBoth, { article: PRISONER })).toBeNull();
    expect(said(['lived'], byBiography, {})).toBeNull();
  });

  it('is what was read before at any other place, and by a statement alone', () => {
    expect(said(['lived'], byBiography, {}, false)).toEqual(['lived']);
    expect(said(['died'], life({ statements: [{ person: 'Q1', act: 'died', statement: 'Q1$1' }] }), {})).toEqual(['died']);
  });
});

describe('the people left with what they did unsaid', () => {
  const at = (life: HomeLife, confines = true) => ({ place: { item: 'Q62378', titles: {}, tomb: false, museum: false, confines, statements: [] }, lives: [life] });
  const article = homeKey('Q1', ARTICLE);
  const passages = homeKey('Q1', PASSAGES);

  it('are those a text was not read for, once each, and not one already counted for the acts', () => {
    expect(captivityUnread([at(byBiography)], new Map(), new Map())).toBe(1);
    expect(captivityUnread([at(byBoth)], new Map([[passages, PRISONER]]), new Map([[article, {}]]))).toBe(1);
    expect(captivityUnread([at(byBoth)], new Map(), new Map())).toBe(0);
  });

  it('are nobody once every text is read, and nobody at any other place', () => {
    expect(captivityUnread([at(byBiography)], new Map([[passages, PRISONER]]), new Map())).toBe(0);
    expect(captivityUnread([at(byBiography, false)], new Map(), new Map())).toBe(0);
  });
});
