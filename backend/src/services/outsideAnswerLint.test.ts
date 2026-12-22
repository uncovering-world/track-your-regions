/**
 * The lint rule that leaves an outside service's answer to one reader — #3389.
 *
 * No client reads a body itself today, so a selector that reports nothing and
 * one that works look the same to CI. Both directions are asserted against the
 * repo's own `eslint.config.mjs`, and so are the two files whose answers are
 * this product's own.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';

const eslint = new ESLint();

/** What the outside-answer rule says about one snippet, linted as the file named. */
async function reported(code: string, filePath = 'src/services/lint-fixture.ts'): Promise<string[]> {
  const [result] = await eslint.lintText(`declare const response: Response;\n${code}\n`, { filePath });
  return result.messages
    .filter((message) => message.ruleId === 'no-restricted-syntax' && message.message.includes('outsideAnswer.ts'))
    .map((message) => message.message);
}

describe('a body read outside its owner fails the lint', () => {
  // The first lint in a worker loads the whole config and its plugins; pay it
  // once with a timeout of its own, as the other config-loading specs do.
  beforeAll(async () => { await reported('export {};'); }, 60000);

  it.each([
    ['JSON under a cast', 'export const read = async () => await response.json() as { a: string };', undefined],
    ['text', 'export const read = () => response.text();', undefined],
    ['bytes, straight off the request', "export const read = async () => (await fetch('https://a.example')).arrayBuffer();", undefined],
    ['a blob, in a controller', 'export const read = () => response.blob();', 'src/controllers/admin/lint-fixture.ts'],
    ['JSON in a script', 'export const read = () => response?.json();', 'src/scripts/lintFixture.ts'],
    ['text in a module another family exempts', 'export const read = () => response.text();', 'src/db/experienceWriter.ts'],
  ])('%s', async (_what, code, filePath) => {
    expect(await reported(code, filePath)).toEqual([expect.stringMatching(/readJsonAnswer with a schema/)]);
  });

  it.each([
    ['the owner\'s own reading', "import { readTextAnswer } from './outsideAnswer.js';\nexport const read = () => readTextAnswer(response, { service: 'A', megabytes: 1 });", undefined],
    ['a request\'s parser', "import express from 'express';\nexport const parser = express.json();", undefined],
    ['our own CV service', 'export const read = () => response.text();', 'src/services/cv/pythonCvClient.ts'],
    ['our own API', 'export const read = () => response.json();', 'src/services/goldStandard/publicReads.ts'],
  ])('lets %s pass', async (_what, code, filePath) => {
    expect(await reported(code, filePath)).toEqual([]);
  });
});
