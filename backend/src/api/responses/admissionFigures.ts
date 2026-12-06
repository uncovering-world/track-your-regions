/**
 * The tests a kind's rule weighed a membership by (#2650, #2179), which the
 * review card's "Why it is in" row draws: each number test a strip from 0 to
 * the kind's best-known place, the line to cross and the place on it; the
 * marks as yes or no; and the surroundings tier's tests against the best
 * within 150 km, as the run kept them, each strip from 0 to the best place
 * within the radius (#2783). Aqua Claudia, refused by Archaeology,
 * reads 24 editions and 45,185 readers against world lines of 34 and 147,700,
 * where the Louvre has 159 editions and Troy 4,687,201 readers.
 *
 * Each exported schema is the type of the same name in the web's generated
 * client, and the handler's body is held to it by `respond()`.
 *
 * A module of this directory imports only `zod/v4`, the generated row types,
 * vocabulary constants, the schemas of the other modules here, and the pure
 * helpers beside `respond()` in `backend/src/api/`.
 */

import { z } from 'zod/v4';
import { ADMISSION_CODES } from '@tyr/shared/admission';
import { AdmissionWhy } from './admission.js';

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

const NearbyBest = z.strictObject({
  value: figure,
  name: z.string().describe('Its name as the run read it, or its Wikidata item where the run read none.'),
}).nullable().describe(
  'The best place within the radius by the signal, as the run kept it: the far end of the test\'s strip, never the kind\'s '
  + 'best in the world. Null where no place around carries the signal, for a floor, and where the run kept none (`bestUnrecorded`).',
);

const NearbyTest = z.strictObject({
  signal: TestSignal,
  value: figure.nullable().describe("The place's figure; null where it was not read."),
  median: figure.nullable().describe('The median of the best places within the radius; null where none carries the signal.'),
  line: figure.nullable().describe('The share of the median a place must reach; null where the test was not read there.'),
  passed: z.boolean(),
  floor: z.boolean().describe('A floor every place must reach before its surroundings are read, rather than a test against them.'),
  best: NearbyBest,
  bestUnrecorded: z.boolean().describe(
    'Whether the reason was kept before runs recorded the best place within the radius: the strip then runs to the larger '
    + 'of the median, the line and the place\'s figure, and says the best was not recorded.',
  ),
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
  minimums: z.array(z.strictObject({
    signal: z.enum(['editions', 'readers']),
    value: figure.nullable(),
    line: figure.nullable().describe('The saved minimum, never the current register substituted for a missing historic threshold.'),
    result: z.enum(['passed', 'failed', 'notRead']).describe('Passed may follow from reaching a later check even where the numeric minimum was not saved.'),
  })).describe('Mandatory checks before comparing with neighbours, in their execution order.'),
  tests: z.array(NearbyTest),
}).nullable().describe('The surroundings tier, for a kind that has one; null otherwise.');

const Language = z.strictObject({
  host: z.string().describe('The edition\'s host before .wikipedia.org: de, zh-min-nan.'),
  title: z.string(),
  url: z.string().describe("The article on its edition's own host."),
});

export const AdmissionFigures = z.strictObject({
  decision: z.strictObject({
    admitted: z.boolean(),
    tier: z.enum(['world', 'surroundings']).nullable(),
    reason: z.enum(ADMISSION_CODES).nullable(),
    pinned: z.boolean().optional().describe('Whether the curator pinned admission, independently of the automatic rule.'),
    museumRule: z.boolean().optional().describe('The membership records a museum nature read by its own rule. Shared world bars do not make that a fame decision.'),
    why: AdmissionWhy.nullable().optional().describe('The saved reason and evidence for the kind-specific decision, including rules outside fame.'),
  }).describe('The saved decision, separate from whether the displayed measurements cross an entry line.'),
  world: z.strictObject({
    basis: z.strictObject({
      runId: count, pool: count, fromLastSeenRun: z.boolean(),
    }).optional().describe('The run and candidate pool that supplied these bars; a later run is explicitly distinguished from the membership’s last seen run.'),
    tests: z.array(WorldTest).describe('Wikipedia editions and readers a year, each against its bar.'),
    named: NamedTest,
    year: z.string().nullable().describe('The readership year the readers were counted on: "2025-11 to 2026-10".'),
  }).nullable().describe("The world tier's tests against the bars of the run that judged it (#2179); null where no run read them."),
  nearby: Nearby,
  languages: z.array(Language).describe(
    'The Wikipedia editions with an article on the place, by host; empty where the copy holds none of its item.',
  ),
}).describe('The tests a kind\'s rule weighed a membership by (#2179), each against its line and the best-known place it is drawn to.');
export type AdmissionFigures = z.infer<typeof AdmissionFigures>;
