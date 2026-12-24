/**
 * Which people's places are open in a list by the person (#3462): everybody's
 * the reader has not folded, by the rule a kind's group folds by
 * (`useFoldedGroups`). A fold is forgotten with the region, and undone once for
 * the card the address names.
 *
 * A person's fold is the list's alone: their pins stay on the map, where a
 * folded kind's leave it.
 */

import { useMemo } from 'react';
import type { Experience } from '../../api/experiences';
import type { KindGroup } from './kindRows';
import { useFoldedGroups } from './useFoldedGroups';

/** The map is told nothing of a person's fold. */
const KEPT_TO_THE_LIST = () => {};

export function useFoldedPeople({ regionId, groups, echoes, selectedExperienceId }: {
  regionId: number | null;
  /** The groups the list draws. */
  groups: readonly KindGroup[];
  /** The rows a card does not open in (`echoRows`): a fold is undone where the card is. */
  echoes: ReadonlySet<Experience>;
  selectedExperienceId: number | null;
}): { openPeople: ReadonlySet<string>; togglePerson: (qid: string) => void } {
  // A person as a group of the fold's: named by the item, as a kind is by its name.
  const people = useMemo(
    () => groups.flatMap(({ byPerson }) => byPerson?.people ?? []).map(({ qid, places }) => ({ kindName: qid, experiences: places })),
    [groups],
  );
  const cardPeople = useMemo(
    () => people.map(person => ({ ...person, experiences: person.experiences.filter(row => !echoes.has(row)) })),
    [people, echoes],
  );
  const { expandedGroups, toggleGroup } = useFoldedGroups({
    regionId, groups: people, cardGroups: cardPeople, selectedExperienceId, setFoldedKindNames: KEPT_TO_THE_LIST,
  });
  return { openPeople: expandedGroups, togglePerson: toggleGroup };
}
