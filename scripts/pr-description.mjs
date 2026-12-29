#!/usr/bin/env node
/**
 * Holds a pull request's description to its form (#3372, `docs/tech/development-guide.md`
 * § The description of a pull request): the part above the fold is one a person without this
 * repository can read, and the folded part answers the template's questions.
 *
 *   node scripts/pr-description.mjs <file> --title "<title>"   # the findings; exit 1 where there are any
 *                                       [--base <ref>]        # what the branch is compared with; origin/main
 *   node scripts/pr-description.mjs <file> --person            # the part for a person alone, for a fresh reader
 *
 * The sections and the questions are read from `.github/PULL_REQUEST_TEMPLATE.md`; the one list
 * kept here is of the sections a description may leave out (`OPTIONAL`), some of which the branch's own
 * files can ask for (`owedByBranch`). The sentence rules are
 * the screen text's (`packages/shared/lint/screenText.mjs`). `/pr-create` runs it; no check on
 * GitHub does, so a contribution by hand is not held up by it.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { breaches } from '../packages/shared/lint/screenText.mjs';
import { LISTS_LOCAL } from './gates.mjs';
import { pathsOwing } from './gates-run.mjs';
import { RANKING_FILE, kindMoves, movesInWords, rankedKinds } from '../packages/shared/src/missingKinds.ts';

const TEMPLATE = new URL('../.github/PULL_REQUEST_TEMPLATE.md', import.meta.url);

/** About a minute of reading. */
export const MOST_WORDS = 200;

/** What a change of a rule did to what the catalogue holds of the lists (ADR-0308), and a change of the lists to the order built from them (ADR-0307). */
export const LISTS = 'What it did to the lists';

/** What the web app looks like, shown (`docs/tech/development-guide.md` § Screenshots in a pull request). */
export const SCREENSHOTS = 'Screenshots';

/** The sections a description may leave out: where no screen changes, no list moved, and nothing follows the merge. */
const OPTIONAL = new Set([SCREENSHOTS, LISTS, 'After the merge']);

/**
 * The two occasions the section on the lists is written for, each by the question it opens with and the
 * ones that follow: a changed rule, and a moved order. A branch answers the occasion it has.
 */
const OCCASIONS = { Compared: ['Lost', 'Gained', 'Outside the lists'], 'Kinds that moved': ['Their issues'] };
/** An answer to the opening question that leaves nothing for the ones after it. */
const NOTHING_MOVED = /^(?:no row moves|nothing moved)\b/i;

/** A block of code whole: a `#` inside it is a shell's comment, never a heading. */
const FENCED = /^ *(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ *\1[^\n]*$/gm;
const HEADING = /^#{1,6} +(.+?) *$/gm;
const QUESTION = /^- \*\*(.+?):\*\*(.*(?:\n(?!- \*\*|#|<\/details>).*)*)/gm;

/** What says nothing where an answer is asked for. "Nothing" is an answer. */
const NO_ANSWER = /^(?:n\/?a|yes|no|done|ok|-|\[[ x]\])\.?$/i;

/** What a person outside the repository cannot read, by what it is. */
const NAMES = [
  [/`[^`\n]*`/g, 'code'],
  [/(?<![\w/])#\d+\b/g, 'a bare number'],
  [/\bADR[- ]?\d+/gi, 'a decision record\'s number'],
  [/(?<![\w.])[\w.-]*[A-Za-z][\w.-]*(?:\/[\w.-]+){2,}/g, 'a path'],
  [/\b[\w-]+\.(?:[cm]?[jt]sx?|sql|md|json|ya?ml|sh|py|css|html|toml)\b/g, 'a file name'],
  [/\b(?!iPhone|iPad|iOS|macOS|eBay)[a-z]+[A-Z]\w*/g, 'a name from the code'],
  [/\b[A-Za-z0-9]+_\w+/g, 'a name from the code'],
  [/\b\w+\(\)/g, 'a name from the code'],
  [/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/g, 'a commit'],
  // Two places are merged too: "the merge of" two churches and one "merged into" the other are not refused.
  [/\b(?:after|before|until) the merge\b(?! of)/gi, 'a word of a programmer\'s day'],
  [/\bonce (?:this|it) is merged\b(?! (?:in)?to\b| with\b)/gi, 'a word of a programmer\'s day'],
  [/\b(?:an?|the|this|same|GitHub) issues?\b/gi, 'a word of a programmer\'s day'],
];

/** The text GitHub draws: a comment ends at its `-->`, and one never closed hides everything after it. */
const drawn = text => text.split('<!--').map((piece, i) => {
  if (i === 0) return piece;
  const end = piece.indexOf('-->');
  return end < 0 ? '' : piece.slice(end + '-->'.length);
}).join('');

/** What the form is read from: a block of code stands as one word of code. */
const withoutBlocks = text => text.replace(FENCED, '`code`');

/** A picture or a recording: GitHub draws the bare address of an attached one. */
const PICTURE = /!\[[^\]]*\]\([^)]+\)|<(?:img|video)\b[^>]*\bsrc=|^ *https:\/\/github\.com\/user-attachments\/assets\/\S+ *$/m;
/** The two ways to owe no picture, each with its reason after it. */
const NO_PICTURE = /\b(?:nothing on (?:the )?screen changes|no pictures? yet)\b\W*\p{L}+\W+\p{L}+/iu;

/** The answer that tells how a screen was checked, and the skills it names, run or not (`docs/tech/development-guide.md` § The screen is checked before the pull request). */
const LOOKED = 'Looked at in the running app';
const SCREEN_SKILLS = ['design-critique', 'accessibility-review'];

/** A picture and a link's address hold no words of the text. */
const read = text => text
  .replace(/!\[[^\]]*\]\([^)]*\)|<img\b[^>]*>|<video\b[^>]*>/g, '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/https?:\/\/\S+/g, '');

/** The part above the fold, and the folded one. */
export function partsOf(text) {
  const at = text.search(/<details\b/i);
  return at < 0 ? { person: text, folded: null } : { person: text.slice(0, at), folded: text.slice(at) };
}

/** The outer fold's text up to its own closing tag: a log folded inside it ends nothing. */
function insideFold(folded) {
  let depth = 0;
  for (const { 0: tag, index } of folded.matchAll(/<details\b|<\/details>/gi)) {
    depth += tag.startsWith('</') ? -1 : 1;
    if (depth === 0) return folded.slice(0, index);
  }
  return folded;
}

const headings = text => [...text.matchAll(HEADING)].map(([, name]) => name);

const sectionsOf = text => {
  const found = [...text.matchAll(HEADING)];
  return found.map((match, i) => ({
    name: match[1],
    body: text.slice(match.index + match[0].length, found[i + 1]?.index).trim(),
  }));
};

const questionsOf = text => new Map([...text.matchAll(QUESTION)].map(([, question, answer]) => [question, answer.trim()]));

/** The sections and the questions the template asks for. */
export function formOf(template) {
  const { person, folded } = partsOf(drawn(template));
  const questions = sectionsOf(folded).flatMap(({ name, body }) => [...questionsOf(body).keys()].map(question => ({ section: name, question })));
  return { person: headings(person), folded: headings(folded), questions };
}

/** Each is taken out once found, so that a file inside a path is one finding. */
function namesIn(text, where) {
  let left = text;
  return NAMES.flatMap(([pattern, what]) => {
    const found = [...left.matchAll(pattern)].map(([match]) => `${where}: ${what}, "${match}"`);
    left = left.replace(pattern, ' ');
    return found;
  });
}

function sectionFindings(sections, wanted, where) {
  const findings = [];
  const names = sections.map(({ name }) => name);
  for (const name of wanted) if (!OPTIONAL.has(name) && !names.includes(name)) findings.push(`${where}: no section "${name}"`);
  for (const { name, body } of sections) {
    if (!wanted.includes(name)) findings.push(`${where}: a section the template does not have, "${name}"`);
    else if (body === '') findings.push(`${where}: "${name}" is empty`);
  }
  const known = names.filter(name => wanted.includes(name));
  if (known.join() !== wanted.filter(name => known.includes(name)).join()) findings.push(`${where}: the sections stand in another order than the template's`);
  return findings;
}

/** What a branch that touches the web app's screens has to show, or to say instead. */
function screenFindings(sections, owed) {
  const due = owed.find(({ section }) => section === SCREENSHOTS);
  if (!due) return [];
  const shown = sections.find(({ name }) => name === SCREENSHOTS);
  const instead = 'pictures, or "Nothing on screen changes" and why, or "No picture yet" and why';
  if (!shown) return [`for a person: no section "${SCREENSHOTS}", which is owed: ${due.because}: ${instead}`];
  return shown.body === '' || PICTURE.test(shown.body) || NO_PICTURE.test(shown.body) ? [] : [`for a person: "${SCREENSHOTS}" shows nothing: ${instead}`];
}

/** A shown screen was checked with the design skills, or the answer says of each why not. */
function checkFindings(person, folded) {
  const shown = sectionsOf(person).find(({ name }) => name === SCREENSHOTS);
  const answer = questionsOf(insideFold(folded ?? '')).get(LOOKED);
  if (!answer || !PICTURE.test(shown?.body ?? '')) return [];
  const unnamed = SCREEN_SKILLS.filter(skill => !answer.includes(skill)).map(skill => `design:${skill}`);
  return unnamed.length === 0 ? [] : [`folded: "${LOOKED}" does not name ${unnamed.join(' and ')}: say what it changed on the screen in the pictures, or why it was not run (docs/tech/development-guide.md § The screen is checked before the pull request)`];
}

function personFindings(person, wanted, owed) {
  const text = read(person);
  const count = text.replace(HEADING, '').split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  // A picture alone fills its section, so the sections are read before the pictures are taken out.
  const findings = [...sectionFindings(sectionsOf(person), wanted, 'for a person'), ...screenFindings(sectionsOf(person), owed)];
  if (count > MOST_WORDS) findings.push(`for a person: ${count} words; at most ${MOST_WORDS}, about a minute`);
  findings.push(...namesIn(text, 'for a person'));
  for (const block of text.replace(HEADING, '\n').split(/\n\s*\n|\n(?=\s*(?:[-*]|\d+\.) )/)) {
    // A paragraph's own line breaks are not sentence ends.
    const joined = block.replace(/\s+/g, ' ').replace(/^ ?(?:[-*]|\d+\.) /, '').replace(/\*\*/g, '').trim();
    for (const [, what] of breaches(joined)) findings.push(`for a person: ${what}: "${joined.slice(0, 60)}…"`);
  }
  return findings;
}

/** The questions the section on the lists has to answer: of each occasion that is owed or written about, or of either where none is. */
function askedOfLists(answers, owed) {
  const openings = Object.keys(OCCASIONS);
  const due = openings.filter(opening => answers.has(opening) || owed.some(({ opens }) => opens === opening));
  const asked = (due.length === 0 ? openings : due).flatMap(opening =>
    (NOTHING_MOVED.test(answers.get(opening) ?? '') ? [opening] : [opening, ...OCCASIONS[opening]]));
  return new Set([...asked, ...answers.keys()]);
}

function foldedFindings(folded, form, owed) {
  if (folded === null) return ['no folded section for the technical details'];
  const inside = insideFold(folded);
  const findings = sectionFindings(sectionsOf(inside), form.folded, 'folded');
  if (/^<details\b[^>]*\bopen\b/i.test(folded)) findings.push('folded: the section stands open');
  if (!/<\/summary>\s*\n\s*\n/i.test(folded)) findings.push('folded: no blank line after the summary, so its Markdown is not drawn');
  const written = headings(inside);
  for (const { section, because } of owed) if (form.folded.includes(section) && !written.includes(section)) findings.push(`folded: no section "${section}", which is owed: ${because}`);
  const answers = questionsOf(inside);
  const ofLists = askedOfLists(answers, owed);
  // A section left out leaves its questions out.
  const asked = form.questions.filter(({ section, question }) =>
    (!OPTIONAL.has(section) || written.includes(section)) && (section !== LISTS || ofLists.has(question)));
  for (const { question } of asked) {
    if (!answers.has(question)) findings.push(`folded: "${question}" is not asked`);
    else if (!answers.get(question) || NO_ANSWER.test(answers.get(question))) findings.push(`folded: "${question}" has no answer`);
  }
  return findings;
}

/**
 * Everything the description and its title have to change. `owed`: the sections the template lets
 * a description leave out and this branch does not, each with its reason and the question it opens with.
 */
export function findingsOf(text, title, template, owed = []) {
  const form = formOf(template);
  const source = withoutBlocks(text);
  const { person, folded } = partsOf(drawn(source));
  return [
    ...(title === undefined ? ['no title given (--title)'] : [...namesIn(title, 'title'), ...breaches(title).map(([, what]) => `title: ${what}`)]),
    ...(source.includes('<!--') ? ['a comment of the template is still there'] : []),
    ...personFindings(person, form.person, owed),
    ...foldedFindings(folded, form, owed),
    ...checkFindings(person, folded),
  ];
}

/** What the order of the missing kinds asks of the description: nothing where no kind moved. */
export function owedByRanking(before, after) {
  const moves = movesInWords(kindMoves(rankedKinds(before), rankedKinds(after)));
  if (moves.length === 0) return [];
  const more = moves.length === 1 ? '' : `, and ${moves.length - 1} more`;
  return [{ section: LISTS, opens: 'Kinds that moved', because: `the order of the missing kinds moved (${moves[0]}${more})` }];
}

/** What the files it changed ask of a branch (`LISTS_LOCAL`, ADR-0308): a branch that moves no row says so in the section. */
export function owedByRule(changed, read) {
  const [first, ...rest] = pathsOwing(LISTS_LOCAL, changed, read);
  if (first === undefined) return [];
  const more = rest.length === 0 ? '' : ` and ${rest.length} more`;
  return [{ section: LISTS, opens: 'Compared', because: `a run or a reader's list goes through ${first}${more}: compare the lists (/lists-compare), or say what shows that no row moves` }];
}

/** The web app's files, without what no screen is drawn from: specs, their helpers and the generated clients. */
const isScreen = path => /^frontend\/(?:src\/|public\/|index\.html$)/.test(path)
  && !/^frontend\/src\/test\/|(?:\.test|Fixtures|Mocks)\.[jt]sx?$|\.generated\.ts$/.test(path);

/** What the files it changed ask of a branch: a branch that leaves every screen as it was says so in the section. */
export function owedByScreen(changed) {
  const [first, ...rest] = changed.filter(isScreen);
  if (first === undefined) return [];
  const more = rest.length === 0 ? '' : ` and ${rest.length} more`;
  return [{ section: SCREENSHOTS, because: `the branch changes ${first}${more}` }];
}

const git = (...args) => execFileSync('git', args, { cwd: new URL('..', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** Where the branch left `base`; a checkout that does not know it is told what to give, not shown a stack. */
function leftAt(base) {
  try {
    return git('merge-base', base, 'HEAD').trim();
  } catch {
    console.error(`${base} is not a commit this checkout knows: fetch it, or name the branch this one is compared with (--base <ref>)`);
    process.exit(2);
  }
}

function owedByBranch(base) {
  const from = leftAt(base);
  const at = ref => (git('ls-tree', '--name-only', ref, '--', RANKING_FILE).trim() === '' ? '' : git('show', `${ref}:${RANKING_FILE}`));
  const changed = git('diff', '--name-only', from, 'HEAD').split('\n').filter(Boolean);
  return [...owedByScreen(changed), ...owedByRule(changed), ...owedByRanking(at(from), at('HEAD'))];
}

function main(args) {
  const valueOf = option => (args.includes(option) ? args[args.indexOf(option) + 1] : undefined);
  const title = valueOf('--title');
  const [file] = args.filter((arg, i) => !arg.startsWith('--') && !['--title', '--base'].includes(args[i - 1]));
  if (!file) {
    console.error('usage: pr-description.mjs <file> --title "<title>" [--base <ref>] | <file> --person');
    return 2;
  }
  const text = readFileSync(file, 'utf8');
  if (args.includes('--person')) {
    console.log(partsOf(drawn(text)).person.trim());
    return 0;
  }
  const findings = findingsOf(text, title, readFileSync(TEMPLATE, 'utf8'), owedByBranch(valueOf('--base') ?? 'origin/main'));
  for (const finding of findings) console.error(finding);
  return findings.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
