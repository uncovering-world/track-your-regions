#!/usr/bin/env node
/**
 * No block scalar in a workflow that holds a `${{ }}` expression comes near
 * GitHub's limit for one (#2924).
 *
 *   node scripts/lint-workflow-expressions.mjs [file...]    every workflow by default
 *
 * GitHub evaluates a string that holds an expression as a single expression,
 * and refuses the whole workflow file once one is longer than
 * `GITHUB_EXPRESSION_LIMIT` characters: "Exceeded max expression length". The
 * check is GitHub's alone, so actionlint passes such a file. A long prompt
 * stays clear of the limit by holding no expression at all; a short `run:`
 * script with one is nowhere near it.
 *
 * A block scalar (`|` or `>`, with its indicators and a trailing comment) is
 * what this measures, since every long string in the workflows is written as
 * one. A quoted or plain scalar that runs over several lines is not measured:
 * write a long string as a block.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { repoFile } from './repo-root.mjs';

/** The length past which GitHub refuses an expression-bearing string. */
export const GITHUB_EXPRESSION_LIMIT = 21000;
/** What this check allows, below the limit, so that the next edit is not the one that crosses it. */
export const EXPRESSION_BUDGET = 20000;

const KEY_LINE = /^\s*(?:-\s+)?(?<key>(["']?)[\w.-]+\2):\s*(?<rest>.*)$/;
/** A block header after the key: `|` or `>`, its chomping and indentation indicators, and a comment. */
const BLOCK_HEADER = /^[|>][1-9+-]{0,2}\s*(?:#.*)?$/;

/**
 * The column a block's content starts at: the key's column plus the header's
 * indentation indicator where it has one (`|2-`), since YAML keeps every space
 * past that column as content; else the least-indented line of the block.
 */
function contentIndent(header, keyIndent, body) {
  const indicator = /[1-9]/.exec(/^[|>][1-9+-]{0,2}/.exec(header)[0]);
  if (indicator) return keyIndent + Number(indicator[0]);
  return Math.min(...body.filter((line) => line.trim() !== '')
    .map((line) => line.length - line.trimStart().length));
}

/**
 * The block scalars of one workflow's text that hold an expression, as
 * `{ key, line, length }`: `line` is where the key stands, counted from 1,
 * and `length` is the scalar's text with the indentation taken off, as
 * GitHub reads it.
 */
export function expressionBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  for (let i = 0; i < lines.length; i += 1) {
    const start = KEY_LINE.exec(lines[i]);
    if (!start || !BLOCK_HEADER.test(start.groups.rest)) continue;
    // The key's own column, not a list dash's before it: `- run: |` ends
    // where the step's next key, two columns in, begins.
    const keyIndent = lines[i].indexOf(start.groups.key + ':');
    const body = [];
    let j = i + 1;
    for (; j < lines.length; j += 1) {
      const line = lines[j];
      if (line.trim() !== '' && line.length - line.trimStart().length <= keyIndent) break;
      body.push(line);
    }
    while (body.length > 0 && body[body.length - 1].trim() === '') body.pop();
    const indent = contentIndent(start.groups.rest, keyIndent, body);
    const value = body.map((line) => line.slice(indent)).join('\n');
    // The scan goes on from the next line rather than past the block: a line
    // inside a block that reads as a key opens a shorter block within it, never
    // a longer one, so its parent's measure is the one that can cross the cap.
    if (value.includes('${{')) blocks.push({ key: start.groups.key.replace(/^["']|["']$/g, ''), line: i + 1, length: value.length });
  }
  return blocks;
}

/** The blocks over the budget, of every file named. */
export function overBudget(files) {
  return files.flatMap(({ path, text }) => expressionBlocks(text)
    .filter(({ length }) => length > EXPRESSION_BUDGET)
    .map((block) => ({ path, ...block })));
}

function main(argv) {
  const dir = repoFile('.github/workflows');
  const paths = argv.length > 0
    ? argv
    : readdirSync(dir).filter((name) => /\.ya?ml$/.test(name)).map((name) => join(dir, name));
  const over = overBudget(paths.map((path) => ({ path, text: readFileSync(path, 'utf8') })));
  for (const { path, key, line, length } of over) {
    console.error(`${path}:${line}: \`${key}\` holds an expression and is ${length} characters long,`
      + ` over the ${EXPRESSION_BUDGET} this check allows (GitHub refuses the file past ${GITHUB_EXPRESSION_LIMIT}).`);
  }
  if (over.length > 0) {
    console.error('\nTake the expressions out of the string: pass them to a step\'s env, or to a command the text names.');
    return 1;
  }
  return 0;
}

if (process.argv[1] && process.argv[1].endsWith('lint-workflow-expressions.mjs')) process.exit(main(process.argv.slice(2)));
