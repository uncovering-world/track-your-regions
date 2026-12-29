import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { costOf, RunAskedSummary } from './RunAskedSummary';

const asked = {
  total: 54, share: 50, stopped: false,
  by_host: [
    { host: 'commons.wikimedia.org', requests: 21 }, { host: 'en.wikipedia.org', requests: 30 }, { host: 'de.wikipedia.org', requests: 2 },
    { host: 'api.typesafe.ai', requests: 1 },
  ],
};

const cells = (name: string) => within(screen.getByRole('table', { name })).getAllByRole('row').slice(1)
  .map(row => within(row).getAllByRole('cell').map(cell => cell.textContent));

describe("what a run asked and paid, in the run's details", () => {
  it('lists the requests by service, the Wikipedias together, and the cost by model', () => {
    render(<RunAskedSummary log={{ closing_line: null, live_requests: asked, paid_questions: [{ model: 'gpt-a', calls: 1200, usd: 0.278 }, { model: 'jev-1.16.0', calls: 9, usd: 0.0004 }] }} />);

    expect(cells('Requests to other services')).toEqual([['Wikipedia in 2 languages', '32'], ['commons.wikimedia.org', '21'], ['Jev (api.typesafe.ai)', '1']]);
    expect(cells('Paid questions to AI models')).toEqual([['gpt-a', '1,200', '$0.28'], ['jev-1.16.0', '9', 'under $0.01']]);
    expect(screen.queryByText(/reached its limit/)).toBeNull();
  });

  it('says that a run stopped at its limit, unless its closing line does, and that a run asked nothing', () => {
    const log = { live_requests: { ...asked, stopped: true }, paid_questions: [], closing_line: null };
    const { rerender } = render(<RunAskedSummary log={log} />);

    expect(screen.getByText(/reached its limit of 50 questions/)).toBeInTheDocument();
    expect(screen.getByText('None.')).toBeInTheDocument();

    rerender(<RunAskedSummary log={{ ...log, closing_line: 'Complete: 0 created' }} />);
    expect(screen.queryByText(/reached its limit/)).toBeNull();
  });

  it('draws nothing for a run from before it was kept', () => {
    const { container } = render(<RunAskedSummary log={{ closing_line: null, live_requests: null, paid_questions: null }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('calls no cost free that was not', () => {
    expect([0, 0.0004, 0.01, 1.5].map(costOf)).toEqual(['$0.00', 'under $0.01', '$0.01', '$1.50']);
  });
});
