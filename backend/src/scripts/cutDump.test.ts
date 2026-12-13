import { describe, expect, it } from 'vitest';
import { cutEntities, cutLines, cutPlain, keeps } from './cutDump.js';

/** A dump's lines as Wikimedia writes them since 2026: one row a line, a statement's last ended by a semicolon. */
const DUMP = [
  '-- MariaDB dump',
  'CREATE TABLE `page` (',
  ') ENGINE=InnoDB;',
  'INSERT INTO `page` VALUES',
  "(1565,0,'Arles',0),",
  "(1566,0,'Arles_(disambiguation)',0),",
  "(2940,0,'Bath',0);",
  'INSERT INTO `page` VALUES',
  "(3000,0,'Somerset',0);",
  'UNLOCK TABLES;',
];

describe('cutLines (#2077)', () => {
  it('keeps every line that is no row, and the rows asked for, each ended by where it now stands', () => {
    expect(cutLines(DUMP, (row) => /^\((1565|1566),/.test(row))).toEqual([
      '-- MariaDB dump', 'CREATE TABLE `page` (', ') ENGINE=InnoDB;',
      'INSERT INTO `page` VALUES', "(1565,0,'Arles',0),", "(1566,0,'Arles_(disambiguation)',0);",
      'UNLOCK TABLES;',
    ]);
  });

  it('ends a statement on its last kept row, and keeps each statement that keeps one', () => {
    expect(cutLines(DUMP, (row) => /^\((1565|3000),/.test(row)).filter((line) => line.startsWith('INSERT') || line.startsWith('('))).toEqual([
      'INSERT INTO `page` VALUES', "(1565,0,'Arles',0);", 'INSERT INTO `page` VALUES', "(3000,0,'Somerset',0);",
    ]);
  });

  it('reads a row whose text holds a line or paragraph separator as one row', () => {
    // MediaWiki writes neither into a title, but a free-text column (a comment, a description) may hold one.
    const separated = ['INSERT INTO `comment` VALUES', "(1,'a\u2028b'),", "(2,'c\u2029d');"];
    expect(cutLines(separated, (row) => row.startsWith('(1,'))).toEqual(['INSERT INTO `comment` VALUES', "(1,'a\u2028b');"]);
  });

  it('keeps the definitions alone where no row is asked for', () => {
    expect(cutLines(DUMP, () => false)).toEqual(['-- MariaDB dump', 'CREATE TABLE `page` (', ') ENGINE=InnoDB;', 'UNLOCK TABLES;']);
  });
});

describe('keeps (#2077)', () => {
  const usage = "(2611532,'Q2540426','T',2940),";
  it("keeps a row that starts with a page's id or holds an item between its commas, as plain text", () => {
    expect(keeps({ starts: ['(2611532,'] })(usage)).toBe(true);
    expect(keeps({ holds: [",'Q2540426',"] })(usage)).toBe(true);
    expect(keeps({ holds: [",'Q254042',"] })(usage)).toBe(false);
    expect(keeps({ starts: ['(261153,'] })(usage)).toBe(false);
    expect(keeps({ holds: ['.*'] })(usage)).toBe(false);
  });

  it('keeps no row for a cut that names neither', () => {
    expect(keeps({})(usage)).toBe(false);
  });
});

describe('cutEntities (#2077)', () => {
  /** The entities dump as Wikidata writes it: one array, an entity a line, every line but the last ended by a comma. */
  const ENTITIES = [
    '[',
    '{"type":"item","id":"Q4176","labels":{}},',
    '{"type":"property","datatype":"wikibase-item","id":"P31","labels":{}},',
    '{"type":"item","id":"Q41760","labels":{}},',
    '{"type":"item","id":"Q2540426","labels":{}}',
    ']',
  ];

  it('keeps the brackets and the named entities by their whole id, the last with no comma', () => {
    expect(cutEntities(ENTITIES, ['Q4176', 'P31'])).toEqual([
      '[', '{"type":"item","id":"Q4176","labels":{}},', '{"type":"property","datatype":"wikibase-item","id":"P31","labels":{}}', ']',
    ]);
  });

  it("keeps the dump's own last line as it is", () => {
    expect(cutEntities(ENTITIES, ['Q41760', 'Q2540426'])).toEqual([
      '[', '{"type":"item","id":"Q41760","labels":{}},', '{"type":"item","id":"Q2540426","labels":{}}', ']',
    ]);
  });

  it('keeps an empty array where no entity is named', () => {
    expect(cutEntities(ENTITIES, [])).toEqual(['[', ']']);
  });
});

describe('cutPlain (#2077)', () => {
  /** A month of page views: an edition, a title, a page id, a way of reading, the month's total and the days. */
  const MONTH = [
    'de.wikipedia Kölner_Dom 2862 desktop 30211 A1004B977',
    'en.wikipedia Cologne_Cathedral 6127 mobile-web 41267 A1328B1290',
    'en.wikipedia Cologne_Cathedral_Chapter 51234 desktop 12 A1',
    'en.wikipedia Cologne_cathedral null desktop 40 A2B1',
  ];

  it('keeps each line that starts with an edition and a whole title the cut names, in the dump\'s order', () => {
    // The space after the title is what keeps "Cologne_Cathedral_Chapter" out.
    expect(cutPlain(MONTH, keeps({ starts: ['en.wikipedia Cologne_cathedral ', 'en.wikipedia Cologne_Cathedral '] }))).toEqual([MONTH[1], MONTH[3]]);
  });
});
