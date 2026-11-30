/**
 * The figures a kind's rule weighed a place by, folded under a card's answers
 * (#2650, #2179): the place against the bar of the run that judged it, and, on
 * an arrival, against the kind's median. Aqua Claudia, refused by Archaeology:
 * 24 Wikipedia editions against a bar of 34, 45,185 readers a year against
 * 147,700. Turin Cathedral, arriving in Places of worship: 33 against 16, and a
 * median of 9.
 *
 * Each row names its source, linked: Wikipedia for the editions, the page views
 * for the readers, Wikivoyage for the guide's mark. A figure not read is a dash,
 * never a zero; a card whose run read no bars shows the place's own column.
 */

import { Link, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { fetchAdmissionFigures, type AdmissionFigures } from '../../api/admissionFigures';
import { queryKeys } from '../../api/queryKeys';
import { readershipYearWords } from '../../utils/dateFormat';
import { safeHref } from '../../utils/safeHref';
import { HelpHint } from './HelpHint';
import { ReadFold, type ReadRow } from './ReadFold';

/** Read again after ten minutes, or at once after an answer, which invalidates `reviewQueueAll`. */
const FIGURES_STALE_MS = 10 * 60_000;
const DASH = '—';

const figure = (value: number | null | undefined): string => (value == null ? DASH : Math.round(value).toLocaleString('en-US'));
function mark(value: boolean | null | undefined): string {
  if (value == null) return DASH;
  return value ? 'Yes' : 'No';
}

/** A source, linked where its address is known, else named. */
function Source({ to, children }: { to: string | null; children: string }) {
  const href = safeHref(to);
  if (!href) return <>{children}</>;
  return <Link href={href} target="_blank" rel="noopener noreferrer">{children} ↗</Link>;
}

/** The item's entry on Wikidata, at a section or a statement. */
const wikidataAt = (item: string | null, anchor: string): string | null =>
  (item ? `https://www.wikidata.org/wiki/${item}#${anchor}` : null);

/** The article's readers in every language, as the page views tool counts them. */
function pageViews(article: string | null): string | null {
  if (!article) return null;
  try {
    const url = new URL(article);
    const title = decodeURIComponent(url.pathname.replace(/^\/wiki\//, ''));
    return `https://pageviews.wmcloud.org/langviews/?project=${url.host}&page=${encodeURIComponent(title)}&range=last-year`;
  } catch {
    return null;
  }
}

/** A heading or a label with its ⓘ. */
function Hinted({ children, hint, label }: { children: string; hint: string; label: string }) {
  return (
    <Stack direction="row" spacing={0.5} alignItems="center" component="span">
      <span>{children}</span>
      <HelpHint text={hint} label={label} />
    </Stack>
  );
}

/**
 * The rows: the place's editions and readers against the bar (and the median),
 * then, where `marks` asks, the readers bar a guide's mark opens and the marks.
 */
export function figureRows(figures: AdmissionFigures, { median, marks }: { median: boolean; marks: boolean }): ReadRow[] {
  const { place, bars, item, wikipediaUrl } = figures;
  const withMedian = (cells: ReactNode[], value: number | null | undefined) => (median ? [...cells, figure(value)] : cells);
  const rows: ReadRow[] = [
    {
      label: 'Wikipedia editions',
      cells: withMedian([figure(place.editions), figure(bars?.editions)], figures.median?.editions),
      source: <Source to={wikidataAt(item, 'sitelinks-wikipedia') ?? wikipediaUrl}>Wikipedia</Source>,
    },
    {
      label: 'Readers a year',
      cells: withMedian([figure(place.readers), figure(bars?.readers)], figures.median?.readers),
      source: <Source to={pageViews(wikipediaUrl)}>Page views</Source>,
    },
  ];
  if (!marks) return rows;
  const named = place.guide === true || place.atlas === true || place.heritage === true;
  const blank = median ? [''] : [];
  return [
    ...rows,
    {
      label: (
        <Hinted hint="Only for a place a guide, Atlas Obscura or the World Heritage List names." label="which places this bar is for">
          Readers a year, where a guide uses it
        </Hinted>
      ),
      cells: [named ? figure(place.readers) : DASH, figure(bars?.guidedReaders), ...blank],
      source: <Source to={pageViews(wikipediaUrl)}>Page views</Source>,
    },
    { label: 'A travel guide uses it', cells: [mark(place.guide), '', ...blank], source: <Source to={wikidataAt(item, 'sitelinks-wikivoyage')}>Wikivoyage</Source> },
    { label: 'Atlas Obscura lists it', cells: [mark(place.atlas), '', ...blank], source: <Source to={wikidataAt(item, 'P7772')}>Atlas Obscura</Source> },
    { label: 'On the World Heritage List', cells: [mark(place.heritage), '', ...blank], source: <Source to={wikidataAt(item, 'P757')}>World Heritage List</Source> },
  ];
}

/** The membership's figures; none asked where there is no membership. */
export function useAdmissionFigures(membershipId: number | null | undefined) {
  return useQuery({
    queryKey: queryKeys.curation.admissionFigures(membershipId ?? 0),
    queryFn: () => fetchAdmissionFigures(membershipId!),
    enabled: membershipId != null,
    staleTime: FIGURES_STALE_MS,
  });
}

/**
 * Whether the place reaches one of the bars it enters by: its editions, its
 * readers, or, where a guide or a list names it, the readers bar that opens.
 */
export function overABar({ place, bars }: AdmissionFigures): boolean {
  if (!bars) return false;
  const named = place.guide === true || place.atlas === true || place.heritage === true;
  const reaches = (value: number | null, bar: number | null) => value !== null && bar !== null && value >= bar;
  return reaches(place.editions, bars.editions) || reaches(place.readers, bars.readers)
    || (named && reaches(place.readers, bars.guidedReaders));
}

/**
 * A figures read that failed, in its place under the answers, with a way to
 * ask again: the answers above stand without it.
 */
export function FiguresUnread({ onRetry }: { onRetry: () => unknown }) {
  return (
    <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
      The figures the rule read could not be loaded.{' '}
      <Link component="button" type="button" variant="body2" onClick={() => { onRetry(); }}>Try again</Link>
    </Typography>
  );
}

/**
 * An arrival's claim, the line above its question: why a door alone let it in
 * where one did (`asked`, the code in words), else that it is over the world
 * tier's bars where its figures say so. Nothing where neither is known.
 */
export function AdmissionClaim({ asked, figures }: { asked?: string; figures?: AdmissionFigures }) {
  if (!asked && !(figures && overABar(figures))) return null;
  return (
    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mb: 0.5 }}>
      <Typography variant="body1" color="text.secondary">
        {asked ?? 'The rule lets it in: it is over the world tier’s bars.'}
      </Typography>
      {!asked && <HelpHint text="A place enters when it reaches any one bar." label="how a place enters" />}
    </Stack>
  );
}

export function AdmissionFiguresFold({ figures, name, median = false, marks = false }: {
  figures: AdmissionFigures;
  /** The place, as the first column's heading. */
  name: string;
  /** The kind's median beside the bar: an arrival's card, where the question is how far over it is. */
  median?: boolean;
  /** The readers bar a guide's mark opens and the marks themselves: a refusal under every bar, or an arrival a mark let in. */
  marks?: boolean;
}) {
  const columns: ReactNode[] = [name, 'The bar'];
  if (median) {
    columns.push(
      <Hinted hint="Half the places this kind holds have fewer." label="what the median is">
        Kind’s median
      </Hinted>,
    );
  }
  const year = figures.bars?.year;
  return (
    <ReadFold
      columns={columns}
      rows={figureRows(figures, { median, marks })}
      caption={year ? (
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
          The bars are those of the run that judged it. Readers are counted from {readershipYearWords(year)}.
        </Typography>
      ) : undefined}
    />
  );
}
