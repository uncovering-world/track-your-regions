/**
 * The privacy page, the legal notice and the line that leads to them (#1177):
 * what each says where the deployment names who runs it, where it names nobody,
 * and where that read failed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter } from 'react-router';
import { PASSWORD_RESET_LINK_HOURS } from '@tyr/shared/auth';
import type { SiteDetails } from '../../api/client.generated';

const { getSite } = vi.hoisted(() => ({ getSite: vi.fn() }));
vi.mock('../../api/client.generated', () => ({ getSite }));

import { THIRD_PARTIES } from '../../constants/thirdPartyHosts';
import { SiteFooter } from '../shared/SiteFooter';
import { LegalNoticePage } from './LegalNoticePage';
import { PrivacyPage } from './PrivacyPage';

const NAMED: SiteDetails = {
  operatorName: 'Example Travellers', operatorAddress: '1 Example Street, 12345 Exampletown', operatorEmail: 'contact@example.org', hostLogDays: 14,
};
const NOBODY: SiteDetails = { operatorName: null, operatorAddress: null, operatorEmail: null, hostLogDays: null };

beforeEach(() => { getSite.mockReset(); });

function show(page: React.ReactNode, details: SiteDetails | Error, at = '/privacy') {
  if (details instanceof Error) getSite.mockRejectedValue(details); else getSite.mockResolvedValue(details);
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
}
const linksOf = (within_: HTMLElement) => within(within_).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);

describe('the line that ends every page', () => {
  it('leads to both pages where the operator is named, and marks the one that is open', async () => {
    show(<SiteFooter />, NAMED, '/legal-notice');
    await screen.findByRole('link', { name: 'Legal notice', current: 'page' });
    expect(linksOf(screen.getByRole('contentinfo'))).toEqual([['Privacy', '/privacy'], ['Legal notice', '/legal-notice']]);
    expect(screen.getByRole('link', { name: 'Privacy', current: false })).toBeInTheDocument();
  });

  it.each([['names nobody', NOBODY], ['gives only an email', { ...NOBODY, operatorEmail: 'contact@example.org' }], ['did not answer', new Error('down')]])(
    'leads to the privacy page alone where the deployment %s', async (_, details) => {
      show(<SiteFooter />, details);
      await waitFor(() => expect(getSite).toHaveBeenCalled());
      await new Promise((done) => { setTimeout(done, 0); });
      expect(linksOf(screen.getByRole('contentinfo'))).toEqual([['Privacy', '/privacy']]);
    });
});

describe('the legal notice', () => {
  it('shows the settings as text, a tag in one included', async () => {
    const { container } = show(<LegalNoticePage PageLink={Link} />, { ...NAMED, operatorName: '<img src=x onerror=alert(1)>' });
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('address')).toHaveTextContent('1 Example Street, 12345 Exampletown');
    expect(screen.getByRole('link', { name: 'contact@example.org' })).toHaveAttribute('href', 'mailto:contact@example.org');
    expect(document.title).toContain('Legal notice');
  });

  it('says there is none where the deployment names nobody, and says a failed read apart', async () => {
    const { unmount } = show(<LegalNoticePage PageLink={Link} />, NOBODY);
    expect(await screen.findByText(/has published no legal notice/)).toBeInTheDocument();
    unmount();
    show(<LegalNoticePage PageLink={Link} />, new Error('down'));
    expect(await screen.findByText(/did not load/)).toBeInTheDocument();
    expect(screen.queryByText(/has published no legal notice/)).toBeNull();
  });
});

describe('the privacy page', () => {
  const keptOf = (record: string) => within(screen.getByRole('row', { name: (words) => words.startsWith(record) })).getAllByRole('cell').at(-1);

  it('names every server a browser contacts, each host of it', () => {
    show(<PrivacyPage PageLink={Link} />, NAMED);
    const table = screen.getByRole('table', { name: 'Who else your browser contacts' });
    for (const { name, hosts } of THIRD_PARTIES) {
      const row = within(table).getByRole('row', { name: (words) => words.startsWith(name) });
      for (const host of hosts) expect(within(row).getByText(host)).toBeInTheDocument();
    }
  });

  it('says how long a hash of a letter’s link is kept, by the link’s own hours and the six until a cleanup', () => {
    show(<PrivacyPage PageLink={Link} />, NAMED);
    expect(keptOf('Forgotten password')).toHaveTextContent(`Until your password changes, or ${PASSWORD_RESET_LINK_HOURS + 6} hours at most`);
  });

  it('leads to the two sections of the Account page', () => {
    show(<PrivacyPage PageLink={Link} />, NAMED);
    expect(screen.getByRole('link', { name: 'Download your data' })).toHaveAttribute('href', '/account#your-data');
    expect(screen.getByRole('link', { name: 'Delete your account' })).toHaveAttribute('href', '/account#delete-account');
  });

  it('gives the contact and the log\'s days the deployment sets', async () => {
    show(<PrivacyPage PageLink={Link} />, NAMED);
    expect(await screen.findByText('This site is run by Example Travellers.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'contact@example.org' })).toHaveAttribute('href', 'mailto:contact@example.org');
    expect(screen.getByRole('link', { name: 'legal notice' })).toHaveAttribute('href', '/legal-notice');
    expect(keptOf('Request log')).toHaveTextContent('14 days');
  });

  it('falls back to the operator of this site, with no address and no legal notice', async () => {
    show(<PrivacyPage PageLink={Link} />, NOBODY);
    expect(await screen.findByText(/write to the operator of this site\.$/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'legal notice' })).toBeNull();
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
    expect(keptOf('Request log')).toHaveTextContent('The operator of this site has not said');
  });

  it.each([[0, 'Not at all: the host keeps no such log'], [1, '1 day']])('words a log kept %i days', async (hostLogDays, words) => {
    show(<PrivacyPage PageLink={Link} />, { ...NOBODY, hostLogDays });
    await waitFor(() => expect(keptOf('Request log')).toHaveTextContent(words));
  });

  it('says what a failed read leaves out, invents nothing in its place, and reads again', async () => {
    show(<PrivacyPage PageLink={Link} />, new Error('down'));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText(/This site is run by/)).toBeNull();
    expect(keptOf('Request log')).toHaveTextContent('Not loaded');
    getSite.mockResolvedValue(NAMED);
    fireEvent.click(retry);
    expect(await screen.findByText('This site is run by Example Travellers.')).toBeInTheDocument();
  });
});
