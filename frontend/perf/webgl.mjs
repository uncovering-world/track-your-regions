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
 * Asked over the DevTools protocol, in a tab of its own that is closed again,
 * before the first page is measured. The question is the app's own: a `webgl2`
 * context (`src/utils/webgl.ts`).
 */
const QUESTION = "Boolean(document.createElement('canvas').getContext('webgl2'))";

export async function offersWebGL(port) {
  const devtools = `http://127.0.0.1:${port}/json`;
  const tab = await (await fetch(`${devtools}/new?about:blank`, { method: 'PUT' })).json();
  try {
    return await evaluate(tab.webSocketDebuggerUrl, QUESTION);
  } finally {
    await fetch(`${devtools}/close/${tab.id}`);
  }
}

function evaluate(address, expression) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(address);
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    socket.onerror = () => reject(new Error(`Chrome did not answer at ${address}`));
    socket.onclose = () => reject(new Error(`Chrome closed ${address} without an answer`));
    socket.onmessage = ({ data }) => {
      const { id, result, error } = JSON.parse(data);
      if (id !== 1) return;
      if (typeof result?.result?.value === 'boolean') resolve(result.result.value);
      else reject(new Error(`Chrome could not say whether it offers WebGL: ${error?.message ?? data}`));
      socket.close();
    };
  });
}
