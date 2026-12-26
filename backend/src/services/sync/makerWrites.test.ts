import { describe, expect, it } from 'vitest';
import { withFiled } from './gate.js';
import type { Maker } from '@tyr/shared/makers';
import { decideMakers, sameMakers, type MakerGate } from './makerWrites.js';
import type { ChangeSetResult } from './changeSet.js';

/**
 * The gate over a place's makers (#2651), on the places the plan names. The
 * items are Wikidata's as the dev catalogue's subset holds them for the
 * Lincoln Memorial (Q213559); the Arc de Triomphe's architects are named
 * without items, as a curator would type them.
 */

const FRENCH: Maker = { item: 'Q720910', label: 'Daniel Chester French', role: 'creator' };
const BACON: Maker = { item: 'Q2530379', label: 'Henry Bacon', role: 'architect' };
const CHALGRIN: Maker = { label: 'Jean Chalgrin', role: 'architect' };
const BLOUET: Maker = { label: 'Abel Blouet', role: 'architect' };
const GOUST: Maker = { label: 'Louis-Robert Goust', role: 'architect' };
const HUYOT: Maker = { label: 'Jean-Nicolas Huyot', role: 'architect' };

const open: MakerGate = { sourceId: 6, held: false, claimed: [] };
const refusing = (makers: Maker[] | null) => ({ refused: { makers } });
const nothing = { write: null, written: [], held: [], claimed: [] };

/** The gate where the run's source is the one the place would show. */
const decide = (stored: Maker[], reading: Maker[], gate: MakerGate) => decideMakers(stored, reading, reading, gate);

describe('sameMakers', () => {
  it('reads the same makers in the same roles as the same list, whatever their order and spelling', () => {
    expect(sameMakers([FRENCH, BACON], [BACON, { ...FRENCH, label: 'Daniel C. French' }])).toBe(true);
    expect(sameMakers([CHALGRIN], [{ label: 'jean  chalgrin', role: 'architect' }])).toBe(true);
  });

  it('reads a maker in another role, or one more maker, as another list', () => {
    expect(sameMakers([FRENCH, BACON], [FRENCH, { ...BACON, role: 'engineer' }])).toBe(false);
    expect(sameMakers([CHALGRIN], [CHALGRIN, BLOUET])).toBe(false);
  });
});

describe('decideMakers', () => {
  it('files a first reading as written', () => {
    const decision = decide([], [FRENCH, BACON], open);
    expect(decision.written).toEqual([expect.objectContaining({ field: 'makers', old: null, new: [FRENCH, BACON] })]);
  });

  it('files nothing for the same makers in another order', () => {
    expect(decide([FRENCH, BACON], [FRENCH, BACON], open)).toEqual(nothing);
    // The Arc's architects as stored, in the order they worked, read back in another.
    expect(decide([CHALGRIN, BLOUET], [BLOUET, CHALGRIN], open)).toEqual(nothing);
    expect(decide([FRENCH, BACON], [BACON, FRENCH], { ...open, held: true })).toEqual(nothing);
  });

  it('files nothing for a re-worded name, or an article that arrived or went, held or not (#2712)', () => {
    const linked: Maker = { ...FRENCH, article: 'https://en.wikipedia.org/wiki/Daniel_Chester_French' };
    const misspelt: Maker = { ...FRENCH, label: 'Daniel Chester Frech' };
    for (const gate of [open, { ...open, held: true }]) {
      expect(decide([BACON, misspelt], [FRENCH, BACON], gate)).toEqual(nothing);
      expect(decide([BACON, FRENCH], [linked, BACON], gate)).toEqual(nothing);
      expect(decide([BACON, linked], [FRENCH, BACON], gate)).toEqual(nothing);
    }
  });

  it('lets the first list on a place a reader sees past the gate, filed as passed (first-makers)', () => {
    // The Arc de Triomphe, verified, showing no makers, arrives with its four architects.
    const decision = decide([], [CHALGRIN, GOUST, HUYOT, BLOUET], { ...open, held: true });
    expect(decision.held).toEqual([]);
    expect(decision.written).toEqual([expect.objectContaining({
      field: 'makers', old: null, new: [CHALGRIN, GOUST, HUYOT, BLOUET], held: false, passedTheGate: 'first-makers',
    })]);
    // Where nothing is gated, nothing passes.
    expect(decide([], [FRENCH], open).written[0]).not.toHaveProperty('passedTheGate');
  });

  it('holds a first list a curator has already refused, so the queue keeps not asking it', () => {
    const decision = decide([], [CHALGRIN, GOUST], { ...open, held: true, ...refusing([GOUST, { ...CHALGRIN, attributed: true }]) });
    expect(decision.written).toEqual([]);
    expect(decision.held).toEqual([expect.objectContaining({ old: null, new: [CHALGRIN, GOUST], held: true })]);
    expect(decide([], [CHALGRIN], { ...open, held: true, ...refusing([CHALGRIN, GOUST]) }).held).toEqual([]);
  });

  it('takes off a building\'s creator whose part nothing states, and asks nobody (#3376)', () => {
    const WORSHIP = { ...open, sourceId: 4, held: true };
    const shonen: Maker = { item: 'Q9450402', label: 'Suzuki Shōnen', role: 'creator' };
    const coyne: Maker = { item: 'Q9450403', label: 'André Coyne', role: 'creator' };
    const engineer: Maker = { ...coyne, role: 'engineer' };
    expect(decide([shonen], [], WORSHIP)).toMatchObject({ held: [], written: [{ new: null, passedTheGate: 'unstated-maker' }] });
    expect(decide([coyne, BACON], [BACON, engineer], WORSHIP)).toMatchObject({ held: [], written: [{ new: [BACON, engineer] }] });
    // Nothing else of the list may move with it, and a curator's word against it stands.
    expect(decide([shonen, BACON], [], WORSHIP)).toMatchObject({ written: [], held: [{ new: null }] });
    expect(decide([shonen], [CHALGRIN], WORSHIP)).toMatchObject({ written: [], held: [{ new: [CHALGRIN] }] });
    expect(decide([shonen], [], { ...WORSHIP, ...refusing(null) })).toMatchObject({ written: [], held: [{ new: null }] });
    expect(decide([shonen], [], { ...WORSHIP, claimed: ['makers'] })).toMatchObject({ write: null, written: [], claimed: [{ new: null }] });
  });

  it('holds the removal of a shown list on a place a reader sees', () => {
    const decision = decide([FRENCH, BACON], [], { ...open, held: true });
    expect(decision.written).toEqual([]);
    expect(decision.held).toEqual([expect.objectContaining({ old: [FRENCH, BACON], new: null, held: true })]);
  });

  it('files a maker now held by attribution as passed, in the stored order, held or not (ADR-0320)', () => {
    const doubted: Maker = { ...FRENCH, attributed: true };
    for (const gate of [open, { ...open, held: true }]) {
      expect(decide([BACON, FRENCH], [doubted, BACON], gate)).toEqual({
        write: null, held: [], claimed: [],
        written: [expect.objectContaining({ field: 'makers', old: [BACON, FRENCH], new: [BACON, doubted], held: false, passedTheGate: 'maker-attribution' })],
      });
      expect(decide([BACON, doubted], [FRENCH, BACON], gate)).toMatchObject({ written: [{ new: [BACON, FRENCH], passedTheGate: 'maker-attribution' }] });
    }
    expect(decide([doubted], [doubted], open)).toEqual(nothing);
  });

  it('leaves the marks of a claimed list and of one another source gives, and carries those of another list to its curator (ADR-0320)', () => {
    const doubted: Maker = { ...FRENCH, attributed: true };
    expect(decide([doubted], [FRENCH], { ...open, claimed: ['makers'] })).toEqual(nothing);
    expect(decide([FRENCH], [doubted], { ...open, claimed: ['makers'] })).toEqual(nothing);
    expect(decideMakers([FRENCH], [FRENCH], [doubted], open)).toEqual(nothing);
    expect(decide([BACON], [doubted, BACON], { ...open, held: true }).held).toEqual([expect.objectContaining({ new: [doubted, BACON] })]);
    expect(decide([FRENCH], [doubted, BACON], { ...open, claimed: ['makers'] }).claimed).toEqual([expect.objectContaining({ new: [doubted, BACON] })]);
  });

  it('holds another list on a place a reader sees, for a curator', () => {
    const decision = decide([CHALGRIN], [CHALGRIN, BLOUET], { ...open, held: true });
    expect(decision.written).toEqual([]);
    expect(decision.held).toEqual([expect.objectContaining({ field: 'makers', old: [CHALGRIN], new: [CHALGRIN, BLOUET], held: true })]);
  });

  it('keeps a curator\'s list and files another reading as a conflict', () => {
    const decision = decide([CHALGRIN, BLOUET], [CHALGRIN], { ...open, claimed: ['makers'] });
    expect(decision.write).toBeNull();
    expect(decision.claimed).toEqual([expect.objectContaining({ old: [CHALGRIN, BLOUET], new: [CHALGRIN], curatedConflict: true })]);
    expect(decide([CHALGRIN], [CHALGRIN], { ...open, claimed: ['makers'] }).claimed).toEqual([]);
  });

  it('files nothing of a reading another source comes before (#3549)', () => {
    for (const gate of [open, { ...open, held: true }, { ...open, claimed: ['makers'] }]) {
      expect(decideMakers([BACON], [BACON], [FRENCH], gate)).toEqual(nothing);
    }
  });

  it('carries an article onto a list a curator claimed, under the curator\'s wording (#2712)', () => {
    // A curator saved "Henry Bacon (architect)" before his article arrived; the run then reads it.
    const curated: Maker = { ...BACON, label: 'Henry Bacon (architect)' };
    const linked: Maker = { ...BACON, article: 'https://en.wikipedia.org/wiki/Henry_Bacon' };
    const claimed = decide([FRENCH, curated], [linked], { ...open, claimed: ['makers'] });
    expect(claimed.write).toEqual([FRENCH, { ...curated, article: linked.article }]);
    expect(claimed.claimed).toEqual([expect.objectContaining({ curatedConflict: true })]);
    expect(decide([curated], [BACON], { ...open, claimed: ['makers'] }).write).toBeNull();
    // A role the curator changed keeps the article coming: it is the item's.
    const engineer: Maker = { ...BACON, role: 'engineer' };
    expect(decide([engineer], [linked], { ...open, claimed: ['makers'] }).write).toEqual([{ ...engineer, article: linked.article }]);
  });

  it('files the removal of every maker as a list made empty', () => {
    const decision = decide([FRENCH], [], open);
    expect(decision.written).toEqual([expect.objectContaining({ old: [FRENCH], new: null })]);
  });
});

describe('withFiled', () => {
  const unchanged: ChangeSetResult = {
    changeType: 'unchanged', changedFields: [], heldFields: [], curatedConflicts: [], significance: null,
  };

  it('makes an unchanged row updated only where a list is written', () => {
    expect(withFiled(unchanged, decide([], [FRENCH], open)).changeType).toBe('updated');
    expect(withFiled(unchanged, decide([], [FRENCH], { ...open, held: true })).changeType).toBe('updated');
    expect(withFiled(unchanged, decide([BACON], [FRENCH], { ...open, held: true })).changeType).toBe('unchanged');
    expect(withFiled(unchanged, undefined)).toBe(unchanged);
  });
});
