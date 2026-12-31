/**
 * A curator's word on a place's outline (#2471, ADR-0354): an object looked at
 * first, then kept in the outline's stead, the outline taken off, or handed
 * back to its sources. Imported only by the lazy curation dialog, so none of it
 * reaches a visitor's bundle.
 */

import {
  deleteExperiencesByIdOutline, getExperiencesByIdOutline, getExperiencesByIdOutlineRemoval, postExperiencesByIdOutlinePreview,
  putExperiencesByIdOutline, type OutlineAnswered, type OutlinePreview, type OutlineRemoval, type OutlineStanding,
} from './curatorClient.generated';

export type { OutlineAnswered, OutlinePreview, OutlineRemoval, OutlineStanding };

/** What the outline was drawn from, and whether it is what holds the marker. */
export function lookAtOutline(experienceId: number): Promise<OutlineStanding> {
  return getExperiencesByIdOutline(experienceId);
}

/** How far the marker moves once the outline is removed; nothing is changed. */
export function foretellRemoval(experienceId: number): Promise<OutlineRemoval> {
  return getExperiencesByIdOutlineRemoval(experienceId);
}

/** The outline an object draws beside the place; nothing is kept. */
export function previewOutline(experienceId: number, object: string): Promise<OutlinePreview> {
  return postExperiencesByIdOutlinePreview(experienceId, { object });
}

/** The object's outline in the stead of the place's own; the server reads the object again. */
export function replaceOutline(experienceId: number, object: string): Promise<OutlineAnswered> {
  return putExperiencesByIdOutline(experienceId, { object });
}

/** The place without an outline, whatever its sources draw. */
export function removeOutline(experienceId: number): Promise<OutlineAnswered> {
  return putExperiencesByIdOutline(experienceId, { object: null });
}

/** The outline back with the place's sources. */
export function handOutlineBack(experienceId: number): Promise<OutlineAnswered> {
  return deleteExperiencesByIdOutline(experienceId);
}
