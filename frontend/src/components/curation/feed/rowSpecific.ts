/**
 * The words a row prints once it is drawn: the colour and short label a question kind
 * takes wherever a curator sees it collapsed to one line (a chip, a heading), and the
 * text after that word — which field, how many places, why refused.
 *
 * Split out of `queueRows.ts` to keep that file under the size the development guide asks
 * for — this is the field-name humaniser and the parts/contents arithmetic, none of it
 * about walking `order`. `queueRows.ts` re-exports everything here, so a consumer still
 * writes `import { KIND_COLOR, KIND_SHORT, rowSpecific } from './queueRows'`.
 */

import { admissionLine } from '../admissionWords';
import type { HeldPart, ReviewQueueItem } from '../../../api/reviewQueue';
import { sectionLabel, type GatedGroup } from '../gatedGroup';
import type { RowKind } from '../queueRowTypes';
import { askedFields } from '../factRows';
import { distanceLabel } from '../../../utils/moveDescription';

/**
 * The colour a *question* is drawn in — never an object's own colour.
 *
 * `kindColors.ts` answers what an object *is* (a museum's blue, a monument's teal,
 * refined by World Heritage's own type); this map answers what is being *asked* about it,
 * and the two vocabularies are deliberately unrelated. A museum holding a change is
 * `waiting`'s blue here whatever the museum palette calls its own blue, and a UNESCO
 * conflict is this map's red whether the site itself draws cultural purple or natural
 * green. `arrival` and `contents` are two of `waiting`'s own sub-questions, coloured on
 * their own because a `waiting` row's specific text names which of its sub-kinds it is
 * actually about.
 */
export const KIND_COLOR: Record<RowKind | 'arrival' | 'contents', string> = {
  conflicts: '#C62828',
  sources: '#AD1457',
  waiting: '#1565C0',
  arrival: '#2E7D32',
  contents: '#00838F',
  withdrawn: '#EF6C00',
  refused: '#6A1B9A',
  missing: '#757575',
  'component-items': '#5D4037',
  'merge-proposals': '#00695C',
  'pin-question': '#4527A0',
  'visit-question': '#AD1457',
  'approximate-points': '#1565C0',
  'approximate-unhinted': '#78909C',
  'find-sites': '#8D6E63',
  'held-periods': '#5D4037',
  'time-proposals': '#6D4C41',
};

/** The question word a row prints in bold, ahead of its specific text. */
export const KIND_SHORT: Record<RowKind | 'arrival' | 'contents', string> = {
  conflicts: 'disagrees on',
  sources: 'sources disagree on',
  waiting: 'holds a change',
  arrival: 'new arrival',
  contents: 'unread',
  withdrawn: 'lost places',
  refused: 'refused',
  missing: 'gone from the source',
  'component-items': 'candidate items',
  'merge-proposals': 'may be one place with',
  'pin-question': 'your pin is questioned',
  'visit-question': 'nothing to see?',
  'approximate-points': 'where is it?',
  'approximate-unhinted': 'roughly placed',
  'find-sites': 'from here?',
  'held-periods': 'dates differ',
  'time-proposals': 'closed or seasonal?',
};

/** Jev's reading a visit question was raised on (#1770), as a row says it in a few words. */
const VISIT_READING_SHORT: Record<NonNullable<ReviewQueueItem['visit_question']>['reading'], string> = {
  nothing: 'little or nothing to see',
  'not-a-place': 'not a place',
  object: 'an object kept elsewhere',
};

/** A field two sources disagree on (#1246), in the words the card's rows use. */
export const VIEW_FIELD_WORD: Record<'name' | 'subtitle' | 'imageUrl' | 'location' | 'wikipediaUrl', string> = {
  name: 'name',
  subtitle: 'subtitle',
  imageUrl: 'picture',
  location: 'where it is',
  wikipediaUrl: 'Wikipedia article',
};

/**
 * A held or proposed field's own name, in the words a curator reads rather than the ones
 * the sync writer stores it under. `nameLocal.<code>` is a family rather than one key —
 * handled as a pattern below, never entered here — and a field this map does not name at
 * all keeps its bare key with a `metadata.` prefix dropped, which still reads better than
 * the raw key for a field nobody has met yet.
 */
const FIELD_LABEL: Record<string, string> = {
  'heritage.criteria': 'inscription criteria',
  'heritage.area': 'area',
  'heritage.danger': 'Danger List stays',
  'heritage.listing': 'on the List',
  'metadata.wikipediaUrl': 'Wikipedia link',
  'metadata.imageCredit': 'picture credit',
  'metadata.foundAt': 'find spot',
  imageUrl: 'picture',
  location: 'coordinates',
  'metadata.creators': 'makers',
  countryNames: 'countries',
  'subjects.commemorates': 'what it commemorates',
  'subjects.depicts': 'what it depicts',
};

function humaniseField(field: string): string {
  if (field.startsWith('nameLocal.')) return `name (${field.slice('nameLocal.'.length)})`;
  if (field in FIELD_LABEL) return FIELD_LABEL[field];
  return field.startsWith('metadata.') ? field.slice('metadata.'.length) : field;
}

function countLabel(n: number, singular: string, plural: string): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/**
 * `proposed_parts`, as `N work(s)` / `N place(s)` — a work per `'treasures'`, a place per
 * `'locations'` — counting only the parts the card draws a group for: one whose fields all
 * have no value on either side asks nothing (`partGroups`, #1774).
 */
function partsLabels(parts: HeldPart[]): string[] {
  const asking = parts.filter(p => askedFields(p.fields).length > 0);
  const works = asking.filter(p => p.kind === 'treasures').length;
  const places = asking.filter(p => p.kind === 'locations').length;
  const labels: string[] = [];
  if (works > 0) labels.push(countLabel(works, 'work', 'works'));
  if (places > 0) labels.push(countLabel(places, 'place', 'places'));
  return labels;
}

/**
 * The unread contents in the card's own words, so the line and the card count
 * alike (#524): what arrived, the new points apart from the moved ones, and
 * nothing for a count of nothing. The point the object's held coordinate takes
 * along (`coordinates_move_point_id`) is that coordinate, already named among
 * the fields, so it is not counted twice.
 */
function contentsLabels(contents: ReviewQueueItem): string[] {
  const works = Number(contents.pending_treasures ?? 0);
  const moved = Number(contents.pending_moved_locations ?? 0);
  const newPoints = Number(contents.pending_locations ?? 0) - moved;
  const movedAsked = moved - (contents.coordinates_move_point_id != null ? 1 : 0);
  const labels: string[] = [];
  if (works > 0) labels.push(`${countLabel(works, 'work', 'works')} arrived`);
  if (newPoints > 0) labels.push(countLabel(newPoints, 'new point', 'new points'));
  if (movedAsked > 0) labels.push(`${countLabel(movedAsked, 'point', 'points')} moved`);
  return labels;
}

/**
 * One section's specific: the held fields, then its parts, then its unread contents —
 * every piece of it that is actually open, comma-joined. An arrival is always alone in
 * its section (`groupGated`'s own comment: `held` fires only off a non-`pending`
 * membership), so nothing else in the section can be open when it is present, and it
 * reads *new arrival* with nothing after it.
 */
function sectionSpecific(group: GatedGroup): string {
  if (group.arrival) return '';
  const pieces: string[] = [];
  const proposed = group.held?.proposed ?? [];
  // The facts the card's table draws, so the line and the card count alike: a
  // credit proposed beside its picture is that picture's, not a fact of its own,
  // and a fact empty on both sides is no fact at all (#1774).
  pieces.push(...askedFields(proposed).map(f => humaniseField(f.field)));
  pieces.push(...partsLabels(group.held?.proposed_parts ?? []));
  if (group.contents) pieces.push(...contentsLabels(group.contents));
  return pieces.join(', ');
}

/**
 * A `waiting` row's specific: its one section's, or — where two kinds ask about the
 * place (#1264) — each kind's, named, since the question word then counts them.
 */
function waitingSpecific(sections: readonly GatedGroup[]): string {
  if (sections.length === 1) return sectionSpecific(sections[0]);
  return sections
    .map(group => `${sectionLabel(group)}: ${sectionSpecific(group) || (group.arrival ? KIND_SHORT.arrival : KIND_SHORT.waiting)}`)
    .join('; ');
}

/** Why a rule refused the place, each kind's reason named where two kinds' rules refused it (#1264). */
function refusedSpecific(item: ReviewQueueItem | undefined, items: readonly ReviewQueueItem[] | undefined): string {
  if (items && items.length > 1) {
    return items.map(one => `${one.kind_name}: ${admissionLine(one.admission_why).text}`).join(' ');
  }
  return item ? admissionLine(item.admission_why).text : '';
}

/**
 * The text after a row's question word — the word already says what kind of question this
 * is, so this says which one: which fields, how many places, why refused. `''` for a kind
 * whose question needs nothing after it (`missing`), or whose group has nothing open beyond
 * the word itself (a bare arrival).
 */
export function rowSpecific(row: {
  kind: RowKind; item?: ReviewQueueItem; items?: readonly ReviewQueueItem[]; sections?: readonly GatedGroup[];
}): string {
  switch (row.kind) {
    case 'missing': {
      // Where readers still see a place one kind's source stopped listing (#1264) —
      // the row's kind chip already names the kind that lost it; nothing after the
      // word where the place itself is gone.
      const seen = (row.items ?? []).find(item => item.membership_id != null)?.seen_in ?? [];
      return seen.length > 0 ? `still under ${seen.join(', ')}` : '';
    }
    case 'refused':
      return refusedSpecific(row.item, row.items);
    case 'conflicts':
      return askedFields(row.item?.proposed ?? []).map(f => humaniseField(f.field)).join(', ');
    case 'sources':
      return (row.item?.source_views ?? []).map(f => VIEW_FIELD_WORD[f.field]).join(', ');
    case 'withdrawn':
      return countLabel(row.item?.withdrawn_points?.length ?? 0, 'place', 'places');
    case 'component-items': {
      // "candidate items for 3 components, 4 candidates": how much of the site
      // is asked about, and how much there is to read (#1272).
      const candidates = row.item?.component_items ?? [];
      const components = new Set(candidates.map(c => c.locationId)).size;
      return `for ${countLabel(components, 'component', 'components')}, ${countLabel(candidates.length, 'candidate', 'candidates')}`;
    }
    case 'merge-proposals': {
      // "may be one place with Durham Cathedral, 139 m apart": the other place by
      // name, and the distance; several pairs name the nearest (#1249).
      const pairs = row.item?.merge_pairs ?? [];
      const [first] = pairs;
      if (!first) return '';
      const others = pairs.length > 1 ? ` and ${countLabel(pairs.length - 1, 'other place', 'other places')}` : '';
      return `${first.otherName}, ${distanceLabel(first.distanceM)} apart${others}`;
    }
    case 'pin-question':
      // What the run says now, per kind where two pins are asked (#1367).
      return (row.items ?? []).map(item => {
        const asked = item.pin_question;
        const says = asked?.askedVerdict === 'admitted' ? 'the rule would admit it' : admissionLine(asked?.askedWhy).text;
        return row.items && row.items.length > 1 ? `${item.kind_name}: ${says}` : says;
      }).join('; ');
    case 'visit-question':
      // Jev's reading and how many witnesses vouched, per kind where two ask (#1770).
      return (row.items ?? []).map(item => {
        const asked = item.visit_question;
        const says = asked ? `${VISIT_READING_SHORT[asked.reading]}, ${countLabel(asked.witnesses.length, 'witness', 'witnesses')} of 4` : '';
        return row.items && row.items.length > 1 ? `${item.kind_name}: ${says}` : says;
      }).join('; ');
    case 'approximate-points':
    case 'approximate-unhinted': {
      // How many components the list placed only roughly, and how many of them it gives one shared point (#1853).
      const points = row.item?.approximate_points ?? [];
      const shared = points.filter(point => point.reason === 'shared').length;
      return countLabel(points.length, 'component', 'components') + (shared > 0 ? `, ${shared} on a shared point` : '');
    }
    case 'find-sites':
      // How many finds a run proposed for the site that nobody has answered (#2304).
      return countLabel(row.item?.find_proposals ?? 0, 'find', 'finds');
    case 'waiting':
      return row.sections ? waitingSpecific(row.sections) : '';
    default:
      return '';
  }
}

/**
 * The bold word a row prints ahead of its specific — `KIND_SHORT[row.kind]`, except a
 * `waiting` row grouping an arrival, which asks the arrival's own question rather than
 * `waiting`'s (an arrival is always alone in its section, so there is never a second
 * sub-kind competing with it), and a `waiting` row two kinds ask about (#1264), which
 * counts its questions and lets the specific name each. Kept here so the list that draws
 * the row does not repeat this one rule itself.
 */
export function rowQuestionWord(row: {
  kind: RowKind; subs?: readonly string[]; sections?: readonly GatedGroup[];
}): string {
  if (row.kind === 'waiting' && (row.sections?.length ?? 0) > 1) return `${row.sections!.length} questions`;
  if (row.kind === 'waiting' && row.subs?.includes('arrival')) return KIND_SHORT.arrival;
  return KIND_SHORT[row.kind];
}
