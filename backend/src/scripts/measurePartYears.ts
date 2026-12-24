/**
 * How well it is read when each part of an extended World Heritage site joined the List (#3562, ADR-0322),
 * against the reference in db/world-heritage-extensions/:
 *
 *   npm run part-years:measure                    weigh the answers already kept, asking nothing
 *   npm run part-years:measure -- --ask           read the articles and ask Jev about what is not kept yet
 *   npm run part-years:measure -- --sites <file>  take the sites from a file `--save` wrote, not from the database
 *   npm run part-years:measure -- --save <file>   write the sites the database holds to a file, and stop
 *
 * Every site is read as in a new database: what its records hold of a start is left out, a curator's word included. The answers and
 * the articles are kept in the database, so `--ask` spends the AI budget once for each version of the question.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { userAgent } from '../config/userAgent.js';
import { pool } from '../db/index.js';
import { decisionYears, type DecisionYears } from '../services/sync/decisionYears.js';
import {
  chosenSetting, isWrong, leavingEachOut, outcomesAt, tallyOf, type MeasuredSite, type PartOutcome, type Setting,
} from '../services/sync/partYears/measure.js';
import { OUT_OF_ORDER, YEAR_TAKEN_AT } from '../services/sync/partYears/cuts.js';
import { planSite, readPartYears } from '../services/sync/partYears/reading.js';
import { databasePartYears } from '../services/sync/partYears/readingStore.js';
import { readReference, REFERENCE_FILE } from '../services/sync/partYears/reference.js';
import { extendedSites, type ExtendedSite } from '../services/sync/partYears/sites.js';
import { wholeArticlesOfRun, type Openings } from '../services/sync/places/articleOpenings.js';
import { WaitBudget } from '../services/sync/sourceRetry.js';
import type { SyncProgress } from '../services/sync/types.js';
import { readUnescoRecords } from '../services/sync/unescoApi.js';

const LINES = [0.7, 0.8, 0.85, 0.9, 0.95, 0.98];
const ORDERS = [0.02, 0.05, 0.1, 0.2];
const SETTINGS: Setting[] = LINES.flatMap(takenAt => ORDERS.map(outOfOrder => ({ takenAt, outOfOrder })));

/** A site as it is measured: what the database holds of it, and UNESCO's years. */
interface SavedSite extends ExtendedSite { decisions: DecisionYears }

/** The value after a flag, or undefined. */
function flag(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

/** The reference's sites as the database and UNESCO's dataset hold them. */
async function sitesHeld(numbers: readonly string[]): Promise<SavedSite[]> {
  const records = await readUnescoRecords({ cancel: false } as SyncProgress);
  const years = new Map(records.flatMap(record => {
    const decisions = decisionYears(record);
    return decisions ? [[String(record.id_no).trim(), decisions] as const] : [];
  }));
  return (await extendedSites(numbers)).flatMap(site => {
    const decisions = years.get(site.site);
    return decisions ? [{ ...site, decisions }] : [];
  });
}

/** The site as a new database would hold it. */
const asNew = (site: SavedSite): SavedSite => ({
  ...site, parts: site.parts.map(part => ({ ...part, held: { year: null, with_site: false, basis: null, settled: false } })),
});

/** The run's own door to the articles; without `ask` the articles not kept yet are left unread. */
const articleDoor = (ask: boolean): Openings => wholeArticlesOfRun({
  userAgent: userAgent({ bot: true }), budget: new WaitBudget(300_000),
  pause: () => new Promise(resolve => setTimeout(resolve, 1000)),
  ...(ask ? {} : { fetchImpl: () => Promise.reject(new Error('not asked without --ask')) }),
});

const row = (cells: ReadonlyArray<string | number>): string => `| ${cells.join(' | ')} |`;
const counted = (outcomes: readonly PartOutcome[]): number[] => {
  const { right, wrong, unknown, unchecked } = tallyOf(outcomes);
  return [right, wrong, unknown, unchecked];
};
const COUNTS = ['right', 'wrong', 'not known', 'dated, the reference silent'];

function report(sites: readonly MeasuredSite[]): string {
  const now = outcomesAt(sites, { takenAt: YEAR_TAKEN_AT, outOfOrder: OUT_OF_ORDER });
  const head = (first: string[]) => [row([...first, ...COUNTS]), row([...first, ...COUNTS].map(() => '---'))];
  const read = (outcomes: PartOutcome[]) => outcomes.filter(one => one.step === 'article');
  const left = leavingEachOut(sites, SETTINGS);
  const others = [...left.chosen].map(([key, times]) => `${key} for ${times} sites`).join(', ');
  const chosen = chosenSetting(sites, SETTINGS);
  const wrong = now.filter(isWrong);
  const unknown = new Map<string, number>();
  for (const one of now.filter(({ year }) => year === null)) unknown.set(one.site, (unknown.get(one.site) ?? 0) + 1);
  const largest = [...sites].sort((a, b) => b.plan.parts.length - a.plan.parts.length)[0]?.plan.site;
  const nameOf = new Map(sites.map(({ plan }) => [plan.site.site, plan.site.name]));
  return [
    `# ${now.length} parts of ${sites.length} sites, against ${REFERENCE_FILE}`, '',
    `## By step, at the line of ${YEAR_TAKEN_AT} and a chance of ${OUT_OF_ORDER} of standing out of the order`, '',
    ...head(['step']),
    ...(['number', 'arrival', 'article'] as const).map(step => row([step, ...counted(now.filter(one => one.step === step))])),
    row(['all', ...counted(now)]),
    row([`all but ${largest?.name}`, ...counted(now.filter(one => one.site !== largest?.site))]), '',
    '## The parts only the articles can date, at each line and chance', '',
    ...head(['line', 'chance']),
    ...SETTINGS.map(setting => row([setting.takenAt, setting.outOfOrder, ...counted(read(outcomesAt(sites, setting)))])), '',
    `All the sites would choose ${chosen.takenAt} / ${chosen.outOfOrder}. Each site read at the setting the others choose:`, '',
    ...head(['left out']), row(['each in turn', ...counted(read(left.outcomes))]), '',
    `Chosen: ${others}.`, '',
    '## Wrong', '',
    ...wrong.map(one => `- ${one.site} ${nameOf.get(one.site)}: ${one.ref} ${one.name} read ${one.year} (${one.step}, ${one.sure.toFixed(3)}), the reference ${one.reference}`), '',
    '## Dated, and not by the reference', '',
    ...now.filter(({ year, reference }) => year !== null && reference === null)
      .map(one => `- ${one.site} ${nameOf.get(one.site)}: ${one.ref} ${one.name} read ${one.year} (${one.step}, ${one.sure.toFixed(3)})`), '',
    '## Not known, by site', '',
    ...[...unknown].map(([site, parts]) => `- ${site} ${nameOf.get(site)}: ${parts} of ${now.filter(one => one.site === site).length}`), '',
  ].join('\n');
}

async function main(argv: string[]): Promise<void> {
  const reference = new Map(readReference().map(site => [site.site, site]));
  const from = flag(argv, '--sites');
  const saved = from
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file the person running the command names
    ? JSON.parse(readFileSync(from, 'utf8')) as SavedSite[]
    : await sitesHeld([...reference.keys()]);
  const save = flag(argv, '--save');
  if (save) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file the person running the command names
    writeFileSync(save, JSON.stringify(saved));
    console.log(`wrote ${saved.length} sites to ${save}`);
    return;
  }
  const ask = argv.includes('--ask');
  if (!ask) delete process.env.JEV_API_KEY;
  const plans = saved.map(site => planSite(asNew(site), site.decisions));
  const { bySite, why, silent } = await readPartYears(plans, { door: articleDoor(ask), store: databasePartYears });
  const sites = plans.flatMap(plan => {
    const known = reference.get(plan.site.site);
    return known ? [{ plan, answers: bySite.get(plan.site.site) ?? null, reference: known }] : [];
  });
  console.log(report(sites));
  const unread = why ? `Some sites were not read: ${why}.` : 'Every other site was read.';
  console.log(`Sites no article says anything of: ${[...silent].join(', ') || 'none'}. ${unread}`);
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(() => pool.end()).catch(err => {
    console.error(err);
    process.exit(1);
  });
}
