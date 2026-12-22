import { describe, expect, it } from 'vitest';

import { MOST_WORDS, findingsOf, formOf, partsOf } from './pr-description.mjs';

/** A template of the real one's shape. The real one is read by the script alone, so a question dropped there breaks no spec. */
const TEMPLATE = `<!-- Who the part above the fold is for. -->

## What changes

<!-- What a person can do now. -->

## Screenshots

<!-- Before and after. -->

## Who will notice

<!-- A visitor, a curator or an admin. -->

## What is left to do

<!-- A question, or "Nothing to decide". -->

<details>
<summary>Technical details for reviewers and agents</summary>

Fixes #

### Where to start

<!-- The file to read first. -->

### How it works

<!-- The reasons. -->

### After the merge

<!-- The steps, each with its command. -->

### Answers

- **Looked at in the running app:** <!-- what was seen -->
- **Not checked:** <!-- what will show it -->
- **Different from the issue:** <!-- where -->
- **Decided without asking:** <!-- each choice -->
- **If it is wrong:** <!-- what breaks -->

</details>
`;
const TITLE = 'Store the area of each part of a World Heritage site';

const PERSON = `## What changes

Some World Heritage sites are made of many separate places. We knew only the area of the whole site.
Now we also store the area of a single place: the Roman Theatre of Orange covers 9.41 hectares.

## Who will notice

An admin: *Catalogue Checks* has a new list.

## What is left to do

Before the merge: nothing.
`;
const FOLDED = `<details>
<summary>Technical details for reviewers and agents</summary>

Fixes #2811

### Where to start

\`areaFaultsSql\` in \`db/inscription.ts\`.

### How it works

ADR-0284 holds the reasons.

### Answers

- **Looked at in the running app:** the new list, with 20 sites in it.
- **Not checked:** a whole run.
- **Different from the issue:** nothing.
- **Decided without asking:**
  - A curator's area stays.
- **If it is wrong:** an outline is compared with a wrong area. Reverting is enough.

</details>

🤖 Generated with [Claude Code](https://claude.com/claude-code)
`;
const description = ({ person = PERSON, folded = FOLDED } = {}) => `${person}\n${folded}`;
const found = (parts, title = TITLE) => findingsOf(description(parts), title, TEMPLATE);
const inPerson = (from, to) => found({ person: PERSON.replace(from, to) });
const inFold = (from, to) => found({ folded: FOLDED.replace(from, to) });

describe('the form of a pull request\'s description', () => {
  it('is read from the template', () => {
    expect(formOf(TEMPLATE)).toEqual({
      person: ['What changes', 'Screenshots', 'Who will notice', 'What is left to do'],
      folded: ['Where to start', 'How it works', 'After the merge', 'Answers'],
      questions: ['Looked at in the running app', 'Not checked', 'Different from the issue', 'Decided without asking', 'If it is wrong'],
    });
  });

  it('is kept by a description a person can read, technical names below the fold', () => {
    expect(found()).toEqual([]);
  });

  it('is not kept by the template as it stands', () => {
    expect(findingsOf(TEMPLATE, TITLE, TEMPLATE)).toEqual(expect.arrayContaining([
      'a comment of the template is still there',
      'for a person: "What changes" is empty',
      'folded: "Not checked" has no answer',
    ]));
  });

  it('reads a comment never closed as GitHub draws it, hiding all that follows', () => {
    expect(found({ folded: `<!-- unfinished\n${FOLDED}` })).toEqual([
      'a comment of the template is still there', 'no folded section for the technical details',
    ]);
  });

  it('gives a fresh reader the part for a person alone', () => {
    expect(partsOf(description()).person.trim()).toBe(PERSON.trim());
  });
});

describe('the part for a person', () => {
  it.each([
    ['code', '`areaFaultsSql`', 'code, "`areaFaultsSql`"'],
    ['an issue\'s number', 'the work of #2811', 'a bare number, "#2811"'],
    ['a decision record', 'as ADR-0284 says', 'a decision record\'s number, "ADR-0284"'],
    ['a file', 'see inscription.ts', 'a file name, "inscription.ts"'],
    ['a path', 'in db/init/owners', 'a path, "db/init/owners"'],
    ['a function', 'by areaFaultsSql now', 'a name from the code, "areaFaultsSql"'],
    ['a table', 'in source_records', 'a name from the code, "source_records"'],
    ['a commit', 'since f1ed07d63', 'a commit, "f1ed07d63"'],
  ])('names no %s', (_, words, finding) => {
    expect(inPerson('An admin:', `An admin, ${words}:`)).toEqual([`for a person: ${finding}`]);
  });

  it('may link what it does not number, and name a product or a place with odd capitals', () => {
    expect(inPerson('An admin:', 'On an iPhone, [the wish to delete an account](https://github.com/a/b/issues/1176), OpenStreetMap and McLeod Ganj:')).toEqual([]);
  });

  it('is read in about a minute', () => {
    const long = Array.from({ length: MOST_WORDS }, (_, i) => (i % 9 === 8 ? 'word.\n\n' : 'word')).join(' ');
    expect(inPerson('Before the merge: nothing.', long)).toEqual([expect.stringMatching(/^for a person: \d+ words; at most 200/)]);
  });

  it('follows the sentence rules of the screens', () => {
    expect(inPerson('Before the merge: nothing.', 'Nothing; it is ready.')).toEqual([expect.stringContaining('a semicolon joins two clauses')]);
  });

  it('has every section, in order, and none of its own', () => {
    expect(inPerson('## Who will notice', '## Audience')).toEqual(expect.arrayContaining([
      'for a person: no section "Who will notice"',
      'for a person: a section the template does not have, "Audience"',
    ]));
    const [what, who, left] = PERSON.split(/(?=^## )/m);
    expect(found({ person: [what, left, who].join('\n') })).toEqual(['for a person: the sections stand in another order than the template\'s']);
  });

  it('may show pictures, and a picture is enough for its section', () => {
    expect(inPerson('## Who will notice', '## Screenshots\n\n![The list in db_after](./after.png)\n\n## Who will notice')).toEqual([]);
    expect(inPerson('## Who will notice', '## Screenshots\n\n## Who will notice')).toEqual(['for a person: "Screenshots" is empty']);
  });
});

describe('the folded part', () => {
  it('stands, folded, with its Markdown drawn', () => {
    expect(found({ folded: '' })).toEqual(['no folded section for the technical details']);
    expect(inFold('<details>', '<details open>')).toEqual(['folded: the section stands open']);
    expect(inFold('</summary>\n\n', '</summary>\n')).toEqual(['folded: no blank line after the summary, so its Markdown is not drawn']);
  });

  it.each(['', 'yes', 'N/A', '[x]', 'Done.'])('is not answered by "%s"', (answer) => {
    expect(inFold('a whole run.', answer)).toEqual(['folded: "Not checked" has no answer']);
  });

  it('may hold a block of code whose comments are no headings, in a section and in an answer', () => {
    const block = '```bash\n# apply it\nnpm run db:migrate\n```';
    expect(inFold('### Answers', `### After the merge\n\n${block}\n\n### Answers`)).toEqual([]);
    expect(inFold('a whole run.', `\n\n  ${block.replaceAll('\n', '\n  ')}\n`)).toEqual([]);
  });

  it('may hold a fold of its own, open or not, which neither ends it nor opens it', () => {
    const log = '<details open>\n<summary>The log</summary>\n\n215 passed\n\n</details>';
    expect(inFold('### Answers', `${log}\n\n### Answers`)).toEqual([]);
    expect(inFold('a whole run.', `a whole run.\n\n  ${log}`)).toEqual([]);
  });

  it('asks every question of the template', () => {
    expect(inFold('- **Not checked:** a whole run.\n', '')).toEqual(['folded: "Not checked" is not asked']);
  });
});

describe('the title', () => {
  it('follows the same rule', () => {
    expect(found({}, 'Read areaFaultsSql for #2811')).toEqual(['title: a bare number, "#2811"', 'title: a name from the code, "areaFaultsSql"']);
    expect(findingsOf(description(), undefined, TEMPLATE)).toEqual(['no title given (--title)']);
  });
});
