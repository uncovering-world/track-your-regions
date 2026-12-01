/**
 * An official website on a review card, with whether it still answers (#2165).
 *
 * A proposal that replaces Lourdes's dead `fr.lourdes-france.org` with the live
 * `www.lourdes-france.org` looks exactly like one that replaces a working site with
 * a domain that no longer resolves, and 18 of the 106 websites held proposals
 * brought on 2026-10-30 were dead. The card says which, beside the link:
 *
 * - dead: a warning, *site unreachable*, that says why in words (*domain not
 *   found*, *page not found (404)*, *domain for sale*) and when it was checked;
 * - answers: a small check mark, *site responds*, with the date, and never that
 *   it is safe: an expired domain bought by someone else answers too;
 * - unclear: a neutral note that the site was not checked, and why.
 *
 * Every line names the site: beside *official site* under a card's heading,
 * "answered on 31 Oct" read as the card's question having been answered (#2195).
 * The date is day and month; an outcome is kept for a day, so the year is noise.
 *
 * Nothing else on the card changes, and the curator still decides. The check is the
 * backend's (`getWebsiteChecks`), one request per card, asked once the link is near
 * the screen (`useNearViewport`), so a page of cards checks the ones a curator scrolls
 * to and never the whole queue.
 */

import { useRef, type ReactNode } from 'react';
import { Box, Tooltip, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { useQuery } from '@tanstack/react-query';
import { getWebsiteChecks, type WebsiteCheckResult } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { useNearViewport } from '../../hooks/useNearViewport';

const DEAD_WORDS: Partial<Record<WebsiteCheckResult['reason'], string>> = {
  'domain-not-found': 'domain not found',
  'connection-refused': 'connection refused',
  'page-not-found': 'page not found (404)',
  'page-gone': 'page gone (410)',
  'domain-parked': 'domain for sale',
};

const UNCLEAR_WORDS: Partial<Record<WebsiteCheckResult['reason'], string>> = {
  'refused-by-site': 'the site refused the check',
  'unexpected-answer': 'the site gave an unexpected answer',
  'server-error': 'the site answered with a server error',
  'timed-out': 'the site did not answer in time',
  'tls-failure': 'its secure connection failed',
  'not-public': 'it is not a public address',
  'too-many-redirects': 'it redirects too many times',
  'not-checkable': 'it is not a web address',
  failed: 'the request failed',
};

const onDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** The words beside a checked link. */
export function checkWords(check: Pick<WebsiteCheckResult, 'outcome' | 'reason' | 'checkedAt'>): string {
  const when = onDate(check.checkedAt);
  if (check.outcome === 'answers') return `site responds (checked ${when})`;
  if (check.outcome === 'dead') return `site unreachable: ${DEAD_WORDS[check.reason] ?? 'no answer'}, checked ${when}`;
  return `site not checked: ${UNCLEAR_WORDS[check.reason] ?? 'no reason given'}`;
}

/**
 * The check in a word or two, for a card's links row (#2703): "✓ answers", "✗ no answer" or
 * "not checked", with the whole of `checkWords` on hover. A links row has room for no date.
 */
export function shortCheckWords(check: Pick<WebsiteCheckResult, 'outcome'>): string {
  if (check.outcome === 'answers') return '✓ answers';
  if (check.outcome === 'dead') return '✗ no answer';
  return 'not checked';
}

function ShortMark({ check }: { check: WebsiteCheckResult }) {
  return (
    <Tooltip title={`The ${checkWords(check)}.`} describeChild>
      {/* Focusable, so the whole check with its day opens from the keyboard as on hover. */}
      <Typography component="span" variant="caption" color={check.outcome === 'dead' ? 'warning.main' : 'text.secondary'}
        tabIndex={0} sx={{ fontSize: 13, whiteSpace: 'nowrap' }}>
        {shortCheckWords(check)}
      </Typography>
    </Tooltip>
  );
}

function CheckMark({ check }: { check: WebsiteCheckResult }) {
  const words = checkWords(check);
  if (check.outcome === 'dead') {
    return (
      <Typography component="span" variant="caption" color="warning.main" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
        <WarningAmberIcon sx={{ fontSize: 14 }} aria-hidden />
        {words}
      </Typography>
    );
  }
  if (check.outcome === 'answers') {
    return (
      <Tooltip title="The site answered when it was checked. That does not say it is the place's site or that it is safe: an expired domain someone else bought answers too." describeChild>
        <Typography component="span" variant="caption" color="text.secondary" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
          <CheckIcon sx={{ fontSize: 14 }} aria-hidden />
          {words}
        </Typography>
      </Tooltip>
    );
  }
  return <Typography component="span" variant="caption" color="text.secondary">{words}</Typography>;
}

/**
 * `children` (the link) with the check of `url` beside it. Without the place's id
 * there is nothing to ask, and the link is shown as it is.
 */
export function CheckedWebsite({ experienceId, url, short = false, children }: {
  experienceId?: number;
  url: string;
  /** The check in a word or two (`shortCheckWords`), for a links row. */
  short?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const near = useNearViewport(box);
  const { data } = useQuery({
    queryKey: queryKeys.experience.websiteChecks(experienceId ?? 0),
    queryFn: () => getWebsiteChecks(experienceId as number),
    enabled: near && experienceId !== undefined,
    // The backend keeps an outcome for a day; an hour here spares the request.
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const check = data?.checks.find(one => one.url === url);
  return (
    <Box component="span" ref={box} sx={{ display: 'inline-flex', alignItems: 'center', columnGap: 0.75, flexWrap: 'wrap' }}>
      {children}
      {check && (short ? <ShortMark check={check} /> : <CheckMark check={check} />)}
    </Box>
  );
}
