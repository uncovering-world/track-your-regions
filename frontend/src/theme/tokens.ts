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
  /** The land under the streets, and what a contrast on the map is measured against. */
  land: string;
  sea: string;
  river: string;
  /** The line round the sea and the lakes, where the ground is relief: as `draw.py` inks it further off. */
  shore: string;
  wood: string;
  /** The built-up land of a town, its buildings and their edge, and the streets between them. */
  town: string;
  building: string;
  buildingEdge: string;
  road: string;
  /** A region the traveller has been to: the watercolour laid over it, its edge, and its name on that. */
  wash: string;
  been: string;
  beenName: string;
  beenHalo: string;
  /** The region on screen, and what the pointer is on. */
  ink: string;
  /** Every other region's edge and faint fill. */
  border: string;
  /** A region's name, a water's, a mountain range's or a plain's, and the thin glow that parts each from the relief. */
  name: string;
  water: string;
  shape: string;
  halo: string;
  /** Where places are dense, from few to many: madder, which neither a visit nor the sea is drawn in. */
  heat: readonly [string, string, string, string, string, string];
  /** What is round the globe. */
  space: string;
}

/** The colours of the traveller's map, over the ground `ATLAS_MAP_STYLES` draws in each theme. */
export const MAP: Record<'light' | 'dark', MapTokens> = {
  light: {
    land: '#eeead4', sea: '#c3dce0', river: '#7fb0c0', shore: '#5e8e9e', wood: '#cddbb0', town: '#e6d8bd', building: '#cfb691', buildingEdge: '#a98b66', road: '#fbf7ea',
    wash: '#8f9669', been: '#696f49', beenName: '#40452a', beenHalo: '#e0e0c2', ink: '#2a2620', border: '#9a634b', name: '#45261a', water: '#1f6480', shape: '#574e3e', halo: '#f1ead4', space: '#e9eeeb',
    heat: ['#eadbb9', '#e5c8a3', '#dbaf8b', '#cb9274', '#b6715c', '#964c44'],
  },
  dark: {
    land: '#2d3a35', sea: '#1b3b47', river: '#3d7385', shore: '#54757e', wood: '#2f4a3c', town: '#46473f', building: '#6a6557', buildingEdge: '#8a8371', road: '#5d5b50',
    wash: '#949b70', been: '#a9ae88', beenName: '#e6e8d2', beenHalo: '#3a4132', ink: '#f0ede2', border: '#b39a80', name: '#ecdcc0', water: '#93bfca', shape: '#c4bca6', halo: '#26332f', space: '#141d22',
    heat: ['#3f4239', '#544a3b', '#6f563f', '#8f6846', '#b48152', '#dba567'],
  },
};

/**
 * The line round the one place that is open. On the map only, one at a time,
 * and one value for both themes, which reads on either ground.
 */
export const OPEN_PLACE = '#cb6147';
/** The pale line on either side of it, as a pin's white ring: what tells the open place without its red. */
export const OPEN_CASING = '#fffaf0';

/**
 * A place on the map: ink, and green once the traveller has been. One value for both themes, since
 * every pin stands on a white ring of its own; the green is lighter than a visited region's, so
 * the two states are told apart at a pin's size and a pin is told from the land under it.
 */
export const PIN = { place: '#20241f', been: '#2e9b57' } as const;

/** A town's circle over a country (`TownCircles.tsx`): the madder an atlas keeps for towns, with an edge of the map's paper. */
export const TOWN: Record<'light' | 'dark', { fill: string; edge: string }> = {
  light: { fill: '#9c4536', edge: '#fbf3df' },
  dark: { fill: '#d98a6c', edge: '#26332f' },
};

/** A small dot over a country (`leadingPins`): there, and behind the ink. */
export const SPECK = '#7d8079';

/**
 * A place drawn as its own outline or line (`groundLayers.ts`): brown, as an atlas draws a town,
 * green once the traveller has been, and a street from close by in ochre. The brown and the green
 * are near in lightness, so a visited place is also drawn with a thicker line.
 */
export const GROUND: Record<'light' | 'dark', { place: string; street: string; been: string }> = {
  light: { place: '#6e4a26', street: '#c98f3a', been: '#237d46' },
  dark: { place: '#f0d9a8', street: '#c79a4d', been: '#5fbd7c' },
};

/** The ring round the place under the pointer, read on either ground. */
export const HOVERED_PLACE = '#5787a2';
