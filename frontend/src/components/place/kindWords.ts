/**
 * What a place's page says it is listed as (#1915): every kind it is offered in, each with its
 * type there, worded as the kind's own menu words it: "Places of worship (temple), Archaeology
 * (site)". A place found under several types of a kind names each.
 */

import type { Experience } from '../../api/experiences';
import { typeWordsOf } from '../../utils/typeChoices';

export function kindWordsOf(
  experience: Pick<Experience, 'kind_id' | 'kind_name' | 'type' | 'kinds' | 'marked_lives'>,
): string {
  const kinds = experience.kinds?.length ? experience.kinds : [experience];
  return kinds.map((kind) => {
    const words = typeWordsOf({ ...kind, marked_lives: experience.marked_lives });
    return words.length > 0 ? `${kind.kind_name} (${words.join(', ').toLowerCase()})` : kind.kind_name;
  }).join(', ');
}
