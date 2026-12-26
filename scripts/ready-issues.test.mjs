import { describe, expect, it } from 'vitest';
import { heldBy, report, sortReady } from './ready-issues.mjs';

const issue = (number, { fit = 'Agent-ready', priority = 'Medium', size = 'Small', type = 'Task', blockedBy = 0, labels = [] } = {}) => ({
  number, title: `Issue ${number}`, issueType: { name: type }, labels: { nodes: labels.map((name) => ({ name })) },
  issueDependenciesSummary: { blockedBy },
  issueFieldValues: { nodes: [{}, ...Object.entries({ 'AI fit': fit, Priority: priority, Size: size }).map(([field, name]) => ({ name, field: { name: field } }))] },
});
const numbers = (list) => list.map((i) => i.number);

describe('ready-issues', () => {
  it('leaves out what nobody may take', () => {
    const { free } = sortReady([issue(1), issue(2, { fit: 'Pair' }), issue(3, { type: 'Epic' }), issue(4, { blockedBy: 1 }), issue(5, { labels: ['queue'] })], []);
    expect(numbers(free)).toEqual([1]);
  });

  it('puts priority first, then bugs, then small before large', () => {
    const { free } = sortReady([issue(1, { size: 'Large' }), issue(2), issue(3, { type: 'Bug', size: 'Large' }), issue(4, { priority: 'High', size: 'Large' }), issue(5, { size: 'Tiny' })], []);
    expect(numbers(free)).toEqual([4, 3, 5, 2, 1]);
  });

  it('reads which issues a queue holds from its unfinished items alone', () => {
    const body = ['- [x] #1 — done — **done**: PR #9', '- [ ] #2 — why, see #7 — **waiting**: on #8', '- [ ] detour: #3 — serves #2 — **next**',
      '- [ ] Re-run the test for #4 — **next**', '- #5 — a question to the maintainer'].join('\n');
    expect(heldBy(99, body)).toEqual([{ number: 2, queue: 99, state: 'waiting' }, { number: 3, queue: 99, state: 'next' }]);
  });

  it('shows the held apart, with the queue, and marks what waits for the maintainer\'s look', () => {
    const text = report(sortReady([issue(1, { labels: ['maintainer-check'] }), issue(2)], heldBy(99, '- [ ] #2 — why — **deferred**: later')));
    expect(text.split('\n')).toEqual(['== free to take (1)', '#1 Medium, Task, Small: Issue 1 [maintainer-check]',
      '== held by a queue (1)', '#2 Medium, Task, Small: Issue 2 (#99, deferred)']);
  });
});
