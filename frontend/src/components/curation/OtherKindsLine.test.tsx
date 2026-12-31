import { describe, expect, it } from 'vitest';
import type { PlaceKindStanding } from '../../api/curation';
import { otherKindsLines } from './OtherKindsLine';

/** A kind of the place as the dialog's Kinds read gives it; only what the line reads matters. */
function kind(kindId: number, kindName: string, state: PlaceKindStanding['state'], extra: Partial<PlaceKindStanding> = {}): PlaceKindStanding {
  return {
    membershipId: kindId * 100, kindId, kindName, type: null, state, why: null, answerReasonCode: null,
    added: false, answeredAt: null, note: null, curatorName: null, canAnswer: true, crowding: null, ...extra,
  };
}

// Shaped on the Dormition Cathedral in Kharkiv, asked as a Tower in the walkthrough of 2026-10-31.
const CATHEDRAL = [
  kind(4, 'Places of worship', 'offered'),
  kind(6, 'Monuments & memorials', 'refused', { why: { code: 'not-in-run', evidence: {} } }),
  kind(7, 'Towers', 'waiting'),
];

describe('the kinds a review card names beside its question (#2187)', () => {
  it('names the kinds that hold the place besides the one asked, and keeps a refusal on a line with why', () => {
    expect(otherKindsLines(CATHEDRAL, [7], 'Dormition Cathedral')).toEqual([
      'Also in Places of worship',
      'Kept out of Monuments & memorials. The last run of its source did not select it, and recorded no reason.',
    ]);
  });

  it('says a kind the place is still arriving in waits for a curator', () => {
    expect(otherKindsLines(CATHEDRAL, [4], 'Dormition Cathedral')[0]).toBe('Also in Towers, waiting for a curator');
  });

  it("words a curator's no as the curator's, never as the rule's", () => {
    const kept = [kind(3, 'Public art', 'kept-out', { why: { code: 'curator', evidence: {} } })];
    expect(otherKindsLines(kept, [6], 'Monument to Catherine II')).toEqual(['Kept out of Public art by a curator.']);
  });

  it("keeps the curator's reason after the kind", () => {
    const kept = [kind(5, 'Archaeology', 'kept-out', { why: { code: 'nothing-to-see', evidence: {} } })];
    expect(otherKindsLines(kept, [4], 'Temple of Concord')).toEqual(['Kept out of Archaeology by a curator: there is nothing to see.']);
  });

  it("keeps a rule's line whole where it opens with a name", () => {
    const kept = [kind(2, 'Art Museums', 'refused', { why: { code: 'no-class', evidence: {} } })];
    const [line] = otherKindsLines(kept, [4], 'Scrovegni Chapel');
    expect(line.startsWith('Kept out of Art Museums. ')).toBe(true);
    expect(line).not.toMatch(/\. [a-z]/);
  });

  it('puts the kind inside a line kept out by hand', () => {
    const kept = [kind(2, 'Art Museums', 'refused', { why: { code: 'editorial', evidence: { note: 'a chapel, not a museum' } } })];
    expect(otherKindsLines(kept, [4], 'Scrovegni Chapel')[0]).toMatch(/^Kept out of Art Museums by hand/);
  });

  it('draws nothing where only the asked kinds hold the place', () => {
    expect(otherKindsLines(CATHEDRAL, [4, 6, 7], 'Dormition Cathedral')).toEqual([]);
  });
});
