/**
 * The dumps a build can keep something from, and what builds it: the local
 * Wikidata subset from the entities dump (#1434), and readership from the
 * monthly pageview files (#1436), English Wikipedia's structure from its
 * page table's dump and the three of the same date (#1440), and the redirects
 * readership folds from the redirect and page tables of every edition a door
 * counts (#1650), the Wikidata items every Wikivoyage edition uses, the
 * travel-guide witness of a place a visitor goes to (#1768), English
 * Wikivoyage's articles the world-view extraction reads (#2089), what Wikimedia
 * Commons says of its pictures (#3463, ADR-0332), the articles about famous
 * people (#3384, ADR-0336), and the OpenStreetMap layer
 * cut from the planet (#1437, ADR-0134).
 */

import type { DumpFile, DumpKey } from './catalog.js';
import { buildFiles } from './commonsFiles/fileBuild.js';
import { latestFiles } from './commonsFiles/fileTables.js';
import { buildArticles } from './houseArticles/articleBuild.js';
import { latestArticles } from './houseArticles/articleTables.js';
import { buildLayer, hasCurrentPlanet, readOutlinesAgain, updateLayer } from './osm/layerBuild.js';
import { keptLayer } from './osm/layerRules.js';
import { DEFAULT_EVERY_DAYS } from './osm/layerSchedule.js';
import { scheduleOf, setScheduleOf, type CopySchedule } from './copySchedule.js';
import { buildPersonArticles } from './personArticles/personBuild.js';
import { latestPersonArticles } from './personArticles/personTables.js';
import type { ReadOptions } from './read.js';
import { buildReadership, latestReadership, readershipArchives, refuseOverlappingYear } from './readership/readershipBuild.js';
import { buildRedirects } from './wikipedia/redirectBuild.js';
import { latestRedirects } from './wikipedia/redirectTables.js';
import { buildWikidataRedirects } from './wikidata/redirectBuild.js';
import { latestWikidataRedirects } from './wikidata/redirectTables.js';
import { buildStructure } from './wikipedia/structureBuild.js';
import { latestStructure } from './wikipedia/structureTables.js';
import { buildSubset, rederiveSubset, type RederiveOptions } from './wikidata/subsetBuild.js';
import type { CopyNeeds } from './wikidata/buildRules.js';
import { latestSubset } from './wikidata/subsetTables.js';
import { buildPages } from './wikivoyage/pageBuild.js';
import { latestPages } from './wikivoyage/pageTables.js';
import { buildUsage } from './wikivoyage/usageBuild.js';
import { latestUsage } from './wikivoyage/usageTables.js';

/** What a keeping build read of its own file, and what it did in words. */
export interface KeptResult {
  bytes: number;
  lines: number;
  checksumActual: string | null;
  summary?: string;
  /** Set where the build read nothing of the file its row names, which it then neither verified nor swapped in. */
  ownUnread?: true;
}

export interface Kept {
  /** The dump date of the build now in place, and when it was swapped in. */
  dumpDate: string;
  swappedAt: Date;
  /** For a copy not read again from every newer dump: the last dump date it still serves for (the articles about houses, the pictures of Commons). */
  servesUntil?: string;
  /** What it needs to match the code's rules (#1583): nothing, a re-derive, or a build from the dump. */
  needs: CopyNeeds;
  /**
   * Whether a run can read it: of the pictures of Commons, whether their rows stand,
   * and of a copy kept part by part (`keepsAsItGoes`), whether every part is held,
   * though one may be folded with an input since moved. Readership's twelve
   * months held is readable; a month missing is not.
   */
  readable?: boolean;
  /**
   * What, beyond its dump date, tells two states of the copy apart: for
   * readership, which redirects builds folded its twelve months
   * (`build@date×months`), so a run before the refold and one after it read the
   * same dump date and still record different copies (#2415).
   */
  revision?: string;
}

export interface Keeper {
  /** The copy a keeping build of the dump makes, as its card on the admin panel names it. */
  title: string;
  /** What reads the copy, in one plain sentence for its card (#2415). */
  feeds: string;
  /** Build from `file` and swap the result in, or, as a `trial`, build and throw it away (#1527). */
  build(file: DumpFile, options: ReadOptions & {
    buildId: number; onPhase: (message: string) => void; trial?: boolean;
    /** How far a step that reads a file of its own has got (#1519). */
    onMeasure?: (read: number, total: number) => void;
    /**
     * How much of `file` is read, from a build that reads others beside it and
     * measures the step over all of them: what its row records where it fails.
     */
    onOwnFile?: (read: number, lines: number) => void;
    /** The month the year built ends on, `YYYY-MM`, for a year kept beside the current one (readership, #2230). */
    windowEnd?: string;
  }):
    Promise<KeptResult>;
  /** The earlier years kept beside the current one, each by the month it ends on, `YYYY-MM`, oldest first (readership, #2230). */
  archives?(): Promise<string[]>;
  /**
   * Refuse the year ending `windowEnd` (`YYYY-MM`) where it would share a month
   * with the current year or an earlier one kept (readership, #2230);
   * `newestOnHost` is the host's newest file's date as last learnt, or null.
   */
  refuseYearEnd?(windowEnd: string, newestOnHost: string | null): Promise<void>;
  /**
   * Whether a sample of the local copy can be cut and the build tried on it
   * (#1527): the subset's build can, readership's cannot, since a month is
   * kept only from its whole file.
   */
  samples: boolean;
  /**
   * Whether a keeping build may start from the local copy instead of the
   * newest file (#1456): the subset's can; readership's year always ends at
   * the newest month, and the only copy it leaves is a month not kept yet.
   */
  fromCopy: boolean;
  /**
   * Bring what is kept forward from a source the keeper holds itself, reading
   * no file of the host's: the OpenStreetMap layer's current planet, brought
   * forward with the daily diffs (#1437). A keeping build from the newest
   * takes this path where `canUpdate` says so, and records no host file,
   * since it read none. So does a keep from the local copy where no file of
   * the dump is on disk, with `asKept`: it builds from what is kept as it
   * stands, bringing nothing forward and asking the host nothing (#2129).
   */
  update?(options: ReadOptions & {
    buildId: number; onPhase: (message: string) => void; onMeasure?: (read: number, total: number) => void; asKept?: boolean;
  }):
    Promise<KeptResult>;
  canUpdate?(): Promise<boolean>;
  /**
   * How often the dump worker brings the copy forward by itself, which an admin
   * may change or turn off (ADR-0195; the OpenStreetMap layer's since ADR-0134
   * decision 6): once the host has a newer dump and the copy is older than the
   * interval (`copySchedule.ts`), or, for the layer, once the daily diffs pass it.
   */
  schedule: {
    /** Null for a copy that is built only when an admin starts it: it takes no interval (`setDumpSchedule`). */
    defaultEveryDays: number | null;
    read(): Promise<CopySchedule>;
    set(everyDays: number | null, adminId: number): Promise<CopySchedule>;
  };
  /**
   * Derive again from the build in place, without the dump: the Wikidata
   * subset's tables (#1526), or the outlines read from the OpenStreetMap layer
   * (#3293). `makes` says which, for the panel's words; `run` answers what it
   * did for the build's closing line, or nothing where the tables were
   * derived again and swapped in.
   */
  rederive?: { makes: Rederives; run(options: RederiveOptions): Promise<string | void> };
  /** The build now in place, if any. */
  latest(): Promise<Kept | null>;
  /**
   * Whether a build keeps what it reads step by step rather than swapping it
   * in whole: readership keeps each month as it is read, so a failed build
   * leaves the months before it kept (#2419).
   */
  keepsAsItGoes?: true;
  /**
   * Whether the copy is built with another copy as input and needs a rebuild
   * once that copy moves: readership folds each month with the edition
   * redirects in place, and reads none after they are swapped. Its schedule
   * then queues the rebuild as it queues a newer dump's (`copyDue`), since the
   * redirects' own schedule moved them (ADR-0195).
   */
  followsInputs?: true;
  /**
   * False for a copy no sync run reads: English Wikivoyage's articles, which
   * the world-view extraction reads. A run's row does not name it (#2415).
   */
  readByRuns?: false;
}

/**
 * A copy's schedule, read from `dump_schedules` with its default (ADR-0195).
 * Wikidata's entities dump is published weekly and its build takes the worker
 * most of a day, so its copy follows it monthly; every other copy's dump is
 * published monthly, and a week's interval brings it in soon after. The articles
 * about houses are cut from some 170 GB, and what one says of who lived there
 * seldom changes, so an admin starts their build (ADR-0300); the files of
 * Wikimedia Commons, some 150 GB, are the same (ADR-0332). So are the articles
 * about famous people, read by thousands of requests to the host (ADR-0336).
 */
const scheduled = (dump: DumpKey, defaultEveryDays: number | null): Keeper['schedule'] => ({
  defaultEveryDays,
  read: () => scheduleOf(dump, defaultEveryDays),
  set: (everyDays, adminId) => setScheduleOf(dump, everyDays, adminId),
});

/** What a re-derive makes again from the build in place: the subset's derived tables, or the layer's outlines. */
export const REDERIVES = ['subset', 'outlines'] as const;
export type Rederives = typeof REDERIVES[number];

/** The interval a copy follows its dump at where no admin chose one. */
const WEEKLY = 7;
const MONTHLY = 30;
/** Built only when an admin starts it. */
const BY_HAND = null;

const KEEPERS: Partial<Record<DumpKey, Keeper>> = {
  'wikidata-entities': {
    title: 'Wikidata copy', feeds: 'Every sync reads Wikidata from this copy, not from the live service.', build: buildSubset, rederive: { makes: 'subset', run: rederiveSubset }, latest: latestSubset, samples: true, fromCopy: true,
    schedule: scheduled('wikidata-entities', MONTHLY),
  },
  'pageviews-user': {
    title: 'Readership', feeds: 'How many people read each place\'s articles in the last twelve months: the readers in every kind\'s fame score.', build: buildReadership, latest: latestReadership, archives: readershipArchives,
    refuseYearEnd: refuseOverlappingYear, samples: false, fromCopy: false, keepsAsItGoes: true, followsInputs: true,
    schedule: scheduled('pageviews-user', WEEKLY),
  },
  'enwiki-page': {
    title: 'English Wikipedia\'s structure', feeds: 'Its articles and categories: what a memorial commemorates, a museum\'s holdings, the street art a city lists, a famous person\'s article.', build: buildStructure, latest: latestStructure, samples: false, fromCopy: false,
    schedule: scheduled('enwiki-page', WEEKLY),
  },
  'wikipedia-redirects': {
    title: 'Edition redirects', feeds: 'Readership counts a redirect\'s readers under the article it points to.', build: buildRedirects, latest: latestRedirects, samples: false, fromCopy: false,
    schedule: scheduled('wikipedia-redirects', WEEKLY),
  },
  'wikidata-redirects': {
    title: 'Wikidata item redirects', feeds: 'A place filed under an item Wikidata has since merged away is still found.', build: buildWikidataRedirects, latest: latestWikidataRedirects, samples: false, fromCopy: false,
    schedule: scheduled('wikidata-redirects', WEEKLY),
  },
  'wikivoyage-usage': {
    title: 'Wikivoyage item usage', feeds: 'Whether a travel guide sends visitors to a place: the guide in every kind\'s fame score.', build: buildUsage, latest: latestUsage, samples: false, fromCopy: false,
    schedule: scheduled('wikivoyage-usage', WEEKLY),
  },
  'wikivoyage-pages': {
    title: 'English Wikivoyage\'s articles', feeds: 'The Wikivoyage world-view extraction reads each region\'s page from this copy.', build: buildPages, latest: latestPages, samples: false, fromCopy: false, readByRuns: false,
    schedule: scheduled('wikivoyage-pages', WEEKLY),
  },
  'wikipedia-articles': {
    title: 'Articles about houses', feeds: 'Famous people\'s houses finds in them whose home a house was.', build: buildArticles, latest: latestArticles,
    samples: false, fromCopy: false, keepsAsItGoes: true,
    schedule: scheduled('wikipedia-articles', BY_HAND),
  },
  'person-articles': {
    title: 'Articles about famous people', feeds: 'Famous people\'s houses finds in them where these people were born, lived, worked and died. Without them it reads the articles about houses alone.', build: buildPersonArticles, latest: latestPersonArticles,
    samples: false, fromCopy: false,
    schedule: scheduled('person-articles', BY_HAND),
  },
  'commons-files': {
    title: 'Pictures on Wikimedia Commons', feeds: 'Famous people\'s markers and houses take from it the photo of a place whose source names none. It also tells what a plaque says where the map does not.',
    build: buildFiles, latest: latestFiles, samples: false, fromCopy: false,
    schedule: scheduled('commons-files', BY_HAND),
  },
  // A build from the newest brings the kept current planet forward; a build
  // from a weekly copy on disk starts the current planet again from it, and
  // one from the local copy with no weekly copy cuts the current planet as it stands.
  'osm-planet': {
    title: 'OpenStreetMap layer', feeds: 'The syncs read OpenStreetMap from this layer: a site\'s outline, the named ruins near it, the food and drink around a place.', build: buildLayer, update: updateLayer, canUpdate: hasCurrentPlanet, latest: keptLayer,
    // The outlines read again from the layer in place, without cutting the planet (#3293).
    rederive: { makes: 'outlines', run: readOutlinesAgain },
    schedule: scheduled('osm-planet', DEFAULT_EVERY_DAYS),
    samples: false, fromCopy: true,
  },
};

export const keeperOf = (key: DumpKey): Keeper | null => KEEPERS[key] ?? null;

/**
 * What the copy built from a dump needs, for the admin (#1583): a build from
 * the dump where none is in place, where the code now keeps or writes it
 * differently, or where the host has a newer dump than the one it was built
 * from, or still serves for (`newest`, as last learnt); a re-derive where only the derived tables
 * are made differently.
 */
export function whatTheKeptNeeds(built: Kept | null, newest: string | null): 'nothing' | 'recompute' | 'newer-dump' | 'rebuild' {
  if (!built || built.needs === 'rebuild') return 'rebuild';
  if (newest !== null && newest > (built.servesUntil ?? built.dumpDate)) return 'newer-dump';
  return built.needs;
}
