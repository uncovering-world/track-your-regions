/**
 * A World Heritage Site that arrives for a curator (#2648): the question the
 * card asks, what the List says of the site, and the reasons it may be kept out.
 *
 * A site the List struck off reaches the catalogue only through Wikidata, so
 * the card names the page that was read: Liverpool – Maritime Mercantile City
 * arrives with its listing from 2004 to 21 July 2021 and its Danger List stay
 * from 2012, which Wikidata leaves open and which ends with the delisting. A
 * site the List names arrives from UNESCO's page about it. An arrival has no
 * current value, so the table holds each fact once, beside the page it was
 * read from (docs/tech/interface-writing.md, rules 8 and 10).
 */

import type { ReactNode } from 'react';
import { Link, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import type { HeritageFacts, ReviewQueueItem } from '../../api/reviewQueue';
import { formatApproximateDate } from '../../utils/dateFormat';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { CriteriaChips } from './CriteriaChips';

type Period = HeritageFacts['stays'][number];
type Listing = HeritageFacts['listings'][number];

/** The reasons "Keep out" offers a World Heritage arrival, and their words on this card. */
export const HERITAGE_KEEP_OUT_REASONS = ['not-this-kind', 'not-one-place', 'duplicate', 'other'] as const;
export const HERITAGE_KEEP_OUT_WORDS = {
  'not-this-kind': 'Never a World Heritage Site',
  'not-one-place': 'Part of a site still listed',
  'duplicate': 'Same as another place',
} as const;

/** The item a statement is on: `Q2021552` of `Q2021552$…`. */
const itemOf = (statement: string | null | undefined): string | null => statement?.split('$')[0] ?? null;

/** Whether the arrival's listing ended: a site the List struck off. */
export const arrivesRemoved = (heritage: HeritageFacts): boolean => heritage.listings.at(-1)?.ended === true;

/** The arrival's yes, in the card's words. */
export const heritagePublishLabel = (heritage: HeritageFacts): string => (arrivesRemoved(heritage) ? 'Publish as former' : 'Publish');

/**
 * The card's question and the one line under it. `seenIn` names the kinds
 * readers already see the place under: an arrival under World Heritage is then
 * not a place nobody can see.
 */
export function heritageArrivalQuestion(name: string, heritage: HeritageFacts, seenIn: readonly string[] = []): { question: string; line: string } {
  const kinds = seenIn.length > 1 ? `${seenIn.slice(0, -1).join(', ')} and ${seenIn.at(-1)}` : seenIn[0];
  const readers = kinds ? `Readers see it only under ${kinds} until you publish.` : 'Readers don’t see it until you publish.';
  return arrivesRemoved(heritage)
    ? { question: `Publish ${name} as a former World Heritage Site?`, line: `UNESCO’s list no longer names it. ${readers}` }
    : { question: `Publish ${name} as a World Heritage Site?`, line: readers };
}

/** The periods' dates as a statement states them: a day, and the statement it was read from. */
type Stated = { from: { statement?: string | null } | null; until: { statement?: string | null } | null };

/**
 * The page a World Heritage fact was read from: the Wikidata item a period's
 * statement names, or else UNESCO's page about the site, each named by the
 * place it is about (Cologne Cathedral's stay of 2004 to 2006 is Wikidata's).
 */
export function heritagePage(
  place: { name: string; externalId: string }, periods: readonly Stated[] = [],
): { label: string; href: string | null } {
  const stated = periods.map((period) => itemOf(period.from?.statement) ?? itemOf(period.until?.statement)).find(Boolean);
  if (stated) return { label: `Wikidata: ${place.name}`, href: wikidataItemUrl(stated) };
  return { label: `UNESCO: ${place.name}`, href: `https://whc.unesco.org/en/list/${encodeURIComponent(place.externalId)}` };
}

/**
 * The page each of an arrival's facts was read from. A site the List struck
 * off arrives from Wikidata whole (Liverpool); a listed site's facts are
 * UNESCO's, but for the stays Wikidata states (Cologne's 2004 to 2006).
 */
export function heritageSources(item: Pick<ReviewQueueItem, 'name' | 'external_id'>, heritage: HeritageFacts) {
  const place = { name: item.name, externalId: item.external_id };
  const all = heritagePage(place, [...heritage.listings, ...heritage.stays]);
  if (arrivesRemoved(heritage)) return { listing: all, stays: all, inscription: all };
  return { listing: heritagePage(place, heritage.listings), stays: heritagePage(place, heritage.stays), inscription: heritagePage(place) };
}

const dayOf = (date: Period['from']): string => (date ? formatApproximateDate(date) : 'not known');

/** "2004 – 21 Jul 2021": a period's two ends, an open one as "Since 1987". */
function spanOf(period: Period): string {
  if (!period.ended) return `Since ${dayOf(period.from)}`;
  return `${dayOf(period.from)} – ${dayOf(period.until)}`;
}

const listingText = (listings: Listing[]): string => (listings.length === 0
  ? 'Not given'
  : listings.map((listing) => `${spanOf(listing)}${listing.ending === 'delisted' ? ', removed' : ''}`).join('. '));

/** Whether a stay ends on the day the listing ended, with no end of its own stated: the run closed it then. */
function endsWithListing(stay: Period, listings: Listing[]): boolean {
  const end = listings.at(-1)?.until;
  return stay.ended && !stay.until?.statement && end != null && stay.until != null
    && stay.until.year === end.year && stay.until.month === end.month && stay.until.day === end.day;
}

const hectares = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });

/** The page a fact was read from, linked where its address is one a reader may follow. */
function SourceLink({ source }: { source: { label: string; href: string | null } }) {
  const href = safeHref(source.href);
  return href
    ? <Link href={href} target="_blank" rel="noopener noreferrer" variant="body2">{source.label}</Link>
    : <Typography variant="body2">{source.label}</Typography>;
}

/** The arrival's facts, one row each, beside the page they were read from. */
export function HeritageArrivalTable({ item, heritage }: {
  item: Pick<ReviewQueueItem, 'name' | 'external_id'>;
  heritage: HeritageFacts;
}) {
  const sources = heritageSources(item, heritage);
  const rows: Array<{ fact: string; value: ReactNode; note?: string; source: { label: string; href: string | null } }> = [
    { fact: 'On the List', value: listingText(heritage.listings), source: sources.listing },
    {
      fact: 'Danger List stays',
      value: heritage.stays.length === 0 ? 'None' : heritage.stays.map(spanOf).join('. '),
      ...(heritage.stays.some((stay) => endsWithListing(stay, heritage.listings)) ? { note: 'Ends on the day it left the List.' } : {}),
      source: sources.stays,
    },
    { fact: 'Inscription criteria', value: <CriteriaChips criteria={heritage.criteria ?? []} />, source: sources.inscription },
    { fact: 'Area', value: heritage.area_ha === null ? 'Not given' : `${hectares.format(heritage.area_ha)} ha`, source: sources.inscription },
  ];

  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Fact</TableCell>
          <TableCell>Value</TableCell>
          <TableCell>Read from</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.map(({ fact, value, note, source }) => (
          <TableRow key={fact}>
            <TableCell sx={{ verticalAlign: 'top' }}>{fact}</TableCell>
            <TableCell sx={{ verticalAlign: 'top' }}>
              {value}
              {note && <Typography variant="caption" color="text.secondary" display="block">{note}</Typography>}
            </TableCell>
            <TableCell sx={{ verticalAlign: 'top' }}><SourceLink source={source} /></TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
