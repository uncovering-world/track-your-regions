/**
 * Whether an entity is public art: something a traveller stands in front of,
 * outdoors, that is not another kind's object. The museum venue test, one
 * level over.
 *
 * Wikidata types a cathedral a monument, a shrine a war memorial, a commune a
 * memorial and a sidewalk a monument, so the class an entity arrived by is a
 * necessary condition and nothing more. The rules run in the order a person
 * would give the reason: what it *is* first (a church, a camp, a stadium),
 * then where it *stands* (inside a museum or a church) — or, when nothing
 * says where it stands, *whose* it is (a museum's collection, or a museum it
 * is part of) — then whether a building class is answered by an artwork
 * class and a museum class by an artwork or a commemorative one, then
 * whether there is anywhere to stand at all.
 *
 * Pure: every fact is handed in, so the rule can be tried on the catalogue's
 * own mistakes without a network.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import {
  BURIAL_CLASSES,
  COMMEMORATIVE_FLOOR,
  COMMEMORATIVE_FORMS,
  KILL_CLASSES,
  MEMORIAL_LIFTED_KILLS,
  VETO_CLASSES,
  INDOOR_CLASSES,
  OUTDOOR_CLASSES,
  PUBLIC_CLOCK_CLASSES,
  SITE_CLASSES,
  OTHER_PLACE_CLASSES,
  MEMORIAL_LIFTS,
  SCULPTURE_GARDEN,
  type PublicArtTrees,
} from './classes.js';
import { isOneArtistsGarden } from './gardens.js';
import { formsOf, type KindRule, type MonumentType, type PublicArtType } from './kindRules.js';
// The works-first kinds' exception for a lost work whose remains are on show (#872).
import type { ContainerFact } from '../places/containment.js';
import type { SubjectFacts } from './subjects.js';
import type { ClassObject } from './monumentCategoryQueries.js';

export interface PublicArtFacts {
  qid: string;
  /** The label and Wikidata description, which name a fountain or a clock no class names (`publicArtType`). */
  label?: string;
  description?: string;
  /** Every `P31` the entity carries. */
  classes: string[];
  /** The `P31`s a preferred class outranks (`EntityFacts.outrankedClasses`). */
  outrankedClasses?: string[];
  /** The makers each work a sculpture garden holds names (`EntityFacts.heldMakers`). */
  heldMakers?: string[][];
  /** A sculpture garden's own makers, as `EntityFacts.ownMakers` reads them. */
  ownMakers?: string[];
  containers: ContainerFact[];
  /**
   * Whose collection the entity is in (`P195`), with what each owner is.
   * Ownership, not a place: read when nothing in `containers` places the
   * work — then the museum that owns it is the one signal there is (the
   * Shigir Idol) — or when the work is an exhibit (`exhibitHeldBy`); else
   * the owner is never asked about (the Sibelius Monument, in a park, owned
   * by a museum).
   */
  collections: ContainerFact[];
  /** `P189`, where it was found, and the earliest year `P571` gives it: what tells an exhibit (`exhibitHeldBy`). */
  findspots?: string[];
  madeYear?: number;
  /** `P547`, whom or what the entity commemorates. */
  commemorates: string[];
  /** `P180`, what the entity depicts: a figure stands on it. */
  depicts: string[];
  /** `P136`, the genre the entity is filed under. */
  genres: string[];
  /** What each item it depicts is, for the ones that were read. */
  subjects: SubjectFacts[];
  /**
   * The casts of a group of casts, each with what it stands in (#2036): where
   * given, the group is judged at its casts rather than at its own containers
   * and owners. Absent for everything else, a group with no cast item included.
   * A cast's own classes, where read, decide its venue exception; the group's
   * classes stand in otherwise.
   */
  casts?: { containers: ContainerFact[]; classes?: string[] }[];
  /** Whether `P625` is on this planet — Fallen Astronaut's is not. */
  onEarth: boolean;
  lat: number | null;
  lon: number | null;
}

/**
 * What says a candidate is a monument where no class of the kind does: English
 * Wikipedia files it under a *Monuments and memorials in/of …* category, which
 * the monuments-category entrance read (#2171). Mount Rushmore is typed a
 * mountain, Patuxai a built structure and the Monument to the Battle of the
 * Nations a heritage ensemble; the category is the witness that each is
 * visited as a monument, and the class does not refuse it.
 */
export interface FiledAsMonument {
  /** The categories that file it, as English Wikipedia titles them. */
  categories: string[];
  /** Where the item is itself a class, what makes it one (#2248). */
  classObject?: ClassObject;
  /** The vessel root (`VESSEL_ROOTS`) a class of it is a kind of, named, where one is. */
  vessel?: string;
}

export type PublicArtResult =
  | {
    pass: true;
    type: PublicArtType | MonumentType;
    /**
     * Whether the kind's classes answered a building's veto — an artwork
     * class, and for Monuments & memorials a memorial too — or the place is a
     * sculpture garden Public art admits as one artist's work (#2037). Stored
     * with the row, so the catalogue check can read the rule's own answer
     * rather than approximate closures it cannot hold.
     */
    artwork: boolean;
    /**
     * For a group of casts judged at its casts, the positions of the casts no
     * place the catalogue offers holds (#2036, ADR-0355): the kind shows only
     * those. A cast in a museum we have is the museum's to show, not a
     * public-art point.
     */
    openCasts?: number[];
    /**
     * For such a group, where its held casts stand, nearest first, then the
     * places the group's own statements name (#2036): recorded as a hand-over
     * (ADR-0102), so the museum that holds a cast takes the work although
     * another cast makes it public art.
     */
    handOver?: HeldElsewhere;
  }
  | {
    pass: false;
    why: AdmissionWhy;
    /**
     * Where the rule found the entity held, when it refused it as another
     * place's: item ids, nearest first — the Cornaro chapel, then Santa Maria
     * della Vittoria. Written on the refusal (ADR-0102), where a works kind
     * that admits one of those places takes the work.
     */
    heldIn?: string[];
    /** See `HeldElsewhere.castsHeld`. */
    castsHeld?: number[];
  };

/** A refusal that names the places the entity is held in, nearest first. */
interface HeldElsewhere {
  why: AdmissionWhy;
  heldIn: string[];
  /**
   * For a group of casts, the positions of the casts an offered place holds,
   * whose visits go to that place's work (ADR-0355 decision 4). A cast nobody
   * could place in this run, or one that is a site's part, is not among them.
   */
  castsHeld?: number[];
  /** Whether the place is a museum or a place of worship, a venue a works kind holds. */
  venue?: true;
}

function named(classes: string[], of: Record<string, string>): string[] {
  return classes.filter((c) => of[c]).map((c) => of[c]);
}

/**
 * The place that makes a work somebody else's, or nothing.
 *
 * Nearest first, over the places `placesAndOwners` kept. A place the entity
 * stands in — or is part of, a museum institution excepted, which is whose
 * it is rather than where it stands (#803) — that is a museum or a place of
 * worship makes the work that building's — the Pietà is St Peter's before
 * it is Rome's; a room or a wing makes it indoors whatever the building is
 * called — the Dendera zodiac is in Room 325 of a palace; and a site
 * (`SITE_CLASSES`) owns its parts — the Ishtar Gate is part of Babylon. A
 * square, a park, a district, a forest or a palace as container says
 * nothing: the Trevi Fountain stands on Piazza di Trevi, the Charging Bull in
 * the Financial District. Whose a work is — its collection, the museum it is
 * part of — is not asked here at all: HAM Helsinki Art Museum owns the
 * Sibelius Monument, which stands in a park — see `ownedElsewhere` for the
 * one case it is read.
 */
function heldElsewhere(places: ContainerFact[], trees: PublicArtTrees, venues = true): HeldElsewhere | null {
  // The places from the one the reason names outward, nearest first: what a
  // works kind reads to find the venue it admits among them (ADR-0102).
  const from = (index: number): string[] => places.slice(index).map((c) => c.qid);
  // The building before the room: "inside Louvre Museum" is the reason a
  // curator can read, and the room is only reached for when no place in the
  // chain is a museum or a place of worship. Nearest first across both
  // kinds: a chapel inside a museum complex names the chapel. A work stranded
  // outdoors on a venue no kind offers skips this loop (`strandedOutdoors`)
  // and is still asked about a room and a site.
  for (const [index, container] of venues ? places.entries() : []) {
    if (container.classes.some((c) => trees.museum.has(c))) {
      return { why: why('inside-a-venue', { container: container.qid, containerLabel: container.label, holder: 'museum' }), heldIn: from(index), venue: true };
    }
    if (container.classes.some((c) => trees.worship.has(c))) {
      return { why: why('inside-a-venue', { container: container.qid, containerLabel: container.label, holder: 'worship' }), heldIn: from(index), venue: true };
    }
  }
  for (const [index, container] of places.entries()) {
    if (container.classes.some((c) => INDOOR_CLASSES[c])) {
      return {
        why: why('inside-a-venue', {
          container: container.qid, containerLabel: container.label, holder: 'indoors', building: container.building ?? null,
        }),
        heldIn: from(index),
      };
    }
    const site = named(container.classes, SITE_CLASSES);
    if (site.length) {
      // A site owns its parts; no works kind holds a site, so nothing is handed over.
      return { why: why('part-of-a-whole', { whole: container.qid, wholeLabel: container.label, siteLabel: site[0] }), heldIn: [] };
    }
  }
  return null;
}

/**
 * What places the entity, and what merely owns it, out of everything it
 * stands in or is part of.
 *
 * A museum the entity itself is *part of* is an institution it belongs to,
 * not a place it stands in: Wikidata types a museum an institution, and the
 * Pakistan Monument is part of the Pakistan Monument Museum, which stands in
 * the monument's base, while the monument stands in Shakarparian park (#803).
 * A place is what a chain of places reaches: what the entity is located in,
 * what it is part of that is not such an institution, and whatever the walk
 * reached from one of those — in whichever order the source listed the
 * routes, and the institution itself included when a place leads to it: a
 * work part of a museum *and* located in its courtyard stands in the
 * museum. What only an institution reaches goes with it — an institution's
 * own building is not where the entity stands. Only at the entity's own
 * hop: a room that is part of a museum is inside it, and the Louvre reached
 * through Room 325 still names the museum. The worship tree is not read
 * this way — a church is a building, and a statue that is part of one is
 * part of its fabric. Measured on the pool of 2026-09-13: no sculpture above
 * the line reaches a museum by `part of` alone; the works inside museums
 * say `located in`.
 */
function placesAndOwners(
  containers: ContainerFact[], trees: PublicArtTrees,
): { places: ContainerFact[]; owners: ContainerFact[] } {
  // A building of worship Wikidata also types a museum — deconsecrated, or
  // run as one — is still the building: part of it is part of its fabric.
  const institution = (c: ContainerFact): boolean => c.relation === 'part of'
    && c.classes.some((cls) => trees.museum.has(cls))
    && !c.classes.some((cls) => trees.worship.has(cls));
  // To a fixed point: a container is listed once however many routes reach
  // it, and a route from a later hop may be listed after it.
  const placed = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    for (const c of containers) {
      if (placed.has(c.qid)) continue;
      const own = c.relation === 'located in' || (c.relation === 'part of' && !institution(c));
      if (own || (c.via ?? []).some((from) => placed.has(from))) {
        placed.add(c.qid);
        grew = true;
      }
    }
  }
  return {
    places: containers.filter((c) => placed.has(c.qid)),
    owners: containers.filter((c) => institution(c) && !placed.has(c.qid)),
  };
}

/**
 * The owner that makes a work somebody else's when nothing says where it
 * stands, or nothing.
 *
 * Read only when the entity has no place at all — no location, no part-of
 * that is not a museum, or none that still holds: the Horses of Saint Mark
 * carry nine ended locations. Then the owners are the one signal there is —
 * whose collection it is in (`P195`), and the museum it is part of, see
 * `placesAndOwners` — and a museum's or a place of worship's makes the work
 * theirs: the Shigir Idol is the Sverdlovsk museum's. Only those two kinds of
 * owner: a city or a campus that owns an outdoor sculpture says nothing
 * (Akademgorodok owns the Monument to the laboratory mouse), and an owner is
 * never walked up or read as a room — ownership is not a place. Measured on
 * the 171 rows the world tier admitted on 2026-09-05: 72 carry no container,
 * three of those an owner, and the fallback refuses exactly the two whose
 * owner is a museum or a basilica (#804).
 */
function ownedElsewhere(owners: ContainerFact[], trees: PublicArtTrees): HeldElsewhere | null {
  for (const owner of owners) {
    const how = owner.relation === 'part of' ? 'part of' : 'in the collection of';
    if (owner.classes.some((c) => trees.museum.has(c))) {
      return { why: why('held-by', { owner: owner.qid, ownerLabel: owner.label, holder: 'museum', how }), heldIn: [owner.qid] };
    }
    if (owner.classes.some((c) => trees.worship.has(c))) {
      return { why: why('held-by', { owner: owner.qid, ownerLabel: owner.label, holder: 'worship', how }), heldIn: [owner.qid] };
    }
  }
  return null;
}

/**
 * Before this year a work in a museum's collection is an exhibit (#2730): an
 * ancient or medieval work a museum holds was taken in from where it stood or
 * was found, while one a city put up in modern times and gave to its art
 * museum still stands where it was set up.
 */
export const EXHIBIT_MADE_BEFORE = 1500;

/**
 * The museum that holds a work as its exhibit, whatever its location says
 * short of a museum or a church it stands in, or nothing (#2730). Like a
 * venue it stands in, it is no holder for a colossal statue or an obelisk
 * when no kind offers it (`strandedOutdoors`).
 *
 * A work dug up (`P189`) or made before `EXHIBIT_MADE_BEFORE` that a museum's
 * collection holds is that museum's: its `P276` names where it was found or the
 * country it comes from, not where a traveller sees it. The Moschophoros is
 * located on the Acropolis of Athens and in the Acropolis Museum's collection;
 * the Venus figurines of Kostenki are located in Ukraine and in the
 * Hermitage's. HAM Helsinki Art Museum's collection holds the Sibelius
 * Monument, made in 1967 and found nowhere, which stands in Sibelius Park and
 * stays a place. Measured on the subset on 2026-12-06: of the 13 Public art
 * and Monuments & memorials places a museum's collection holds, this hands
 * over five, the three named and the Antenor Kore and the Mourning Athena,
 * all in the Acropolis Museum.
 */
function exhibitHeldBy(e: PublicArtFacts, owners: ContainerFact[], trees: PublicArtTrees): HeldElsewhere | null {
  const exhibit = (e.findspots?.length ?? 0) > 0 || (e.madeYear !== undefined && e.madeYear < EXHIBIT_MADE_BEFORE);
  const museum = exhibit ? owners.find((owner) => owner.classes.some((c) => trees.museum.has(c))) : undefined;
  if (!museum) return null;
  const how = museum.relation === 'part of' ? 'part of' : 'in the collection of';
  return { why: why('held-by', { owner: museum.qid, ownerLabel: museum.label, holder: 'museum', how }), heldIn: [museum.qid], venue: true };
}

/**
 * The classes that refuse an entity unless an artwork class answers them: the
 * building and cemetery list, and the museum classes read from Wikidata. The
 * museum's veto is lifted by a commemorative class as well: a memorial typed
 * a museum is a memorial complex with a museum in it — Tsitsernakaberd, the
 * 9/11 Memorial (#803). Where `memorialLifts`, Monuments & memorials', a
 * `P547` statement is a memorial too — the USS Arizona Memorial, typed a
 * museum, commemorates the ship (#1832) — and a memorial lifts a cemetery's veto and a bare
 * building's (`MEMORIAL_LIFTS`): Arlington is a cemetery a traveller visits
 * as a memorial, and Montjuïc Castle, typed a memorial, is still a castle.
 */
function vetoes(e: PublicArtFacts, trees: PublicArtTrees, memorialLifts: boolean): string[] {
  const memorial = e.classes.some((c) => trees.commemorative.has(c))
    || (memorialLifts && e.commemorates.length > 0);
  const lifted = (c: string) => memorialLifts && memorial && Boolean(MEMORIAL_LIFTS[c]);
  return [
    ...(!memorial && e.classes.some((c) => trees.museum.has(c)) ? ['museum'] : []),
    ...named(e.classes.filter((c) => !lifted(c)), VETO_CLASSES),
  ];
}

/**
 * The kill classes the entity carries, named. Where `memorialLifts`, a
 * commemorative form lifts the burial ones: the Monumento a la Revolución is
 * a triumphal arch with a mausoleum in it (#1832). And a commemorative class
 * lifts the organisation, attraction and burial kills
 * (`MEMORIAL_LIFTED_KILLS`, #1989): Yad Vashem is an archive and a research
 * institute, Anıtkabir a mausoleum, and each is the memorial a traveller goes
 * to. The class is read off the pinned floor (`COMMEMORATIVE_FLOOR`), not the
 * walked tree, so the catalogue check reads the same list. Where `filed`, the
 * monuments categories lift the burial kills as a form does (#2171): the Che
 * Guevara Mausoleum is typed nothing but a mausoleum. Where the kind takes
 * one artist's sculpture garden (`oneArtistsGardens`, #2037), that garden's
 * kill is lifted: the Vigeland installation.
 */
function kills(e: PublicArtFacts, rule: KindRule, filed: boolean): string[] {
  const { memorialLifts } = rule;
  const form = memorialLifts && (filed || formsOf(e).some((c) => COMMEMORATIVE_FORMS[c]));
  const memorial = memorialLifts && e.classes.some((c) => COMMEMORATIVE_FLOOR[c]);
  const oneArtists = rule.oneArtistsGardens && isOneArtistsGarden(e);
  return named(
    e.classes.filter((c) => !(form && BURIAL_CLASSES[c]) && !(memorial && MEMORIAL_LIFTED_KILLS[c])
      && !(oneArtists && c === SCULPTURE_GARDEN)),
    KILL_CLASSES,
  );
}

/**
 * The place an entity is before it is a monument, or nothing
 * (`OTHER_PLACE_CLASSES`): a lake, a road, a square, a house. Answered by a
 * sculptural class, a commemorative form or a depiction — something on the
 * square is a work — and by nothing a monument class says.
 */
function otherPlace(e: PublicArtFacts, trees: PublicArtTrees): string | null {
  const place = named(e.classes, OTHER_PLACE_CLASSES)[0];
  if (!place) return null;
  const answered = e.depicts.length > 0
    || e.classes.some((c) => trees.artwork.has(c) && !trees.fountain.has(c));
  return answered ? null : place;
}

/**
 * Why a candidate only the monuments categories name is still not a monument
 * or memorial (#2171), or nothing: a type rather than one place — the khachkar
 * and the cairn are classes of thousands of items (#2248) — or a ship or its
 * wreck, which no kind holds yet. A vessel the item also types a museum is
 * boarded, and stays.
 */
function filedRefusal(e: PublicArtFacts, filed: FiledAsMonument, trees: PublicArtTrees): AdmissionWhy | null {
  const { classObject, vessel } = filed;
  // `instances` is how many items Wikidata names as instances of the class; 0 where it makes it a subclass of another class (#2248).
  if (classObject) return why('type-not-place', { instances: classObject.instances });
  if (vessel && !e.classes.some((c) => trees.museum.has(c))) return why('no-kind-yet', { label: vessel });
  return null;
}

/**
 * A link of the chain nobody could read (`containment.ts`), when nothing read
 * decided: the place it names may be the museum or the church the work is in,
 * so the work is not taken for one standing outdoors (#1819).
 */
function unreadLink(links: ContainerFact[], what: 'where it stands' | 'whose it is'): HeldElsewhere | null {
  const unread = links.find((c) => c.unknown);
  return unread ? { why: why('container-unread', { item: unread.qid, what }), heldIn: [] } : null;
}

/**
 * The place that makes a work standing in `places` somebody else's, or
 * nothing: a venue, a room or a site, or a link nobody could read.
 */
function placedElsewhere(
  places: ContainerFact[], classes: string[], trees: PublicArtTrees, offered?: ReadonlySet<string>,
): HeldElsewhere | null {
  const venue = heldElsewhere(places, trees);
  // The room and the site are still asked of a work stranded outdoors: a
  // colossal statue in a museum's hall is the hall's.
  if (venue && offered && strandedOutdoors(venue, classes, offered)) return heldElsewhere(places, trees, false);
  return venue ?? unreadLink(places, 'where it stands');
}

/**
 * What holds a cast, or nothing: a museum, a church or a room counts only where
 * `offered` names it or a place around it (ADR-0355 decision 3). The Burghers in
 * the garden of the Norton Simon Museum, which no kind holds, keep their own
 * pin; the ones at the Musée Rodin are the museum's work. A site's part and a
 * place nobody could read hold it all the same.
 */
function castHeldBy(
  places: ContainerFact[], classes: string[], trees: PublicArtTrees, offered?: ReadonlySet<string>,
): HeldElsewhere | null {
  const held = placedElsewhere(places, classes, trees, offered);
  if (!held || !offered || held.why.code !== 'inside-a-venue' || held.heldIn.some((qid) => offered.has(qid))) return held;
  const around = heldElsewhere(places.filter((c) => !c.classes.some((k) => INDOOR_CLASSES[k])), trees, false);
  return around ?? unreadLink(places, 'where it stands');
}

/** What holds each cast of a group of casts, by where it stands; null for a cast with a pin of its own. */
function castHolders(
  casts: { containers: ContainerFact[]; classes?: string[] }[], classes: string[], trees: PublicArtTrees, offered?: ReadonlySet<string>,
): (HeldElsewhere | null)[] {
  // Each cast by its own classes: the group's carry every cast's, and one cast
  // being a colossal statue must not keep another off a museum's grounds.
  return casts.map((cast) => castHeldBy(placesAndOwners(cast.containers, trees).places, cast.classes ?? classes, trees, offered));
}

/**
 * The place or owner that makes a work in one place somebody else's, or
 * nothing: the museum or church it stands in first, then a museum that holds
 * it as an exhibit (`exhibitHeldBy`), then the rest of where it stands, and
 * whose it is only when nothing says where it stands. The Pergamon Altar
 * stands in the Pergamon Museum, which its collection, the Antikensammlung,
 * does not name.
 */
function heldAsOne(
  e: PublicArtFacts, trees: PublicArtTrees, offered?: ReadonlySet<string>,
): HeldElsewhere | null {
  const { places, owners } = placesAndOwners(e.containers, trees);
  const allOwners = [...owners, ...e.collections];
  const placed = places.length ? placedElsewhere(places, e.classes, trees, offered) : null;
  if (placed?.venue) return placed;
  const exhibit = exhibitHeldBy(e, allOwners, trees);
  if (exhibit && !(offered && strandedOutdoors(exhibit, e.classes, offered))) return exhibit;
  if (places.length) return placed;
  return ownedElsewhere(allOwners, trees) ?? unreadLink(allOwners, 'whose it is');
}

/**
 * How a group of casts stands at its casts (#2036): each cast is the whole work
 * (ADR-0145 decision 5), so the group's own containers say nothing — Wikidata
 * places *The Thinker* in Musée Rodin, Strasbourg's museum and Buenos Aires at
 * once. A cast is judged by where it stands, as a work in one place is; whose
 * collection a cast is in is not read. The casts no offered place holds are the
 * kind's (`open`, by position); the held ones are handed to their holders
 * (`held`), and then to the places the group's own statements name, so the
 * museum Wikidata places the group in takes it as its work (ADR-0102) whether
 * or not another cast makes it public art.
 */
function castsStanding(
  e: PublicArtFacts & { casts: NonNullable<PublicArtFacts['casts']> },
  trees: PublicArtTrees, offered?: ReadonlySet<string>,
): { open: number[]; held: HeldElsewhere | null } {
  const holders = castHolders(e.casts, e.classes, trees, offered);
  const open = holders.flatMap((at, i) => (at ? [] : [i]));
  const held = holders.filter((at): at is HeldElsewhere => at !== null);
  if (!held.length) return { open, held: null };
  const own = heldAsOne(e, trees, offered);
  const castsHeld = holders.flatMap((at, i) => (at?.heldIn.some((qid) => !offered || offered.has(qid)) ? [i] : []));
  return {
    open,
    held: {
      // Several holders: the first's reason, with their number; `heldIn` names every one.
      why: held.length === 1 ? held[0].why : { code: held[0].why.code, evidence: { ...held[0].why.evidence, casts: held.length } },
      heldIn: [...new Set([...held.flatMap((h) => h.heldIn), ...(own?.heldIn ?? [])])],
      castsHeld,
    },
  };
}

/**
 * The place or owner that makes the entity somebody else's work, or nothing.
 * A group of casts is somebody else's only when every cast is held, and the
 * refusal names every holder: Musée Rodin, where Wikidata places *The Thinker*,
 * takes it as its work even while the one cast item Wikidata keeps stands at the
 * Kyoto National Museum.
 */
function anothersWork(
  e: PublicArtFacts, trees: PublicArtTrees, offered?: ReadonlySet<string>,
): HeldElsewhere | null {
  if (!e.casts?.length) return heldAsOne(e, trees, offered);
  const { open, held } = castsStanding({ ...e, casts: e.casts }, trees, offered);
  if (open.length || !held) return null;
  return e.casts.length === 1 ? held : { ...held, why: { code: held.why.code, evidence: { ...held.why.evidence, everyCast: true } } };
}

/**
 * A work that stands outdoors on the grounds of a venue no other kind offers a
 * reader stays public art (#1444): refused as the venue's, it would be on no
 * card at all. The Mother Ukraine Monument stands on the hill of a war museum
 * the catalogue holds in no kind. Where any place of the chain is offered, the
 * refusal stands and the kind that offers it takes the work (ADR-0102). What
 * stands outdoors by what it is is a colossal statue or an obelisk
 * (`OUTDOOR_CLASSES`), and a public clock is shown to the street: a sculpture
 * may be in a hall, and the Veiled Christ is; a memorial may be a plaque in a
 * nave.
 */
function strandedOutdoors(held: HeldElsewhere, classes: string[], offered: ReadonlySet<string>): boolean {
  if (!held.venue || held.heldIn.some((qid) => offered.has(qid))) return false;
  return classes.some((c) => OUTDOOR_CLASSES[c] || PUBLIC_CLOCK_CLASSES[c]);
}

/** What an admitted group of casts shows and hands over (#2036): nothing for any other work. */
function castsShown(
  e: PublicArtFacts, trees: PublicArtTrees, offered?: ReadonlySet<string>,
): { openCasts?: number[]; handOver?: HeldElsewhere } {
  if (!e.casts?.length) return {};
  const { open, held } = castsStanding({ ...e, casts: e.casts }, trees, offered);
  // The held casts' own reason: whether the kind then admits the work is the
  // fame line's to say, and the decision words the hand-over by it.
  return { openCasts: open, ...(held ? { handOver: held } : {}) };
}

/**
 * What the entity is, when that refuses it, before whether it is ours: a kill
 * class names the thing better than "no public-art class" would, so it is
 * asked first. Not the museum rule's `kill-list:` prefix: the review page
 * translates that one and explains it as curatorial departments and museum
 * networks, which is nobody's reason for turning down a mausoleum. This form
 * reaches the card as it is.
 */
function whatItIs(e: PublicArtFacts, trees: PublicArtTrees, rule: KindRule, filed: boolean): AdmissionWhy | null {
  if (e.classes.some((c) => trees.worship.has(c))) return why('not-this-kind', { label: 'place of worship' });
  const killed = kills(e, rule, filed);
  // Sorted, so a pin is not asked again because Wikidata sent the classes in another order.
  if (killed.length) return why('not-this-kind', { label: [...killed].sort().join('; ') });
  // A lost or destroyed work is no refusal: its class ends its periods (`workEnd`, #2649).
  return null;
}

/**
 * Why the entity is not of the kind, or nothing: no class of the kind names
 * it — or, where the monuments categories name it in place of a class
 * (`filed`, #2171), it is a type or a vessel rather than one place.
 */
function ofTheKind(e: PublicArtFacts, trees: PublicArtTrees, rule: KindRule, filed?: FiledAsMonument): AdmissionWhy | null {
  if (filed) return filedRefusal(e, filed, trees);
  return rule.admits(e, trees) ? null : why('no-class');
}

/** The refusal of a work another place holds: who holds it, where the reason names somebody, and which of its casts. */
function refusedAsHeld({ why: reason, heldIn, castsHeld }: HeldElsewhere): PublicArtResult {
  if (!heldIn.length) return { pass: false, why: reason };
  return { pass: false, why: reason, heldIn, ...(castsHeld ? { castsHeld } : {}) };
}

/**
 * Whether an entity is of the kind `rule` names, and why not.
 *
 * `offered` is the item ids of the places another kind offers a reader. Given, a
 * work stranded outdoors on a venue none of them is stays this kind's
 * (`strandedOutdoors`); omitted, every venue refusal stands.
 *
 * `filed` is given for a candidate English Wikipedia's monuments categories
 * name and no class of the kind does (#2171): the category answers whether it
 * is of the kind, the place it is before it is a monument and the vetoes of a
 * building, a cemetery and a museum, and lifts the burial kills as a form
 * does. What stays is what the category cannot answer: a place of worship, the
 * other kills — an organisation, an event, a camp, a settlement — a lost
 * work, a type rather than one place, a ship or its wreck, a museum's work,
 * and a place with no point on Earth.
 */
export function publicArtVerdict(
  e: PublicArtFacts, trees: PublicArtTrees, rule: KindRule, offered?: ReadonlySet<string>, filed?: FiledAsMonument,
): PublicArtResult {
  const refused = whatItIs(e, trees, rule, filed !== undefined) ?? ofTheKind(e, trees, rule, filed);
  if (refused) return { pass: false, why: refused };

  if (!e.onEarth) {
    return { pass: false, why: why('off-earth') };
  }

  const place = filed ? null : otherPlace(e, trees);
  if (place) {
    return { pass: false, why: why('no-kind-yet', { label: place }) };
  }

  const another = anothersWork(e, trees, offered);
  if (another) return refusedAsHeld(another);

  // The category answers a building's veto as an artwork class does, and the
  // row says so (`artwork`), so the catalogue check reads the same answer. So
  // does a sculpture garden that is one artist's work, where the kind takes
  // one: it is the artist's work whatever else Wikidata types it. The Tarot
  // Garden is typed a private museum too, and Millesgården an art museum, and
  // each is a garden of its maker's sculpture.
  const answered = filed !== undefined || (rule.oneArtistsGardens && isOneArtistsGarden(e)) || rule.answersVeto(e, trees);
  if (!answered) {
    const vetoed = vetoes(e, trees, rule.memorialLifts);
    if (vetoed.length) {
      return { pass: false, why: why('typed-not-this-kind', { labels: vetoed, unanswered: rule.unanswered.replace(/^not an? /, '') }) };
    }
  }
  // Answered by the kind: an artwork class, a one artist's garden, or a
  // memorial that lifted every veto the place carries.
  const artwork = answered || (rule.memorialLifts && named(e.classes, VETO_CLASSES).length > 0);

  // Number.isFinite, not truthiness: a monument on the equator has a coordinate of 0.
  if (!Number.isFinite(e.lat) || !Number.isFinite(e.lon)) {
    return { pass: false, why: why('no-coordinate') };
  }

  return { pass: true, type: rule.type(e, trees), artwork, ...castsShown(e, trees, offered) };
}
