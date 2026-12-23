/**
 * The ranking of the kinds the catalogue lacks (ADR-0307), as a command and a gate.
 *
 *   npm run kinds:rank                     fail where the committed file is not what the lists give, and say what moved
 *   npm run kinds:rank -- --write          write db/catalogue-coverage/missing-kinds.md
 *   npm run kinds:rank -- --since <ref>    what moved since this branch left <ref>
 *
 * The gate holds the file's text, not the lists' bytes: a corrected coordinate
 * or note moves nothing and turns nothing red.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RANKING_FILE, kindMoves, movesInWords, rankedKinds } from '@tyr/shared/missingKinds';
import { findRepoRoot } from '../db/repoRoot.js';
import { defaultCoverageDir, readCoverageFiles } from '../services/catalogueCoverage/files.js';
import { rankMissingKinds, renderMissingKinds } from '../services/catalogueCoverage/missingKinds.js';

const FOLLOW_UP = 'Then run `/coverage-check kinds`: the issues of these kinds follow the ranking (docs/tech/catalogue-coverage.md § The order of the missing kinds).';

// eslint-disable-next-line sonarjs/no-os-command-from-path -- a developer's command run by hand, and git is wherever their machine keeps it
const git = (root: string, args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

/** The ranking where this branch left `ref`, so that what `ref` gained since is not told as the branch's; nothing where there was none. */
function rankingAt(root: string, ref: string): string {
  // A misspelt name is an error here, and never an empty ranking.
  const commit = git(root, ['merge-base', '--', ref, 'HEAD']).trim();
  const listed = git(root, ['ls-tree', '--name-only', commit, '--', RANKING_FILE]);
  return listed.trim() === '' ? '' : git(root, ['show', `${commit}:${RANKING_FILE}`]);
}

/** What the command says, and whether it fails. */
export function staleness(held: string, now: string): string[] {
  if (held === now) return [];
  const moves = movesInWords(kindMoves(rankedKinds(held), rankedKinds(now)));
  return [
    `${RANKING_FILE} is not what the survey lists and the register give. Run npm run kinds:rank -- --write and commit it.`,
    ...(moves.length > 0 ? [...moves.map(move => `  ${move}`), FOLLOW_UP] : ['  No kind changed its place: only counts, examples or issues did.']),
  ];
}

function main(args: string[]): void {
  const root = findRepoRoot();
  const file = join(root, RANKING_FILE);
  const now = renderMissingKinds(rankMissingKinds(readCoverageFiles(defaultCoverageDir())));

  if (args.includes('--write')) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's root and a name the shared module spells
    writeFileSync(file, now);
    console.log(`wrote ${RANKING_FILE}`);
    return;
  }
  if (args.includes('--since')) {
    const ref = args[args.indexOf('--since') + 1];
    if (!ref) throw new Error('--since needs a commit or a branch');
    const moves = movesInWords(kindMoves(rankedKinds(rankingAt(root, ref)), rankedKinds(now)));
    console.log(moves.length > 0 ? moves.join('\n') : `No kind changed its place since ${ref}.`);
    return;
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- same
  const stale = staleness(existsSync(file) ? readFileSync(file, 'utf8') : '', now);
  if (stale.length > 0) {
    console.error(stale.join('\n'));
    process.exit(1);
  }
  console.log('the ranking of the missing kinds is what the lists give');
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
