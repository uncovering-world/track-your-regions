import { defineConfig, type PluginOption } from 'vitest/config';
import react from '@vitejs/plugin-react';
import compression from 'compression';
import { readFileSync } from 'node:fs';
import path from 'path';

/**
 * `vite preview` sends the built assets uncompressed - 2.8 MB for the entry
 * chunk where any static host or CDN would send its gzip (about 790 kB).
 * Lighthouse's simulated throttling works from transfer size, so a
 * performance budget measured against raw bytes would ratchet on a number no
 * visitor ever downloads. Only the preview server is touched: the dev server
 * serves unbundled modules and is not what the performance lane measures.
 */
function previewCompression(): PluginOption {
  return {
    name: 'preview-compression',
    configurePreviewServer(server) {
      server.middlewares.use(compression());
    },
  };
}

/**
 * The dev server's tab says what it is. Its numbers are not the product's -
 * unbundled modules, HMR, no compression - and the performance lane refuses
 * to measure it; a person looking at a tab should not need devtools to know
 * which shape they have open. `vite build` and `vite preview` leave the
 * title alone, so the built page a visitor gets is unchanged.
 */
function devServerTitle(): PluginOption {
  return {
    name: 'dev-server-title',
    apply: 'serve',
    transformIndexHtml: (html) =>
      html.replace('<title>Track Your Regions</title>', '<title>Track Your Regions (dev server)</title>'),
  };
}

/**
 * A new module of the shared rules package (ADR-0065) is a new subpath in its
 * package.json `exports`, and the dev server reads that map once, at start:
 * a pull that adds one leaves every page that imports it blank until the
 * server restarts (#1706). So a change of that manifest restarts it.
 */
function sharedExportsRestart(): PluginOption {
  const manifest = path.resolve(__dirname, '../packages/shared/package.json');
  return {
    name: 'shared-exports-restart',
    apply: 'serve',
    configureServer(server) {
      server.watcher.add(manifest);
      const onManifest = (file: string) => {
        if (file === manifest) void server.restart();
      };
      server.watcher.on('change', onManifest);
      server.watcher.on('add', onManifest);
    },
  };
}

/**
 * The first letters of the published sum of a file of the ground (`martin/`), for its tiles' address. The tile
 * server lets a browser draw a tile it holds before it asks for a newer one, so with one address for every
 * release a map would be pieced together from two after each.
 */
function sumOf(sums: string, file: string): string {
  const line = sums.split('\n').find(one => one.endsWith(` ${file}`));
  if (!line) throw new Error(`martin/ holds no sum of ${file}`);
  return line.slice(0, 12);
}

const NAMES_SUMS = readFileSync(path.resolve(__dirname, '../martin/names/names.sha256'), 'utf8');
const RELIEF_SUMS = readFileSync(path.resolve(__dirname, '../martin/ground/ground.sha256'), 'utf8');

const MAPLIBRE = /node_modules[\\/]maplibre-gl[\\/]/;
const STYLESHEET = /\.css(\?|$)/;
/** The map screen's map, a chunk of its own beside the shell (`MainDisplay`). */
const REGION_MAP = /[\\/]components[\\/]RegionMapVT\.tsx$/;
/** The circles of the towns and the photographs by the streets, which only the map asks for, once it is there: what they share with it is the map's own. */
const LATER_ON_THE_MAP = /[\\/]experienceMarkers[\\/](?:TownCircles|PlacePhotos)\.tsx$/;
/** The page of an open place, code of its own that is fetched once a region is open (`placePageAhead`). */
const OPEN_PLACE = /[\\/]place[\\/]OpenPlace\.tsx$/;
/** The parts of an open place and the works that left it, fetched where a place has them: what they share with its page is the page's own. */
const LATER_IN_A_PLACE = /[\\/](?:place[\\/]parts\.ts|shared[\\/]LeftWork\.tsx)$/;
/**
 * What is imported file by file: this app's own modules, the icons and the
 * map's React bindings. A package read through its index is left out, since the
 * index imports all of it and the walk below would find every part shared.
 */
const ONE_BY_ONE = /(?:^(?!.*node_modules))|node_modules[\\/](?:@mui[\\/]icons-material|@vis\.gl|react-map-gl)[\\/]/;
const ICON = /node_modules[\\/]@mui[\\/]icons-material[\\/]/;

interface ModuleGraph {
  getModuleInfo(id: string): { isEntry: boolean; importers: string[]; dynamicImporters: string[] } | null;
}

/**
 * The modules a page asks for by themselves, the entry and the lazy screens,
 * that import this one by static imports: a walk up its importers.
 */
function askedForBy(id: string, graph: ModuleGraph): { module: string; isEntry: boolean }[] {
  const seen = new Set([id]);
  const waiting = [id];
  const found: { module: string; isEntry: boolean }[] = [];
  for (const module of waiting) {
    const info = graph.getModuleInfo(module);
    if (!info) continue;
    if (info.isEntry || info.dynamicImporters.length > 0) found.push({ module, isEntry: info.isEntry });
    for (const importer of info.importers) {
      if (seen.has(importer)) continue;
      seen.add(importer);
      waiting.push(importer);
    }
  }
  return found;
}

/** The reads and the small functions: `src/hooks`, `src/api`, `src/utils`. */
const READ_OR_HELPER = /[\\/]src[\\/](?:hooks|api|utils)[\\/]/;

/** Whether the map screen's map and another screen, the shell included, both import the module. A read or a helper the shell, the map and an open place all use is the shell's. */
function sharedWithTheMap(id: string, graph: ModuleGraph): boolean {
  const by = askedForBy(id, graph).filter(one => !LATER_ON_THE_MAP.test(one.module));
  const theShells = READ_OR_HELPER.test(id) && by.some(one => one.isEntry) && by.some(one => OPEN_PLACE.test(one.module));
  return by.length > 1 && by.some(one => REGION_MAP.test(one.module)) && !theShells;
}

/** Whether an open place and another lazy screen both import the module, and the shell does not: what the shell needs is loaded with it. */
function sharedWithAPlace(id: string, graph: ModuleGraph): boolean {
  const by = askedForBy(id, graph).filter(one => !LATER_IN_A_PLACE.test(one.module));
  return by.length > 1 && by.some(one => OPEN_PLACE.test(one.module)) && !by.some(one => one.isEntry);
}

/** Whether only an open place, and what it fetches later, import the module. */
function ownOfAPlace(id: string, graph: ModuleGraph): boolean {
  const by = askedForBy(id, graph).filter(one => !LATER_IN_A_PLACE.test(one.module));
  return by.length === 1 && OPEN_PLACE.test(by[0].module);
}

export default defineConfig({
  define: {
    __GROUND_SUMS__: JSON.stringify({
      names: sumOf(NAMES_SUMS, 'names.mbtiles'),
      light: sumOf(RELIEF_SUMS, 'light.mbtiles'),
      dark: sumOf(RELIEF_SUMS, 'dark.mbtiles'),
    }),
  },
  plugins: [react(), previewCompression(), devServerTitle(), sharedExportsRestart()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    host: true,
    // Vite rejects any request whose Host header isn't localhost-like
    // (DNS-rebinding protection). The e2e container's browser reaches this
    // server over the Docker Compose network as "frontend" (its compose
    // service name, the same in every stack this file serves), not as
    // localhost, so that name must be explicitly allowed or every request
    // - including the initial page load - gets HTTP 403 "Blocked request".
    // Not reachable from outside the compose network, so this doesn't widen
    // real exposure.
    allowedHosts: ['frontend'],
    // The rules both sides apply are a linked package outside this root
    // (packages/shared, ADR-0065), and Vite serves a file outside its
    // allow-list as 403. This root and that package, nothing wider: the
    // backend tree stays unreachable from the dev server.
    fs: {
      allow: [path.resolve(__dirname), path.resolve(__dirname, '../packages/shared')],
    },
  },
  preview: {
    // Same port and host rule as the dev server: the test stack's frontend
    // container answers on 5173 as "frontend" in both modes, so the backend's
    // CORS origin and the browser's URLs are the same whichever one is up.
    port: 5173,
    host: true,
    allowedHosts: ['frontend'],
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // The map library keeps a file of its own, cached across releases and
            // budgeted by name (`frontend/package.json` → `size-limit`).
            { name: 'maplibre-gl', test: id => MAPLIBRE.test(id) && !STYLESHEET.test(id), priority: 2 },
            // The code the shell shares with a lazy screen is one chunk. Left to
            // itself, Rolldown groups a module by the set of entries that reach
            // it, so a lazy screen that uses part of a shared chunk cuts that
            // chunk in two, and the shell, which needs both halves at startup,
            // pays a request and the compression lost across the cut for each
            // screen added. Every module here is one the shell imports statically
            // (`$initial`) and a lazy screen imports too (`minShareCount`), so a
            // visitor loads it at startup either way; the shell's own modules
            // stay in the entry chunk, and a screen's code and what only lazy
            // screens share stay automatic. A captured module brings its own
            // imports along (`includeDependenciesRecursively`), which keeps the
            // chunks acyclic and is why `@turf/helpers`, whose functions the
            // shell never calls, is in it. Stylesheets stay out, so the page
            // keeps its one stylesheet in its order.
            { name: 'startup', tags: ['$initial'], minShareCount: 2, priority: 1, test: id => !STYLESHEET.test(id) },
            // What the map screen's map shares with another lazy screen is one
            // chunk beside it. The map is asked for on the screen most visits
            // open, and the curator's screens draw maps too: left automatic, each
            // module they share is a small file and a request of its own (#3658).
            { debugName: 'map-shared', name: (id, graph) => (sharedWithTheMap(id, graph) ? 'map-shared' : null), priority: 1, test: id => ONE_BY_ONE.test(id) && !STYLESHEET.test(id) },
            // The same for the page of an open place, whose cards and credits the
            // works' window and the curator's screens use too: left
            // automatic, a region's page asks for a small file per shared module.
            { debugName: 'place-shared', name: (id, graph) => (sharedWithAPlace(id, graph) ? 'place-shared' : null), priority: 1, includeDependenciesRecursively: false, test: id => ONE_BY_ONE.test(id) && !STYLESHEET.test(id) },
            // What only that page imports, and the parts it fetches later, is the page's one file.
            { debugName: 'place-page', name: (id, graph) => (ownOfAPlace(id, graph) ? 'place-page' : null), priority: 1, includeDependenciesRecursively: false, test: id => ONE_BY_ONE.test(id) && !STYLESHEET.test(id) },
            // The icons only lazy screens share: a few hundred bytes each, and
            // left automatic a file and a request each.
            { name: 'icons', test: ICON, minShareCount: 2, priority: 0 },
          ],
        },
      },
    },
  },
  test: {
    // ADR-0093: happy-dom, which builds a document for less than jsdom did. It
    // has no layout, WebGL or workers either, and a spec that works around one
    // of those says which.
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    // A spec's ceiling, above the three seconds one wait is given
    // (`asyncUtilTimeout`, src/test/setup.ts): a spec that waits for a dialog to
    // fill and then for its submit spends several of those waits, and under the
    // full unit lane the default five seconds cut them off mid-flight (#1239).
    // A spec that truly hangs still fails, at fifteen.
    testTimeout: 15_000,
    // Worker threads rather than child processes: each spec file still gets a
    // fresh module graph and environment, at less cost per file. No spec here
    // needs a process of its own — none changes directory, exits, spawns or
    // loads a native module, which is what forks are for (#1377).
    pool: 'threads',
    // Node has a `localStorage` of its own from 25 on, undefined unless it is given
    // a file, and it stands in the way of happy-dom's. Off, a spec has the
    // browser's, on every Node `engines` allows.
    execArgv: ['--no-experimental-webstorage'],
    // perf/ holds the performance lane's runner; its budget evaluator is the
    // one piece of it worth a unit test, and it is plain ESM. tests/ holds the
    // same for the E2E lane: the Playwright specs there are `*.spec.ts` and
    // are driven by Playwright, while `*.test.mjs` is the report parser that
    // decides what a run means (scripts/playwright-summary.mjs), which is
    // testable without a browser.
    include: ['src/**/*.test.{ts,tsx}', 'perf/**/*.test.mjs', 'tests/**/*.test.mjs'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.d.ts', 'src/main.tsx', 'src/vite-env.d.ts'],
    },
  },
});
