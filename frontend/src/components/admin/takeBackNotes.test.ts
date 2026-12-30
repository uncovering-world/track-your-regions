/**
 * No act of the trail offers nothing silently (#958): one its row cannot take
 * back says where it can be, or that nothing takes it back.
 */

import { describe, expect, it } from 'vitest';
import { CURATION_LOG_ACTIONS, type CurationLogAction } from '@tyr/shared/curationLog';
import { takeBackNote } from './takeBackNotes';

const note = (action: CurationLogAction, details: Record<string, unknown> | null = null) =>
  takeBackNote({ id: 1, action, details, placeId: 202 });

describe('how an act of the trail is taken back', () => {
  it('says something of every act but those with a button and the run’s own', () => {
    const silent = CURATION_LOG_ACTIONS.filter(action => note(action) === null);
    // Sent with no details, these still have their button.
    expect([...silent].sort()).toEqual(
      ['admission_changed', 'arrival_refused', 'kept_out', 'series_question_answered', 'work_placed']);
  });

  it('is silent where the row has the button', () => {
    expect(note('merged', { mergeId: 12, survivorId: 202, foldedId: 9701 })).toBeNull();
    expect(note('merge_proposal_answered', { proposalId: 51, answer: 'two' })).toBeNull();
  });

  it('sends a merge read on the folded place, and an answer that merged, to the merge', () => {
    expect(note('merged', { mergeId: 12, survivorId: 9700, foldedId: 202 })).toBe('Undo this merge in the history of the place that stayed.');
    expect(note('merge_proposal_answered', { proposalId: 51, answer: 'one' })).toMatch(/^Undo the merge it made/);
    expect(note('series_question_answered', { answer: 'same_place' })).toMatch(/^Undo the merge it made/);
  });

  it('sends an edit with no old value to put back to its place on the card, and is silent on one that has', () => {
    expect(note('edited', { name: { old: 'a', new: 'b', pinned: { before: false, after: true } } })).toBeNull();
    expect(note('edited', { name: { old: 'a', new: 'b' } }))
      .toBe("This edit was made before old values could be restored. Change it back on the place's card: Curate.");
    expect(note('work_edited', { treasureId: 88, made: { old: { year: -100, circa: true }, new: null, pinned: { before: false, after: true } } }))
      .toBe('The old date was approximate, and only an exact date can be restored.');
  });

  it("sends an act on a part's outline to the part's own card", () => {
    expect(note('outline_removed', { placeId: 202 })).toBe("Take it back on the place's card: Curate, under Outline.");
    expect(note('outline_removed', { placeId: 9, placeName: 'Aalto Centre' })).toBe('Take it back on the card of its part Aalto Centre: Curate, under Outline.');
  });

  it('says that nothing takes back a publication', () => {
    expect(note('published', { fields: ['name'] })).toBe('No button takes this back.');
  });

  it('tells apart acts one name covers', () => {
    // A listing said to stand again has no way back; a standing has its dates.
    expect(note('state_restored', { membership: { old: 'former', new: 'present' } })).toBe('No button takes this back.');
    expect(note('state_restored', { gone: { old: true, new: false } })).toMatch(/under Dates/);
    expect(note('visit_question_answered', { answer: 'refused' })).toMatch(/what you have kept out/);
    expect(note('visit_question_answered', { answer: 'kept' })).toBe('No button takes this back.');
    expect(note('merge_proposal_taken_back', { foundBy: 'within' })).toBe('No button takes this back.');
  });
});
