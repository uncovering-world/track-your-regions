/**
 * Jev's reading of what a visitor finds at an arriving place (#1768,
 * ADR-0087), shown and never chosen. It is what tells a part of a larger
 * place, an object kept elsewhere or a culture from a site, which the run's
 * witnesses cannot (ADR-0128): the Lupanar has a guide and photographs, and is
 * one house of Pompeii.
 *
 * Shown only where Jev reads the card as wrong (anything but a place with
 * something to see) and is sure of it (`JEV_SURE`), as one quiet line drawn
 * through `JevReading` (#1926, #2703, #2188): 196 of the 296 readings on dev
 * only echoed what the card proposes, and a percentage helps no curator
 * answer, so only an admin reads it, behind the words. A *visit* reading, or
 * one Jev is not sure of, is still stored and counted (AI Settings), but draws
 * nothing here.
 */

import { Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { suggestVisit, type VisitSuggestion } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { JEV_SURE, JevReading, levelWords } from './JevReading';

type Reading = NonNullable<VisitSuggestion['suggestion']>;

/** What Jev reads a place as, in the words the line uses. */
const READING_WORDS: Record<Reading['reading'], string> = {
  visit: 'a place with something to see',
  part: 'a part of a larger place',
  object: 'an object kept elsewhere, not a place',
  gone: 'a place that stood and is gone: taken down, demolished or destroyed',
  nothing: 'a place with little or nothing to see, and never a sight',
  'not-a-place': "not a place: a culture, a kingdom, a period, an institution or a city's ancient name",
  group: 'a group of separate places, each visited on its own',
  'other-kind': 'a place visited for something other than its kind',
};

/** Jev's reading of a place at its level: "Jev reads it as a part of a larger place" where it is sure. */
export function readingWords(reading: Reading): string {
  const what = READING_WORDS[reading.reading];
  return levelWords(reading.confidence, what, `Jev reads it as ${what}`);
}

/** Jev's doubt in the line's words: "Jev doubts this card: a part of a larger place". */
export function suspicionWords(reading: Reading): string {
  return `Jev doubts this card: ${READING_WORDS[reading.reading]}`;
}

/**
 * The line, where this deployment asks Jev and it read the place, surely, as
 * anything but a place with something to see; nothing otherwise, and nothing
 * while it is asked or after a failed read. Keyed by the place's name as well
 * as its id: the server answers for the place as it stands, and a card
 * showing it renamed asks again.
 */
export function VisitReadingLine({ experienceId, name }: { experienceId: number; name: string }) {
  const { data } = useQuery({
    queryKey: queryKeys.experience.visitSuggestion(experienceId, name),
    queryFn: () => suggestVisit(experienceId),
    staleTime: 300_000,
    retry: false,
  });
  const reading = data?.suggestion;
  if (!reading || reading.reading === 'visit' || reading.confidence < JEV_SURE) return null;
  return (
    <Typography variant="body2" color="text.secondary" display="block" role="note" sx={{ mt: 0.5, fontSize: 13 }}>
      <JevReading confidence={reading.confidence} words={suspicionWords(reading)} />
    </Typography>
  );
}
