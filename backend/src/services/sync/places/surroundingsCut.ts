/**
 * ADR-0171: a kind's surroundings tier (ADR-0178), read from Wikidata, measures
 * a place against what lies within the radius around it, with the tests and the
 * stay of ADR-0175 decisions 2 and 3; ADR-0181 counts among its neighbours only
 * the places of its own density (`surroundingsNeighbourhood.ts`), so a place on
 * a dense core's edge is measured against the edge and not the core. A place
 * the world bars left out enters the surroundings tier when it has a Wikipedia
 * article in the cut's languages and the readers' floor a year, and one of
 * three tests passes, each against the median of the best of its neighbours:
 *
 * - the Wikivoyage editions that use it reach the guide share of that median,
 *   in an area of the guide test's group floor;
 * - its Wikipedia editions reach that median, in an area of the editions
 *   test's floor;
 * - its readers reach that median, in an area of the readers test's floor.
 *
 * ADR-0266: under its floor the editions and readers tests are still read,
 * down to the smallest group (`thinGroupMinimum`), at a line raised by the
 * floor over the group to the register's power (`thinGroupExponent`, a square
 * root): one neighbour more or less moves the line a little, where a hard
 * floor took a city's cathedral from measured to not measured at once.
 *
 * Where fewer than the best places carry a signal, the reference is the median
 * of those that do, and a place that carries none sets no reference. A tunnel,
 * a dam, a lock or a bridge enters only when a Wikivoyage edition uses it, since
 * the readership of its article does not say people go to see it, and a bridge
 * also when a heritage designation holds (`needsAGuide`, #2324).
 * A place the tier admitted before stays while it keeps the cut's languages,
 * reaches the stay share of the readers' floor and passes one test, the readers
 * and editions tests read at their stay shares and the guides' whole: the
 * neighbours an editions reference is read off move whenever the pool gains a
 * class, with nothing changed about the place itself (ADR-0187).
 *
 * A kind that reads the venues around its places (Squares & streets, ADR-0192)
 * has a fourth test: the food-and-drink venues of the OpenStreetMap layer
 * within the venue radius of the place's point reach the venue share of the
 * median of the best counts among the kind's places within the radius, in an
 * area of the venue test's floor. A plain circle, with no density ratio
 * (`venuesAround`). A street whose lines the layer keeps is measured along
 * them instead, in venues per 100 m, against the streets around it measured
 * the same way, where enough of them are (decision 1a, `thinlyLined`). An
 * artery, a street whose every line is a road for through traffic, is let in
 * by nothing the venue test reads (`SurroundingsCandidate.artery`). Where the
 * layer in place keeps no venue (a build cut before ADR-0191) the test is not
 * read: nothing enters by it, and a place the tier holds that last stood by it
 * keeps its place (`standsByVenues`).
 *
 * Where no Wikivoyage usage build is in place the guides' test is not read,
 * and never read as no guide (ADR-0175 decision 6): nothing new enters by a
 * guide, and a held place that passes no other test keeps its place unless no
 * guide used it when last read, the world tier's memory of it
 * (`WorldMemory.guided`, `membership_fame.guides_read_at`).
 *
 * The numbers are the register's (`SURROUNDINGS_REGISTER` in
 * `admissionRegister.ts`, ADR-0175 decision 5), each with its derivation,
 * never a reader's or an admin's control. The readers' floor is a rank among
 * the year's items, so its count follows the level of readership (ADR-0184).
 */

import { nearbyTopKeys, why, type AdmissionEvidence, type AdmissionWhy, type NearbySignal } from '@tyr/shared/admission';
import { SURROUNDINGS_REGISTER } from './admissionRegister.js';

/**
 * Whose places a candidate is measured among within the radius: every place
 * kind's together (the pool of ADR-0171's measurement, museums included), the
 * candidate's own kind's, or the places of its type within the kind (a mosque
 * among mosques). The review (#2177) measures the three; the code reads one.
 */
export type SurroundingsNeighbours = 'all' | 'kind' | 'type';

export interface SurroundingsCut {
  /** Whether the pass reads the surroundings tier at all (ADR-0175 decision 3 switched it on). */
  enabled: boolean;
  /** Whose places set the references. */
  neighbours: SurroundingsNeighbours;
  /** How far around the place its surroundings reach. */
  radiusKm: number;
  /** A place's density is its distance to this nearest of the pool's places (the 20th: ADR-0181). */
  densityNeighbours: number;
  /** A neighbour counts while its density over the candidate's is within this factor, either way. */
  densityRatio: number;
  /** How many of the best places within the radius set each reference. */
  best: number;
  /** The share of the Wikivoyage reference a place's own guide editions must reach. */
  guideShare: number;
  /** The share of the editions reference a place's own editions must reach. */
  editionsShare: number;
  /** The share of the readers reference a place's own readers must reach. */
  readersShare: number;
  /** The smallest group of places within the radius the guide test reads, so one listing among four places is not a top. */
  guideGroupFloor: number;
  /** The group from which the editions test reads its line at its share; under it the line rises (ADR-0266). */
  editionsGroupFloor: number;
  /** The group from which the readers test reads its line at its share; under it the line rises. */
  readersGroupFloor: number;
  /** The smallest group the editions and readers tests read at a raised line. */
  thinGroupMinimum: number;
  /**
   * The power of a group's floor over its size the editions and readers lines
   * are raised by under the floor, so the fifth church of five is not a top:
   * a half asks 2.24 times the reference among 5.
   */
  thinGroupExponent: number;
  /** The fewest Wikipedia editions a place must have, whatever its surroundings. */
  minLanguages: number;
  /**
   * The fewest readers a year a place must have, whatever its surroundings:
   * what the year's readers of the item at `minReadersRank` come to, read with
   * the pool's year (`SurroundingsPool.minReaders`, ADR-0184), and the count
   * the rank yielded when it was derived until a year is read.
   */
  minReaders: number;
  /** The rank among the year's items whose readers set `minReaders`. */
  minReadersRank: number;
  /** The types of a kind's rule (a tunnel, a dam, a lock, a bridge) that enter and stay only while a Wikivoyage edition uses the place. */
  guideForTypes: readonly string[];
  /** The types of `guideForTypes` for which a heritage designation that holds counts as a guide's use (a bridge). */
  heritageForTypes: readonly string[];
  /** The share of the readers' floor and of the readers test at which a place the tier holds stays. */
  stayReadersShare: number;
  /** The share of the editions test at which a place the tier holds stays. */
  stayEditionsShare: number;
  /** How far from a place's point its food-and-drink venues are counted, in metres (ADR-0192). */
  venueRadiusM: number;
  /** How far from a street's line a venue is on it, in metres: the width of a street and its frontage (ADR-0192 decision 1a). */
  venueLineM: number;
  /** The shortest line a street is measured along, in metres; a shorter one is read at its point (ADR-0192 decision 1a). */
  venueLineMinM: number;
  /** The share of the venues reference a place's own venues must reach. */
  venueShare: number;
  /** The smallest number of the kind's places within the radius the venue test reads. */
  venueGroupFloor: number;
}

export const SURROUNDINGS_CUT: SurroundingsCut = {
  enabled: true,
  neighbours: SURROUNDINGS_REGISTER.neighbours.value,
  radiusKm: SURROUNDINGS_REGISTER.radiusKm.value,
  densityNeighbours: SURROUNDINGS_REGISTER.densityNeighbours.value,
  densityRatio: SURROUNDINGS_REGISTER.densityRatio.value,
  best: SURROUNDINGS_REGISTER.best.value,
  guideShare: SURROUNDINGS_REGISTER.guideShare.value,
  editionsShare: SURROUNDINGS_REGISTER.editionsShare.value,
  readersShare: SURROUNDINGS_REGISTER.readersShare.value,
  guideGroupFloor: SURROUNDINGS_REGISTER.guideGroupFloor.value,
  editionsGroupFloor: SURROUNDINGS_REGISTER.editionsGroupFloor.value,
  readersGroupFloor: SURROUNDINGS_REGISTER.readersGroupFloor.value,
  thinGroupMinimum: SURROUNDINGS_REGISTER.thinGroupMinimum.value,
  thinGroupExponent: SURROUNDINGS_REGISTER.thinGroupExponent.value,
  minLanguages: SURROUNDINGS_REGISTER.minLanguages.value,
  minReaders: SURROUNDINGS_REGISTER.minReaders.value.yieldedThen,
  minReadersRank: SURROUNDINGS_REGISTER.minReaders.value.rank,
  guideForTypes: SURROUNDINGS_REGISTER.guideForTypes.value,
  heritageForTypes: SURROUNDINGS_REGISTER.heritageForTypes.value,
  stayReadersShare: SURROUNDINGS_REGISTER.stayReadersShare.value,
  stayEditionsShare: SURROUNDINGS_REGISTER.stayEditionsShare.value,
  venueRadiusM: SURROUNDINGS_REGISTER.venueRadiusM.value,
  venueLineM: SURROUNDINGS_REGISTER.venueLineM.value,
  venueLineMinM: SURROUNDINGS_REGISTER.venueLineMinM.value,
  venueShare: SURROUNDINGS_REGISTER.venueShare.value,
  venueGroupFloor: SURROUNDINGS_REGISTER.venueGroupFloor.value,
};

/** The cut with the readers' floor the pool's year yields, where the pool read one (ADR-0184). */
export function yearCut(cut: SurroundingsCut, minReaders: number | undefined): SurroundingsCut {
  return minReaders === undefined ? cut : { ...cut, minReaders };
}

/** A candidate's own signals. */
export interface SurroundingsCandidate {
  editions: number;
  /** The Wikivoyage editions that use it; null where no usage build is in place, so no guide's use is read this run. */
  guideEditions: number | null;
  /** A year's readers, by the counter the world bars read with. */
  readers: number;
  /**
   * Where no guide's use is read this run, whether a guide used the place when
   * last read (`WorldMemory.guided`, ADR-0175 decision 6), or null where no
   * build was ever read for it. Read of a place the tier holds alone: no new
   * place enters by a guide the run did not read.
   */
  guidedAsLastRead?: boolean | null;
  /**
   * The food-and-drink venues within the venue radius of its point, for a kind
   * that reads them (ADR-0192); null where the layer in place keeps no venue,
   * so none is read this run; absent for a kind that reads none.
   */
  venues?: number | null;
  /**
   * Where `venues` is read along the place's lines rather than at its point
   * (ADR-0194): in venues per 100 m, over `metres` of line.
   */
  venuesAlong?: { metres: number };
  /**
   * Whether every one of the street's lines in the layer is an artery, which
   * the venue test lets in by nothing (ADR-0194), however its venues are read.
   */
  artery?: boolean;
  /**
   * Where no venue is read this run, whether a place the tier holds last stood
   * by the venue test (`WorldMemory.venued`): such a place keeps its place, and
   * no other is kept for a test the run could not read.
   */
  venuedAsLastRead?: boolean;
}

/**
 * Whether a place's recorded reason says it stood in the surroundings tier by
 * the venue test (ADR-0192): it entered or stayed by the venues around it, or
 * was kept while the venue test was unread. A kind's rule may put its own note
 * beside the cut's (`surroundingsLandmark`), which leaves the cut's code and
 * its doors as they are.
 */
export function standsByVenues(why: AdmissionWhy | null): boolean {
  if (why === null) return false;
  if (why.code === 'kept-surroundings-unread') return why.evidence.unread === 'venues';
  if (why.code !== 'admitted-surroundings' && why.code !== 'stays-surroundings') return false;
  const by = why.evidence.by;
  return Array.isArray(by) && by.includes(VENUES_DOOR);
}

/** The venue test's door, as a reason names it. */
const VENUES_DOOR = 'venues';

/**
 * The best place within the radius by a signal, as the run saw it (#2783): its
 * item, and its name once the pool has read the names of the places it found
 * best (`nameTops` in `surroundingsPool.ts`); null where the subset holds none.
 */
export interface SurroundingsTop {
  item: string;
  name?: string | null;
}

/** The best place around by each signal a neighbourhood reads; absent where no place carrying it has an item. */
export interface SurroundingsTops {
  editions?: SurroundingsTop;
  guides?: SurroundingsTop;
  readers?: SurroundingsTop;
}

/** A place's own kind's places within the radius, for the venue test (ADR-0192): how many, and their best venue counts, highest first. */
export interface VenueSurroundings {
  groupSize: number;
  topVenues: readonly number[];
  /** The liveliest of them, whose count leads `topVenues`. */
  top?: SurroundingsTop;
  /** Whether the place and its group are measured along their lines, in venues per 100 m (ADR-0194), rather than around their points. */
  along?: boolean;
}

/** A candidate's neighbours, of its own density within the radius: the group's size and the best places' signals, highest first. */
export interface Surroundings {
  groupSize: number;
  /** The `best` highest edition counts among the neighbours, the candidate's own among them. */
  topEditions: readonly number[];
  /** The `best` highest Wikivoyage edition counts among the neighbours, over the places a guide uses at all. */
  topGuideEditions: readonly number[];
  /** The `best` highest readers a year among the neighbours, over the places read at all. */
  topReaders: readonly number[];
  /** The places whose figures lead each list. */
  tops?: SurroundingsTops;
  /** The kind's places around it, for a kind that reads venues and a layer that keeps them (ADR-0192). */
  venues?: VenueSurroundings;
}

/** The references off the best within the radius; null where no place around carries the signal. */
export interface SurroundingsReferences {
  editions: number | null;
  guide: number | null;
  readers: number | null;
  /** Absent for a kind that reads no venues; null where none is read or no place of the kind around has one. */
  venues?: number | null;
}

export type SurroundingsVerdict =
  | { in: true; why: AdmissionWhy; reference: SurroundingsReferences }
  | { in: false; why: AdmissionWhy };

/** The median of a list of counts, highest first or not; null for none. */
export function medianOf(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}


/** The shares of the references the editions, readers and venue tests are read at: to enter, or a held place's stay. */
interface TestShares { editionsShare: number; readersShare: number; venueShare: number }

/**
 * The line each test is read at: its share of the reference, raised in a
 * group under the editions or readers test's floor (`raisedLine`), null where
 * the test is not read — too few places around for its group floor or the
 * smallest group, no place around carrying the signal, or no guide's use
 * read. The guide test reads its whole share whether the place is held or new
 * (ADR-0187). What the doors test and what the evidence keeps, so a card shows
 * the line the run crossed.
 */
export interface SurroundingsLines {
  editions: number | null;
  readers: number | null;
  guides: number | null;
  /** Absent for a kind that reads no venues. */
  venues?: number | null;
}

/** A line as evidence: the product of a share and a median, without its floating-point tail. */
const roundLine = (line: number): number => Math.round(line * 100) / 100;

/**
 * ADR-0266: the editions or readers test's line in a group of `groupSize`
 * places, its share of the reference times the floor over the group to the
 * register's power — the share itself from the floor up, and null under the
 * smallest group the tests read.
 */
function raisedLine(
  floor: number, groupSize: number, ref: number | null | undefined, share: number,
  cut: Pick<SurroundingsCut, 'thinGroupMinimum' | 'thinGroupExponent'>,
): number | null {
  if (groupSize < cut.thinGroupMinimum || typeof ref !== 'number') return null;
  return share * ref * Math.max(1, floor / groupSize) ** cut.thinGroupExponent;
}

function linesOf(around: Surroundings, reference: SurroundingsReferences, cut: SurroundingsCut, shares: TestShares): SurroundingsLines {
  const line = (floor: number, groupSize: number, ref: number | null | undefined, share: number) =>
    (groupSize >= floor && typeof ref === 'number' ? share * ref : null);
  const lines: SurroundingsLines = {
    editions: raisedLine(cut.editionsGroupFloor, around.groupSize, reference.editions, shares.editionsShare, cut),
    readers: raisedLine(cut.readersGroupFloor, around.groupSize, reference.readers, shares.readersShare, cut),
    guides: line(cut.guideGroupFloor, around.groupSize, reference.guide, cut.guideShare),
  };
  if (reference.venues === undefined) return lines;
  return { ...lines, venues: line(cut.venueGroupFloor, around.venues?.groupSize ?? 0, reference.venues, shares.venueShare) };
}

/** The tests a candidate passes at its lines. */
function doorsOf(candidate: SurroundingsCandidate, lines: SurroundingsLines): string[] {
  const doors: string[] = [];
  if (lines.editions !== null && candidate.editions >= lines.editions) doors.push('editions');
  if (lines.readers !== null && candidate.readers > 0 && candidate.readers >= lines.readers) doors.push('readers');
  if (lines.guides !== null && candidate.guideEditions !== null
    && candidate.guideEditions > 0 && candidate.guideEditions >= lines.guides) doors.push('guides');
  // An artery is driven through, and the venues along it say nothing of a street walked for its life (ADR-0194).
  if (typeof lines.venues === 'number' && typeof candidate.venues === 'number' && candidate.artery !== true
    && candidate.venues > 0 && candidate.venues >= lines.venues) doors.push(VENUES_DOOR);
  return doors;
}

/** The lines as evidence keys, beside the references they were read off. */
function linesEvidence(lines: SurroundingsLines): AdmissionEvidence {
  const kept = (line: number | null | undefined) => (typeof line === 'number' ? roundLine(line) : null);
  return {
    editionsLine: kept(lines.editions), readersLine: kept(lines.readers), guideLine: kept(lines.guides),
    ...(lines.venues === undefined ? {} : { venueLine: kept(lines.venues) }),
  };
}

/**
 * Where a candidate stands against its surroundings. The references are read
 * off the best of its neighbours, the candidate's own among them: a
 * place that is itself the best of its area clears its own reference. A place
 * the tier holds (`held`) stays at the stay share of the readers' floor, of
 * the readers test (ADR-0175 decision 2) and of the editions test (ADR-0187).
 */
export function surroundingsVerdict(
  candidate: SurroundingsCandidate, around: Surroundings, cut: SurroundingsCut = SURROUNDINGS_CUT, held = false,
): SurroundingsVerdict {
  if (candidate.editions < cut.minLanguages) {
    return { in: false, why: why('under-surroundings-editions', { editions: candidate.editions, floor: cut.minLanguages }) };
  }
  const floor = (held ? cut.stayReadersShare : 1) * cut.minReaders;
  // Keep the thresholds actually read, including the year's yield and a held place's stay floor.
  const minimums = { editions: candidate.editions, editionsMinimum: cut.minLanguages, readersMinimum: Math.round(floor) };
  if (candidate.readers < floor) {
    return { in: false, why: why('under-surroundings-readers', { ...minimums, readers: Math.round(candidate.readers), floor: Math.round(floor), held }) };
  }
  const smallest = Math.min(cut.guideGroupFloor, cut.thinGroupMinimum);
  if (around.groupSize < smallest && !venuesDecide(candidate, around, cut, held)) {
    return { in: false, why: why('too-few-neighbours', { ...minimums, readers: Math.round(candidate.readers), neighbours: around.groupSize, radius: cut.radiusKm, floor: smallest }) };
  }
  const reference = referencesOf(candidate, around, cut);
  const within = { ...surroundingsEvidence(candidate, around, reference, cut, held), ...minimums };
  const enter = linesOf(around, reference, cut, { editionsShare: cut.editionsShare, readersShare: cut.readersShare, venueShare: cut.venueShare });
  const enters = doorsOf(candidate, enter);
  // A held place under the new-place floor is kept by the stay alone, and says so.
  const underFloor = candidate.readers < cut.minReaders;
  if (enters.length && !underFloor) {
    return { in: true, reference, why: why('admitted-surroundings', { by: enters, ...within, ...linesEvidence(enter) }) };
  }
  if (!held) return { in: false, why: why('below-surroundings-cut', { ...within, ...linesEvidence(enter) }) };
  // A held place is read at its stay lines, and falls under them.
  const stay = linesOf(around, reference, cut, staySharesOf(cut));
  return heldVerdict(candidate, around, reference, cut, { ...within, ...linesEvidence(stay) }, stay)
    ?? { in: false, why: why('below-surroundings-cut', { ...within, ...linesEvidence(stay) }) };
}

/** The shares a held place stays at: the readers test's and the editions test's stay shares (ADR-0175 decision 2, ADR-0187). */
const staySharesOf = (cut: SurroundingsCut): TestShares => ({
  editionsShare: cut.stayEditionsShare * cut.editionsShare, readersShare: cut.stayReadersShare * cut.readersShare,
  venueShare: cut.stayEditionsShare * cut.venueShare,
});

/**
 * Whether the venue test can decide a place too few neighbours of its own
 * density measure: it reads an area of its own, the kind's places within the
 * radius (ADR-0192), and a held place that last stood by it is kept while the
 * run reads no venue. The other tests read their own smallest groups.
 */
function venuesDecide(candidate: SurroundingsCandidate, around: Surroundings, cut: SurroundingsCut, held: boolean): boolean {
  if (candidate.venues === undefined) return false;
  if (candidate.venues === null) return held && candidate.venuedAsLastRead === true;
  return (around.venues?.groupSize ?? 0) >= cut.venueGroupFloor;
}

/** A share as evidence: the product of two shares, without its floating-point tail. */
const roundShare = (share: number): number => Math.round(share * 1000) / 1000;

/**
 * Whether a place the tier holds that enters by no test keeps its place: by a
 * test read at its stay `lines`, or because the test it may stand by is one the
 * run could not read; null where it falls.
 */
function heldVerdict(
  candidate: SurroundingsCandidate, around: Surroundings, reference: SurroundingsReferences, cut: SurroundingsCut,
  within: AdmissionEvidence, lines: SurroundingsLines,
): SurroundingsVerdict | null {
  const stay = staySharesOf(cut);
  const stays = doorsOf(candidate, lines);
  if (stays.length) {
    return { in: true, reference, why: why('stays-surroundings', {
      by: stays, ...within, readersShare: roundShare(stay.readersShare), editionsShare: roundShare(stay.editionsShare),
      ...(candidate.venues === undefined ? {} : { venueShare: roundShare(stay.venueShare) }),
    }) };
  }
  // The venue test is the one the run could not read: a held place that last
  // stood by it keeps its place until a layer that keeps the venues is in;
  // one that stood by another test falls by the tests the run did read. Read
  // before the guides' keep: the reason is the venue test's only memory, while
  // the guides' is kept apart (`membership_fame`), so a street kept by its
  // guide's reason would lose its venue mark at the next run.
  if (candidate.venues === null && candidate.venuedAsLastRead === true) {
    return { in: true, reference, why: why('kept-surroundings-unread', { unread: 'venues', ...within }) };
  }
  // The guides' test is the one the run could not read: a held place a guide
  // used when last read, or that no build was ever read for, keeps its place
  // where the test reads its area; one no guide used when last read falls.
  if (candidate.guideEditions === null && candidate.guidedAsLastRead !== false && around.groupSize >= cut.guideGroupFloor) {
    return { in: true, reference, why: why('kept-surroundings-unread', { unread: 'guides', ...within }) };
  }
  return null;
}

/**
 * The references off the best of the neighbours: no guide reference where no
 * guide's use is read, the neighbours' as the candidate's, and, for a kind that
 * reads venues, a venues reference off the best of the kind's places around.
 */
function referencesOf(candidate: SurroundingsCandidate, around: Surroundings, cut: SurroundingsCut): SurroundingsReferences {
  const best = (values: readonly number[]) => medianOf(values.filter((n) => n > 0).slice(0, cut.best));
  const references: SurroundingsReferences = {
    editions: best(around.topEditions),
    guide: candidate.guideEditions === null ? null : best(around.topGuideEditions),
    readers: best(around.topReaders),
  };
  if (candidate.venues === undefined) return references;
  return { ...references, venues: candidate.venues === null || !around.venues ? null : best(around.venues.topVenues) };
}

/** The candidate against its references, as figures: what the cut read of the place and of the best around it. */
function surroundingsEvidence(
  candidate: SurroundingsCandidate, around: Surroundings, reference: SurroundingsReferences, cut: SurroundingsCut, held: boolean,
): AdmissionEvidence {
  const venues: AdmissionEvidence = candidate.venues === undefined ? {} : {
    venues: candidate.venues, venueReference: typeof reference.venues === 'number' ? reference.venues : null,
    venueNeighbours: around.venues?.groupSize ?? 0, venueRadiusM: cut.venueRadiusM,
    venuesAlongMetres: candidate.venuesAlong?.metres ?? null, artery: candidate.artery === true,
  };
  return {
    radius: cut.radiusKm, neighbours: around.groupSize, best: cut.best,
    editions: candidate.editions, readers: Math.round(candidate.readers), guideEditions: candidate.guideEditions,
    editionsReference: reference.editions, readersReference: reference.readers, guideReference: reference.guide,
    ...(candidate.guideEditions === null && held ? { guidedAsLastRead: candidate.guidedAsLastRead ?? null } : {}),
    ...venues,
    ...topsEvidence(candidate, around),
  };
}

/**
 * The best place around by each test the cut read, beside its reference
 * (#2783): its figure, which leads the list the reference is the median of,
 * its item and its name; null where no place around carries the figure. A
 * test the run could not read (no guide's use, no venue) keeps none.
 */
function topsEvidence(candidate: SurroundingsCandidate, around: Surroundings): AdmissionEvidence {
  const kept = (signal: NearbySignal, values: readonly number[], top: SurroundingsTop | undefined): AdmissionEvidence => {
    const keys = nearbyTopKeys(signal);
    const value = values[0] ?? null;
    return { [keys.value]: value, [keys.item]: value === null ? null : top?.item ?? null, [keys.name]: value === null ? null : top?.name ?? null };
  };
  return {
    ...kept('editions', around.topEditions, around.tops?.editions),
    ...kept('readers', around.topReaders, around.tops?.readers),
    ...(candidate.guideEditions === null ? {} : kept('guides', around.topGuideEditions, around.tops?.guides)),
    ...(typeof candidate.venues === 'number' ? kept('venues', around.venues?.topVenues ?? [], around.venues?.top) : {}),
  };
}

/**
 * Why a place of a type that needs a guide (a tunnel, a dam, a lock, a bridge)
 * is refused where no Wikivoyage edition uses it, or null where its type needs
 * none, a guide uses it, or, for a type of `heritageForTypes`, a heritage
 * designation holds (`heritage`): the Luding Bridge no guide lists is a sight
 * all the same, while the Astoria–Megler Bridge is a crossing (#2324). Read once the kind's rule has typed the place, and
 * for a place the tier holds as for a new one. Where no usage build is in
 * place (`guideEditions` null), a place the tier holds is read by its guide
 * mark as last read, and kept where no build was ever read for it; a new
 * place does not enter, since nothing the run read says a guide uses it
 * (ADR-0175 decision 6).
 */
export function needsAGuide(
  type: string, guide: Pick<SurroundingsCandidate, 'guideEditions' | 'guidedAsLastRead'>, held = false,
  cut: SurroundingsCut = SURROUNDINGS_CUT, heritage = false,
): AdmissionWhy | null {
  if (!cut.guideForTypes.includes(type)) return null;
  if (heritage && cut.heritageForTypes.includes(type)) return null;
  // `unread`: no Wikivoyage usage is built, so whether a guide uses the place is not read this run.
  if (guide.guideEditions !== null) return guide.guideEditions > 0 ? null : why('needs-a-guide', { type, held, unread: false });
  if (!held) return why('needs-a-guide', { type, held, unread: true });
  if (guide.guidedAsLastRead !== false) return null;
  return why('needs-a-guide', { type, held, unread: true, guidedAsLastRead: false });
}
