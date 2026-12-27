import { describe, expect, it } from 'vitest';
import { BiographyText, PASSAGES, sharedWords, type SharedWords } from './biographyText.js';

const FEW: SharedWords = () => false;
const passages = (wikitext: string, title: string, shared = FEW) => new BiographyText(wikitext).passages(new Set([title]), shared);

describe('the links of a biography (ADR-0336)', () => {
  it('reads the title of each, as the wiki spells it, and none of a picture, a category or another edition', () => {
    const text = new BiographyText([
      "Жила в [[замок Тампль|Тампле]] и [[Малый_Трианон]]е, играла в ''[[2001: A Space Odyssey]]''.", '[[Файл:Trianon.jpg|мини|Трианон]]', '[[:de:Schloss Hof]] [[Категория:Королевы Франции]]',
      '[[Tour du Temple#Histoire|Tour]]',
    ].join('\n'));
    expect([...text.titles()]).toEqual(['Замок Тампль', 'Малый Трианон', '2001: A Space Odyssey', 'Tour du Temple']);
  });

  it('reads none in a note or a comment, and stays with the text where one is never closed', () => {
    const text = (notes: string) => [...new BiographyText(`${notes} Lived at [[Hever Castle]].`).titles()];
    expect(text('<ref name="a">See [[Tower of London]].</ref><ref name="b" /><!-- [[Leeds Castle]] -->{{sfn|Ives|2004}}')).toEqual(['Hever Castle']);
    expect(text('<ref>See [[Tower of London]].')).toEqual(['Tower of London', 'Hever Castle']);
    expect(text('<!-- [[Leeds Castle]]')).toEqual(['Leeds Castle', 'Hever Castle']);
  });

  it('is read at once in an article whose brackets are never closed', () => {
    const started = Date.now();
    for (const open of ['[[a|', '[[a:', '<ref ', '{{sfn', '{{ill|', '{{a|', '[[File:b.jpg|', "''", '<a ', '(']) {
      expect(new BiographyText(`[[Hever Castle]]\n${open.repeat(20_000)}`).passages(new Set(['Hever Castle']), FEW)).toHaveLength(1);
    }
    expect(Date.now() - started).toBeLessThan(4_000);
  });
});

describe('the passages that name a place', () => {
  it('gives the heading, the words around the name and the next paragraph of prose, with the wikitext cut to its words', () => {
    const [first] = passages([
      '== Последние дни ==', "Её '''перевели''' из [[Тампль (замок)|Тампля]] в башни [[Консьержери|Консьержери]] на острове [[Сите]].<ref>Книга</ref>", '', '[[Файл:X.jpg|мини]]',
      'Королева была доставлена туда 2 августа 1793 года и заключена в камеру, выходящую окнами на Женский двор.',
    ].join('\n'), 'Консьержери');
    expect(first).toBe('[Последние дни] Её перевели из Тампля в башни >>>Консьержери<<< на острове Сите.\n'
      + 'Королева была доставлена туда 2 августа 1793 года и заключена в камеру, выходящую окнами на Женский двор.');
  });

  it('takes 700 characters before a linked name and 450 after, and cuts no character in half', () => {
    const [passage] = passages(`${'𝔸'.repeat(2000)}[[Hever Castle]]${'𝔹'.repeat(2000)}`, 'Hever Castle');
    const [before, after] = passage.split(/ ?>>>Hever Castle<<< ?/);
    // Of a script beyond the plain plane the wikitext around holds half as many.
    expect(before).toMatch(/^𝔸{600}$/u);
    expect(after).toMatch(/^𝔹{450}$/u);
    const [long] = passages(`${'a'.repeat(2000)}[[Hever Castle]]`, 'Hever Castle');
    expect(long).toBe(`${'a'.repeat(700)} >>>Hever Castle<<<`);
  });

  it('reads on where the place is named later without a link: the Tower for Anne Boleyn', () => {
    const boleyn = [
      'Before her coronation she stayed at the [[Tower of London]].', 'Henry courted her at Hever.',
      'On 2 May 1536 she was arrested and taken to the Tower of London, where she was held until her death.',
    ].join('\n');
    expect(passages(boleyn, 'Tower of London')).toEqual([
      `Before her coronation she stayed at the >>>Tower of London<<< .\n${boleyn.split('\n')[2]}`,
      'On 2 May 1536 she was arrested and taken to the >>>Tower of London<<<, where she was held until her death.',
    ]);
  });

  it('finds a name with other endings and a word between, by its title without the note and by the words of its link', () => {
    const text = (later: string) => passages(`Она росла в [[Букингемский дворец (Лондон)|Букингемском дворце]].\n${later}`, 'Букингемский дворец (Лондон)').length;
    expect(text('Вернулась в залы Букингемского дворца.')).toBe(2);
    expect(text('Букингемский королевский дворец был ей домом.')).toBe(2);
    expect(text('Дворец был ей домом.')).toBe(1);
    expect(text('Её портрет висит в Лондоне.')).toBe(1);
  });

  it('gives three passages that link the place and five in all', () => {
    const linked = Array.from({ length: 5 }, (_, n) => `Year ${n} at [[Hever Castle]].`);
    const named = Array.from({ length: 5 }, (_, n) => `Year ${n + 5} at Hever Castle.`);
    const read = passages([...linked, ...named].join('\n'), 'Hever Castle');
    expect(read).toHaveLength(PASSAGES);
    expect(read.map(passage => /Year \d/.exec(passage)![0])).toEqual(['Year 0', 'Year 1', 'Year 2', 'Year 5', 'Year 6']);
  });
});

it('cuts no character in half, on either side of a link', () => {
  for (const shift of ['', 'x']) {
    const far = '𝔸'.repeat(6000);
    const [passage] = passages(`${far}${shift}[[Hever Castle]]${shift}${far}`, 'Hever Castle');
    // It throws on half a character.
    expect(() => encodeURIComponent(passage)).not.toThrow();
  }
});

it('looks for a label of one word many times over in no more time than its length asks (the article is anybody\'s to edit)', () => {
  const again = (count: number) => 'Alpha '.repeat(count);
  const started = performance.now();
  expect(passages(`She lived at [[Hever Castle|${again(30)}Omega]].\n${again(5000)}`, 'Hever Castle')).toHaveLength(1);
  expect(performance.now() - started).toBeLessThan(1000);
});

describe('the words the titles of places share', () => {
  const castles = ['Hever Castle', 'Leeds Castle', 'Dover Castle', 'Tower of London', 'Tower Bridge', 'University of London', 'Old Mint (London)', 'Royal Mint'];
  const shared = sharedWords(castles, 0.25);

  it('are those that enough of them have, in brackets too, whatever the case or the accents', () => {
    expect([shared(['castle']), shared(['TOWER']), shared(['London']), shared(['Hever'])]).toEqual([true, true, true, false]);
    // Few have both.
    expect(shared(['Tower', 'London'])).toBe(false);
  });

  it('are never one title\'s alone, however few titles there are', () => {
    expect(sharedWords(['Hever Castle'], 0.01)(['Castle'])).toBe(false);
  });

  it('name no place by themselves, nor in small letters, and do together', () => {
    const later = (link: string, words: string) => passages(`She lived at [[${link}]].\nShe left ${words} at last.`, link.split('|')[0], shared).length;
    expect(later('Hever Castle', 'Hever Castle')).toBe(2);
    expect(later('The Castle', 'Dover Castle')).toBe(1);
    expect(later('Hever Castle|the hever house', 'the hever house')).toBe(1);
    expect(later('Tower of London', 'the Tower of London')).toBe(2);
  });
});
