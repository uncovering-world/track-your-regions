/**
 * The Wikipedias a famous person's articles are looked for in (ADR-0336
 * decision 3), in order: of two articles equally long, the one of the edition
 * named first is kept.
 */
export const PERSON_EDITIONS = [
  'enwiki', 'ruwiki', 'dewiki', 'frwiki', 'eswiki', 'itwiki', 'plwiki', 'ptwiki', 'nlwiki', 'ukwiki',
] as const;
export type PersonEdition = typeof PERSON_EDITIONS[number];
