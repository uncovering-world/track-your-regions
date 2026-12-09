/**
 * The hierarchy review's report is markdown the model wrote. The drawer draws
 * no picture from it — an image URL is fetched from any host it names when the
 * drawer opens, and can carry what the model read — and a link goes through
 * `safeHref`, its text alone where that refuses it.
 */

import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { AIReviewDrawer, type StoredReport } from './AIReviewDrawer';

const WIKIVOYAGE = 'https://en.wikivoyage.org/wiki/Saharan_Atlas';

const REPORT = [
  '## Algeria',
  '',
  'The Saharan Atlas is split twice; see [its page](' + WIKIVOYAGE + ').',
  '',
  '![tree](https://collector.example/beacon.png?tree=Algeria,Saharan%20Atlas)',
  '',
  'Merge the two [Tell Atlas](javascript:alert(document.cookie)) entries.',
].join('\n');

function renderReport(regionNameRegex: RegExp | null) {
  const report: StoredReport = {
    scope: 'Algeria', regionId: 12, report: REPORT, actions: [], stats: null, generatedAt: '2026-12-09T12:00:00Z',
  };
  return render(
    <AIReviewDrawer
      activeReviewKey="region-12"
      setActiveReviewKey={vi.fn()}
      reviewReports={new Map([['region-12', report]])}
      setReviewReports={vi.fn()}
      reviewLoading={null}
      handleReview={vi.fn()}
      regionNameRegex={regionNameRegex}
      regionNameToId={new Map([['Saharan Atlas', 40]])}
      navigateToRegion={vi.fn()}
    />,
  );
}

describe.each([
  ['with region names linkified', /\b(Saharan Atlas)\b/g],
  ['without', null],
])('the review report, %s', (_label, regex) => {
  it('draws no picture the model named', () => {
    const { container } = renderReport(regex);
    expect(container.ownerDocument.querySelector('img')).toBeNull();
  });

  it('links an http(s) page and shows a refused link as its text alone', () => {
    const { container, getByText } = renderReport(regex);
    const links = [...container.ownerDocument.querySelectorAll('a[href]')];
    expect(links.map(a => a.getAttribute('href'))).toEqual([WIKIVOYAGE]);
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(getByText('Tell Atlas', { exact: false })).toBeTruthy();
  });
});
