/**
 * The colours of the interface, each by what it means and in both themes
 * (ADR-0314). A component takes one from the theme (`success.main`,
 * `background.shade100`) or, for a map layer, from `MAP`; it never spells a
 * colour of its own.
 *
 * Every text colour reads at 4.5:1 or better on the surfaces it is meant for,
 * and an edge that says something (a field, an empty tick, the focus ring) at
 * 3:1; `tokens.test.ts` holds both.
 */

export interface Tokens {
  /** Behind panels, on a page that has no map. */
  ground: string;
  /** The list, the open place, a page's content. */
  panel: string;
  /** What opens over the page: a menu, a dialog, a hover card. */
  raised: string;
  /** A quiet band inside a panel, a row under the pointer. */
  wash: string;
  /** The chosen item in a side menu, a pressed quiet button. */
  washStrong: string;
  /** Rules between rows. */
  line: string;
  /** The edge of a quiet button: faint, since its words name it. */
  controlLine: string;
  /** The edge of a text field or an empty tick, which is all there is to see. */
  fieldLine: string;
  /** Text, and the fill of a screen's one main button. */
  ink: string;
  inkHover: string;
  /** Second lines, hints, table heads. */
  inkSoft: string;
  /** The words of a control that cannot be used now, and nothing a person needs to read. */
  inkFaint: string;
  /** The ring round what the keyboard is on. */
  focus: string;
  /** "I was here", and nothing else. */
  been: string;
  beenHover: string;
  onBeen: string;
  /** Behind words that say something went well, badly or needs a look: `ink` and `inkSoft` read on each. */
  beenTint: string;
  error: string;
  onError: string;
  errorTint: string;
  warning: string;
  warningTint: string;
  info: string;
  infoTint: string;
  /** The word New, and only that; the tint is what it stands on. */
  fresh: string;
  freshTint: string;
}

/**
 * Under a white mark that stands on a photograph, in both themes: a photograph is as bright by night.
 * White reads on it at 3:1 over a white picture (`tokens.test.ts`).
 */
export const PHOTO_SCRIM = 'rgba(20, 30, 34, 0.55)';

export const LIGHT: Tokens = {
  ground: '#f5f5f1',
  panel: '#ffffff',
  raised: '#ffffff',
  wash: '#f3f3ee',
  washStrong: '#e8e9e2',
  line: '#e3e3dc',
  controlLine: '#cfcabc',
  fieldLine: '#8a887c',
  ink: '#20241f',
  inkHover: '#3a4038',
  inkSoft: '#5a6056',
  inkFaint: '#8c9087',
  focus: '#2a6288',
  been: '#276b42',
  beenHover: '#1f5635',
  onBeen: '#ffffff',
  beenTint: '#e3ece6',
  error: '#b3261e',
  onError: '#ffffff',
  errorTint: '#f5e3e2',
  warning: '#7f4c00',
  warningTint: '#eee8de',
  info: '#2f5d7c',
  infoTint: '#e4eaee',
  fresh: '#76550f',
  freshTint: '#f5ecd3',
};

export const DARK: Tokens = {
  ground: '#10191f',
  panel: '#172229',
  raised: '#1f2d36',
  wash: '#212e36',
  washStrong: '#2b3a43',
  line: '#2c3a42',
  controlLine: '#46535a',
  fieldLine: '#7b8890',
  ink: '#f0ede2',
  inkHover: '#d9d6cb',
  inkSoft: '#a9b0ab',
  inkFaint: '#7c8580',
  focus: '#8fc1e3',
  been: '#93c795',
  beenHover: '#aad6ab',
  onBeen: '#14231a',
  beenTint: '#2b3c3a',
  error: '#f2a59b',
  onError: '#2a0f0c',
  errorTint: '#3a373b',
  warning: '#e7be73',
  warningTint: '#383b35',
  info: '#9cc3dc',
  infoTint: '#2c3c46',
  fresh: '#d7b25a',
  freshTint: '#332d1b',
};

export interface MapTokens {
  /** What shows through the faded street tiles, and tints them. */
  land: string;
  /** A region the traveller has been to: its fill and its edge. */
  been: string;
  /** The region on screen, and what the pointer is on. */
  ink: string;
  /** Every other region's edge and faint fill. */
  border: string;
  /** Where places are dense, from few to many: madder, which neither a visit nor the sea is drawn in. */
  heat: readonly [string, string, string, string, string, string];
}

/** The colours of the region layers, over the street tiles as `CALM_MAP_STYLES` draws them in each theme. */
export const MAP: Record<'light' | 'dark', MapTokens> = {
  light: { land: '#f2f0e9', been: '#2b8550', ink: '#20241f', border: '#8a887c',
    heat: ['#eadbb9', '#e5c8a3', '#dbaf8b', '#cb9274', '#b6715c', '#964c44'] },
  dark: { land: '#16242e', been: '#7cc48a', ink: '#f0ede2', border: '#7b8890',
    heat: ['#3f4239', '#544a3b', '#6f563f', '#8f6846', '#b48152', '#dba567'] },
};

/**
 * The line round the one place that is open. On the map only, one at a time,
 * and one value for both themes, which reads on either ground.
 */
export const OPEN_PLACE = '#c0563f';

/**
 * A place on the map: ink, and green once the traveller has been. One value for both themes, since
 * every pin stands on a white ring of its own; the green is lighter than a visited region's, so
 * the two states are told apart at a pin's size and a pin is told from the land under it.
 */
export const PIN = { place: '#20241f', been: '#2e9b57' } as const;

/** One of a crowded country's lesser-known places, until the map comes closer (`leadingPins`): there, and behind the ink. */
export const SPECK = '#7d8079';

/**
 * A place drawn as its own outline or line, which has no ring to stand on and so takes the ground's
 * colours. The two are three to one apart in lightness in either theme, as a pin's are, so a reader
 * who sees no green still tells them; a street, drawn half through, is told by its width as well.
 */
export const GROUND: Record<'light' | 'dark', { place: string; been: string }> = {
  light: { place: '#20241f', been: '#2e9b57' },
  dark: { place: '#f0ede2', been: '#2e9b57' },
};

/** The ring round the place under the pointer, read on either ground. */
export const HOVERED_PLACE = '#4f7f99';
