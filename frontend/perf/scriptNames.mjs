/**
 * Says which source file a script of a long frame comes from. The browser gives
 * a place in a built file, where every name is one letter; the build's source
 * map leads back to the source where one is served beside the file
 * (`vite build --sourcemap`). Without one the built file is named.
 */
import { SourceMap } from 'node:module';

/** A minified package keeps its code in its first few lines, under the licence. */
const SHIPPED_IN = 6;

export function createScriptNames() {
  const files = new Map();

  function nameOf({ url, at, name, invoker }) {
    if (!url) return invoker || 'the browser itself';
    const file = files.get(url);
    const entry = file?.map && at >= 0 ? file.map.findEntry(...placeOf(file.text, at)) : undefined;
    const by = invoker ? ` (${calledBy(invoker)})` : '';
    if (!entry?.originalSource) return [url.split('/').at(-1), name].filter(Boolean).join(' ') + by;
    // A package that ships as one long line has no line worth naming.
    const line = entry.originalLine < SHIPPED_IN ? '' : `:${entry.originalLine + 1}`;
    return `${shortened(entry.originalSource)}${line}${by}`;
  }

  /** Reads the files the scripts of these long frames come from, each once. */
  nameOf.read = async (longFrames) => {
    const urls = longFrames.flatMap(({ scripts }) => scripts.map(({ url }) => url));
    for (const url of new Set(urls)) {
      if (/^https?:.*\.js$/.test(url) && !files.has(url)) files.set(url, await readBuilt(url));
    }
  };
  return nameOf;
}

/** What called the script, without the address a promise's or a script's own invoker carries. */
function calledBy(invoker) {
  return invoker.replace(/https?:\/\/\S*\/([^/\s]+)/, '$1');
}

/** A built file with its source map; without the map where none is served. */
async function readBuilt(url) {
  const text = await (await fetch(url)).text();
  const answer = await fetch(`${url}.map`);
  // A server of a one-page app answers a missing file with the page.
  if (!answer.ok || !/json|octet/.test(answer.headers.get('content-type') ?? 'json')) return { text, map: null };
  return { text, map: new SourceMap(await answer.json()) };
}

/** The line and the column, both from nought, of the `at`-th character. */
export function placeOf(text, at) {
  const before = text.slice(0, at);
  const line = before.split('\n').length - 1;
  return [line, at - (before.lastIndexOf('\n') + 1)];
}

/** `../../node_modules/maplibre-gl/dist/x.js` becomes `maplibre-gl/dist/x.js`, `../../src/hooks/x.ts` `src/hooks/x.ts`. */
export function shortened(source) {
  const inPackage = source.split('node_modules/');
  if (inPackage.length > 1) return inPackage.at(-1);
  return source.split('/').filter((part) => part !== '.' && part !== '..').join('/');
}
