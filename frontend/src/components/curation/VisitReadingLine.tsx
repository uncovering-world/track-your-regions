/**
 * Jev's reading of what a visitor finds at an arriving place (#1768,
 * ADR-0087), shown and never chosen. It is what tells a part of a larger
 * place, an object kept elsewhere or a culture from a site, which the run's
 * witnesses cannot (ADR-0128): the Lupanar has a guide and photographs, and is
 * one house of Pompeii.
 *
 * Shown only where Jev reads the card as wrong (anything but a place with
 * something to see) and is sure of it (`JEV_SURE`), as one quiet line with no
 * figure (#1926, #2703): 196 of the 296 readings on dev only echoed what the
 * card proposes, and a percentage helps nobody answer. A *visit* reading, or
 * one Jev is not sure of, is still stored and counted (AI Settings), but draws
 * nothing here.
 */

import { Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { suggestVisit, type VisitSuggestion } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { JEV_SURE } from './ComponentItemsCard';

type Reading = NonNullable<VisitSuggestion['suggestion']>;

/** What Jev reads a place as, in the words the line uses. */
const READING_WORDS: Record<Reading['reading'], string> = {
  visit: 'a place with something to see',
  part: 'a part of a larger place',
  object: 'an object kept elsewhere, not a place',
  nothing: 'a place with little or nothing left to see',
  'not-a-place': 'not one place: a culture, a kingdom or a group of sites',
  'other-kind': 'a place visited for something other than its kind',
};

/**
 * Jev's confidence is the margin over its other options, so a low one is a
 * near coin toss rather than a weak yes: said as leaning, not as reading.
 */
export function readingWords(reading: Reading): string {
  const percent = `${Math.round(reading.confidence * 100)} %`;
  return reading.confidence < 0.5
    ? `Jev is unsure, leans to ${READING_WORDS[reading.reading]} · ${percent}`
    : `Jev reads it as ${READING_WORDS[reading.reading]} · ${percent}`;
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
      {suspicionWords(reading)}
    </Typography>
  );
}
