/**
 * The score of a city's filled quality sheet (#3286, ADR-0270 decision 5, the fourth question), per check: the head's
 * errors, counted, since every place on a first screen is reviewed; and the rest's error rate, estimated from the
 * stratified sample with its 95% interval. A check left null is not judged, and a "can't tell" is judged but neither
 * right nor wrong, so an error share is the wrong of the right and wrong.
 *
 * The rest's interval is each stratum's Wilson interval, combined by the strata's weights: Σ W_h·L_h to Σ W_h·U_h,
 * W_h = N_h / N. That is wider than an interval of the combined estimate would be, and it leaves out the finite
 * population correction, so it errs on the side of saying less.
 */
import { table } from '../compare/report.js';
import { Z_95 } from './draw.js';
import { CHECKS, HEAD, type CheckName, type Sheet, type SheetPlace } from './sheet.js';

export interface Tally { right: number; wrong: number; cant_tell: number; unjudged: number }
export interface Interval { low: number; high: number }

/** The share of errors among the places judged right or wrong, or null where none is. */
function errorShare(tally: Tally): number | null {
  const decided = tally.right + tally.wrong;
  return decided === 0 ? null : tally.wrong / decided;
}

/** The Wilson score interval of `errors` in `n` at 95%; with no observation it is the whole range. */
export function wilson(errors: number, n: number): Interval {
  if (n === 0) return { low: 0, high: 1 };
  const share = errors / n;
  const z2 = Z_95 ** 2;
  const scale = 1 + z2 / n;
  const centre = (share + z2 / (2 * n)) / scale;
  const half = (Z_95 * Math.sqrt((share * (1 - share)) / n + z2 / (4 * n ** 2))) / scale;
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

export interface StratumScore { stratum: string; population: number; drawn: number; tally: Tally; share: number | null; interval: Interval }

/** The rest's error rate: the weighted estimate, null until every stratum has a place judged right or wrong. */
export interface RestScore { estimate: number | null; interval: Interval; population: number }

export interface CheckScore { check: CheckName; head: Tally; headShare: number | null; strata: StratumScore[]; rest: RestScore | null }

function tallyOf(places: SheetPlace[], check: CheckName): Tally {
  const tally: Tally = { right: 0, wrong: 0, cant_tell: 0, unjudged: 0 };
  for (const place of places) tally[place.checks[check].verdict ?? 'unjudged'] += 1;
  return tally;
}

/** The strata's estimate and interval combined by their weights, N_h / N. */
export function combine(strata: StratumScore[]): RestScore | null {
  const population = strata.reduce((sum, stratum) => sum + stratum.population, 0);
  if (population === 0) return null;
  const weighted = (value: (stratum: StratumScore) => number): number => strata.reduce((sum, stratum) => sum + (stratum.population / population) * value(stratum), 0);
  const estimate = strata.every((stratum) => stratum.share !== null) ? weighted((stratum) => stratum.share!) : null;
  return { estimate, interval: { low: weighted((stratum) => stratum.interval.low), high: weighted((stratum) => stratum.interval.high) }, population };
}

/** Score a filled sheet, check by check. */
export function scoreSheet(sheet: Sheet): CheckScore[] {
  return CHECKS.map((check) => {
    const head = tallyOf(sheet.places.filter((place) => place.stratum === HEAD), check);
    const strata = sheet.strata.filter((stratum) => stratum.stratum !== HEAD).map((stratum) => {
      const tally = tallyOf(sheet.places.filter((place) => place.stratum === stratum.stratum), check);
      return { stratum: stratum.stratum, population: stratum.population, drawn: stratum.drawn, tally, share: errorShare(tally), interval: wilson(tally.wrong, tally.right + tally.wrong) };
    });
    return { check, head, headShare: errorShare(head), strata, rest: combine(strata) };
  });
}

const percent = (share: number | null): string => (share === null ? '—' : `${(share * 100).toFixed(1)}%`);
const span = (interval: Interval): string => `${percent(interval.low)} – ${percent(interval.high)}`;

/** The score in Markdown: the strata, one row a check, then each check's strata. */
export function renderScore(sheet: Sheet, scores: CheckScore[]): string {
  const out = [
    `# The catalogue's quality in ${sheet.city}`,
    '',
    `Read from ${sheet.api} at ${sheet.read_at}, main at ${sheet.sha}, seed ${sheet.seed}; the circle of ${sheet.circle.radius_km} km`
      + ` around ${sheet.circle.lat}, ${sheet.circle.lon}, taken from the lists of ${sheet.regions.map((region) => region.name).join(', ')},`
      + ' the regions the cards of the city\'s gold places name.',
    '',
    '## Strata',
    '',
    table(['stratum', 'places', 'drawn', 'without a point'], sheet.strata.map((stratum) => [stratum.stratum, String(stratum.population), String(stratum.drawn), String(stratum.without_point)])),
    '',
    '## Checks',
    '',
    'The head is every place on a first screen, so its errors are a count. The rest is estimated from its sample:'
      + ' the weighted error rate and its 95% interval. An error share is the wrong of the places judged right or wrong.',
    '',
    table(['check', 'head right', 'head wrong', 'head can\'t tell', 'head not judged', 'head error share', 'rest error rate', 'rest 95% interval'],
      scores.map((score) => [
        score.check, String(score.head.right), String(score.head.wrong), String(score.head.cant_tell), String(score.head.unjudged),
        percent(score.headShare), percent(score.rest?.estimate ?? null), score.rest ? span(score.rest.interval) : '—',
      ])),
    '',
  ];
  for (const score of scores.filter((entry) => entry.strata.length > 0)) {
    out.push(`### ${score.check}`, '', table(['stratum', 'places', 'drawn', 'right', 'wrong', 'can\'t tell', 'not judged', 'error share', 'Wilson 95%'],
      score.strata.map((stratum) => [
        stratum.stratum, String(stratum.population), String(stratum.drawn), String(stratum.tally.right), String(stratum.tally.wrong),
        String(stratum.tally.cant_tell), String(stratum.tally.unjudged), percent(stratum.share), span(stratum.interval),
      ])), '');
  }
  return `${out.join('\n')}\n`;
}
