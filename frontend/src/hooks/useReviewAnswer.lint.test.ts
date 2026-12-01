// @vitest-environment node
/**
 * The lint that holds every answer on the review page and in the curate dialog to
 * `useReviewAnswer` (#2718), against the web app's own `eslint.config.mjs`: a `useMutation`
 * there is named, the hook passes, and a screen outside those surfaces is not reached.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';

const cwd = decodeURIComponent(new URL('../..', import.meta.url).pathname);
const eslint = new ESLint({ cwd });

const OWN = "import { useMutation } from '@tanstack/react-query';\nexport const x = useMutation;\n";
const HOOK = "import { useReviewAnswer } from '../../hooks/useReviewAnswer';\nexport const x = useReviewAnswer;\n";

/** The restricted-import findings for one snippet, linted as the file named. */
async function named(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter(message => message.ruleId === 'no-restricted-imports').map(message => message.message);
}

describe('the answer lint', () => {
  beforeAll(async () => { await named('export const x = 1;\n', 'src/lint-fixture.ts'); }, 60000);

  it.each([
    'src/components/curation/AnyCard.tsx',
    'src/components/curation/crowding/AnyWindow.tsx',
    'src/components/shared/CurationDialog.tsx',
    'src/components/shared/CurationHistory.tsx',
    'src/components/shared/SiteFindQuestions.tsx',
  ])('names a useMutation of its own in %s', async (filePath) => {
    const found = await named(OWN, filePath);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('useReviewAnswer');
  });

  it('lets an answer through the hook pass', async () => {
    expect(await named(HOOK, 'src/components/curation/AnyCard.tsx')).toEqual([]);
  });

  it('keeps the icon and admin-client rules on those files', async () => {
    expect(await named("import { Delete } from '@mui/icons-material';\nexport const x = Delete;\n",
      'src/components/curation/AnyCard.tsx')).toHaveLength(1);
  });

  it('does not reach a screen that is not an answer surface, nor a spec', async () => {
    expect(await named(OWN, 'src/components/admin/AnyPanel.tsx')).toEqual([]);
    expect(await named(OWN, 'src/components/curation/AnyCard.test.tsx')).toEqual([]);
  });
});
