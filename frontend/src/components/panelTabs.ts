import type { Region } from '../types';

/** What the panel lists of a region: the regions under it, its places, or the works in them. */
export type PanelTab = 'regions' | 'places' | 'works';

/** Whether there are regions under it to list. One read off a tile may not say yet, and is taken to have some. */
export const hasRegions = (region: Region): boolean => region.hasSubregions !== false;
