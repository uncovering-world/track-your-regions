import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { backendSrc } from '../../testSupport/repoFile.js';

/**
 * Every paid model call goes through one of three doors (#2930), and each
 * asks the AI spending limit before it sends anything
 * (`assertWithinSpendingLimit`): `chatCompletion` for OpenAI's chat, the web
 * search in `openaiShared.ts` and Claude's half of the dedication pair in
 * `leadDedicationModels.ts`. A module that called the SDK itself would spend
 * past the limit, with its own timeout and no usage row, as the vision match
 * and the import's AI match did; this is the grep that keeps a fourth door from
 * opening. A new door joins `DOORS` and asks the limit in the same change.
 */

const DOORS = [
  join('services', 'ai', 'chatCompletion.ts'),
  join('services', 'ai', 'openaiShared.ts'),
  join('services', 'ai', 'leadDedicationModels.ts'),
];

/** A request to OpenAI's chat or Responses API, or to Anthropic's Messages API, however its client is named. */
const SDK_CALL = /\.(?:completions|responses|messages)\.create\(/;

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- recursion from a literal root inside this package
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) found.push(full);
  }
  return found;
}

describe('the doors a paid model call goes through', () => {
  const files = sourceFiles(backendSrc);

  it('scans the whole backend source tree', () => {
    expect(files.length).toBeGreaterThan(300);
  });

  it('are the only modules that call a model\'s SDK', () => {
    const callers = files
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- a path the walker above found under the package
      .filter(file => SDK_CALL.test(readFileSync(file, 'utf8')))
      .map(file => relative(backendSrc, file))
      .sort();
    expect(callers).toEqual([...DOORS].sort());
  });

  it('each ask the spending limit', () => {
    // That each asks it before the call is sent is the doors' own specs': a refused call sends nothing.
    for (const door of DOORS) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- one of the three literal paths above
      expect(readFileSync(join(backendSrc, door), 'utf8'), door).toContain('assertWithinSpendingLimit()');
    }
  });
});
