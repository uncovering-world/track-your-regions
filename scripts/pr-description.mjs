#!/usr/bin/env node
/**
 * Holds a pull request's description to its form (#3372, `docs/tech/development-guide.md`
 * § The description of a pull request): the part above the fold is one a person without this
 * repository can read, and the folded part answers the template's questions.
 *
 *   node scripts/pr-description.mjs <file> --title "<title>"   # the findings; exit 1 where there are any
 *   node scripts/pr-description.mjs <file> --person            # the part for a person alone, for a fresh reader
 *
 * The sections and the questions are read from `.github/PULL_REQUEST_TEMPLATE.md`; the one list
 * kept here is of the two sections a description may leave out (`OPTIONAL`). The sentence rules are
 * the screen text's (`packages/shared/lint/screenText.mjs`). `/pr-create` runs it; no check on
 * GitHub does, so a contribution by hand is not held up by it.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { breaches } from '../packages/shared/lint/screenText.mjs';

const TEMPLATE = new URL('../.github/PULL_REQUEST_TEMPLATE.md', import.meta.url);

/** About a minute of reading. */
export const MOST_WORDS = 200;

/** The sections a description may leave out: where no screen changes, and where nothing follows the merge. */
const OPTIONAL = new Set(['Screenshots', 'After the merge']);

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
];

/** The text GitHub draws: a comment ends at its `-->`, and one never closed hides everything after it. */
const drawn = text => text.split('<!--').map((piece, i) => {
  if (i === 0) return piece;
  const end = piece.indexOf('-->');
  return end < 0 ? '' : piece.slice(end + '-->'.length);
}).join('');

/** What the form is read from: a block of code stands as one word of code. */
const withoutBlocks = text => text.replace(FENCED, '`code`');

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
  return { person: headings(person), folded: headings(folded), questions: [...questionsOf(folded).keys()] };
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

function personFindings(person, wanted) {
  const text = read(person);
  const count = text.replace(HEADING, '').split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  // A picture alone fills its section, so the sections are read before the pictures are taken out.
  const findings = sectionFindings(sectionsOf(person), wanted, 'for a person');
  if (count > MOST_WORDS) findings.push(`for a person: ${count} words; at most ${MOST_WORDS}, about a minute`);
  findings.push(...namesIn(text, 'for a person'));
  for (const block of text.replace(HEADING, '\n').split(/\n\s*\n|\n(?=\s*(?:[-*]|\d+\.) )/)) {
    // A paragraph's own line breaks are not sentence ends.
    const joined = block.replace(/\s+/g, ' ').replace(/^ ?(?:[-*]|\d+\.) /, '').replace(/\*\*/g, '').trim();
    for (const [, what] of breaches(joined)) findings.push(`for a person: ${what}: "${joined.slice(0, 60)}…"`);
  }
  return findings;
}

function foldedFindings(folded, form) {
  if (folded === null) return ['no folded section for the technical details'];
  const inside = insideFold(folded);
  const findings = sectionFindings(sectionsOf(inside), form.folded, 'folded');
  if (/^<details\b[^>]*\bopen\b/i.test(folded)) findings.push('folded: the section stands open');
  if (!/<\/summary>\s*\n\s*\n/i.test(folded)) findings.push('folded: no blank line after the summary, so its Markdown is not drawn');
  const answers = questionsOf(inside);
  for (const question of form.questions) {
    if (!answers.has(question)) findings.push(`folded: "${question}" is not asked`);
    else if (!answers.get(question) || NO_ANSWER.test(answers.get(question))) findings.push(`folded: "${question}" has no answer`);
  }
  return findings;
}

/** Everything the description and its title have to change. */
export function findingsOf(text, title, template) {
  const form = formOf(template);
  const source = withoutBlocks(text);
  const { person, folded } = partsOf(drawn(source));
  return [
    ...(title === undefined ? ['no title given (--title)'] : [...namesIn(title, 'title'), ...breaches(title).map(([, what]) => `title: ${what}`)]),
    ...(source.includes('<!--') ? ['a comment of the template is still there'] : []),
    ...personFindings(person, form.person),
    ...foldedFindings(folded, form),
  ];
}

function main(args) {
  const at = args.indexOf('--title');
  const title = at < 0 ? undefined : args[at + 1];
  const [file] = args.filter((arg, i) => !arg.startsWith('--') && (at < 0 || i !== at + 1));
  if (!file) {
    console.error('usage: pr-description.mjs <file> --title "<title>" | <file> --person');
    return 2;
  }
  const text = readFileSync(file, 'utf8');
  if (args.includes('--person')) {
    console.log(partsOf(drawn(text)).person.trim());
    return 0;
  }
  const findings = findingsOf(text, title, readFileSync(TEMPLATE, 'utf8'));
  for (const finding of findings) console.error(finding);
  return findings.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
