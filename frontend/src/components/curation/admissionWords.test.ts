/**
 * Tests for why a kind admitted or refused a place, in a curator's words (#2650).
 *
 * The run records a code and the figures it read. A curator reads nineteen of these at a
 * sitting, so the line says what was found, and how the rule decides goes behind ⓘ. Every
 * case below names a place the catalogue holds.
 */

import { describe, it, expect } from 'vitest';
import { ADMISSION_CODES, type AdmissionWhy } from '@tyr/shared/admission';
import { admissionHelp, admissionLine, keptObjectLine, recordedWhy } from './admissionWords';

const why = (code: AdmissionWhy['code'], evidence: AdmissionWhy['evidence'] = {}): AdmissionWhy => ({ code, evidence });

describe('admissionLine', () => {
  it('says a surroundings verdict was measured against every place around it, never against its kind alone (#2798)', () => {
    // ADR-0171 and ADR-0181: the tier compares a place with every live kind's places within 150 km, so Plaza
    // Nueva in Seville stands against the Mosque–Cathedral of Córdoba, not against squares.
    expect(admissionLine(why('admitted-surroundings')).text).toBe('In as one of the best known places around it.');
    expect(admissionLine(why('stays-surroundings')).text).toBe('Stays as one of the best known places around it.');
    expect(admissionLine(why('below-surroundings-cut')).text).toBe('Not among the best known places around it.');
    expect(admissionLine(why('too-few-neighbours', { radius: 150 })).text).toBe('Too few places within 150 km to compare.');
    expect(admissionLine(why('too-few-neighbours')).text).toBe('Too few places around it to compare.');
  });

  it('names the guide mark together with the readership it requires', () => {
    expect(admissionLine(why('admitted-by-a-mark')).text).toBe('In by a guide or list and its readership minimum.');
  });
  it('says a marker or a house is in for the life it was part of, and what says so behind the help (ADR-0277, ADR-0293)', () => {
    const lovelace = why('famous-life', { list: 'world', people: ['Q7259'] });
    expect(admissionLine(lovelace).text).toBe('In because it was part of a famous person’s life.');
    expect(admissionHelp(lovelace)).toContain('A marker’s inscription, the house’s Wikipedia article or the person’s own data on Wikidata says the place was part of their life.');
  });
  it('says a site stays by a ruin that links to it no longer, and what the map calls that ruin (ADR-0359)', () => {
    // Sulci in Sardinia, whose outline on the map is the necropolis of Is Pirixeddus since 28 December 2026.
    const evidence = { keptObject: 'Necropoli Is Pirixeddus', element: 'way/320330687' };
    const kept = 'OpenStreetMap still maps its ruin, though no longer with a link to this place. The map calls the ruin “Necropoli Is Pirixeddus” now.';
    expect(admissionLine(why('stays-surroundings', evidence)).text).toBe(`Stays as one of the best known places around it. ${kept}`);
    expect(admissionLine(why('osm-site', evidence)).text).toBe(`In because ${kept}`);
    expect(keptObjectLine(why('stays-surroundings', evidence))).toBe(`In because ${kept}`);
    // The map leaves many a ruin unnamed.
    expect(admissionLine(why('osm-site', { keptObject: null, element: 'way/1' })).text)
      .toBe('In because OpenStreetMap still maps its ruin, though no longer with a link to this place.');
    expect(admissionHelp(why('osm-site', evidence))).toContain('We draw no outline from it');
    expect(admissionHelp(why('stays-surroundings', evidence))).toContain('We draw no outline from it');
    // A site its own object shows, or a ruin under its name does, says none of it.
    expect(admissionLine(why('osm-site', { element: 'way/1', names: 'dig' })).text).toBe('In because OpenStreetMap maps a site here.');
    expect(keptObjectLine(why('admitted-surroundings', { namedRuin: 'Abellinum', element: 'way/1' }))).toBeNull();
    expect(keptObjectLine(null)).toBeNull();
  });
  it('names what the count is of, and bends with it', () => {
    expect(admissionLine(why('painting-share', { paintings: 0, sculptures: 5 })).text)
      .toBe('None of the 5 famous works listed here is a painting. It reads as sculpture or antiquities.');
    expect(admissionLine(why('painting-share', { paintings: 2, sculptures: 9 })).text)
      .toBe('Only 2 of the 11 famous works listed here are paintings.');
    // Twelve of the twenty-two refusals here weigh exactly one work.
    expect(admissionLine(why('painting-share', { paintings: 0, sculptures: 1 })).text)
      .toBe('The one famous work listed here is a sculpture, not a painting.');
  });

  it('explains a building that a famous work pulled into the list, and hovers the work', () => {
    const line = admissionLine(why('site-not-venue', { classes: ['church building', 'Catholic cathedral'], namedBy: 'The Elevation of the Cross' }));
    expect(line.text).toBe('A church building, not a museum. It is listed because The Elevation of the Cross is kept there.');
    expect(line.namedWork).toBe('The Elevation of the Cross');
  });

  it('puts every highlighted phrase inside its sentence, for every code', () => {
    // The card finds the phrase with an exact `indexOf` and skips the hover when it misses.
    const evidence = { paintings: 1, sculptures: 2, works: ['Venus of Willendorf'], label: 'Venus of Willendorf', namedBy: 'Galatea' };
    for (const code of ADMISSION_CODES) {
      const { text, highlight } = admissionLine(why(code, evidence));
      expect(text, code).not.toBe('');
      if (highlight) expect(text, code).toContain(highlight);
    }
  });

  it('says what a museum\'s works of art lack, naming the best known (#3887)', () => {
    const line = admissionLine(why('no-famous-work', { works: ['Angelus Novus', 'Another'], editions: [13, 4], line: 22 }));
    expect(line).toEqual({
      text: 'None of its works of art is famous enough: the best known, Angelus Novus, has 13 Wikipedia editions, under the line of 22.',
      highlight: 'Angelus Novus', namedWork: 'Angelus Novus',
    });
    expect(admissionLine(why('no-famous-work', { works: [], editions: [], line: 22 })).text).toBe('The last update found no well-known work of art here.');
    expect(admissionLine(why('work-shown-elsewhere', { work: 'Venus de\' Medici', at: 'Uffizi Gallery' })).text)
      .toBe('Venus de\' Medici would bring it in, but is already shown at Uffizi Gallery.');
  });

  it('says why a marker or a house of a famous person is out (#3887)', () => {
    expect(admissionLine(why('only-studied', { people: ['Stefan Zweig'] })).text).toBe('Stefan Zweig only studied here, and this list leaves such places out.');
    expect(admissionLine(why('no-part-of-life', { people: ['Jane Austen'], readFrom: 'marker' })).text)
      .toBe('Its words do not say that Jane Austen was born, lived, worked or died here.');
    expect(admissionLine(why('beside-their-place', { into: 'Q1', intoLabel: 'Handel Hendrix House', metres: 12, offered: true })).text)
      .toBe('It marks the same life as Handel Hendrix House, 12 m away, which is in the list instead.');
  });

  it('says what its source has no more, by the kind it was listed for (#3887)', () => {
    const gone = (source: string, what: string) => admissionLine(why('gone-from-source', { source, what }), { kindNoun: 'a tower' }).text;
    expect(gone('wikidata', 'class')).toBe('Wikidata no longer calls it a tower.');
    expect(gone('wikidata', 'item')).toBe('Wikidata no longer lists this place.');
    expect(gone('osm', 'object')).toBe('The marker is gone from OpenStreetMap.');
    expect(admissionLine(why('no-coordinate', { gone: true })).text).toBe('Wikidata no longer says where it stands, which this list asks for.');
  });

  it('names each famous work that cannot be seen with why', () => {
    // The Isabella Stewart Gardner Museum, whose Rembrandt and Vermeer were stolen in 1990.
    expect(admissionLine(why('works-unseen', {
      works: ['The Storm on the Sea of Galilee', 'The Concert'], unseen: ['whereabouts unknown', 'whereabouts unknown'],
    })).text).toBe('Its famous works cannot be seen: The Storm on the Sea of Galilee (whereabouts unknown), The Concert (whereabouts unknown).');
  });

  it('drops the place\'s own name from a hand-written note that opens with it', () => {
    const line = admissionLine(
      why('editorial', { note: 'British Museum — typed art museum on Wikidata, returns with the archaeology import' }),
      { name: 'British Museum' },
    );
    expect(line.text).toBe('Kept out by hand: typed art museum on Wikidata, returns with the archaeology import.');
  });

  it('reads a class the rule named as the opening of a sentence', () => {
    expect(admissionLine(why('not-this-kind', { class: 'Q9400004', label: 'lighthouse' })).text).toBe('A lighthouse, not a place of this kind.');
    expect(admissionLine(why('another-purpose', { label: 'archaeological park' })).text).toBe('An archaeological park, not an art museum.');
  });

  it('says a rule\'s refusal with no code yet waits on its source\'s next run', () => {
    expect(admissionLine(null).text).toBe('No reason recorded. The next run that turns it down records one.');
  });

  it('words a curator\'s refusal from the curator\'s reason, never as waiting on a run', () => {
    // The Concord Monument, kept out of Archaeology by a curator as not that kind of place:
    // the membership holds the code `curator`, the log holds the reason.
    expect(admissionLine(why('curator'), { keptOut: { reasonCode: 'not-this-kind' } }).text)
      .toBe('Kept out by a curator: not this kind of place.');
    // A curator's confirmation of a rule's refusal that predates the codes holds no code:
    // still the curator's, from the log.
    expect(admissionLine(null, { keptOut: { reasonCode: 'not-worth-a-visit' } }).text)
      .toBe('Kept out by a curator: nothing to see.');
    expect(admissionLine(null, { keptOut: { reasonCode: null } }).text).toBe('Kept out by a curator.');
    expect(admissionLine(why('curator')).text).toBe('Kept out by a curator.');
    expect(admissionLine(why('nothing-to-see')).text).toBe('Kept out by a curator: there is nothing to see.');
    expect(admissionLine(why('no-longer-listed')).text).toBe('Kept out by a curator: its source no longer lists it.');
  });

  it('words a door that alone let a place in as its question', () => {
    const line = admissionLine(why('held-work', { item: 'Q9400003', label: 'Venus of Willendorf' }));
    expect(line.text).toBe('In for Venus of Willendorf, a work kept here.');
    expect(line.namedWork).toBe('Venus of Willendorf');
  });
});

describe('admissionHelp', () => {
  it('explains how the art test decides, and only where a curator checks a rule by it', () => {
    expect(admissionHelp(why('painting-share', { paintings: 2, sculptures: 9 }))).toContain('at least half are paintings');
    expect(admissionHelp(why('below-world-bars'))).toBeNull();
    expect(admissionHelp(null)).toBeNull();
  });
});

describe('recordedWhy', () => {
  it('reads a code a curation-log act recorded, and nothing else', () => {
    expect(recordedWhy({ code: 'below-world-bars', evidence: { editions: 24 } })).toEqual(why('below-world-bars', { editions: 24 }));
    expect(recordedWhy({ code: 'a sentence of old' })).toBeNull();
    expect(recordedWhy('below the bars')).toBeNull();
    expect(recordedWhy(null)).toBeNull();
  });
});
