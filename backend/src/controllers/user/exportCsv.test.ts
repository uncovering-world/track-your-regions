/**
 * The table a spreadsheet opens (#591): what each row says, and that a note
 * which begins like a formula is text by the time a spreadsheet reads it.
 */
import { describe, expect, it } from 'vitest';
import type { ExportedVisit } from '../../api/responses/myExport.js';
import { visitsCsv } from './exportCsv.js';

const place = (over: Partial<Extract<ExportedVisit, { on: 'place' }>> = {}): ExportedVisit => ({
  on: 'place', name: 'Sydney Opera House', partOf: null, kinds: ['World Heritage Sites'], latitude: -33.8567, longitude: 151.2151,
  wikidata: 'Q45178', worldHeritage: '166', credit: null, markedAt: '2026-11-02T09:30:00.000Z', notes: null, rating: null, trips: [],
  ...over,
});

/** RFC 4180, read back by a parser of its own: a quoted cell keeps its commas, quotes and line ends. */
function parse(csv: string): string[][] {
  const rows: string[][] = [['']];
  let quoted = false;
  for (const char of csv.slice(1).replaceAll('""', '\u0000').replaceAll('\r\n', '\u0001')) {
    const row = rows[rows.length - 1];
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === ',') row.push('');
    else if (!quoted && char === '\u0001') rows.push(['']);
    else row[row.length - 1] += char === '\u0000' ? '"' : char.replace('\u0001', '\r\n');
  }
  return rows.slice(0, -1);
}

const cells = (visit: ExportedVisit): Record<string, string> => {
  const [headings, row] = parse(visitsCsv([visit]));
  return Object.fromEntries(headings.map((heading, i) => [heading, row[i]]));
};

describe('visitsCsv', () => {
  it('says each thing a traveller ticked in a row of its own', () => {
    const rows = [
      place({ trips: [{ date: '2022-08-14' }, { date: '2019-03' }, { date: '2015' }, { date: null }], rating: 5 }),
      {
        on: 'work', name: 'Mona Lisa', makers: ['Leonardo da Vinci'], makersByAttribution: [], wikidata: 'Q12418', markedAt: '2026-11-02T09:30:00.000Z',
        notes: null, rating: null, trips: [{ date: '2015', seenAt: 'Louvre Museum' }, { date: null, seenAt: null }],
      },
      {
        on: 'region', name: 'Toscana', within: ['Europe', 'Italy'], worldView: 'Administrative', how: 'somewhere', movedFrom: null,
        credit: 'Adapted from Wikivoyage contributors · CC BY-SA 4.0', markedAt: '2026-11-02T09:30:00.000Z', notes: null, rating: null, trips: [],
      },
    ] satisfies ExportedVisit[];
    expect(parse(visitsCsv(rows))).toEqual([
      ['On', 'Name', 'Kind or world view', 'In', 'Latitude', 'Longitude', 'Wikidata item', 'Marked on', 'How it counts', 'Trips', 'Rating', 'Notes', 'Credit'],
      ['place', 'Sydney Opera House', 'World Heritage Sites', '', '-33.8567', '151.2151', 'Q45178', '2026-11-02', 'visited', '2022-08-14; 2019-03; 2015; no date', '5', '', ''],
      ['work', 'Mona Lisa', '', 'Louvre Museum', '', '', 'Q12418', '2026-11-02', 'seen', '2015; no date', '', '', ''],
      ['region', 'Toscana', 'Administrative', 'Europe > Italy', '', '', '', '2026-11-02', 'somewhere in', '', '', '', 'Adapted from Wikivoyage contributors · CC BY-SA 4.0'],
    ]);
  });

  it('begins with a byte-order mark, ends every line with CRLF and holds the heading alone for a traveller with no visit', () => {
    expect(visitsCsv([])).toMatch(/^\uFEFFOn,Name,[^\r\n]*,Credit\r\n$/);
    expect(visitsCsv([place()]).split('\r\n')).toHaveLength(3);
  });

  it('keeps a note of several lines, with its commas and quotes, in one cell', () => {
    const notes = 'Queued an hour, then "the" view.\nBack at dusk.';
    expect(visitsCsv([place({ notes })])).toContain('"Queued an hour, then ""the"" view.\nBack at dusk."');
    expect(cells(place({ notes })).Notes).toBe(notes);
  });

  it.each(['=HYPERLINK("https://example.org","click")', '+1 for the view', '-5 degrees that day', '@home', '\tindented', '\rreturned', '＝1+1'])(
    'makes the note %j text a spreadsheet does not run', (notes) => {
      expect(cells(place({ notes })).Notes).toBe(`'${notes}`);
    },
  );

  it("does the same to a name, which an outside source wrote, and leaves the export's own numbers as numbers", () => {
    const row = cells(place({ name: '=cmd', kinds: ['@kind'], partOf: '+site' }));
    expect([row.Name, row['Kind or world view'], row.In]).toEqual(["'=cmd", "'@kind", "'+site"]);
    expect(row.Latitude).toBe('-33.8567');
  });
});
