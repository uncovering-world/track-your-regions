import { describe, expect, it } from 'vitest';
import { withFiled } from './gate.js';
import type { Maker } from '@tyr/shared/makers';
import { decideMakers, sameMakers } from './makerWrites.js';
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

const open = { sourceId: 6, held: false, claimed: [] as string[], contradicted: false, refused: false };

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
  it('writes a first reading and files it as written', () => {
    const decision = decideMakers([], [FRENCH, BACON], open);
    expect(decision.write).toEqual([FRENCH, BACON]);
    expect(decision.written).toEqual([expect.objectContaining({ field: 'makers', old: null, new: [FRENCH, BACON] })]);
  });

  it('writes nothing for the same makers in another order', () => {
    const nothing = { write: null, written: [], held: [], claimed: [] };
    expect(decideMakers([FRENCH, BACON], [FRENCH, BACON], open)).toEqual(nothing);
    // The Arc's architects as stored, in the order they worked, read back in another.
    expect(decideMakers([CHALGRIN, BLOUET], [BLOUET, CHALGRIN], open)).toEqual(nothing);
    expect(decideMakers([FRENCH, BACON], [BACON, FRENCH], { ...open, held: true })).toEqual(nothing);
  });

  it('writes a re-worded name in its row, in the stored order, and asks nobody, held or not', () => {
    // Wikidata corrects a misspelt label: the card takes the fix, the order and the gate as they were.
    const misspelt: Maker = { ...FRENCH, label: 'Daniel Chester Frech' };
    for (const gate of [open, { ...open, held: true }]) {
      expect(decideMakers([BACON, misspelt], [FRENCH, BACON], gate)).toEqual({ write: [BACON, FRENCH], written: [], held: [], claimed: [] });
    }
  });

  it('writes the first list on a place a reader sees past the gate, filed as passed (first-makers)', () => {
    // The Arc de Triomphe, verified, showing no makers, arrives with its four architects.
    const decision = decideMakers([], [CHALGRIN, GOUST, HUYOT, BLOUET], { ...open, held: true });
    expect(decision.write).toEqual([CHALGRIN, GOUST, HUYOT, BLOUET]);
    expect(decision.held).toEqual([]);
    expect(decision.written).toEqual([expect.objectContaining({
      field: 'makers', old: null, new: [CHALGRIN, GOUST, HUYOT, BLOUET], held: false, passedTheGate: 'first-makers',
    })]);
    // Where nothing is gated, nothing passes: the list is simply written.
    expect(decideMakers([], [FRENCH], open).written[0]).not.toHaveProperty('passedTheGate');
  });

  it('holds a first list a curator has already refused, so the queue keeps not asking it', () => {
    const decision = decideMakers([], [CHALGRIN, GOUST], { ...open, held: true, refused: true });
    expect(decision.write).toBeNull();
    expect(decision.held).toEqual([expect.objectContaining({ old: null, new: [CHALGRIN, GOUST], held: true })]);
  });

  it('takes off a building\'s creator whose part nothing states, and asks nobody (#3376)', () => {
    const WORSHIP = { ...open, sourceId: 4, held: true };
    const shonen: Maker = { item: 'Q9450402', label: 'Suzuki Shōnen', role: 'creator' };
    const coyne: Maker = { item: 'Q9450403', label: 'André Coyne', role: 'creator' };
    const engineer: Maker = { ...coyne, role: 'engineer' };
    expect(decideMakers([shonen], [], WORSHIP)).toMatchObject({ write: [], held: [], written: [{ new: null, passedTheGate: 'unstated-maker' }] });
    expect(decideMakers([coyne, BACON], [BACON, engineer], WORSHIP)).toMatchObject({ write: [BACON, engineer], held: [] });
    // Nothing else of the list may move with it, and a curator's word against it stands.
    expect(decideMakers([shonen, BACON], [], WORSHIP)).toMatchObject({ write: null, held: [{ new: null }] });
    expect(decideMakers([shonen], [CHALGRIN], WORSHIP)).toMatchObject({ write: null, held: [{ new: [CHALGRIN] }] });
    expect(decideMakers([shonen], [], { ...WORSHIP, refused: true })).toMatchObject({ write: null, held: [{ new: null }] });
    expect(decideMakers([shonen], [], { ...WORSHIP, claimed: ['makers'] }).write).toBeNull();
  });

  it('holds the removal of a shown list on a place a reader sees', () => {
    const decision = decideMakers([FRENCH, BACON], [], { ...open, held: true });
    expect(decision.write).toBeNull();
    expect(decision.held).toEqual([expect.objectContaining({ old: [FRENCH, BACON], new: null, held: true })]);
  });

  it('writes an article that arrived for the same makers in its row, and asks nobody, held or not (#2712)', () => {
    // French's English article arrives on a list stored without it: the item's, not a claim about the place.
    const linked: Maker = { ...FRENCH, article: 'https://en.wikipedia.org/wiki/Daniel_Chester_French' };
    for (const gate of [open, { ...open, held: true }]) {
      expect(decideMakers([BACON, FRENCH], [linked, BACON], gate)).toEqual({ write: [BACON, linked], written: [], held: [], claimed: [] });
      // And one that went is taken off the same way.
      expect(decideMakers([BACON, linked], [FRENCH, BACON], gate)).toEqual({ write: [BACON, FRENCH], written: [], held: [], claimed: [] });
    }
    expect(decideMakers([BACON, linked], [linked, BACON], open)).toEqual({ write: null, written: [], held: [], claimed: [] });
  });

  it('marks a maker held by attribution in its row, unasked and filed as passed, held or not (ADR-0320)', () => {
    const doubted: Maker = { ...FRENCH, attributed: true };
    for (const gate of [open, { ...open, held: true }]) {
      expect(decideMakers([BACON, FRENCH], [doubted, BACON], gate)).toEqual({
        write: [BACON, doubted], held: [], claimed: [],
        written: [expect.objectContaining({ field: 'makers', old: [BACON, FRENCH], new: [BACON, doubted], held: false, passedTheGate: 'maker-attribution' })],
      });
      expect(decideMakers([BACON, doubted], [FRENCH, BACON], gate)).toMatchObject({ write: [BACON, FRENCH], written: [{ passedTheGate: 'maker-attribution' }] });
    }
    expect(decideMakers([doubted], [doubted], open)).toEqual({ write: null, written: [], held: [], claimed: [] });
  });

  it('leaves the marks of a claimed list and of a contradicted one, and carries those of another list to its curator (ADR-0320)', () => {
    const doubted: Maker = { ...FRENCH, attributed: true };
    const nothing = { write: null, written: [], held: [], claimed: [] };
    expect(decideMakers([doubted], [FRENCH], { ...open, claimed: ['makers'] })).toEqual(nothing);
    expect(decideMakers([FRENCH], [doubted], { ...open, claimed: ['makers'] })).toEqual(nothing);
    expect(decideMakers([FRENCH], [doubted], { ...open, contradicted: true })).toEqual(nothing);
    expect(decideMakers([BACON], [doubted, BACON], { ...open, held: true }).held).toEqual([expect.objectContaining({ new: [doubted, BACON] })]);
    expect(decideMakers([FRENCH], [doubted, BACON], { ...open, claimed: ['makers'] }).claimed).toEqual([expect.objectContaining({ new: [doubted, BACON] })]);
  });

  it('holds another list on a place a reader sees, for a curator', () => {
    const decision = decideMakers([CHALGRIN], [CHALGRIN, BLOUET], { ...open, held: true });
    expect(decision.write).toBeNull();
    expect(decision.held).toEqual([expect.objectContaining({ field: 'makers', old: [CHALGRIN], new: [CHALGRIN, BLOUET], held: true })]);
  });

  it('keeps a curator\'s list and files another reading as a conflict', () => {
    const decision = decideMakers([CHALGRIN, BLOUET], [CHALGRIN], { ...open, claimed: ['makers'] });
    expect(decision.write).toBeNull();
    expect(decision.claimed).toEqual([expect.objectContaining({ old: [CHALGRIN, BLOUET], new: [CHALGRIN], curatedConflict: true })]);
    expect(decideMakers([CHALGRIN], [CHALGRIN], { ...open, claimed: ['makers'] }).claimed).toEqual([]);
  });

  it('leaves the list as it stands while another source reads it otherwise (#1246)', () => {
    expect(decideMakers([], [FRENCH], { ...open, contradicted: true })).toEqual({ write: null, written: [], held: [], claimed: [] });
  });

  it('carries an article onto a list a curator claimed, under the curator\'s wording, and onto a contradicted one (#2712)', () => {
    // A curator saved "Henry Bacon (architect)" before his article arrived; the run then reads it.
    const curated: Maker = { ...BACON, label: 'Henry Bacon (architect)' };
    const linked: Maker = { ...BACON, article: 'https://en.wikipedia.org/wiki/Henry_Bacon' };
    const claimed = decideMakers([FRENCH, curated], [linked], { ...open, claimed: ['makers'] });
    expect(claimed.write).toEqual([FRENCH, { ...curated, article: linked.article }]);
    expect(claimed.claimed).toEqual([expect.objectContaining({ curatedConflict: true })]);
    expect(decideMakers([curated], [BACON], { ...open, claimed: ['makers'] }).write).toBeNull();
    // Another source reads other makers: the list stays, and the article it shares with the reading arrives.
    expect(decideMakers([BACON], [linked, FRENCH], { ...open, contradicted: true }).write).toEqual([linked]);
    // A role the curator changed keeps the article coming: it is the item's.
    const engineer: Maker = { ...BACON, role: 'engineer' };
    expect(decideMakers([engineer], [linked], { ...open, claimed: ['makers'] }).write).toEqual([{ ...engineer, article: linked.article }]);
  });

  it('files the removal of every maker as a list made empty', () => {
    const decision = decideMakers([FRENCH], [], open);
    expect(decision.write).toEqual([]);
    expect(decision.written).toEqual([expect.objectContaining({ old: [FRENCH], new: null })]);
  });
});

describe('withFiled', () => {
  const unchanged: ChangeSetResult = {
    changeType: 'unchanged', changedFields: [], heldFields: [], curatedConflicts: [], significance: null,
  };

  it('makes an unchanged row updated only where it wrote', () => {
    expect(withFiled(unchanged, decideMakers([], [FRENCH], open)).changeType).toBe('updated');
    expect(withFiled(unchanged, decideMakers([], [FRENCH], { ...open, held: true })).changeType).toBe('updated');
    expect(withFiled(unchanged, decideMakers([BACON], [FRENCH], { ...open, held: true })).changeType).toBe('unchanged');
    expect(withFiled(unchanged, undefined)).toBe(unchanged);
  });
});
