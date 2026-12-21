import { describe, expect, it } from 'vitest';
import { feedParagraphs, feedText, withComponentMarks } from './unescoText.js';

/**
 * The World Heritage feed's names, as the development catalogue held them on
 * 2026-10-18, read as plain text (#1610).
 */
describe('a World Heritage name read as plain text', () => {
  it('drops the italics the feed marks a foreign term with', () => {
    expect(feedText('Via Appia. <em>Regina Viarum</em>')).toBe('Via Appia. Regina Viarum');
    expect(feedText('<I>Sacri Monti</I> of Piedmont and Lombardy')).toBe('Sacri Monti of Piedmont and Lombardy');
    expect(feedText('Cultural Landscape of Bali Province: the <em>Subak</em> System as a Manifestation of the <em>Tri Hita Karana</em> Philosophy'))
      .toBe('Cultural Landscape of Bali Province: the Subak System as a Manifestation of the Tri Hita Karana Philosophy');
  });

  it('keeps the space a tag sat on, and adds none where there was none', () => {
    expect(feedText('Genoa: <i>Le Strade Nuove</i> and the system of the<i> Palazzi dei Rolli</i>'))
      .toBe('Genoa: Le Strade Nuove and the system of the Palazzi dei Rolli');
    expect(feedText('Ivrée, cité industrielle du XX<sup>e</sup> siècle')).toBe('Ivrée, cité industrielle du XXe siècle');
  });

  it('reads a line break as a space', () => {
    expect(feedText('Auschwitz Birkenau <br /><small>German Nazi Concentration and Extermination Camp (1940-1945)</small>'))
      .toBe('Auschwitz Birkenau German Nazi Concentration and Extermination Camp (1940-1945)');
  });

  it('reads an underline as the macron below the letter, composed where Unicode has the letter', () => {
    expect(feedText('S<U>G</U>ang Gwaay')).toBe('SG̱ang Gwaay');
    expect(feedText('Ulu<U>r</U>u-Kata Tju<U>t</U>a National Park')).toBe('Uluṟu-Kata Tjuṯa National Park');
  });

  it('leaves a plain name as it is', () => {
    expect(feedText('Hallstatt-Dachstein / Salzkammergut Cultural Landscape')).toBe('Hallstatt-Dachstein / Salzkammergut Cultural Landscape');
    expect(feedText('Fort < 5 km')).toBe('Fort < 5 km');
  });

  it('drops a tag that dropping another one puts together', () => {
    expect(feedText('Bad <scr<em>ipt>name')).toBe('Bad name');
  });
});

/**
 * A site's short description, read by the names' rule a paragraph at a time
 * (#1179). The export of 2026-12-15 sends none of its 1,273 descriptions with a
 * tag, a blank line or an entity, so these are the cases the rule is held to
 * before the feed sends one.
 */
describe('a World Heritage description read as plain text', () => {
  it('leaves a plain description as it is, its signs that are not tags included', () => {
    const alerce = 'The second longest living tree species in the world (>3,600 years). The Alerce forest in the property is';
    expect(feedParagraphs(alerce)).toBe(alerce);
    expect(feedParagraphs('Hôtel van Eetvelde, and Maison & Atelier Horta')).toBe('Hôtel van Eetvelde, and Maison & Atelier Horta');
  });

  it('drops the italics and writes the underlined letter, as in a name', () => {
    expect(feedParagraphs('The village of S<U>G</U>ang Gwaay, on the <em>Haida Gwaii</em> islands.'))
      .toBe('The village of SG̱ang Gwaay, on the Haida Gwaii islands.');
  });

  it('keeps a paragraph break as one, where a name reads it as a space', () => {
    expect(feedParagraphs('<p>The first paragraph.</p><p>The second one.</p>')).toBe('The first paragraph.\n\nThe second one.');
    expect(feedParagraphs('The first paragraph.<br /><br />The second one.')).toBe('The first paragraph.\n\nThe second one.');
    expect(feedParagraphs('The first paragraph.\n\n  The second one.')).toBe('The first paragraph.\n\nThe second one.');
    expect(feedText('The first paragraph.<br />The second one.')).toBe('The first paragraph. The second one.');
  });

  it('adds no gap for a paragraph the feed leaves empty, and collapses a single line\'s run of spaces', () => {
    expect(feedParagraphs('<p></p><p>Only  this.</p>\n<p> </p>')).toBe('Only this.');
  });

  it('does not read a tag whose name only starts with a p as a paragraph', () => {
    expect(feedParagraphs('A <param>value and a <pre>block</pre>')).toBe('A value and a block');
  });
});

/**
 * A site's name with the marks its component's name keeps (#1179): the export
 * of 2026-12-15 names two sites with the underlined letter gone, while their
 * components list still underlines it.
 */
describe("a World Heritage name read with its component's marks", () => {
  it('takes the letter the component writes and the name lost', () => {
    expect(withComponentMarks('SGang Gwaay', [feedText('S<U>G</U>ang Gwaay')])).toBe('SG̱ang Gwaay');
    expect(withComponentMarks('Uluru-Kata Tjuta National Park', [feedText('Ulu<U>r</U>u-Kata Tju<U>t</U>a National Park')]))
      .toBe('Uluṟu-Kata Tjuṯa National Park');
  });

  it('takes nothing from a component of other letters', () => {
    expect(withComponentMarks('SGang Gwaay', [feedText('S<U>G</U>ang Gwaay Llnagaay')])).toBe('SGang Gwaay');
    expect(withComponentMarks('Białowieża Forest', ['Bialowieza Forest'])).toBe('Białowieża Forest');
  });

  it('takes nothing where two components spell the name two ways', () => {
    expect(withComponentMarks('SGang Gwaay', [feedText('S<U>G</U>ang Gwaay'), 'SGang Gwaay'])).toBe('SGang Gwaay');
    expect(withComponentMarks('Uluru', ['Uluṟu', 'Ulurú'])).toBe('Uluru');
  });

  it('takes the one spelling where several components agree, beside components of other names', () => {
    expect(withComponentMarks('SGang Gwaay', ['SG̱ang Gwaay', 'Skedans', 'SG̱ang Gwaay'])).toBe('SG̱ang Gwaay');
  });

  it('takes nothing that drops a mark the name has, even while adding another', () => {
    expect(withComponentMarks('Hortobágy', ['Hortobagy'])).toBe('Hortobágy');
    expect(withComponentMarks('Hortobágy', ['Hortobag̱y'])).toBe('Hortobágy');
  });
});
