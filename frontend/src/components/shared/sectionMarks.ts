/**
 * A kind's sections as the lists hold them (ADR-0217 decision 7, #2649,
 * #2653): what no longer stands or is no longer listed, and, in a list read as
 * of a past year, what a list kept outside the catalogue had not listed yet
 * (Machu Picchu under Peru's World Heritage Sites as of 1980, "Inscribed in
 * 1983") or not in this region (Moravian Church Settlements in the United
 * Kingdom as of 2015, "Extended in 2024"). The two answers carry different marks; here they become one row
 * shape, each row's mark saying which section it is in, so the list, the map
 * and the section state read them alike. A place is in at most one section of
 * a kind: one struck off before the year is no longer listed, never not yet.
 */

import type { Experience, NoLongerExperience, NoLongerMark, NotYetExperience } from '../../api/experiences';

/** The mark of a place not yet listed in the year read: when its list first named it. */
export interface NotYetMark {
  cause: 'not-yet';
  from: NotYetExperience['not_yet']['from'];
  /** The site was listed, and its parts in this region joined later. */
  extension: boolean;
  /** It stood in the year read, which is 1900 or later: a visit can be recorded. */
  tickable: true;
  kept_outside: true;
}

/** What a row of a section carries: what ended, or when the list named it later. */
export type SectionMark = NoLongerMark | NotYetMark;

/** A place in one of a kind's sections. */
export type SectionExperience = Experience & { no_longer: SectionMark };

/** Which of a kind's sections. */
export type SectionKind = 'no-longer' | 'not-yet';

/** The section a row is in. */
export const sectionOf = (mark: SectionMark): SectionKind => (mark.cause === 'not-yet' ? 'not-yet' : 'no-longer');

/** A section's key: its kind and which section, what the list opens and folds it by. */
export const sectionKey = (kindId: number, section: SectionKind): string => `${kindId}:${section}`;

/** The key of the section a row is in. */
export const rowSectionKey = (row: SectionExperience): string => sectionKey(row.kind_id, sectionOf(row.no_longer));

/**
 * Every section row of a region's answer, today's or a past year's: what no
 * longer stands or is listed, then what was not yet listed, each by kind and
 * name as the server orders it. Today's answer holds no `notYet`.
 */
export function sectionRows(
  answer: { noLonger: readonly NoLongerExperience[]; notYet?: readonly NotYetExperience[] },
): SectionExperience[] {
  const { noLonger, notYet = [] } = answer;
  return [
    ...noLonger,
    ...notYet.map(({ not_yet: notYetMark, ...row }): SectionExperience => ({
      ...row, no_longer: { cause: 'not-yet', from: notYetMark.from, extension: notYetMark.extension, tickable: true, kept_outside: true },
    })),
  ];
}
