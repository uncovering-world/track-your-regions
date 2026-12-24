/**
 * Whether an entity is a place of worship a traveller visits: a building
 * (or a ruin of one) that is open to be stood in front of, and not a tower
 * beside one, a hill it sits on, or a temple that no longer exists.
 *
 * The museum's venue test and the public-art verdict, one kind over. Wikidata
 * types a hilltop a mosque, a campanile a church tower and a statue on a
 * mountain a pilgrimage site, so the class a row arrived by is a necessary
 * condition and nothing more. The rules run in the order a person would give
 * the reason: what the row *is* first (a demolished temple, a hill), then
 * whether it is a building or a tower attached to one, then whether it is a
 * place of worship at all, then whether there is anywhere to stand.
 *
 * Pure: every fact is handed in, so the rule can be tried on the catalogue's
 * own mistakes without a network.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import {
  CHRISTIAN_FAITHS,
  GENERIC_TEMPLE,
  RETREAT_CLASSES,
  WORSHIP_KILL_CLASSES,
  WORSHIP_PART_CLASSES,
  TYPE_OVERRIDES,
  TYPE_ROOTS,
  type WorshipTrees,
  type WorshipType,
} from './classes.js';
import {
  HOLY_SITE_KILL_CLASSES, LANDFORM_CLASSES, MOUNTAIN_FORMS, WORSHIP_EVIDENCE_CLASSES,
} from './holyPlaces.js';
import type { StandingFacts } from '../subset/standing.js';

export interface WorshipFacts {
  qid: string;
  /** Every `P31` the entity carries. */
  classes: string[];
  /** Whether `P625` is on this planet. */
  onEarth: boolean;
  lat: number | null;
  lon: number | null;
  /** `P140`: the faiths it is holy to. */
  religions?: readonly string[];
  /** What its `P276` names, with that thing's classes: where an object is kept. */
  locatedIn?: ReadonlyArray<{ label: string; classes: readonly string[] }>;
}

export type WorshipResult =
  | { pass: true; type: WorshipType | null }
  | { pass: false; why: AdmissionWhy };

export function worshipVerdict(e: WorshipFacts, trees: WorshipTrees): WorshipResult {
  // What it is, before whether it is ours: a kill class names the thing better
  // than "no place-of-worship class" would, and it refuses whatever else the
  // row carries — the Temple Mount is a hill though it is also a mosque. A
  // destroyed building is no kill: it ends the place's standing (#2649).
  //
  // A holy place lifts the landform kills: Kailash is a mountain, and the
  // mountain is what pilgrims walk round (`LANDFORM_CLASSES`).
  const holy = e.classes.some((c) => trees.sacred.has(c));
  const killed = e.classes
    .filter((c) => WORSHIP_KILL_CLASSES[c] && !(holy && LANDFORM_CLASSES[c]))
    .map((c) => WORSHIP_KILL_CLASSES[c]);
  if (killed.length) {
    return { pass: false, why: why('not-a-place-to-visit', { labels: killed }) };
  }

  // The same set on both sides: `buildWorshipTrees` takes the parts out of the
  // worship set, so a row with a proper worship class beside its bell tower
  // still has one here and is the place, while a row whose only worship class
  // was the part has none and is not. `WORSHIP_PART_CLASSES` is only where the
  // name in the reason comes from.
  const parts = e.classes.filter((c) => trees.parts.has(c)).map((c) => WORSHIP_PART_CLASSES[c]);
  const worship = e.classes.filter((c) => trees.worship.has(c));
  // One reason for every tower, whatever it stands next to. The Leaning Tower
  // over the Duomo and the Minaret of Jam alone in a Ghor river valley are the
  // same answer to a traveller — something you climb, not somewhere you pray —
  // so the rule does not ask about containers and the refusal names the tower
  // rather than a church to hand the row to: Towers is the kind that has it.
  if (parts.length && !worship.length) {
    return { pass: false, why: why('tower-not-worship', { labels: parts }) };
  }
  // A retreat center is a place to stay; a monastery that takes guests keeps
  // its own worship class and is the place (`RETREAT_CLASSES`).
  if (!worship.length && e.classes.some((c) => RETREAT_CLASSES[c])) {
    return { pass: false, why: why('retreat-center') };
  }
  if (!worship.length) {
    return { pass: false, why: why('no-class') };
  }
  if (!e.classes.some((c) => trees.buildings.has(c))) {
    const refusal = holyPlaceRefusal(e, trees);
    if (refusal) return { pass: false, why: refusal };
  }

  if (!e.onEarth) {
    return { pass: false, why: why('off-earth') };
  }
  // Number.isFinite, not truthiness: a church on the prime meridian has a
  // longitude of 0.
  if (!Number.isFinite(e.lat) || !Number.isFinite(e.lon)) {
    return { pass: false, why: why('no-coordinate') };
  }

  return { pass: true, type: typeOf(e.classes, trees, e.religions) };
}

/**
 * Why a holy place that is no building of worship is not one a traveller goes
 * to, or null when it is. Three shapes, each read off the rows `sacred place`
 * brings (#1978):
 *
 * - **a city or its walls** (`HOLY_SITE_KILL_CLASSES`): Anuradhapura, the
 *   Walls of Jerusalem;
 * - **an object kept inside a building of worship or a museum**, by its
 *   location (`P276`): the Black Stone in the Masjid al-Haram, the Pergamon
 *   Altar in the Pergamon Museum. Only the location, never `part of`: the
 *   Western Wall is part of the al-Aqsa compound and stands in the Old City;
 * - **a holy mountain no faith or pilgrimage is named for**
 *   (`WORSHIP_EVIDENCE_CLASSES`): Kanchenjunga and Rainier are held sacred and
 *   left alone, while Kailash names its four faiths.
 */
function holyPlaceRefusal(e: WorshipFacts, trees: WorshipTrees): AdmissionWhy | null {
  const settled = e.classes.filter((c) => HOLY_SITE_KILL_CLASSES[c]).map((c) => HOLY_SITE_KILL_CLASSES[c]);
  if (settled.length) return why('not-a-place-to-visit', { labels: settled });

  const keeper = (e.locatedIn ?? [])
    .find((place) => place.classes.some((c) => trees.buildings.has(c) || trees.museums.has(c)));
  if (keeper) {
    return why('inside-a-venue', {
      containerLabel: keeper.label, holder: keeper.classes.some((c) => trees.buildings.has(c)) ? 'worship' : 'museum',
    });
  }

  const mountains = trees.types.get('sacred mountain');
  const landform = e.classes.find((c) => LANDFORM_CLASSES[c]);
  const isLandform = landform !== undefined || e.classes.some((c) => mountains?.has(c));
  const worshipped = (e.religions?.length ?? 0) > 0 || e.classes.some((c) => WORSHIP_EVIDENCE_CLASSES[c]);
  if (!isLandform || worshipped) return null;
  return why('not-a-place-to-visit', { labels: [`holy ${landform ? LANDFORM_CLASSES[landform] : 'mountain'}`], unnamedFaith: true });
}

/** The types whose tree reaches classes a traveller names by another word, so a word the place states itself comes first (#3375). */
const GIVES_WAY: ReadonlySet<WorshipType> = new Set(['chapel', 'shrine']);

/** The types of a holy place that is no building: a chapel or a shrine never gives way to one. */
const NO_BUILDING: ReadonlySet<WorshipType> = new Set(['sacred mountain', 'holy site']);

/** Whether the row itself states the type's word: one of its roots or of the classes it is matched by directly. */
const states = ({ roots, direct }: (typeof TYPE_ROOTS)[number], classes: readonly string[]): boolean =>
  classes.some((c) => roots.includes(c) || direct?.includes(c));

/** Whether the only temple the row states is the generic one, of a Christian faith. */
const isChristianTemple = (classes: readonly string[], religions: readonly string[], trees: Pick<WorshipTrees, 'types'>): boolean =>
  religions.some((faith) => CHRISTIAN_FAITHS[faith])
  && classes.every((c) => c === GENERIC_TEMPLE || !trees.types.get('temple')?.has(c));

/**
 * What a traveller would call the place: the first type in `TYPE_ROOTS`'
 * precedence whose tree the row's classes reach, or nothing.
 *
 * A chapel or a shrine reached only through the tree gives way to a later word
 * for a building the row states itself (`GIVES_WAY`): Yakushi-ji states *Buddhist temple* and
 * a class under *Shinto shrine*, and is a temple; Santa Cristina de Lena states
 * *church building* and *hermitage church*, and is a church. Ronchamp states
 * *chapel* beside *church building* and stays a chapel. No other type gives
 * way: Durham is a cathedral by its tree, and a *kenesa* that also states
 * *church building* is still the Karaites' synagogue.
 *
 * The generic *temple* of a place whose faith is Christian is a church, the
 * Spanish and Russian word taken over as it stands (`CHRISTIAN_FAITHS`): San
 * Francisco in Cusco.
 *
 * Nothing is a real answer. A row typed only `religious building` is a place
 * of worship none of the type words fits, and it is admitted untyped rather
 * than forced into the nearest one.
 *
 * `TYPE_OVERRIDES` runs first, and holds one class: a Thai `wat` is a temple
 * whatever the class graph files it under. Everything else is the precedence.
 */
export function typeOf(
  classes: readonly string[], trees: Pick<WorshipTrees, 'types'>, religions: readonly string[] = [],
): WorshipType | null {
  for (const cls of classes) {
    const override = TYPE_OVERRIDES[cls];
    if (override) return override;
  }
  const reached = TYPE_ROOTS.findIndex(({ type }) => classes.some((c) => trees.types.get(type)?.has(c)));
  if (reached < 0) return null;
  const first = TYPE_ROOTS[reached];
  const { type } = GIVES_WAY.has(first.type) && !states(first, classes)
    ? TYPE_ROOTS.slice(reached + 1).find((later) => !NO_BUILDING.has(later.type) && states(later, classes)) ?? first : first;
  // A holy site that is a mountain is a sacred mountain, whichever holy
  // class Wikidata gave it: Mount Arafat is `mountain, sacred place`.
  if (type === 'holy site' && classes.some((c) => MOUNTAIN_FORMS[c])) return 'sacred mountain';
  return type === 'temple' && isChristianTemple(classes, religions, trees) ? 'church' : type;
}

/**
 * What a traveller would call the place today (#3255): `typeOf` over its
 * classes with every class whose statement ended left out, a class that holds
 * today being one its item states with no end time (`standingClasses`). The
 * Lala Mustafa Pasha Mosque is a *cathedral* until 1571 and a *mosque* since
 * 1571, and reads Mosque; Agios Nikolaos in Chania, a *mosque* from 1645 until
 * 1918 and an Orthodox church since 1919, reads Church. Hagia Sophia's
 * classes that hold are a *mosque* and a *museum*, and it reads Mosque.
 *
 * `type` is what the classes gave with every statement read, and it stands
 * where nothing ended, where the item's statements were not read (`facts`),
 * and where no class that holds names a type: a church whose every class of
 * worship ended is still a church to the kind, working or not (ADR-0273).
 *
 * Only an end ends a class. A later dated class of another type beside one
 * that holds is not read as its end: the Synagogue of El Tránsito is a
 * *desecrated synagogue* since 1490 and a *secularized church* since 1964, and
 * is still the synagogue a traveller goes to Toledo to see; the Co-Cathedral
 * of Gerace, a *minor basilica* since 2018, is still a cathedral.
 *
 * A church its name calls a cathedral is one (ADR-0318), whether it never was
 * a bishop's seat, as St Basil's in Moscow, or no longer is, as the Peter and
 * Paul Cathedral in St Petersburg. Westminster Abbey, a cathedral for ten
 * years, is a church, and the Moscow Cathedral Mosque a mosque.
 */
export function typeToday(
  classes: readonly string[], type: WorshipType | null, facts: Pick<StandingFacts, 'classes' | 'standingClasses'> | undefined,
  trees: Pick<WorshipTrees, 'types'>, religions: readonly string[] = [], name = '',
): WorshipType | null {
  const ended = new Set(facts?.classes.filter((cls) => !facts.standingClasses.includes(cls)));
  const today = classes.some((cls) => ended.has(cls))
    ? typeOf(classes.filter((cls) => !ended.has(cls)), trees, religions) ?? type : type;
  return today === 'church' && /\bcathedral\b/i.test(name) ? 'cathedral' : today;
}
