/**
 * An official website on a review card, with whether it still answers (#2165), on
 * the dev catalogue's cases of 2026-10-30: Villa d'Este's proposed domain does not
 * resolve, Lourdes's new address answers, Santa Chiara's is for sale.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { ReviewQueueItem } from '../../api/reviewQueue';

let onScreen = true;
vi.mock('../../hooks/useNearViewport', () => ({ useNearViewport: () => onScreen }));
vi.mock('../../api/curation', async original => ({
  ...(await original<typeof import('../../api/curation')>()),
  getWebsiteChecks: vi.fn(),
}));

import { getWebsiteChecks } from '../../api/curation';
import { CheckedWebsite, checkWords } from './CheckedWebsite';
import { CardHead } from './CardHead';
import { meaningOf } from './fieldMeaning';

const mockedChecks = getWebsiteChecks as unknown as ReturnType<typeof vi.fn>;
const CHECKED_AT = '2026-10-31T08:00:00.000Z';
const ON = new Date(CHECKED_AT).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function withQuery(children: ReactNode) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

describe('a checked official website (#2165)', () => {
  beforeEach(() => {
    onScreen = true;
    mockedChecks.mockReset();
    mockedChecks.mockResolvedValue({ checks: [
      { url: 'http://www.villadestetivoli.info/', outcome: 'dead', reason: 'domain-not-found', status: null, checkedAt: CHECKED_AT },
      { url: 'https://www.lourdes-france.org', outcome: 'answers', reason: 'answered', status: 200, checkedAt: CHECKED_AT },
      { url: 'http://monasterodisantachiara.com', outcome: 'dead', reason: 'domain-parked', status: null, checkedAt: CHECKED_AT },
      { url: 'https://www.uffizi.it/', outcome: 'unclear', reason: 'refused-by-site', status: 403, checkedAt: CHECKED_AT },
    ] });
  });

  it('says why a dead site is unreachable, and when it was checked', async () => {
    render(withQuery(<CheckedWebsite experienceId={205} url="http://www.villadestetivoli.info/"><a href="http://www.villadestetivoli.info/">site</a></CheckedWebsite>));
    expect(await screen.findByText(`site unreachable: domain not found, checked ${ON}`)).toBeInTheDocument();
    expect(mockedChecks).toHaveBeenCalledWith(205);
  });

  it('says a site responds, checked on a date, and never that it is safe', async () => {
    render(withQuery(<CheckedWebsite experienceId={170} url="https://www.lourdes-france.org"><a href="https://www.lourdes-france.org">site</a></CheckedWebsite>));
    // Named as the site's, never "answered on": under a card's heading that read as the
    // card's own question having been answered (#2195).
    const mark = await screen.findByText(`site responds (checked ${ON})`);
    expect(mark).toBeInTheDocument();
    expect(mark.textContent).not.toMatch(/safe|valid|correct/i);
  });

  it('calls a parked domain unreachable, and a refusal only not checked', () => {
    expect(checkWords({ outcome: 'dead', reason: 'domain-parked', checkedAt: CHECKED_AT })).toBe(`site unreachable: domain for sale, checked ${ON}`);
    expect(checkWords({ outcome: 'unclear', reason: 'refused-by-site', checkedAt: CHECKED_AT })).toBe('site not checked: the site refused the check');
    expect(checkWords({ outcome: 'dead', reason: 'page-not-found', checkedAt: CHECKED_AT })).toBe(`site unreachable: page not found (404), checked ${ON}`);
  });

  it('asks once for a card whose links share a place', async () => {
    render(withQuery(
      <>
        <CheckedWebsite experienceId={205} url="http://www.villadestetivoli.info/"><span>one</span></CheckedWebsite>
        <CheckedWebsite experienceId={205} url="https://www.uffizi.it/"><span>two</span></CheckedWebsite>
      </>,
    ));
    expect(await screen.findByText('site not checked: the site refused the check')).toBeInTheDocument();
    expect(mockedChecks).toHaveBeenCalledTimes(1);
  });

  it('asks nothing while the card is off screen', async () => {
    onScreen = false;
    render(withQuery(<CheckedWebsite experienceId={205} url="http://www.villadestetivoli.info/"><a href="http://www.villadestetivoli.info/">site</a></CheckedWebsite>));
    await waitFor(() => expect(mockedChecks).not.toHaveBeenCalled());
    expect(screen.queryByText(/site unreachable:/)).not.toBeInTheDocument();
  });

  it('asks nothing without the place, and shows the link as it is', async () => {
    render(withQuery(<CheckedWebsite url="http://www.villadestetivoli.info/"><a href="http://www.villadestetivoli.info/">site</a></CheckedWebsite>));
    expect(screen.getByRole('link', { name: 'site' })).toBeInTheDocument();
    await waitFor(() => expect(mockedChecks).not.toHaveBeenCalled());
  });

  it("marks a proposed website in the fact table's row, and not a part's", async () => {
    const website = meaningOf('metadata.website');
    render(withQuery(<>{website.render?.('http://www.villadestetivoli.info/', { proposed: [], experienceId: 205 }, 'after')}</>));
    expect(screen.getByRole('link', { name: 'http://www.villadestetivoli.info/' })).toBeInTheDocument();
    expect(await screen.findByText(`site unreachable: domain not found, checked ${ON}`)).toBeInTheDocument();
    mockedChecks.mockClear();
    render(withQuery(<>{website.render?.('https://www.uffizi.it/', { proposed: [], experienceId: 205, part: true }, 'after')}</>));
    await waitFor(() => expect(mockedChecks).not.toHaveBeenCalled());
  });

  it("marks the card head's official site in a word or two", async () => {
    const villa = {
      id: 205, external_id: '1025', name: "Villa d'Este, Tivoli", kind_id: 1, kind_name: 'World Heritage Sites',
      missing_since: null, source_membership: 'present', gone: false, kind: 'held', proposed: null,
      website_url: 'http://www.villadestetivoli.info/',
    } as ReviewQueueItem;
    render(withQuery(<CardHead item={villa} />));
    expect(screen.getByRole('link', { name: 'Official site' })).toHaveAttribute('href', 'http://www.villadestetivoli.info/');
    // Short in the links row, with no date (#2703); the whole check is the mark's hover.
    expect(await screen.findByText('✗ no answer')).toBeInTheDocument();
    expect(screen.queryByText((text) => text.includes(ON))).toBeNull();
    // The whole check is the mark's tooltip, and the mark takes focus, so the keyboard reaches it as the mouse does.
    const mark = screen.getByText('✗ no answer');
    expect(mark).toHaveAttribute('tabindex', '0');
    fireEvent.mouseOver(mark);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(`site unreachable: domain not found, checked ${ON}`);
  });
});
