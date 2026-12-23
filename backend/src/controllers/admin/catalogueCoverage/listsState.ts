/**
 * What the catalogue holds at one moment, as the three hand-made descriptions of it read it: the
 * surveys, the calibration lists and the gold standard (#3459). Two such states, one before a change
 * of a rule and one after, are compared by `listsDiff.ts`.
 *
 * It reads no list and no rule itself: a state is made of the coverage report (`report.ts`), of
 * `compareCity`'s report per gold city and of the rows a reader is offered (`offeredQueries.ts`).
 */
import type { CityReport } from '../../../services/goldStandard/compare/report.js';
import type { CalibrationStanding, CoverageReport, ExpectationResult, Verdict } from './report.js';
import type { ListsRead } from './listQueries.js';
import type { OfferedRow } from './offeredQueries.js';

/** Raised when the shape below changes: a state of another version is not compared. */
export const STATE_VERSION = 3;

/** What a state was read from: enough to make it again, and to see that two were read over the same data. */
export interface StateOrigin {
  at: string;
  /** The commit of the code that read it, `+` added where the checkout held changes of its own. */
  commit: string;
  command: string;
  database: string;
  /** The newest closed run of the catalogue the database holds. */
  lastRun: number | null;
  /** The date of the local Wikidata copy. */
  wikidata: string | null;
}

export interface SurveyLine {
  region: string;
  slug: string;
  name: string;
  sitelinks: number | null;
  verdict: Verdict;
  /** What the report knows of why: the places that hold it, or that stand at its spot. */
  why: string | null;
}

export interface CalibrationLine {
  kind: string;
  slug: string;
  name: string;
  sitelinks: number | null;
  standing: CalibrationStanding;
  why: string | null;
}

/** One statement of the gold against the catalogue; `subject` alone is whether the subject was found. */
export interface GoldLine {
  subject: string;
  field: string;
  outcome: string;
  gold: string;
  catalogue: string;
}

export interface ListsState {
  version: typeof STATE_VERSION;
  origin: StateOrigin;
  regions: Record<string, string>;
  /** What the lists asked when it was read. */
  lists: ListsRead;
  /** Every live kind. */
  kinds: { slug: string; name: string }[];
  surveys: SurveyLine[];
  /** The tops a live kind does not offer, the admitted ones that wait among them: every other entry of its list is offered. */
  misses: CalibrationLine[];
  gold: Record<string, GoldLine[]>;
  offered: OfferedRow[];
}

function whyOf(result: ExpectationResult): string | null {
  if (result.verdict === 'same_spot') return `at its spot: ${result.nearby.slice(0, 2).map(near => near.place).join('; ')}`;
  const holding = [...new Set(result.matches.map(match => match.catalogue_name))];
  return holding.length > 0 && result.verdict !== 'offered' ? `held as ${holding.join('; ')}` : null;
}

/** The gold's lines of one city: each subject found or not, then each field of the found ones. */
export function goldLines(report: CityReport): GoldLine[] {
  const own = (key: string) => key.replace(`${report.city}/`, '');
  const { found, otherShape, missing } = report.alignment;
  const subject = (key: string, outcome: string, catalogue: string): GoldLine => ({ subject: own(key), field: 'subject', outcome, gold: 'in the gold', catalogue });
  return [
    ...found.map(({ gold, catalogue }) => subject(gold.key, 'agree', catalogue.name)),
    ...otherShape.map(({ gold, why }) => subject(gold.key, 'differ', why)),
    ...missing.map(({ gold }) => subject(gold.key, 'only in the gold', '—')),
    ...[report.kinds, ...report.fields].flatMap(field => field.cases.map(one => ({
      subject: one.gold, field: field.name, outcome: one.outcome, gold: one.goldSays, catalogue: one.catalogueSays,
    }))),
  ];
}

export function listsState(origin: StateOrigin, lists: ListsRead, report: CoverageReport, cities: CityReport[], offered: OfferedRow[]): ListsState {
  return {
    version: STATE_VERSION,
    origin,
    lists,
    regions: Object.fromEntries(report.regions.map(region => [region.slug, region.name])),
    kinds: report.liveKinds.map(({ slug, name }) => ({ slug, name })),
    surveys: report.expectations.map(result => ({
      region: result.regionSlug, slug: result.slug, name: result.name, sitelinks: result.sitelinks, verdict: result.verdict, why: whyOf(result),
    })),
    misses: report.liveKinds.flatMap(({ slug, calibration }) => [...calibration?.misses ?? [], ...calibration?.waiting ?? []].map(top => ({
      kind: slug, slug: top.slug, name: top.name, sitelinks: top.sitelinks, standing: top.standing, why: top.detail,
    }))),
    gold: Object.fromEntries(cities.map(city => [city.city, goldLines(city)])),
    offered,
  };
}
