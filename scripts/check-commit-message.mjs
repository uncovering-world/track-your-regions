#!/usr/bin/env node
/**
 * A commit message that links a Claude session is refused (#3190).
 *
 *   node scripts/check-commit-message.mjs <message file>
 *
 * Run by the commit-msg hook in `scripts/git-hooks/`, which the root
 * `npm install` points git at. Nothing the branch publishes links a Claude
 * session (CLAUDE.md § Mandatory Pre-Commit Checks), yet Claude Code's own
 * attribution reminder asks for a `Claude-Session:` trailer on every commit, so
 * the rule is held by the hook rather than left to each session to recall.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * What links a session: the trailer (git allows space before its colon, and
 * reads an indented line as the previous trailer's continuation), and a
 * session URL with its id wherever it stands. A mention of the URL's shape, as
 * CLAUDE.md writes it (`session_…`), carries no id and links nothing.
 *
 * The whole message is read, the diff `git commit --verbose` shows below its
 * scissors line included. A diff line starts with `+`, `-` or a space, so it
 * never starts the trailer; a session URL on an added line would be published by
 * the file just the same, while one on a removed or context line is the file's
 * past, and a commit that removes a leaked URL is the cleanup, not the leak.
 * A line counts as the diff only below a `diff --git` header that follows the
 * scissors line: a `git commit -m` message that keeps a literal scissors line
 * keeps every line of it, and a URL there is read. Such a message that also
 * spells a `diff --git` header is the one shape that passes a removed line.
 */
const TRAILER = /^Claude-Session\s*:/i;
const SESSION_URL = /claude\.ai\/code\/session_[a-z0-9]/i;

/** The scissors line `git commit --verbose` writes above its diff, behind whatever comment prefix git uses. */
const SCISSORS = / -+ >8 -+$/;

/** The lines of a commit message that link a Claude session. */
export function sessionLinks(message) {
  let below = false;
  let inDiff = false;
  return String(message)
    .split('\n')
    .filter((line) => {
      if (SCISSORS.test(line)) below = true;
      else if (below && line.startsWith('diff --git ')) inDiff = true;
      const pastOfAFile = inDiff && /^[- ]/.test(line);
      return TRAILER.test(line) || (!pastOfAFile && SESSION_URL.test(line));
    });
}

function main(file) {
  if (!file) {
    console.error('usage: check-commit-message.mjs <message file>');
    return 2;
  }
  const found = sessionLinks(readFileSync(file, 'utf8'));
  if (found.length === 0) return 0;
  console.error('A commit message never links a Claude session (CLAUDE.md § Mandatory Pre-Commit Checks).');
  console.error('Remove these lines and commit again:');
  for (const line of found) console.error(`  ${line.trim()}`);
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv[2]));
