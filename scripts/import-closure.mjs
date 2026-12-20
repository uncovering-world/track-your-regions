/**
 * The modules a set of entry modules reaches through their imports (#3224):
 * what the hand-run perf measurements read, so that a change outside it owes
 * neither of them (`PERF_LOCAL` in `scripts/gates.mjs`).
 *
 * The closure is computed from the source each time, never kept as a list: a
 * hot handler that starts importing a module brings that module in with no
 * edit here. It follows a relative specifier (`./x.js`, `../y`), one through an
 * alias the build declares (`@/` for `frontend/src/`) and the shared package's
 * (`@tyr/shared/<module>`, through its `exports`), statically and through
 * `import()`, and stops at an imported module under one of the `beyond` trees,
 * the screens a visitor never loads. An entry that does not exist is an error,
 * not an empty closure: a renamed entry would otherwise stop owing the
 * measurement without a word. A specifier of a package from `node_modules`
 * is the manifest's to answer for, not the graph's. A type-only import is left
 * out, since it loads nothing.
 *
 * Pure apart from the reader it is given: `read(path)` returns a file's text or
 * null when there is no such file. Paths are repository-relative.
 */

import { posix } from 'node:path';

/** The extensions a module of the trees may carry, in the order a specifier without one is tried. */
const MODULE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs'];

/**
 * Every specifier a module loads: `import … from '…'`, a bare `import '…'`,
 * `export … from '…'` and `import('…')`. `import type` and `export type` load
 * nothing and are skipped.
 */
const SPECIFIERS = [
  /\b(?:import|export)\s+(?!type\s)(?:[\w*{}\s,$]+?\s+from\s+)?['"]([^'"]+)['"]/g,
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
];

export function specifiersOf(source) {
  const found = new Set();
  for (const pattern of SPECIFIERS) {
    for (const [, specifier] of source.matchAll(pattern)) found.add(specifier);
  }
  return [...found];
}

/**
 * The module a specifier names, or null when it names none in the repository.
 * TypeScript sources import each other with the `.js` the compiler emits, so a
 * `.js` specifier is tried as `.ts` and `.tsx` first; one with no extension is
 * tried with each, then as a directory's `index`.
 */
export function resolveSpecifier(from, specifier, read, sharedExports, aliases = {}) {
  if (specifier.startsWith('@tyr/shared/')) {
    const target = sharedExports[`./${specifier.slice('@tyr/shared/'.length)}`];
    return target ? posix.join('packages/shared', target) : null;
  }
  const alias = Object.keys(aliases).find((prefix) => specifier.startsWith(prefix));
  if (alias === undefined && !specifier.startsWith('.')) return null;
  const base = alias === undefined
    ? posix.normalize(posix.join(posix.dirname(from), specifier))
    : posix.normalize(posix.join(aliases[alias], specifier.slice(alias.length)));
  const stem = base.replace(/\.(?:js|jsx|mjs)$/, '');
  const candidates = [
    ...MODULE_EXTENSIONS.map((ext) => stem + ext),
    base,
    ...MODULE_EXTENSIONS.map((ext) => posix.join(base, `index${ext}`)),
  ];
  return candidates.find((path) => read(path) !== null) ?? null;
}

/** The shared package's `exports`, which `@tyr/shared/<module>` resolves through. */
export function sharedExportsOf(read) {
  const manifest = read('packages/shared/package.json');
  return manifest ? JSON.parse(manifest).exports ?? {} : {};
}

/**
 * The repository paths the entries reach, the entries included. An imported
 * module under a `beyond` tree is neither included nor followed (an entry is
 * always both); a file that is not code (a stylesheet, a JSON document) is
 * included and not followed. `aliases` maps a specifier prefix to the tree it
 * names.
 */
export function importClosure({ from, beyond = [], aliases = {}, read }) {
  const missing = from.filter((path) => read(path) === null);
  if (missing.length) throw new Error(`import-closure: no such entry: ${missing.join(', ')}`);
  const sharedExports = sharedExportsOf(read);
  const outside = (path) => beyond.some((tree) => path.startsWith(tree));
  const seen = new Set();
  const queue = [...from];
  const entries = new Set(from);
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path) || (!entries.has(path) && outside(path))) continue;
    const source = read(path);
    if (source === null) continue;
    seen.add(path);
    if (!MODULE_EXTENSIONS.some((ext) => path.endsWith(ext))) continue;
    for (const specifier of specifiersOf(source)) {
      const target = resolveSpecifier(path, specifier, read, sharedExports, aliases);
      if (target !== null) queue.push(target);
    }
  }
  return seen;
}
