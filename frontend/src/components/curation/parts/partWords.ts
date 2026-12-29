/**
 * The words of the dialog's *Parts* and *Part of* sections (#2118): whose word
 * makes a place a part, how near a candidate stands, and why one cannot be
 * chosen. Plain functions, so the section and its spec read the same words.
 */

import type { PartCandidate, PartRow, PartSearchRole } from '../../../api/parts';
import { formatDay } from '../../../utils/dateFormat';
import { distanceLabel } from '../../../utils/moveDescription';
import { placeInSentence } from '@tyr/shared/commemorates';

/** Beyond this, a candidate is named far from the whole's parts and asked about. */
export const FAR_M = 50_000;

/** The line under a row's name: its kind, or none, and what it is. */
export function placeLine(place: PartRow['place']): string {
  const kind = place.kind_name ?? 'No kind of its own';
  return place.subtitle ? `${kind} · ${place.subtitle}` : kind;
}

/** Each word that makes the place a part of the whole, one line each, the curator's last. */
export function claimLines(row: PartRow): string[] {
  const lines: string[] = [];
  if (row.list) {
    lines.push(row.list.name ? `Named on UNESCO’s list of its places as “${row.list.name}”` : 'Named on UNESCO’s list of its places');
  }
  if (row.statement) lines.push('Wikidata says it is a part');
  const word = row.curator;
  if (word?.admission === 'admitted') lines.push(`Added by ${word.by_you ? 'you' : 'a curator'}${dayOf(word.answered_at)}`);
  return lines;
}

/** Whether a source still names the place, so taking it out keeps it out rather than letting it go. */
export function sourceNames(row: PartRow): boolean {
  return row.list !== null || row.statement;
}

/** The line a kept-out row carries: who kept it out, and when. */
export function keptOutLine(row: PartRow): string {
  return `Kept out by ${row.curator?.by_you ? 'you' : 'a curator'}${dayOf(row.curator?.answered_at ?? null)}`;
}

function dayOf(at: string | null): string {
  return at ? ` · ${formatDay(at)}` : '';
}

/** How near the candidate stands: "77 m from Seville Cathedral, a part", or from the place itself. */
export function nearLine(candidate: PartCandidate, role: PartSearchRole): string | null {
  if (candidate.distance_m === null) return null;
  const distance = distanceLabel(candidate.distance_m);
  if (candidate.near_name) return `${distance} from ${placeInSentence(candidate.near_name)}, a part`;
  return role === 'whole' ? `${distance} from this place` : `${distance} from it`;
}

/** What a place outside the caller's scope says: the word on it is another curator's. */
export const OUTSIDE_SCOPE = 'Outside the regions you curate. A curator of its region adds it.';

/** The line under a candidate's own: whether Wikidata names it a part, and how near it stands. */
export function aboutLine(candidate: PartCandidate, role: PartSearchRole): string | null {
  const said = [candidate.named_part ? 'Wikidata says it is a part' : null, nearLine(candidate, role)].filter(Boolean);
  return said.length > 0 ? said.join(' · ') : null;
}

/** Why a candidate cannot be chosen, in the curator's words; null where it can. */
export function takenLine(candidate: PartCandidate, role: PartSearchRole, selfName: string): string | null {
  const self = placeInSentence(selfName);
  switch (candidate.taken) {
    case 'self': return role === 'same' || role === 'stead' ? 'It is this place.' : 'A place cannot be a part of itself.';
    case 'whole': return 'A place shown only by its parts is never merged. Choose the part that is the same place.';
    case 'one-whole': return `It is a part of a whole ${self} is a part of too. Two parts of one whole are two places.`;
    case 'kind': return `It stands in a kind ${self} stands in too. One place holds one record of a kind.`;
    case 'waiting': return 'Readers are not shown it yet. Publish it first.';
    case 'already':
      if (role === 'stead') return 'Said already';
      if (role === 'line') return 'Holds a line of the list already';
      return role === 'part' ? 'Already a part' : 'Already part of it';
    case 'loop':
      if (role === 'same') return `It is a whole or a part of ${self}. A place and its own part are two places.`;
      return role !== 'whole'
        ? `${placeInSentence(selfName, 'start')} is one of its parts. A whole cannot become a part of its own part.`
        : `It is one of the parts of ${self}. A whole cannot become a part of its own part.`;
    case 'scope': return role === 'stead' ? 'Outside the regions you curate.' : OUTSIDE_SCOPE;
    default: return null;
  }
}
