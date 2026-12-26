/**
 * What a row of the curation log can still take back, and what is said where a
 * later act has moved on (#958). The families' own rules are held in
 * `curationLog.test.ts`; here, that one question is asked of all six, and that
 * the later act named is the one that settled the row.
 */

import { describe, expect, it } from 'vitest';
import type { CurationLogEntry } from '../../api/curation';
import { offeredLabels, takeBackLabel, takeBacksOf, whySettled } from './takeBacks';

const YEAR = new Date().getFullYear();
const PLACE = 202;

function row(id: number, action: string, details: Record<string, unknown>, over: Partial<CurationLogEntry> = {}): CurationLogEntry {
  return {
    id, action, details, created_at: new Date(YEAR, 10, 12, 10).toISOString(), curator_name: 'Anna', region_id: null, region_name: null,
    folded_id: null, folded_name: null, kind_id: null, kind_name: null, membership_id: null, reason_code: null, takeable: false, batch: null,
    ...over,
  } as CurationLogEntry;
}
const day = new Date(YEAR, 10, 12).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });

const MERGED = row(1, 'merged', { mergeId: 12, survivorId: PLACE, foldedId: 9701 });
const SEPARATED = row(2, 'separated', { separationId: 4, originalId: PLACE, separatedId: 9702 });
const ITEMS = row(3, 'component_items_answered', {
  accepted: [{ recordId: 501, point: 'Bologa', item: 'Q98501', label: 'Castrul Bologa' }], refused: [],
});
const PAIR = row(4, 'merge_proposal_answered', { proposalId: 51, otherId: 15334, answer: 'two' });
const SERIES = row(5, 'series_question_answered', { answer: 'not_series' });
const KEPT_OUT = row(6, 'kept_out', { kind: 'Squares & streets' }, { membership_id: 7101, takeable: true });

describe('what a row can take back', () => {
  it.each([
    [MERGED, { of: 'merge', mergeId: 12 }, 'Undo this merge'],
    [SEPARATED, { of: 'separation', separationId: 4 }, 'Undo this separation'],
    [PAIR, { of: 'pair', proposalId: 51 }, 'Take back this answer'],
    [SERIES, { of: 'series', answerLogId: 5 }, 'Take back this answer'],
    [KEPT_OUT, { of: 'keep-out', membershipId: 7101, keptOutLogId: 6 }, 'Take back this answer'],
  ])('answers $action with its own act and words', (entry, act, label) => {
    const [found, ...rest] = takeBacksOf(entry, [entry], PLACE);
    expect(found).toEqual(act);
    expect(rest).toEqual([]);
    expect(takeBackLabel(found)).toBe(label);
    // The trail, with the row alone, offers the same words.
    expect(offeredLabels(entry, PLACE)).toEqual([label]);
  });

  it('offers nothing on a row about an entry since merged into the place', () => {
    for (const entry of [PAIR, SERIES, KEPT_OUT, ITEMS]) {
      const folded = { ...entry, folded_id: 9701 };
      expect(takeBacksOf(folded, [folded], PLACE)).toEqual([]);
    }
  });

  it('offers nothing on the trail where the act alone says nothing takes it back', () => {
    // The merge's other place, a pair whose answer was the merge, a curator's own refusal of a candidate.
    expect(offeredLabels(MERGED, 9701)).toEqual([]);
    expect(offeredLabels(row(8, 'merge_proposal_answered', { proposalId: 51, answer: 'one' }), PLACE)).toEqual([]);
    expect(offeredLabels(row(9, 'series_question_answered', { answer: 'same_place' }), PLACE)).toEqual([]);
    expect(offeredLabels(row(10, 'component_items_answered', { accepted: [], refused: [{ recordId: 502, item: 'Q98503' }] }), PLACE)).toEqual([]);
    expect(offeredLabels(row(11, 'edited', { name: { old: 'a', new: 'b' } }), PLACE)).toEqual([]);
  });
});

describe('why a row has nothing left to take back', () => {
  it.each([
    [MERGED, row(20, 'merge_undone', { mergeId: 12 }), 'Undone'],
    [SEPARATED, row(20, 'merged', { separationId: 4, survivorId: PLACE, foldedId: 9702 }), 'Undone'],
    [ITEMS, row(20, 'component_item_taken_back', { recordId: 501, item: 'Q98501' }), 'Taken back'],
    [PAIR, row(20, 'merge_proposal_answered', { proposalId: 51, answer: 'part_of' }), 'Answered again'],
    [PAIR, row(20, 'merge_proposal_taken_back', { proposalId: 51, answer: 'two' }), 'Taken back'],
    [SERIES, row(20, 'series_question_taken_back', { answer: 'not_series' }), 'Taken back'],
    [KEPT_OUT, row(20, 'admission_overridden', {}, { membership_id: 7101 }), 'Put back'],
    [KEPT_OUT, row(20, 'separated', { separationId: 9 }, { membership_id: 7101 }), 'Separated'],
    [KEPT_OUT, row(20, 'merged', { mergeId: 30, survivorId: 1, foldedId: PLACE }), 'Merged into another place'],
  ])('names the act that settled $action', (entry, later, did) => {
    expect(whySettled(entry, [later, entry], PLACE)).toBe(`${did} by Anna on ${day}.`);
  });

  it('names the newest of several, and never an act on another thing', () => {
    const again = row(20, 'merge_proposal_answered', { proposalId: 51, answer: 'part_of' });
    const back = row(21, 'merge_proposal_taken_back', { proposalId: 51, answer: 'part_of' }, { curator_name: null });
    const other = row(22, 'merge_proposal_answered', { proposalId: 52, answer: 'two' });
    expect(whySettled(PAIR, [other, back, again, PAIR], PLACE)).toBe(`Taken back by a curator on ${day}.`);
    expect(whySettled(KEPT_OUT, [row(23, 'admission_overridden', {}, { membership_id: 7102 }), KEPT_OUT], PLACE))
      .toBe('It can no longer be taken back here.');
  });

  it('says of a keep-out the server no longer takes back that it cannot be, never that somebody did', () => {
    const unnamed = { ...KEPT_OUT, takeable: false, membership_id: null };
    expect(takeBacksOf(unnamed, [unnamed], PLACE)).toEqual([]);
    expect(whySettled(unnamed, [unnamed], PLACE)).toBe('It can no longer be taken back here.');
  });

  it('names a run and the catalogue as themselves', () => {
    const run = row(20, 'admission_changed', {}, { membership_id: 7101, curator_name: null });
    expect(whySettled(KEPT_OUT, [run, KEPT_OUT], PLACE)).toBe(`Turned down again by a run on ${day}.`);
    const list = row(20, 'merge_proposal_answered', { proposalId: 51, answer: 'two', catalogue: 'world-heritage-list' }, { curator_name: null });
    expect(whySettled(PAIR, [list, PAIR], PLACE)).toBe(`Answered again by the catalogue on ${day}.`);
  });
});
