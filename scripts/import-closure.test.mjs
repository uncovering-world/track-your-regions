import { describe, expect, it } from 'vitest';
import { importClosure, resolveSpecifier, specifiersOf } from './import-closure.mjs';

/** A reader over an in-memory tree: a file's text, or null where there is none. */
const tree = (files) => (path) => (path in files ? files[path] : null);

describe('the modules a set of entries reaches (#3224)', () => {
  it('reads every kind of specifier that loads a module, and no type-only one', () => {
    const source = [
      "import { a } from './a.js';",
      "import './side.css';",
      "export { b } from '../b';",
      "export * from './c.js';",
      "import type { T } from './types.js';",
      "export type { U } from './utypes.js';",
      "const Lazy = lazyChunk(() => import('./Lazy').then((m) => m));",
      "import express from 'express';",
    ].join('\n');
    expect(specifiersOf(source).sort()).toEqual(['../b', './Lazy', './a.js', './c.js', './side.css', 'express'].sort());
  });

  it('resolves a .js specifier to its TypeScript source, a bare one to a directory index, and the shared package through its exports', () => {
    const read = tree({ 'src/a.ts': '', 'src/dir/index.tsx': '', 'packages/shared/src/x.ts': '' });
    expect(resolveSpecifier('src/m.ts', './a.js', read, {})).toBe('src/a.ts');
    expect(resolveSpecifier('src/m.ts', './dir', read, {})).toBe('src/dir/index.tsx');
    expect(resolveSpecifier('src/m.ts', '@tyr/shared/x', read, { './x': './src/x.ts' })).toBe('packages/shared/src/x.ts');
    expect(resolveSpecifier('src/m.ts', 'express', read, {})).toBeNull();
    expect(resolveSpecifier('src/m.ts', './missing.js', read, {})).toBeNull();
  });

  it('follows static and lazy imports, and stops at a tree beyond it', () => {
    const read = tree({
      'packages/shared/package.json': JSON.stringify({ exports: { './rule': './src/rule.ts' } }),
      'packages/shared/src/rule.ts': '',
      'app/main.tsx': "import { Map } from './Map';\nconst Admin = lazy(() => import('./admin/Admin'));\nconst Card = lazy(() => import('./Card'));",
      'app/Map.tsx': "import { rule } from '@tyr/shared/rule';\nimport './map.css';",
      'app/map.css': '',
      'app/Card.tsx': '',
      'app/admin/Admin.tsx': "import { only } from './only.js';",
      'app/admin/only.ts': '',
      'app/unused.ts': '',
    });
    const closure = importClosure({ from: ['app/main.tsx'], beyond: ['app/admin/'], read });
    expect([...closure].sort()).toEqual(
      ['app/Card.tsx', 'app/Map.tsx', 'app/main.tsx', 'app/map.css', 'packages/shared/src/rule.ts'].sort(),
    );
    // Without the boundary the admin screen and what only it imports come in.
    expect(importClosure({ from: ['app/main.tsx'], read })).toContain('app/admin/only.ts');
  });

  it('resolves an alias the build declares, and refuses an entry that does not exist', () => {
    const read = tree({ 'web/src/main.tsx': "import { x } from '@/util/x';", 'web/src/util/x.ts': '' });
    expect([...importClosure({ from: ['web/src/main.tsx'], aliases: { '@/': 'web/src/' }, read })].sort())
      .toEqual(['web/src/main.tsx', 'web/src/util/x.ts']);
    // A renamed entry must fail loudly, not stop owing the measurement.
    expect(() => importClosure({ from: ['web/src/gone.tsx'], read })).toThrow(/no such entry: web\/src\/gone\.tsx/);
  });

  it('includes and follows an entry under a beyond tree, but no module it reaches there', () => {
    const read = tree({
      'routes/r.ts': "import { h } from '../controllers/hot.js';\nimport { l } from '../middleware/limit.js';",
      'controllers/hot.ts': "import { s } from './sibling.js';",
      'controllers/sibling.ts': '',
      'middleware/limit.ts': '',
    });
    expect([...importClosure({ from: ['routes/r.ts'], beyond: ['controllers/'], read })].sort())
      .toEqual(['middleware/limit.ts', 'routes/r.ts']);
    expect([...importClosure({ from: ['controllers/hot.ts'], beyond: ['controllers/'], read })].sort())
      .toEqual(['controllers/hot.ts']);
  });

  it('survives an import cycle', () => {
    const read = tree({ 'a.ts': "import './b.js';", 'b.ts': "import './a.js';" });
    expect([...importClosure({ from: ['a.ts'], read })].sort()).toEqual(['a.ts', 'b.ts']);
  });
});
