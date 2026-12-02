/**
 * The figures a kind's rule weighed a membership by (#2650, #2179): the
 * place's Wikipedia editions, readers a year and marks, the bars of the run
 * that judged it, and the kind's median. Aqua Claudia, refused by Archaeology,
 * reads 24 editions and 45,185 readers against bars of 34 and 147,700; Turin
 * Cathedral, admitted to Places of worship, 33 and 89,050 against 16 and
 * 48,299, where half the kind's places have fewer than 9 and 11,076.
 *
 * The tests (#2179) are what the review card's "Why it is in" row draws:
 * each number test a strip from 0 to the kind's best-known place, the line
 * to cross and the place on it; the marks as yes or no; and the surroundings
 * tier's tests against the best within 150 km, as the run kept them.
 *
 * Each exported schema is the type of the same name in the web's generated
 * client, and the handler's body is held to it by `respond()`.
 *
 * A module of this directory imports only `zod/v4`, the generated row types,
 * vocabulary constants, the schemas of the other modules here, and the pure
 * helpers beside `respond()` in `backend/src/api/`.
 */

import { z } from 'zod/v4';

const count = z.number().int().nonnegative();
const figure = z.number().nonnegative();

const Best = z.strictObject({
  value: figure,
  name: z.string(),
}).nullable().describe(
  "The kind's best-known place by the signal among the places readers are offered in it, and its figure: Red Square's 99 "
  + 'Wikipedia editions in Squares & streets. The far end of the test\'s strip; null where no place of the kind carries it.',
);

const TestSignal = z.enum(['editions', 'readers', 'guides', 'venues']).describe(
  'What the test reads: Wikipedia editions, readers a year, the Wikivoyage editions that use the place, or the cafés, '
  + 'restaurants and bars around it (per 100 m where `along`).',
);

const WorldTest = z.strictObject({
  signal: TestSignal,
  value: figure.nullable().describe("The place's figure; null where it was not read."),
  line: figure.nullable().describe('The bar a place enters by; null where the run read none.'),
  passed: z.boolean(),
  best: Best,
});

const NamedTest = z.strictObject({
  guide: z.boolean().nullable().describe('Whether a Wikivoyage guide uses the place; null where no usage was read.'),
  guides: count.nullable().describe('How many Wikivoyage editions use it, where measured: what its list opens on.'),
  atlas: z.boolean().nullable().describe(
    'Whether Atlas Obscura lists it; null where the run did not ask, which it does only where no guide names the place '
    + 'and its readers come near the line a mark opens.',
  ),
  atlasUrl: z.string().nullable().describe("The place's Atlas Obscura page, where the run read it."),
  heritage: z.boolean().nullable().describe('Whether the World Heritage List inscribes it, for a kind that reads that as a mark; null otherwise.'),
  readersLine: figure.nullable().describe('The readers a year a place a guide or a list names enters by; null where no year was read.'),
  passed: z.boolean().describe('Whether a mark and the readers it opens let it in.'),
});

const NearbyTest = z.strictObject({
  signal: TestSignal,
  value: figure.nullable().describe("The place's figure; null where it was not read."),
  median: figure.nullable().describe('The median of the best places within the radius; null where none carries the signal.'),
  line: figure.nullable().describe('The share of the median a place must reach; null where the test was not read there.'),
  passed: z.boolean(),
  floor: z.boolean().describe('A floor every place must reach before its surroundings are read, rather than a test against them.'),
  best: Best,
});

const Nearby = z.strictObject({
  read: z.enum(['notNeeded', 'read', 'unread']).describe(
    'notNeeded: the world tier let it in; read: the run kept what the surroundings tier read of it; unread: it kept nothing.',
  ),
  radiusKm: count.nullable(),
  best: count.nullable().describe('How many of the best places around set each median.'),
  neighbours: count.nullable().describe('The places of its own density within the radius.'),
  tooFew: count.nullable().describe('The fewest places around a test reads, where there were fewer; null otherwise.'),
  along: z.boolean().describe('Whether the venues were counted along the street\'s line, per 100 m, rather than around its point.'),
  tests: z.array(NearbyTest),
}).nullable().describe('The surroundings tier, for a kind that has one; null otherwise.');

const Language = z.strictObject({
  host: z.string().describe('The edition\'s host before .wikipedia.org: de, zh-min-nan.'),
  title: z.string(),
  url: z.string().describe("The article on its edition's own host."),
});

export const AdmissionFigures = z.strictObject({
  place: z.strictObject({
    editions: count.nullable().describe('Wikipedia editions with an article on the place; null where none was read.'),
    readers: count.nullable().describe("Readers a year of the place's articles; null where no readership year was read."),
    guide: z.boolean().nullable().describe('Whether a Wikivoyage edition uses the place; null where no usage was read.'),
    atlas: z.boolean().nullable().describe('Whether Atlas Obscura lists it, where the rule read that; null otherwise.'),
    heritage: z.boolean().nullable().describe(
      'Whether the World Heritage List inscribes it, where the kind reads that as a mark; null otherwise.',
    ),
  }).describe("The place's own figures: what the rule read where its code carries them, else as last measured."),
  bars: z.strictObject({
    editions: z.number().nonnegative(),
    readers: z.number().nonnegative().nullable(),
    guidedReaders: z.number().nonnegative().nullable().describe('Readers a year, for a place a guide or a list names.'),
    year: z.string().nullable().describe('The readership year the readers\' bars were read on: "2025-11 to 2026-10".'),
  }).nullable().describe('The world tier\'s bars of the run that judged the membership; null where that run read no pool.'),
  median: z.strictObject({
    editions: z.number().nonnegative().nullable(),
    readers: z.number().nonnegative().nullable(),
    places: count.describe('The places the median is taken over: the kind\'s memberships readers are offered, measured.'),
  }).nullable().describe("The kind's median over the places readers are offered in it; null where none is measured."),
  world: z.strictObject({
    tests: z.array(WorldTest).describe('Wikipedia editions and readers a year, each against its bar.'),
    named: NamedTest,
    year: z.string().nullable().describe('The readership year the readers were counted on: "2025-11 to 2026-10".'),
  }).nullable().describe("The world tier's tests against the bars of the run that judged it (#2179); null where that run read no pool."),
  nearby: Nearby,
  languages: z.array(Language).describe(
    'The Wikipedia editions with an article on the place, by host; empty where the copy holds none of its item.',
  ),
  item: z.string().nullable().describe('The Wikidata item the source knows the place by, where its ids are items.'),
  wikipediaUrl: z.string().nullable().describe("The place's English Wikipedia article, where it has one."),
}).describe('The figures a kind\'s rule weighed a membership by, against its bars and the kind\'s median (#2650).');
export type AdmissionFigures = z.infer<typeof AdmissionFigures>;
