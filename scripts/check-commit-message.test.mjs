import { describe, expect, it } from 'vitest';

import { sessionLinks } from './check-commit-message.mjs';

// Assembled, so that this file holds no session URL of its own.
const SESSION_URL = ['https://claude.ai', 'code', 'session_EXAMPLE'].join('/');
const BODY = 'back: Read a museum\'s founding as its beginning.\n\nCloses #3105\n\nSigned-off-by: A Developer <dev@example.org>\n';

describe('a commit message that links a Claude session', () => {
  it('lets a message with a model trailer through', () => {
    expect(sessionLinks(`${BODY}Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n`)).toEqual([]);
  });

  it('refuses the session trailer', () => {
    const trailer = `Claude-Session: ${SESSION_URL}`;
    expect(sessionLinks(`${BODY}${trailer}\n`)).toEqual([trailer]);
  });

  it('refuses the trailer whatever its case', () => {
    expect(sessionLinks(`${BODY}claude-session: abc\n`)).toEqual(['claude-session: abc']);
  });

  it('refuses a session URL in the body', () => {
    const line = `Worked out in ${SESSION_URL}.`;
    expect(sessionLinks(`${BODY}${line}\n`)).toEqual([line]);
  });

  it('refuses the trailer with a space before its colon', () => {
    expect(sessionLinks(`${BODY}Claude-Session : abc\n`)).toEqual(['Claude-Session : abc']);
  });

  it("reads the verbose diff below git's scissors line without mistaking it for a trailer", () => {
    const diff = `${BODY}# ------------------------ >8 ------------------------\n+Claude-Session: a line of a file\n Claude-Session: a context line\n`;
    expect(sessionLinks(diff)).toEqual([]);
  });

  it('reads every line a `git commit -m` message keeps after a literal scissors line', () => {
    const kept = `${BODY}# ------------------------ >8 ------------------------\nClaude-Session: abc\n+${SESSION_URL}\n`;
    expect(sessionLinks(kept)).toEqual(['Claude-Session: abc', `+${SESSION_URL}`]);
  });

  it('reads a removed-looking or indented line a -m message keeps after a literal scissors line', () => {
    const kept = `${BODY}# ------------------------ >8 ------------------------\n-See ${SESSION_URL}\n see ${SESSION_URL}\n`;
    expect(sessionLinks(kept)).toHaveLength(2);
  });

  it('lets a commit through that removes a session URL a file held', () => {
    const removal = `${BODY}# ------------------------ >8 ------------------------\ndiff --git a/x.md b/x.md\n-See ${SESSION_URL}.\n ${SESSION_URL} in context\n`;
    expect(sessionLinks(removal)).toEqual([]);
  });

  it("lets a mention of the URL's shape through", () => {
    expect(sessionLinks(`${BODY}No \`claude.ai/code/session_…\` URL in a commit.\n`)).toEqual([]);
  });
});
