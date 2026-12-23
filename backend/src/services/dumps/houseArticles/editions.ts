/**
 * The Wikipedias a house's article is read in, in order (ADR-0300 decision 2):
 * the first of them that has one. The first eight are those the question of
 * whose home it was is measured on (ADR-0293 decision 3); the rest are the ones
 * that, one after another, write about the most houses none before them does.
 */
export const HOUSE_EDITIONS = [
  'enwiki', 'ruwiki', 'eswiki', 'frwiki', 'dewiki', 'ptwiki', 'plwiki', 'trwiki',
  'itwiki', 'cawiki', 'nlwiki', 'svwiki', 'huwiki', 'cswiki', 'jawiki', 'bgwiki', 'ukwiki', 'arwiki', 'rowiki', 'zhwiki',
  'glwiki', 'idwiki', 'euwiki', 'elwiki', 'nowiki', 'lbwiki', 'hywiki', 'hewiki', 'thwiki', 'fawiki',
] as const;
export type HouseEdition = typeof HOUSE_EDITIONS[number];
