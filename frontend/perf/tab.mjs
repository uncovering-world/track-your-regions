/**
 * Asks the Chrome a lane launched one question over the DevTools protocol, in
 * a tab of its own that is closed again: `expression` is evaluated on a blank
 * page and its value handed back.
 */
export async function evaluateInTab(port, expression) {
  const devtools = `http://127.0.0.1:${port}/json`;
  const tab = await (await fetch(`${devtools}/new?about:blank`, { method: 'PUT' })).json();
  try {
    return await evaluate(tab.webSocketDebuggerUrl, expression);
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
      const value = result?.result?.value;
      if (value === undefined || result.exceptionDetails) reject(new Error(`Chrome gave no answer to a question of the lane's: ${error?.message ?? data}`));
      else resolve(value);
      socket.close();
    };
  });
}
