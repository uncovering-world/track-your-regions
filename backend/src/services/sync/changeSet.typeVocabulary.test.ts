import { describe, expect, it } from 'vitest';
import type { ChangeRecord } from './changeRecorder.js';
import { computeChangeSet, type ExperienceSnapshot } from './changeSet.js';
import { recordPutBackTypes } from './itemOutcome.js';
import type { SyncProgress } from './types.js';

/**
 * A type the kind's vocabulary does not hold, replaced by one it does, passes
 * the gate (#1807): the Arc de Triomphe, copied into Monuments & memorials by
 * the split with Public Art & Monuments' `monument`, and the Trevi Fountain,
 * left `monument` in Public art, whose words are sculpture, fountain and street art.
 */

const HELD = true;
const MONUMENTS = ['memorial', 'monument', 'arch', 'column', 'obelisk'];

function snapshot(overrides: Partial<ExperienceSnapshot> = {}): ExperienceSnapshot {
  return {
    name: 'Arc de Triomphe',
    nameLocal: {},
    subtitle: null,
    description: null,
    type: 'sculpture',
    tags: [],
    lon: 2.295,
    lat: 48.8738,
    imageUrl: null,
    metadata: {},
    ...overrides,
  };
}

describe('a type outside the kind\'s vocabulary (#1807)', () => {
  it('is written past the gate on a held row, and says why', () => {
    const result = computeChangeSet(snapshot(), snapshot({ type: 'arch', typeVocabulary: MONUMENTS }), [], HELD);
    expect(result.heldFields).toEqual([]);
    expect(result.changedFields.map(f => [f.field, f.held, f.passedTheGate]))
      .toEqual([['type', false, 'type-outside-vocabulary']]);
  });

  it('is written past the gate where the membership holds no type', () => {
    const result = computeChangeSet(snapshot({ type: null }), snapshot({ type: 'arch', typeVocabulary: MONUMENTS }), [], HELD);
    expect(result.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['type', 'type-outside-vocabulary']]);
  });

  it('writes a type moved inside the vocabulary past the gate (ADR-0193)', () => {
    const result = computeChangeSet(
      snapshot({ type: 'monument' }), snapshot({ type: 'arch', typeVocabulary: MONUMENTS }), [], HELD,
    );
    expect(result.heldFields).toEqual([]);
    expect(result.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['type', 'type-within-vocabulary']]);
  });

  it('holds a type as before where the run declares no vocabulary, or proposes a word outside it', () => {
    expect(computeChangeSet(snapshot(), snapshot({ type: 'arch' }), [], HELD).heldFields.map(f => f.field))
      .toEqual(['type']);
    expect(computeChangeSet(snapshot(), snapshot({ type: 'fountain', typeVocabulary: MONUMENTS }), [], HELD)
      .heldFields.map(f => f.field)).toEqual(['type']);
  });

  it('writes no type past the gate only where the kind counts none among its answers (ADR-0318)', () => {
    // The Beatles Ashram, once a chapel: a place of worship no word of the kind fits.
    const untyped = (typeVocabulary: readonly (string | null)[]) =>
      computeChangeSet(snapshot({ type: 'chapel' }), snapshot({ type: null, typeVocabulary }), [], HELD);
    expect(untyped(['church', 'chapel', null]).changedFields.map(f => [f.field, f.held, f.passedTheGate]))
      .toEqual([['type', false, 'type-within-vocabulary']]);
    expect(untyped(['church', 'chapel']).heldFields.map(f => f.field)).toEqual(['type']);
  });

  it("keeps a curator's claim on a type outside the vocabulary", () => {
    const result = computeChangeSet(snapshot(), snapshot({ type: 'arch', typeVocabulary: MONUMENTS }), ['type'], HELD);
    expect(result.curatedConflicts.map(f => [f.field, f.passedTheGate])).toEqual([['type', undefined]]);
  });
});

describe("the run's record of a put-back's type", () => {
  it('files each move under the class the gate gives it', () => {
    const changes: ChangeRecord[] = [];
    const progress = { updated: 0, logId: 7 } as SyncProgress;
    recordPutBackTypes([
      { id: 1, externalId: 'Q1', name: 'Victory Arch', before: null, type: 'arch' },
      { id: 2, externalId: 'Q2', name: 'Warsaw Uprising Monument', before: 'sculpture', type: 'column' },
      { id: 3, externalId: 'Q3', name: 'A put-back already a memorial', before: 'memorial', type: 'monument' },
    ], MONUMENTS, progress, changes);

    expect(changes.map((c) => c.changedFields?.[0].passedTheGate)).toEqual([
      'type-outside-vocabulary', 'type-outside-vocabulary', 'type-within-vocabulary',
    ]);
    expect(progress.updated).toBe(3);
  });
});
