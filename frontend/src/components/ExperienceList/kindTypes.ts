/**
 * A kind's group narrowed (#589, #3361), Map mode's counterpart of what
 * Discover's list offers: a World Heritage group in Italy its Cultural,
 * Natural or Mixed sites, Famous people's places those of people known worldwide.
 *
 * The choice, held per kind in the experience context, is narrowed to what the
 * region still offers there (`effectiveNarrowings`), so the list and the map's
 * pins (`buildExperienceMarkers`) read one answer.
 */

import { keeps, type Narrowing, type TypedRow } from '../../utils/typeChoices';

interface Group<T> {
  kindName: string;
  experiences: T[];
}

/**
 * Each group narrowed to what was chosen for its kind. The row `keepId` names
 * stays whatever that is: a choice made after a card was opened does not close
 * the card under the reader.
 */
export function narrowGroups<T extends TypedRow & { id: number }, G extends Group<T>>(
  groups: G[], kindNarrowings: ReadonlyMap<string, Narrowing>, keepId: number | null,
): G[] {
  return groups.map((group) => {
    const by = kindNarrowings.get(group.kindName);
    return by === undefined ? group
      : { ...group, experiences: group.experiences.filter(row => keeps(by, row) || row.id === keepId) };
  });
}
