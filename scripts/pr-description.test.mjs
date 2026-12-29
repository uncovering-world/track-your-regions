import { describe, expect, it } from 'vitest';

import { LISTS, MOST_WORDS, findingsOf, formOf, owedByRanking, owedByRule, owedByScreen, partsOf } from './pr-description.mjs';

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

### What it did to the lists

- **Compared:** <!-- the command -->
- **Lost:** <!-- each -->
- **Gained:** <!-- each -->
- **Outside the lists:** <!-- how many -->
- **Kinds that moved:** <!-- each -->
- **Their issues:** <!-- what was done -->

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

Nothing to decide.
`;
const FOLDED = `<details>
<summary>Technical details for reviewers and agents</summary>

Fixes #2811

### Where to start

\`areaFaultsSql\` in \`db/inscription.ts\`.

### How it works

ADR-0284 holds the reasons.

### Answers

- **Looked at in the running app:** the new list, with 20 sites in it. \`design:design-critique\` and \`design:accessibility-review\` found nothing.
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
      folded: ['Where to start', 'How it works', 'What it did to the lists', 'After the merge', 'Answers'],
      questions: [
        ...['Compared', 'Lost', 'Gained', 'Outside the lists', 'Kinds that moved', 'Their issues'].map(question => ({ section: LISTS, question })),
        ...['Looked at in the running app', 'Not checked', 'Different from the issue', 'Decided without asking', 'If it is wrong'].map(question => ({ section: 'Answers', question })),
      ],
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
    ['merge of the change itself', 'once this is merged', 'a word of a programmer\'s day, "once this is merged"'],
    ['step after it', 'before the merge', 'a word of a programmer\'s day, "before the merge"'],
    ['issue', 'as the issue says', 'a word of a programmer\'s day, "the issue"'],
  ])('names no %s', (_, words, finding) => {
    expect(inPerson('An admin:', `An admin, ${words}:`)).toEqual([`for a person: ${finding}`]);
  });

  it('may speak of two places merged into one', () => {
    expect(inPerson('Nothing to decide.', 'Once two places are merged, a visit counts for both. After the merge of two churches, one card is left. The second goes once it is merged into the cathedral.')).toEqual([]);
  });

  it('may link what it does not number, and name a product or a place with odd capitals', () => {
    expect(inPerson('An admin:', 'On an iPhone, [the wish to delete an account](https://github.com/a/b/issues/1176), OpenStreetMap and McLeod Ganj:')).toEqual([]);
  });

  it('is read in about a minute', () => {
    const long = Array.from({ length: MOST_WORDS }, (_, i) => (i % 9 === 8 ? 'word.\n\n' : 'word')).join(' ');
    expect(inPerson('Nothing to decide.', long)).toEqual([expect.stringMatching(/^for a person: \d+ words; at most 200/)]);
  });

  it('follows the sentence rules of the screens', () => {
    expect(inPerson('Nothing to decide.', 'Nothing; it is ready.')).toEqual([expect.stringContaining('a semicolon joins two clauses')]);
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

describe('what a change of the survey lists owes (ADR-0307)', () => {
  const ranking = (...kinds) => kinds.map((slug, at) => `| ${at + 1} | Kind \`${slug}\` | 9 |`).join('\n');
  const owed = owedByRanking(ranking('food', 'parks', 'markets'), ranking('markets', 'food', 'parks'));
  const written = `### ${LISTS}\n\n- **Kinds that moved:** markets, from place 3 to 1.\n- **Their issues:** the counts of its issue are corrected.\n\n### Answers`;

  it('is the section, where a kind changed its place, and nothing where only counts did', () => {
    expect(findingsOf(description(), TITLE, TEMPLATE, owed)).toEqual([
      `folded: no section "${LISTS}", which is owed: the order of the missing kinds moved (markets went from place 3 to 1)`,
    ]);
    expect(findingsOf(description({ folded: FOLDED.replace('### Answers', written) }), TITLE, TEMPLATE, owed)).toEqual([]);
    expect(owedByRanking(ranking('food', 'parks'), ranking('food', 'parks').replaceAll('9', '12'))).toEqual([]);
  });

  it('is not written without a word on the issues', () => {
    expect(inFold('### Answers', written.replace(' the counts of its issue are corrected.', ''))).toEqual(['folded: "Their issues" has no answer']);
  });
});

describe('what a change of a rule of the catalogue owes (ADR-0308)', () => {
  const owedBy = (...paths) => owedByRule(paths).map(({ because }) => because);

  const owed = owedByRule(['db/migrations/999-names.sql']);
  const answered = lines => findingsOf(description({ folded: FOLDED.replace('### Answers', `### ${LISTS}\n\n${lines}\n\n### Answers`) }), TITLE, TEMPLATE, owed);

  it('is one line where no row moves, and every question of the comparison where one does', () => {
    expect(answered('- **Compared:** no row moves. The specs of `placeTypes` hold every answer as it was.')).toEqual([]);
    expect(answered('- **Compared:** Nothing moved, by `diff` over two states.')).toEqual([]);
    expect(answered('- **Compared:** `diff` over two states.\n- **Lost:** nothing.')).toEqual([
      'folded: "Gained" is not asked', 'folded: "Outside the lists" is not asked',
    ]);
  });

  it('is not answered by the order of the missing kinds, nor by a section that answers neither', () => {
    const comparison = ['Compared', 'Lost', 'Gained', 'Outside the lists'].map(question => `folded: "${question}" is not asked`);
    expect(answered('- **Kinds that moved:** markets, from place 3 to 1.\n- **Their issues:** corrected.')).toEqual(comparison);
    expect(answered('The lists were compared.')).toEqual(comparison);
  });

  it('is the section, for a module a run or a reader\'s list goes through and a migration, naming the first', () => {
    expect(owedByRule(['backend/src/services/sync/crowding.ts', 'db/migrations/999-names.sql'])).toEqual([
      { section: LISTS, opens: 'Compared', because: expect.stringMatching(/goes through backend\/src\/services\/sync\/crowding\.ts and 1 more: compare the lists/) },
    ]);
    expect(owedBy('db/migrations/999-names.sql')).toHaveLength(1);
    expect(owedBy('packages/shared/src/placeTypes.ts')).toHaveLength(1);
  });

  it('is nothing for a screen, a spec, a dump\'s build, a document or a survey list', () => {
    expect(owedBy(
      'frontend/src/App.tsx', 'backend/src/services/sync/crowding.test.ts', 'backend/src/services/dumps/buildRun.ts',
      'docs/tech/experiences.md', 'db/catalogue-coverage/expectations/paris.jsonl', 'db/init/16-accounts.sql',
    )).toEqual([]);
  });
});

describe('the title', () => {
  it('follows the same rule', () => {
    expect(found({}, 'Read areaFaultsSql for #2811')).toEqual(['title: a bare number, "#2811"', 'title: a name from the code, "areaFaultsSql"']);
    expect(findingsOf(description(), undefined, TEMPLATE)).toEqual(['no title given (--title)']);
  });
});

describe('the pictures of a branch that touches the web app', () => {
  const owed = owedByScreen(['frontend/src/components/Card.test.tsx', 'frontend/src/components/Card.tsx', 'frontend/index.html']);
  const LOOKED = 'the new list, with 20 sites in it. `design:design-critique` and `design:accessibility-review` found nothing.';
  const showing = (lines, looked = LOOKED) => findingsOf(description({
    person: PERSON.replace('## Who will notice', `## Screenshots\n\n${lines}\n\n## Who will notice`),
    folded: FOLDED.replace(LOOKED, looked),
  }), TITLE, TEMPLATE, owed);

  it('are owed by what a screen is drawn from, and by nothing else', () => {
    expect(owed.map(({ because }) => because)).toEqual(['the branch changes frontend/src/components/Card.tsx and 1 more']);
    expect(owedByScreen(['frontend/src/test/render.tsx', 'frontend/src/api/client.generated.ts', 'frontend/src/a.test.ts', 'frontend/src/components/cardFixtures.tsx', 'frontend/src/components/cardMocks.ts', 'frontend/vite.config.ts', 'backend/src/index.ts'])).toEqual([]);
  });

  it('are asked for where the section is not there', () => {
    expect(findingsOf(description(), TITLE, TEMPLATE, owed)).toEqual([expect.stringMatching(/^for a person: no section "Screenshots", which is owed: the branch changes frontend\/src\/components\/Card\.tsx/)]);
  });

  it.each([
    ['a picture', '![The card](./after.png)'],
    ['a picture in a table', '| Before | After |\n|---|---|\n| ![Before](a.png) | ![After](b.png) |'],
    ['a recording GitHub draws from its address', 'The drag:\n\nhttps://github.com/user-attachments/assets/0278caae'],
    ['a screen left as it was, and why', 'Nothing on screen changes: the list asks for its rows in one request.'],
    ['a picture that cannot be taken now, and why', 'No picture yet: the test server is being measured.'],
  ])('are answered by %s', (_, lines) => {
    expect(showing(lines)).toEqual([]);
  });

  it.each([['words alone', 'The card is wider now.'], ['no reason', 'Nothing on screen changes.'], ['a promise without a reason', 'No picture yet.']])('are not answered by %s', (_, lines) => {
    expect(showing(lines)).toEqual([expect.stringMatching(/"Screenshots" shows nothing/)]);
  });

  it.each([
    // The description of #3789, which showed the map's new button and had been given to neither skill.
    ['neither skill', 'Vienna turned and tilted, light and dark, straightened by Enter, turned again and left for Austria.', 'design:design-critique and design:accessibility-review'],
    ['one skill of the two', 'Vienna; `design:accessibility-review` found nothing.', 'design:design-critique'],
  ])('are not enough where the check names %s', (_, looked, unnamed) => {
    expect(showing('![The map](./after.png)', looked)).toEqual([expect.stringContaining(`"Looked at in the running app" does not name ${unnamed}: `)]);
  });

  it('may come from a screen a skill was not run on, once the check says why', () => {
    expect(showing('![The card](./after.png)', 'the longest name. Only words change, so neither `design:design-critique` nor `design:accessibility-review` was run.')).toEqual([]);
  });

  it('ask nothing of the check where there is no picture', () => {
    expect(showing('Nothing on screen changes: the list asks for its rows in one request.', 'the list, as it was.')).toEqual([]);
  });
});
