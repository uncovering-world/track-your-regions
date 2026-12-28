import { evaluateInTab } from './tab.mjs';

/**
 * Whether the Chrome a lane launched can draw the product's maps.
 *
 * Headless Chrome offers WebGL only where it finds a renderer for it, and
 * which one it finds changes with the browser and the system under it. Without
 * one the app draws its explanation in place of the map
 * (`src/components/shared/MapUnavailable.tsx`): the page loads, asks for no
 * tile, and would be measured as a page far lighter than the one a visitor
 * gets.
 *
 * Asked before the first page is measured. The question is the app's own: a
 * `webgl2` context (`src/utils/webgl.ts`).
 */
const QUESTION = "Boolean(document.createElement('canvas').getContext('webgl2'))";

export function offersWebGL(port) {
  return evaluateInTab(port, QUESTION);
}
