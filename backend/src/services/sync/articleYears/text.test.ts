import { describe, expect, it } from 'vitest';
import { sentOf, tableOfFacts, yearsFiled, yearsIn } from './text.js';

/** What of an article is sent, and which years it may be answered with (#3477, ADR-0362). */

const MOSQUE = `{{Short description|Mosque in Istanbul}}
{{Infobox religious building
| image = Blue Mosque 2013.jpg
| groundbreaking = 1609
| year_completed = {{start date|1617}}
| architect = [[Sedefkar Mehmed Agha|Mehmed Agha]]
| visitors = 4.5 million in 2019
}}
The '''Blue Mosque''' is an Ottoman mosque in [[Istanbul]].<ref>Goodwin 1971</ref>
${'It is a well-known sight. '.repeat(70)}
It was inaugurated in 1617. The sultan visited it in 1618. Its tiles number 20,000.
{| class="wikitable"
| built || 1999
|}
== See also ==
It was built in 1888.`;

describe('the text sent of an article', () => {
  it('opens with the telling lines of its table of facts', () => {
    expect(tableOfFacts(MOSQUE).get('architect')).toBe('[[Sedefkar Mehmed Agha|Mehmed Agha]]');
    const sent = sentOf(MOSQUE);
    expect(sent.startsWith('groundbreaking: 1609\nyear completed: 1617\narchitect: Mehmed Agha\n\nThe Blue Mosque is')).toBe(true);
    expect(sent).not.toMatch(/2013|2019/);
  });

  it('ends with the later sentences that date building, and no other, no table and nothing after the article', () => {
    const later = sentOf(MOSQUE).split('\n…')[1];
    expect(later).toBe(' It was inaugurated in 1617.');
  });

  it('holds an unclosed template or table to what it can read, in no time', () => {
    expect(tableOfFacts('{{Infobox tower | built = 1889').size).toBe(0);
    expect(sentOf(`{{Infobox | built = 1889\n${'{|'.repeat(20_000)}`)).toBeTypeOf('string');
    expect(sentOf('<'.repeat(50_000))).toBeTypeOf('string');
  });
});

describe('the years a text names', () => {
  it.each([
    ['Built in 1617 and repaired in 1617 and 1883.', ['1617', '1883']],
    ['Finished in the 1880s.', ['188X']],
    ['Built in 537, with 400 columns.', ['0537']],
    ['Dedicated in 447 BC.', ['-0447']],
    ['It is 1,617 m long, 1200 ft high and seats 1500 people.', []],
  ])('of "%s"', (text, years) => {
    expect(yearsIn(text)).toEqual(years);
  });
});

describe('the years of an article\'s categories', () => {
  it.each([
    ['[[Category:Buildings and structures completed in 1833]]', [1833]],
    ['[[Category:Mosques completed in 1617|Blue]]\n[[category: Bridges opened in 1973]]', [1617, 1973]],
    ['[[Category:1833 establishments in England]] [[Category:Buildings rebuilt in 1955]]', []],
    ['[[Category:Buildings completed in the 1880s]] [[Category:Temples completed in 447 BC]]', []],
    ['It was completed in 1833.', []],
  ])('of "%s"', (text, years) => {
    expect(yearsFiled(text)).toEqual(years);
  });
});
