import { describe, expect, it } from 'vitest';
import { shapeFindings } from '../shapeCheck.js';
import { BlockFinder, indexEntryOf, INDEX_SHAPE, pagesOfBlock } from './multistream.js';

/** Finding people's articles in a Wikipedia's multistream file (ADR-0336), by an index in the form of enwiki's. */

const PICASSO = 'Q5593';
const DOSTOEVSKY = 'Q991';

const blocksOf = (lines: string[], people: [string, string][], bytes: number) => {
  const finder = new BlockFinder(new Map(people));
  for (const line of lines) finder.line(line);
  finder.finish(bytes);
  return finder.blocks.map(({ from, to, pages }) => ({ from, to, pages: [...pages] }));
};

describe('the index of a multistream file', () => {
  it('reads the byte, the page and the title, with the colons and the marks a title holds', () => {
    expect(indexEntryOf('615:10:AccessibleComputing')).toEqual({ offset: 615, pageId: 10, title: 'AccessibleComputing' });
    expect(indexEntryOf('9000000000:77:2001: A Space Odyssey')).toEqual({ offset: 9_000_000_000, pageId: 77, title: '2001: A Space Odyssey' });
    expect(indexEntryOf('615:12:Simon &amp; Garfunkel')?.title).toBe('Simon & Garfunkel');
    expect(indexEntryOf('AccessibleComputing')).toBeNull();
  });

  it('gives the bytes of the streams that hold somebody, each up to the next one', () => {
    const index = ['600:1:Anarchism', '600:2:Autism', '900:24176:Pablo Picasso', '900:24177:Picasso', '1500:3:Zoo'];
    expect(blocksOf(index, [['Pablo Picasso', PICASSO]], 2000)).toEqual([{ from: 900, to: 1499, pages: [[24176, PICASSO]] }]);
  });

  it('ends the last stream where the file ends, and reads one stream once for two people', () => {
    expect(blocksOf(['600:1:Anarchism', '900:5:Pablo Picasso', '900:6:Fyodor Dostoevsky'], [['Pablo Picasso', PICASSO], ['Fyodor Dostoevsky', DOSTOEVSKY], ['Plato', 'Q859']], 2000))
      .toEqual([{ from: 900, to: 1999, pages: [[5, PICASSO], [6, DOSTOEVSKY]] }]);
  });

  it('refuses an index that goes back, and one that runs past the file it is of', () => {
    expect(() => blocksOf(['900:5:Pablo Picasso', '600:1:Anarchism'], [], 2000)).toThrow('goes back from byte 900 to byte 600');
    expect(() => blocksOf(['900:5:Pablo Picasso'], [], 900)).toThrow('goes back');
  });

  it('is told from an index written another way', () => {
    expect(shapeFindings(['600:1:Anarchism', '600:2:Autism'], INDEX_SHAPE)).toEqual([]);
    expect(shapeFindings(['1\t600\tAnarchism'], INDEX_SHAPE)).toEqual(["a page's byte, id and title are not where the build reads them in 1 of 1 records"]);
  });
});

const page = (id: number, title: string, text: string, redirect = '') => [
  '  <page>', `    <title>${title}</title>`, '    <ns>0</ns>', `    <id>${id}</id>`, ...(redirect ? [`    <redirect title="${redirect}" />`] : []),
  '    <revision>', `      <id>${id}000</id>`, '      <parentid>7</parentid>', '      <timestamp>2026-11-30T21:04:05Z</timestamp>',
  '      <contributor>', '        <username>Somebody</username>', '        <id>12</id>', '      </contributor>',
  `      <text bytes="9" sha1="x" xml:space="preserve">${text}</text>`, '    </revision>', '  </page>',
];

describe('the pages of a stream', () => {
  const block = (...ids: number[]) => ({ from: 900, to: 1499, pages: new Map(ids.map(id => [id, `Q${id}`])) });

  it('takes the page of the very id asked for, not one whose id starts the same, with its marks read', () => {
    const text = [...page(24, 'Zebra', 'stripes'), ...page(241, 'Pablo Picasso', '&lt;ref&gt;A &amp;amp; B&lt;/ref&gt;\nBorn in [[Málaga]].'), ...page(2417, 'Zoo', 'cages')].join('\n');
    expect(pagesOfBlock(text, block(241))).toEqual([{
      id: 241, title: 'Pablo Picasso', redirectTo: null, revision: 241000, timestamp: '2026-11-30T21:04:05Z',
      wikitext: '<ref>A &amp; B</ref>\nBorn in [[Málaga]].', person: 'Q241',
    }]);
  });

  it('tells a page that only leads to another', () => {
    expect(pagesOfBlock(page(5, 'Picasso', '#REDIRECT [[Pablo Picasso]]', 'Pablo Picasso').join('\n'), block(5))[0].redirectTo).toBe('Pablo Picasso');
  });

  it('refuses a stream without a page the index puts in it', () => {
    expect(() => pagesOfBlock(page(2417, 'Zoo', 'cages').join('\n'), block(241, 2417))).toThrow('The stream from byte 900 does not hold page 241');
  });
});
