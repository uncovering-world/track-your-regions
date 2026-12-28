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

const RENDERER = `(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const named = gl.getExtension('WEBGL_debug_renderer_info');
  return gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
})()`;

/** What draws the maps in this browser, by its own name, and whether that is a program on the processor rather than a graphics chip. */
export async function rendererOf(port) {
  const name = await evaluateInTab(port, RENDERER);
  return { name, isSoftware: /swiftshader|llvmpipe|softpipe|basic render/i.test(name) };
}
