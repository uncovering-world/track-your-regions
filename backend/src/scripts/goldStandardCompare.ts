/**
 * The catalogue against the gold standard, one city (#3249, ADR-0270 decision 5):
 *
 *   npm run gold:compare -- --city rome      print the city's report in Markdown
 *
 * It reads the gold folder, which `gold:check` must pass first, and the live
 * database in one `BEGIN READ ONLY` transaction, which it rolls back. Its result
 * never blocks a merge: it reads a database every run changes, so it belongs to
 * a measurement slot (ADR-0270 decision 3). On the dev stack that slot is the
 * keeper's to give.
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from 'dotenv';
import { defaultCoverageDir, readCoverageFiles } from '../services/catalogueCoverage/files.js';
import { align, goldPoint, type Alignment } from '../services/goldStandard/compare/align.js';
import { readCommonGround } from '../services/goldStandard/compare/commonGround.js';
import { placeNames, readCatalogue, type CatalogueScope } from '../services/goldStandard/compare/catalogue.js';
import { compareCity, renderCityReport, type LiveKinds } from '../services/goldStandard/compare/report.js';
import type { CatalogueSubject } from '../services/goldStandard/compare/types.js';
import { statementsOf } from '../services/goldStandard/fileSchema.js';
import { goldRegistry, type GoldRegistry } from '../services/goldStandard/registry.js';
import { validateGold, type GoldSubject } from '../services/goldStandard/validate.js';

/** How far beyond the city's gold points the catalogue's places are read, in degrees. */
const MARGIN_DEG = 0.05;

/** The value of `--city`. */
export function cityArg(argv: string[]): string | undefined {
  const at = argv.indexOf('--city');
  return at >= 0 ? argv[at + 1] : undefined;
}

/** What to read of the catalogue for a city: the box around its points, and every identifier its subjects name. */
export function scopeOf(own: GoldSubject[], elsewhere: GoldSubject[] = []): CatalogueScope {
  const points = own.map(goldPoint).filter((point) => point !== null);
  const lats = points.map((point) => point.lat);
  const lons = points.map((point) => point.lon);
  const ids = (scheme: 'wikidata' | 'whc' | 'osm'): string[] => [...own, ...elsewhere].flatMap((subject) => statementsOf(subject.data.ids?.[scheme]).map(String));
  return {
    box: points.length > 0
      ? [Math.min(...lons) - MARGIN_DEG, Math.min(...lats) - MARGIN_DEG, Math.max(...lons) + MARGIN_DEG, Math.max(...lats) + MARGIN_DEG]
      : [0, 0, 0, 0],
    wikidata: ids('wikidata'), whc: ids('whc'), osm: ids('osm'),
  };
}

/** The gold subjects of world/ or another city that the city's statements name: a venue, a whole, a maker's place. */
export function namedElsewhere(own: GoldSubject[], subjects: Map<string, GoldSubject>): GoldSubject[] {
  const keys = new Set<string>();
  const visit = (value: unknown): void => {
    if (typeof value === 'string') {
      if (value.includes('/') && subjects.has(value)) keys.add(value);
    } else if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === 'object' && value !== null) Object.values(value).forEach(visit);
  };
  for (const subject of own) visit([subject.data.statements, subject.data.kinds]);
  const city = own[0]?.city;
  return [...keys].map((key) => subjects.get(key)!).filter((subject) => subject.city !== city);
}

/** The catalogue places a subject's relations name that the read did not bring, by key. */
function relationTargets(catalogue: CatalogueSubject[]): number[] {
  const read = new Set(catalogue.filter((held) => held.sort === 'place').map((held) => held.id));
  const named = catalogue.flatMap((held) => [...Object.values(held.statements), ...Object.values(held.kinds).flatMap((kind) => Object.values(kind))]
    .flat().map((statement) => statement.value).filter((value): value is string => typeof value === 'string' && /^place:\d+$/.test(value))
    .map((value) => Number(value.slice('place:'.length))));
  return [...new Set(named)].filter((id) => !read.has(id));
}

/** What a city's comparison reads: the gold, the catalogue's subjects aligned with it, and the names relations need. */
export interface CityRead {
  city: string;
  subjects: Map<string, GoldSubject>;
  declared: Record<string, number>;
  registry: GoldRegistry;
  alignment: Alignment;
  liveKinds: LiveKinds;
  /** the coverage register's kind slug of each catalogue kind id */
  kindSlugs: Map<number, string>;
  names: Map<number, string>;
}

/** A city the comparison cannot read, with what to tell the person who asked. */
export class CityReadError extends Error {
  constructor(message: string, readonly exitCode: number) {
    super(message);
  }
}

/**
 * Read a city's gold and the catalogue around it, and align the two. The database is read in one `BEGIN READ ONLY`
 * transaction, rolled back; the pool is ended, so a caller reads the database through this alone.
 */
export async function readCity(city: string): Promise<CityRead> {
  const coverageDir = defaultCoverageDir();
  const coverage = readCoverageFiles(coverageDir);
  const registry = goldRegistry();
  const gold = validateGold(join(coverageDir, 'gold'), registry, coverage);
  if (gold.problems.length > 0) {
    throw new CityReadError(`The gold standard has ${gold.problems.length} problem(s): run npm run gold:check first.`, 1);
  }
  const declared = gold.declared.get(city);
  if (!declared) {
    throw new CityReadError(`No gold city ${city}: the cities are the folders of db/catalogue-coverage/gold/ with a city.yaml.`, 2);
  }
  const own = [...gold.subjects.values()].filter((subject) => subject.city === city);
  const kindSlugs = new Map(coverage.kinds.filter((kind) => kind.experience_kind_id !== null)
    .map((kind) => [kind.experience_kind_id as number, kind.slug]));
  const liveOf = (form: string): Set<string> => new Set(coverage.kinds.filter((kind) => kind.status === 'live' && kind.form === form).map((kind) => kind.slug));
  const liveKinds = { place: liveOf('place'), work: liveOf('work') };

  // the pool reads the environment when its module loads, so the repository's .env is read first, as other runs do
  config({ path: resolve(process.cwd(), '.env') });
  config({ path: resolve(process.cwd(), '../.env') });
  const { pool } = await import('../db/index.js');
  const client = await pool.connect();
  let catalogue: CatalogueSubject[];
  let names: Map<number, string>;
  let alignment: Alignment;
  try {
    await client.query('BEGIN READ ONLY');
    catalogue = await readCatalogue(client, scopeOf(own, namedElsewhere(own, gold.subjects)), kindSlugs);
    names = await placeNames(client, relationTargets(catalogue));
    alignment = align(city, gold.subjects, catalogue);
    await readCommonGround(client, alignment.found);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
  for (const held of catalogue.filter((subject) => subject.sort === 'place')) names.set(held.id, held.name);
  return { city, subjects: gold.subjects, declared, registry, alignment, liveKinds, kindSlugs, names };
}

/** The value of `--city`, or the process ended with how to name one. */
export function cityOrExit(argv: string[], command: string): string {
  const city = cityArg(argv);
  if (!city) {
    console.error(`Name the city: npm run ${command} -- --city <slug>`);
    process.exit(2);
  }
  return city;
}

async function main(): Promise<void> {
  const read = await readCity(cityOrExit(process.argv, 'gold:compare'));
  const report = compareCity(read.city, read.subjects, read.declared, read.registry, read.alignment, read.liveKinds,
    (key) => read.names.get(Number(key.split(':')[1])) ?? key);
  process.stdout.write(renderCityReport(report));
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    if (err instanceof CityReadError) {
      console.error(err.message);
      process.exit(err.exitCode);
    }
    console.error(err);
    process.exit(1);
  });
}
