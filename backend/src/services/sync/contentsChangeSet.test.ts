/**
 * Tests for the per-item diff, written against what the sources actually did.
 *
 * Every case below is a real one, measured on 2026-08-20 by re-comparing the
 * catalogue against both live sources: 6264 UNESCO components and a sample of 120
 * works. Two renames and eleven moves came out of that, and the shape of those
 * eleven is what the thresholds here have to get right — six of them were one site
 * re-surveyed, which is a question worth asking, and the rest were metres.
 */

import { describe, it, expect } from 'vitest';
import { lineChanges, makersToWrite, type LineSnapshot, workChanges } from './contentsChangeSet.js';

/** A line's changes, with the writer holding both fields or neither. */
function changesOf(before: LineSnapshot, after: LineSnapshot, claims: readonly string[] = [], held = false) {
  return lineChanges(before, after, claims, held);
}

const BOMA = { name: 'Boma-Badingilo Migratory Landscape', lon: 31.5, lat: 6.1 };

describe('lineChanges', () => {
  it('says nothing about a name the source only re-typeset', () => {
    // The real one: a hyphen became an en dash between two runs. A card asking a
    // curator to rule on that is a card that teaches them to skim.
    expect(changesOf(BOMA, { ...BOMA, name: 'Boma–Badingilo Migratory Landscape' })).toEqual([]);
  });

  it('reports a name that lost its subtitle', () => {
    // The other real rename: the source dropped everything after the colon.
    const before = { name: 'Village de Sidi Bou Saïd : Hub d’inspiration Culturelle', lon: 10.3, lat: 36.8 };
    const changes = changesOf(before, { ...before, name: 'Village de Sidi Bou Saïd' });

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ field: 'name', significance: 'minor' });
  });

  it('says nothing when a claimed name meets a source that offers none', () => {
    // A line offered with no name of its own is not a proposal to blank the
    // label, it is silence about it. Reported, a curator who names such a part
    // gets "renamed, kept over the source" on every run for ever, about
    // something the source never said.
    const named = { name: 'Main entrance', lon: 4.0, lat: 49.0 };
    expect(changesOf(named, { ...named, name: null }, ['name'])).toEqual([]);

    // Unclaimed, the same null still reports: there the writer really does blank
    // the stored name, and a record that hid it would describe a different run.
    expect(changesOf(named, { ...named, name: null })).toHaveLength(1);
  });

  it('ignores a coordinate rewritten more precisely', () => {
    // ADR-0027's ten metres, asked of a component instead of an object — one
    // arithmetic for both, or a site and its parts disagree about what a move is.
    expect(changesOf(BOMA, { ...BOMA, lat: BOMA.lat + 0.00005 })).toEqual([]);
  });

  it('calls a re-survey major and a small correction minor', () => {
    // 1465-001 moved 2.0 km when Champagne Hillsides was re-surveyed; the small
    // one is the shape of the other five moves that fortnight.
    const far = changesOf(BOMA, { ...BOMA, lat: BOMA.lat + 0.02 });
    expect(far).toHaveLength(1);
    expect(far[0]).toMatchObject({ field: 'location', significance: 'major' });

    const near = changesOf(BOMA, { ...BOMA, lat: BOMA.lat + 0.0005 });
    expect(near[0]).toMatchObject({ field: 'location', significance: 'minor' });
  });

  it('marks what a curator had claimed, by the column name the claim uses', () => {
    const changes = changesOf(
      BOMA,
      { name: 'Something else entirely', lon: BOMA.lon, lat: BOMA.lat + 0.02 },
      ['location'],
    );

    expect(changes.find(c => c.field === 'location')).toMatchObject({ curatedConflict: true });
    expect(changes.find(c => c.field === 'name')).toMatchObject({ curatedConflict: false });
    // Nothing held: the caller said the row was not under the gate.
    expect(changes.every(c => c.held === false)).toBe(true);
  });

  it('says the gate held a rename of a part readers can already see', () => {
    // Château de Montésgur → Château de Montségur: a typo fix from the source
    // that landed on a gated source without anyone looking (#717). Under
    // ADR-0037 the writer keeps the stored name, and this is how it says so.
    const before = { name: 'Château de Montésgur', lon: 1.83, lat: 42.88 };
    const changes = changesOf(before, { ...before, name: 'Château de Montségur' }, [], true);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ field: 'name', held: true, curatedConflict: false });
  });

  it('lets a claim win over the hold, as the object diff does', () => {
    // The claim is the narrower and separately answerable refusal: accept-source
    // owns it, and publishing leaves a claimed field alone — so a field carrying
    // both would raise two contradictory cards over one value (changeSet.ts).
    const changes = changesOf(
      BOMA,
      { name: 'Something else entirely', lon: BOMA.lon, lat: BOMA.lat + 0.02 },
      ['location'],
      true,
    );

    expect(changes.find(c => c.field === 'location')).toMatchObject({ curatedConflict: true, held: false });
    expect(changes.find(c => c.field === 'name')).toMatchObject({ curatedConflict: false, held: true });
  });
});

const MONA = {
  name: 'Mona Lisa', artists: ['Leonardo da Vinci'], made: { year: 1503, month: null, day: null, span: null, circa: false },
  imageUrl: 'https://commons.wikimedia.org/mona.jpg',
};

describe('workChanges', () => {
  it('says nothing when the source repeats itself', () => {
    // What the measurement found for all 120 sampled works: nothing had moved.
    expect(workChanges(MONA, { ...MONA })).toEqual([]);
  });

  it('calls a change of attribution major and the rest description', () => {
    const reattributed = workChanges(MONA, { ...MONA, artists: ['Workshop of Leonardo da Vinci'] });
    expect(reattributed).toHaveLength(1);
    expect(reattributed[0]).toMatchObject({ field: 'artists', significance: 'major' });

    // A traveller stands in front of a work because of who made it; a year
    // settling down and a better photograph are the catalogue tidying itself.
    expect(workChanges(MONA, { ...MONA, made: { year: 1506, month: null, day: null, span: null, circa: false } })[0]).toMatchObject({ significance: 'minor' });
    expect(workChanges(MONA, { ...MONA, imageUrl: null })[0])
      .toMatchObject({ field: 'image_url', significance: 'minor' });
  });

  it('says nothing when the source restates the same makers in another order', () => {
    // Morning in a Pine Forest is Shishkin's forest and Savitsky's bears, and
    // which of the two Wikidata answers with first is not a fact about the
    // painting (#720). Asking a curator to choose between the two orderings is
    // the card that taught people to stop reading the queue.
    const pine = { ...MONA, name: 'Morning in a Pine Forest',
      artists: ['Ivan Shishkin', 'Konstantin Savitsky'] };

    expect(workChanges(pine, { ...pine, artists: ['Konstantin Savitsky', 'Ivan Shishkin'] }))
      .toEqual([]);
  });

  it('reports a maker gained or lost, which is what the source actually said', () => {
    const pine = { ...MONA, name: 'Morning in a Pine Forest',
      artists: ['Ivan Shishkin', 'Konstantin Savitsky'] };

    const dropped = workChanges(pine, { ...pine, artists: ['Ivan Shishkin'] });
    expect(dropped).toHaveLength(1);
    expect(dropped[0]).toMatchObject({
      field: 'artists', significance: 'major',
      old: ['Ivan Shishkin', 'Konstantin Savitsky'], new: ['Ivan Shishkin'],
    });

    const gained = workChanges(
      { ...pine, artists: ['Ivan Shishkin'] },
      { ...pine, artists: ['Konstantin Savitsky', 'Ivan Shishkin'] },
    );
    expect(gained).toHaveLength(1);
    expect(gained[0]).toMatchObject({ field: 'artists', significance: 'major' });
  });

  it('folds a maker\'s typesetting the way it folds a title\'s', () => {
    // The same rule the name comparison has carried since the 6264-component
    // measurement: an en dash for a hyphen is the source's typesetting.
    const pollaiuolo = { ...MONA, artists: ['Antonio del Pollaiuolo', 'Piero del Pollaiuolo'] };
    expect(workChanges(pollaiuolo, {
      ...pollaiuolo, artists: ['antonio  del Pollaiuolo', 'Piero del Pollaiuolo'],
    })).toEqual([]);
  });

  it('says a work gained its first maker, and lost its last', () => {
    const unattributed = { ...MONA, artists: [] };
    expect(workChanges(unattributed, MONA)[0])
      .toMatchObject({ field: 'artists', old: [], new: ['Leonardo da Vinci'] });
    expect(workChanges(MONA, unattributed)[0])
      .toMatchObject({ field: 'artists', old: ['Leonardo da Vinci'], new: [] });
  });

  it('files how sure the same makers are as passed, held work or not, in the stored order (ADR-0320)', () => {
    const ghent = { ...MONA, name: 'Ghent Altarpiece', artists: ['Jan van Eyck', 'Hubert van Eyck'] };
    const read = { ...ghent, artists: ['Hubert  van Eyck', 'Jan van Eyck'], attributedArtists: ['Hubert  van Eyck'] };
    for (const held of [false, true]) {
      expect(workChanges(ghent, read, [], held)).toEqual([{
        field: 'artists', old: ghent.artists, new: ghent.artists, attributed: { old: [], new: ['Hubert van Eyck'] },
        significance: 'minor', curatedConflict: false, held: false, passedTheGate: 'maker-attribution',
      }]);
    }
    expect(makersToWrite(ghent, read)).toEqual({ artists: ghent.artists, attributedArtists: ['Hubert van Eyck'] });
    // The same mark is no change, and neither is any mark on a list a curator claimed.
    expect(workChanges({ ...ghent, attributedArtists: ['Hubert van Eyck'] }, read)).toEqual([]);
    expect(workChanges(ghent, read, ['artists'], true)).toEqual([]);
  });

  it('carries the marks of another list of makers, and says nothing of them where nobody is in doubt', () => {
    const colossus = { ...MONA, name: 'The Colossus', artists: ['Francisco Goya'], attributedArtists: ['Francisco Goya'] };
    const follower = { ...colossus, artists: ['Asensio Juliá'], attributedArtists: undefined };
    expect(workChanges(colossus, follower, [], true)).toMatchObject([
      { field: 'artists', new: ['Asensio Juliá'], attributed: { old: ['Francisco Goya'], new: [] }, held: true, significance: 'major' },
    ]);
    expect(workChanges(follower, { ...follower, artists: ['Francisco Goya'] })[0]).not.toHaveProperty('attributed');
  });

  it('treats an absent made date the same whichever way it is absent', () => {
    expect(workChanges({ ...MONA, made: null }, { ...MONA, made: undefined as unknown as null }))
      .toEqual([]);
  });

  it('reports a work restated from its century to a year as a change of its made date', () => {
    // A work Wikidata dated to the 16th century, then to 1503: the precision moved, so the date did.
    const century = { ...MONA, made: { year: 1550, month: null, day: null, span: 'century' as const, circa: false } };
    expect(workChanges(century, MONA)).toEqual([
      expect.objectContaining({ field: 'made', old: century.made, new: MONA.made, significance: 'minor' }),
    ]);
    // About 1503 is not 1503.
    expect(workChanges(MONA, { ...MONA, made: { ...MONA.made!, circa: true } })[0]).toMatchObject({ field: 'made' });
  });

  it('says the gate held a re-attribution on a work readers can already see', () => {
    // The Wine Glass, Gemäldegalerie: Wikidata moved the attribution from
    // Johannes Vermeer to an obscure namesake, and run 64 wrote it live under a
    // gated source (#717). Held, the card asks; written, nobody was asked.
    const glass = { ...MONA, name: 'The Wine Glass', artists: ['Johannes Vermeer'], made: { year: 1660, month: null, day: null, span: null, circa: false } };
    const changes = workChanges(
      glass, { ...glass, artists: ['Jan Vermeer van Haarlem the Elder'] }, [], true,
    );

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ field: 'artists', significance: 'major', held: true });
  });

  it('holds every unclaimed field of a work at once, and none of the claimed ones', () => {
    const changes = workChanges(
      MONA, { ...MONA, artists: ['Workshop'], made: { year: 1506, month: null, day: null, span: null, circa: false }, imageUrl: null }, ['artists'], true,
    );

    expect(changes.find(c => c.field === 'artists')).toMatchObject({ curatedConflict: true, held: false });
    expect(changes.find(c => c.field === 'made')).toMatchObject({ curatedConflict: false, held: true });
    expect(changes.find(c => c.field === 'image_url')).toMatchObject({ curatedConflict: false, held: true });
  });
});
