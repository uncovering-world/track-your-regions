/**
 * The kinds that hold the place besides the ones the card asks about, and how
 * it stands in each (#2187). A curator asked whether the Dormition Cathedral
 * in Kharkiv is a Tower reads "Also in Places of worship" and judges the
 * question knowing the catalogue has it already; one reading a refusal reads
 * which kinds took the place in.
 *
 * A kind it is offered in, or arriving in, is named on one line; a kind that
 * kept it out takes a line of its own, with why, in the words the refusal's
 * own card uses (`admissionLine`). The read is the one the curation dialog's
 * Kinds section makes (`fetchPlaceKinds`, #2022), so an answer either side
 * moves both. Nothing is drawn where no other kind holds the place, or before
 * the read answers.
 */

import { Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { fetchPlaceKinds, type PlaceKindStanding } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { admissionLine } from './admissionWords';
import { kindNoun } from '../../utils/experienceTypes';

const QUIET = { fontSize: 13, lineHeight: 1.45, color: 'text.secondary' } as const;

/** A kind the place is in, or arriving in, as the "Also in" line names it. */
export function heldWords(kind: PlaceKindStanding): string {
  return kind.state === 'waiting' ? `${kind.kindName}, waiting for a curator` : kind.kindName;
}

/** How `admissionLine` opens a curator's no or a hand-kept one, after which the line names who and why. */
const CURATORS_WORDS = 'Kept out by ';

/** A kind that kept the place out, by its rule or a curator's no, with why. */
export function keptOutWords(kind: PlaceKindStanding, name: string): string {
  const keptOut = kind.state === 'kept-out' ? { reasonCode: kind.answerReasonCode } : null;
  const why = admissionLine(kind.why, { keptOut, name, kindNoun: kindNoun(kind.kindId) }).text;
  // A curator's no is already worded as theirs ("Kept out by a curator: …"): the kind goes inside it.
  if (why.startsWith(CURATORS_WORDS)) return `Kept out of ${kind.kindName} by ${why.slice(CURATORS_WORDS.length)}`;
  // A rule's line is a sentence of its own, often opening with a name ("Wikidata gives it no class…"): kept whole.
  return `Kept out of ${kind.kindName}. ${why}`;
}

/** The lines, from the place's kinds less the ones the card asks about. */
export function otherKindsLines(kinds: readonly PlaceKindStanding[], askedKindIds: readonly number[], name: string): string[] {
  const others = kinds.filter(kind => !askedKindIds.includes(kind.kindId));
  const out = (kind: PlaceKindStanding) => kind.state === 'refused' || kind.state === 'kept-out';
  const held = others.filter(kind => !out(kind)).map(heldWords);
  const keptOut = others.filter(out).map(kind => keptOutWords(kind, name));
  return [...(held.length > 0 ? [`Also in ${held.join(' · ')}`] : []), ...keptOut];
}

export function OtherKindsLine({ placeId, name, askedKindIds }: {
  placeId: number;
  name: string;
  /** The kinds the card asks about, which its head names already. */
  askedKindIds: readonly number[];
}) {
  const { data } = useQuery({
    queryKey: queryKeys.curation.placeKinds(placeId),
    queryFn: () => fetchPlaceKinds(placeId),
    // A place outside the curator's regions is refused: the line is left out, not asked again.
    retry: false,
  });
  const lines = otherKindsLines(data?.kinds ?? [], askedKindIds, name);
  return (
    <>
      {lines.map(line => (
        <Typography key={line} sx={{ ...QUIET, mt: 0.25 }}>{line}</Typography>
      ))}
    </>
  );
}
