/**
 * What a dot on the map is called, in the label at it and on the card in the corner (#3684).
 *
 * A dot stands on one building, so it says that building's name first and the whole it is a part of
 * under it: "Kudrinskaya Square Building", "Part of Seven Sisters". Named by the whole alone, three
 * towers kilometres apart read as one.
 *
 * The whole leads in two cases. A part its source gave no name of its own, or only the whole's, says
 * nothing by itself, so its reference or its coordinate tells it apart underneath. And each cast of a
 * work is the work (ADR-0232 decision 4): *Maman* in Bilbao is *Maman*, never a part of it.
 */

import { componentRef, pinLabel, type NameablePoint } from '../../utils/locationLabel';
import type { Experience, ExperienceLocation } from '../../api/experiences';

export interface DotWords {
  title: string;
  /** The line under it: the whole a part is of, or what tells an unnamed part from its neighbours. */
  under: string | null;
  /** The title is a part's own name, so what is known of the whole is not said of it. */
  isPart: boolean;
}

const partOf = (whole: string): string => `Part of ${whole}`;

/** The words for a part's own name, label and whole. `label` is null for a dot that is the object itself. */
export function wordsOfPart(whole: { name: string; isCastGroup: boolean }, own: string | null | undefined, label: string | null, ref: string | null = null): DotWords {
  const name = own?.trim();
  if (label === null || whole.isCastGroup || !name || name === whole.name) {
    return { title: whole.name, under: label, isPart: false };
  }
  return { title: name, under: partOf(ref ? `${whole.name} (${ref})` : whole.name), isPart: true };
}

/** The part without a name that only repeats the whole's, so its reference or coordinate is its label. */
export const namedApart = <P extends NameablePoint>(point: P, wholeName: string): P =>
  (point.name?.trim() === wholeName ? { ...point, name: null } : point);

/** The words of a region's dot: `objectPoints` is how many places the object has in all (`pinLabel`). */
export function dotWords(
  object: Pick<Experience, 'name'> & { cast_group?: boolean }, point: (NameablePoint & Partial<Pick<ExperienceLocation, 'id' | 'experience_id'>>) | null | undefined, objectPoints: number,
): DotWords {
  const whole = { name: object.name, isCastGroup: object.cast_group === true };
  if (!point) return wordsOfPart(whole, null, null);
  return wordsOfPart(whole, point.name, pinLabel(namedApart(point, object.name), objectPoints), componentRef(point));
}

/** The label at a dot, as text and never as markup: sources ship tags in names, and curators edit them. */
export function dotLabel({ title, under }: Pick<DotWords, 'title' | 'under'>): HTMLElement {
  const label = document.createElement('div');
  const strong = document.createElement('strong');
  strong.textContent = title;
  label.append(strong);
  if (under) {
    const line = document.createElement('div');
    line.textContent = under;
    label.append(line);
  }
  return label;
}
