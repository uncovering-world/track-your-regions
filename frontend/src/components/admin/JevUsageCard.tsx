/**
 * Jev on the review page (#1260): what its suggestions have cost, and how often
 * curators chose the source it suggested.
 *
 * Jev suggests which of two sources' views a place should show on the sources
 * card; a curator decides. The agreement counts the choices a curator made for
 * the same views Jev was asked about — a choice that kept the place's own value
 * has nothing to compare.
 */

import { Card, CardContent, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { getJevUsage, type JevUsage } from '../../api/admin/jev';
import { queryKeys } from '../../api/queryKeys';
import { plural } from '../../utils/plural';

/** Dollars as a reader reads them: cents once there are any, two significant digits below a cent. */
function costOf(usd: number): string {
  if (usd === 0) return '$0';
  return usd < 0.01 ? `$${usd.toPrecision(2)}` : `$${usd.toFixed(2)}`;
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <Stack spacing={0.25}>
      <Typography variant="h6">{value}</Typography>
      <Typography variant="caption" color="text.secondary">{label}</Typography>
    </Stack>
  );
}

/** The share of curators' answers that took what Jev suggested, or a dash where none compares. */
const agreementOf = (compared: number, agreed: number) => (compared > 0 ? `${Math.round((agreed / compared) * 100)} %` : '—');

/** The questions Jev is asked, as the breakdown names them. */
const QUESTION_WORDS: Record<JevUsage['byQuestion'][number]['question'], string> = {
  views: 'which source’s view a place shows',
  componentItems: 'whether a candidate item is the component',
  pointHints: 'whether a hint is where a roughly placed component stands',
  mergeProposals: 'what two near places with alike names are',
  visits: 'what a visitor finds at an arriving place',
  kinds: 'which kind, live or planned, an arriving place belongs to',
  lifeMarkers: 'whether a marker stands where a famous person lived, studied or worked',
  lifeActs: 'what a famous person did at the place their marker stands on',
  lifeHomes: 'whether a house was part of a famous person’s life, by its Wikipedia article',
  lifeHomeActs: 'what a famous person did at the house, by its Wikipedia article',
  lifeBiographies: 'whether a place was part of a famous person’s life, and what they did there, by the Wikipedia articles about them',
  lifeCaptivity: 'whether a famous person was held prisoner at a castle, a prison or a camp',
  partYears: 'when each part of an extended World Heritage site joined the List, by its Wikipedia articles',
};

/** What a run reads of a marker's inscription or of an article, which no curator answers, so their lines compare nothing. */
const UNANSWERED: ReadonlySet<string> = new Set(['lifeMarkers', 'lifeActs', 'lifeHomes', 'lifeHomeActs', 'lifeBiographies', 'lifeCaptivity', 'partYears']);

/** What one question's line says of its calls. */
function questionLine({ question, calls, usd, compared, agreed }: JevUsage['byQuestion'][number]): string {
  const asked = `${QUESTION_WORDS[question]}: ${plural(calls, 'suggestion')}, ${costOf(usd)}`;
  return UNANSWERED.has(question)
    ? asked
    : `${asked}, curators agreed ${agreementOf(compared, agreed)} of ${plural(compared, 'answer')}`;
}

export function JevUsageCard() {
  const { data } = useQuery({ queryKey: queryKeys.ai.jevUsage, queryFn: getJevUsage });
  if (!data) return null;
  return (
    <Card sx={{ mb: 3 }}>
      <CardContent>
        <Typography variant="h6">Jev suggestions</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {data.configured
            ? 'On the review page, Jev suggests which source’s name, picture or point a place should show. '
              + 'It suggests whether a candidate Wikidata item is the component it was proposed for. '
              + 'It suggests whether two near places with alike names are one place, two, or one part of the other. '
              + 'It suggests what a visitor finds at an arriving place. A curator decides. '
              + 'Two runs use its answer themselves. The Find component items search records a candidate Jev is sure of, '
              + 'with nothing on its card against it. The Famous people’s markers sync admits a marker by what its inscription says.'
            : 'Not configured: set JEV_API_KEY to show Jev’s suggestions on the review page. '
              + 'It also lets the Find component items search record the candidates Jev is sure of, '
              + 'and the Famous people’s markers sync admit new markers.'}
        </Typography>
        <Stack direction="row" spacing={4} flexWrap="wrap" useFlexGap>
          <Figure label="suggestions asked for" value={String(data.calls)} />
          <Figure label="input tokens" value={data.inputTokens.toLocaleString()} />
          <Figure label="cost" value={costOf(data.usd)} />
          <Figure
            label={`curators chose what Jev suggested, of ${plural(data.compared, 'answer')}`}
            value={agreementOf(data.compared, data.agreed)}
          />
        </Stack>
        <Stack spacing={0.5} sx={{ mt: 2 }}>
          {data.byQuestion.map(question => (
            <Typography key={question.question} variant="body2" color="text.secondary">
              {questionLine(question)}
            </Typography>
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}
