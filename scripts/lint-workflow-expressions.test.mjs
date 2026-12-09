import { describe, expect, it } from 'vitest';
import { EXPRESSION_BUDGET, expressionBlocks, overBudget } from './lint-workflow-expressions.mjs';

/** GitHub's cap on an expression-bearing string, which actionlint does not check (#2924). */
describe('a workflow string that holds an expression', () => {
  const prompt = (lines) => [
    'jobs:',
    '  review:',
    '    steps:',
    '      - uses: anthropics/claude-code-action@v1',
    '        with:',
    '          prompt: |',
    ...lines.map((line) => `            ${line}`),
    '          claude_args: |',
    '            --model claude-opus-5-5',
  ].join('\n');

  it('is measured as GitHub reads it, without the indentation, and ends at the next key', () => {
    expect(expressionBlocks(prompt(['REPO: ${{ github.repository }}', 'Review this PR.'])))
      .toEqual([{ key: 'prompt', line: 6, length: 'REPO: ${{ github.repository }}\nReview this PR.'.length }]);
  });

  it('reads a header with indicators or a comment, and ends a list item\'s block at its next key', () => {
    const text = [
      'steps:',
      '  - run: |  # why',
      '      echo ${{ github.sha }}',
      '    env:',
      '      A: b',
      '  - with:',
      '      prompt: >2-',
      '        ${{ github.repository }}',
    ].join('\n');
    expect(expressionBlocks(text)).toEqual([
      { key: 'run', line: 2, length: 'echo ${{ github.sha }}'.length },
      { key: 'prompt', line: 7, length: '${{ github.repository }}'.length },
    ]);
  });

  it('keeps the spaces past an indentation indicator as content, as YAML does', () => {
    const text = ['with:', '  prompt: |2-', '      ${{ github.sha }}', '      x'].join('\n');
    expect(expressionBlocks(text)).toEqual([
      { key: 'prompt', line: 2, length: '  ${{ github.sha }}\n  x'.length },
    ]);
  });

  it('measures a block under a quoted key', () => {
    const text = ['with:', '  "prompt": |-', '    ${{ github.sha }}', '    x'].join('\n');
    expect(expressionBlocks(text)).toEqual([
      { key: 'prompt', line: 2, length: '${{ github.sha }}\nx'.length },
    ]);
  });

  it('reads no indicator out of a comment on the header', () => {
    const text = ['with:', '  prompt: | # 9', '    ${{ github.sha }}', '    x'].join('\n');
    expect(expressionBlocks(text)).toEqual([
      { key: 'prompt', line: 2, length: '${{ github.sha }}\nx'.length },
    ]);
  });

  it('stops a prompt over the budget once it holds an expression', () => {
    const long = Array.from({ length: 400 }, () => 'x'.repeat(55));
    expect(overBudget([{ path: 'claude-review.yml', text: prompt(['TRIGGER: ${{ github.event_name }}', ...long]) }]))
      .toHaveLength(1);
    expect(overBudget([{ path: 'claude-review.yml', text: prompt(['First run `review-pr context`.', ...long]) }]))
      .toEqual([]);
    expect(EXPRESSION_BUDGET).toBeLessThan(21000);
  });
});
