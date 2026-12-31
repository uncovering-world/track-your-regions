/**
 * Famous people's markers (source 14, ADR-0277), which fill the kind Famous
 * people's places (ADR-0281). A plaque where Franz Kafka was born is little known
 * itself and usually has no Wikidata item, so a rule that asks how famous a
 * place is never meets it. This source admits it on the person's fame, where
 * its inscription says the place was part of their life, and names it by what
 * happened there (`lifePlace.ts`): "Franz Kafka: born here".
 *
 * A run computes the whole membership again: the listed people
 * (`famousPeople/people.ts`), the markers of the OpenStreetMap layer that name
 * them (`candidates.ts`), what each inscription says (`reading.ts`), what the
 * photos kept of Commons say beside a marker the map gives no words of
 * (`photoStore.ts`, `photoLives.ts`, ADR-0294), one marker per person within 150 m (`choice.ts`),
 * and what each person did there, for its name, its type and its card
 * (`acts.ts`). A place where the person only studied is none (`studies.ts`).
 * What it does not choose leaves by the ordinary sweep (ADR-0024), with why
 * the rule left it out (`whyOut.ts`, #3887), except a held
 * marker it could not read, which stands (`FetchResult.unread`).
 *
 * The address the layer's build read for each marker (`address.ts`, ADR-0309)
 * is written on its record once the place is (ADR-0312). It is no change of the
 * place in the run's report, as who a person was is not.
 *
 * Without the lists, without a layer, or with a layer that names nobody listed
 * the run fails by that name before it writes or removes anything.
 *
 * Who each person was, and the article the card links their name to, come from
 * the kept copies of Wikidata and English Wikipedia (`places/whoTheyWere.ts`).
 *
 * It runs alone, never in the place pass: it asks Wikidata nothing.
 */

import { pool } from '../../../db/index.js';
import { admissionPinnedSql, membershipAdmittedSql, sourcePlacesSql } from '../../../db/membership.js';
import { writeRecordAddress, type AddressSaid } from '../../../db/recordAddressWriter.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { readFamousPeople } from '../../famousPeople/people.js';
import { creditsForRun } from '../commonsCredits.js';
import { readStoredCredits, type ImageCredit, type StoredCredit } from '../imageCredit.js';
import { upsertExperienceRecord } from '../experienceUpsert.js';
import type { FetchResult, ProcessItemResult, SyncRunContext, SyncServiceConfig } from '../syncContract.js';
import { orchestrateSync } from '../syncOrchestrator.js';
import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { typeValues } from '@tyr/shared/placeTypes';
import {
  lifeOf, lifePlaceName, LIFE_HOMES_SOURCE_ID, LIFE_MARKERS_SOURCE_ID, MAP_SUBJECT, type CommemoratedSubject, type Commemorates,
} from '@tyr/shared/commemorates';
import type { LifeMarkersTally, SyncProgress, SyncRunOptions } from '../types.js';
import type { ActsReading } from '../../jev/actsQuestion.js';
import { readActs } from './acts.js';
import { addressesOf } from './addressStore.js';
import { databaseActs } from './actsStore.js';
import { pairKey } from './pairs.js';
import { readLifeMarkers, type LifeMarker } from './candidates.js';
import { chooseMarkers, type Beside, type ChosenMarker, type Held, type PhotoWords } from './choice.js';
import { placesOfSource, type JoinMarkers } from './houses.js';
import { heldLifePlace, livesAfter, madeOf } from './lifePlace.js';
import { namesOfPeople } from './personNames.js';
import { photoWord } from './photoLives.js';
import { needCommonsCopy, photosBeside } from './photoStore.js';
import { pictureOf } from './picture.js';
import { creditedPicture, NO_PLACE_PHOTOS, photosOfPlaces, placePhotosTally, type PlacePhotos } from './placePhotos.js';
import { refreshPortraits } from '../places/personPortraits.js';
import { whoTheyWere, type WhoTheyWere } from '../places/whoTheyWere.js';
import { readPairs, type ReadOptions } from './reading.js';
import { databaseReadings } from './readingStore.js';
import { chooseWithoutStudies, studiedOnly, type ChosenWithoutStudies, type Studied } from './studies.js';
import { whyMarkersOut } from './whyOut.js';

const LOG_PREFIX = '[Famous People\'s Markers Sync]';

const TYPES = typeValues('famous-peoples-places');

/** How the source holds the markers it knows: those it admits, and those a curator refused. */
async function heldMarkers(): Promise<Map<string, Held>> {
  const { rows } = await pool.query<{ external_id: string; admitted: boolean }>(
    `SELECT m.external_id, ${membershipAdmittedSql('m')} AS admitted
       FROM ${sourcePlacesSql('e', 'm')}
      WHERE m.source_id = $1 AND (${membershipAdmittedSql('m')} OR ${admissionPinnedSql('m')})`,
    [LIFE_MARKERS_SOURCE_ID],
  );
  return new Map(rows.map(row => [row.external_id, row.admitted ? 'admitted' : 'refused-by-curator']));
}

/** The markers of the layer in place that name a listed person, and the instant the layer is current to. */
export async function markersOfTheLayer(): Promise<{ markers: LifeMarker[]; currentTo: string }> {
  const people = readFamousPeople();
  const layer = await layerState();
  if (!layer) throw new Error('No OpenStreetMap layer is held: build it under Public Dumps, then start this sync again');
  const markers = await readLifeMarkers(people);
  if (markers.length === 0) throw new Error('The OpenStreetMap layer in place holds no marker that names a listed person');
  return { markers, currentTo: layer.currentTo.toISOString() };
}

/**
 * What the photos beside each marker with no words say of its people. A marker
 * the copy was not looked through for is missing, and so is one that names somebody the
 * kept copies hold no name of, where nothing was found: neither is a no.
 */
async function photoWordsOf(markers: readonly LifeMarker[]): Promise<PhotoWords> {
  const silent = markers.filter(({ inscription }) => inscription === null);
  const beside = await photosBeside(silent);
  const names = await namesOfPeople(silent.flatMap(({ people }) => people));
  return new Map(silent.flatMap(({ ref, people }) => {
    const photos = beside.get(ref);
    if (!photos) return [];
    const word = photoWord(people, photos, names);
    return word || people.every(({ wikidata }) => names.has(wikidata)) ? [[ref, word] as const] : [];
  }));
}

/** What a run chooses of the layer's markers, and why any is unread. */
export async function chooseFrom(
  markers: readonly LifeMarker[], held: ReadonlyMap<string, Held>, options: ReadOptions,
  beside: Beside, studiesOf: Parameters<typeof chooseWithoutStudies>[2],
): Promise<ChosenWithoutStudies & Pick<LifeMarkersTally, 'why'>> {
  const pairs = markers.flatMap(({ inscription, people }) =>
    (inscription === null ? [] : people.map(person => ({ person: person.wikidata, name: person.name, inscription }))));
  const { byPair, why } = await readPairs(pairs, options);
  return { ...await chooseWithoutStudies(markers, left => chooseMarkers(left, byPair, held, beside), studiesOf), why };
}

/** What a run holds between its fetch and its writes. */
interface RunState {
  /** The instant the layer read is current to. */
  currentTo: string;
  /** The photos of the copy given the markers whose object names no picture. */
  photos: PlacePhotos;
  credits: Map<string, ImageCredit>;
  stored: Map<string, StoredCredit>;
  /** What was read of each person at each marker, by `pairKey`. */
  acts: Map<string, ActsReading>;
  /** Why anything of that was left unread. */
  actsWhy: LifeMarkersTally['actsWhy'];
  /** Who each person was and their article, by item. */
  who: ReadonlyMap<string, WhoTheyWere>;
  /** The address of each marker the layer's build looked at, by its object: null where the map gives none. */
  addresses: ReadonlyMap<string, AddressSaid | null>;
}

/** The lives of one marker whose acts Jev was asked and did not answer. */
const unreadActs = ({ marker, lives, photo }: ChosenMarker, { acts }: Pick<RunState, 'acts'>): number =>
  (photo === undefined ? lives.filter(({ person }) => !acts.has(pairKey(person.wikidata, marker.inscription ?? ''))).length : 0);

/** What was not read of what the chosen markers' people did there, for the closing line. */
function actsTally(state: RunState, chosen: readonly ChosenMarker[]): Pick<LifeMarkersTally, 'actsUnread' | 'actsWhy'> {
  const actsUnread = chosen.reduce((sum, each) => sum + unreadActs(each, state), 0);
  return { actsUnread, actsWhy: actsUnread === 0 ? null : state.actsWhy };
}

/**
 * Of the markers a run would choose, those where the people only studied
 * (ADR-0294 decision 6), once what each did there is read. A curator's own word
 * on the acts, and the acts a held place keeps, are weighed as the write weighs them.
 */
async function studiesAmong(state: RunState, chosen: readonly ChosenMarker[], progress: SyncProgress): Promise<Studied> {
  const { byPair, why } = await readActs(chosen.filter(each => unreadActs(each, state) > 0), {
    store: databaseActs,
    isCancelled: () => progress.cancel,
    onAsked: (asked, of) => { progress.statusMessage = `Reading what each person did there: ${asked} of ${of}`; },
  });
  for (const [pair, read] of byPair) state.acts.set(pair, read);
  state.actsWhy ??= why;
  const studies = new Map<string, readonly string[]>();
  for (const each of chosen) {
    const read: Commemorates = { via: MAP_SUBJECT, subjects: subjectsOf(each, state) };
    const lives = livesAfter(await heldLifePlace(pool, { sourceId: LIFE_MARKERS_SOURCE_ID, ref: each.marker.ref }), read);
    if (studiedOnly(lives)) studies.set(each.marker.ref, lives.map(({ label }) => label));
  }
  return studies;
}

async function fetchMarkers(state: RunState, progress: SyncProgress, joinMarkers: JoinMarkers): Promise<FetchResult<ChosenMarker>> {
  await needCommonsCopy();
  progress.statusMessage = 'Reading the markers of famous people from the OpenStreetMap layer...';
  const { markers, currentTo } = await markersOfTheLayer();
  const photos = await photoWordsOf(markers);
  if (progress.cancel) throw new Error('Sync cancelled');
  const houses = await placesOfSource(LIFE_HOMES_SOURCE_ID);
  const places = await placesOfSource(LIFE_MARKERS_SOURCE_ID);
  // A preview joins nothing, and shows the marker of a house as leaving.
  if (!progress.dryRun) await joinMarkers(houses.filter(({ admitted }) => admitted), places, progress.logId);
  const apart = new Map(places.map(({ externalId, apartFrom }) => [externalId, apartFrom]));
  const { chosen, left, standing, waiting, photosWaiting, silent, studied, why } = await chooseFrom(markers, await heldMarkers(), {
    store: databaseReadings,
    isCancelled: () => progress.cancel,
    onAsked: (asked, of) => { progress.statusMessage = `Reading what the markers say of each person: ${asked} of ${of}`; },
  }, { photos, houses, apart }, candidates => studiesAmong(state, candidates, progress));
  if (progress.cancel) throw new Error('Sync cancelled');
  state.who = await whoTheyWere(chosen.flatMap(({ lives }) => lives.map(({ person }) => person.wikidata)));
  const photosStanding = standing.filter(({ inscription }) => inscription === null).length;
  state.photos = await photosOfPlaces(LIFE_MARKERS_SOURCE_ID, chosen.filter(({ imageUrl }) => imageUrl === null)
    .map(({ marker: { ref, lon, lat }, lives }) => ({ ref, lon, lat, people: lives.map(({ person }) => person.wikidata) })));
  state.stored = await readStoredCredits(LIFE_MARKERS_SOURCE_ID);
  state.credits = await creditsForRun(chosen.map(each => pictureFor(each, state).imageUrl), progress);
  progress.lifeMarkers = {
    silent, fromPhotos: chosen.filter(({ photo }) => photo !== undefined).length, photosStanding, photosWaiting, studied: studied.size,
    standing: standing.length - photosStanding, waiting, why, ...actsTally(state, chosen),
    photos: placePhotosTally(state.photos, state.credits, state.stored),
  };
  state.currentTo = currentTo;
  state.addresses = await addressesOf(chosen.map(({ marker }) => marker));
  return {
    items: chosen,
    fetchedCount: markers.length,
    typeVocabulary: TYPES,
    unread: standing.map(marker => ({ externalId: marker.ref, name: marker.people.map(({ name }) => name).join(' and ') })),
    whyOut: rows => whyMarkersOut(rows, { markers, left, studied }),
  };
}

/** Why the rule admits a marker (ADR-0277): the people whose life it marks, and the world list where any of them is on it. */
export function admittedFor({ lives }: Pick<ChosenMarker, 'lives'>): AdmissionWhy {
  return why('famous-life', {
    list: lives.some(({ person }) => person.list === 'world') ? 'world' : 'local',
    people: lives.map(({ person }) => person.wikidata),
  });
}

/**
 * The people whose life the marker marks, each with what the inscription, or
 * the photo beside a marker with no words, says they did there, who they were
 * and their article; one of whom any of these was not read says nothing of it,
 * so the line keeps what it holds.
 */
export function subjectsOf(
  { marker, lives }: Pick<ChosenMarker, 'marker' | 'lives'>, { acts, who }: Pick<RunState, 'acts' | 'who'>,
): CommemoratedSubject[] {
  return lives.map(({ person, filedAs }) => {
    const read = filedAs ? { acts: filedAs } : acts.get(pairKey(person.wikidata, marker.inscription ?? ''));
    const { articleUrl = null, description } = who.get(person.wikidata) ?? {};
    return {
      item: person.wikidata, label: person.name, articleUrl, readFrom: filedAs ? 'photo' : 'map-tag', ...(description ? { description } : {}), ...(read ? lifeOf(read) : {}),
    };
  });
}

/**
 * The marker's picture, and the photo of the copy it is, where it is one: the
 * file its object names comes first, then the photo that says what happened
 * there (ADR-0294), then one that names the person (`placePhotos.ts`).
 */
export function pictureFor(
  { marker, photo, imageUrl }: Pick<ChosenMarker, 'marker' | 'photo' | 'imageUrl'>, { photos }: Pick<RunState, 'photos'>,
): { imageUrl: string | null; photo: string | null } {
  if (imageUrl !== null) return { imageUrl, photo: pictureOf(marker) === null ? photo ?? null : null };
  const given = photos.byRef.get(marker.ref);
  return given ? { imageUrl: given.imageUrl, photo: given.file } : { imageUrl: null, photo: null };
}

async function writeMarker(state: RunState, chosen: ChosenMarker, context: SyncRunContext): Promise<ProcessItemResult> {
  const { marker } = chosen;
  const commemorates: Commemorates = { via: MAP_SUBJECT, subjects: subjectsOf(chosen, state) };
  const held = await heldLifePlace(pool, { sourceId: LIFE_MARKERS_SOURCE_ID, ref: marker.ref });
  // A chosen marker marks somebody's life, so it is always made something.
  const { name, nameLocal, type, types } = madeOf(held, livesAfter(held, commemorates))!;
  const picture = pictureFor(chosen, state);
  const { imageUrl, credit } = creditedPicture(picture, state.credits, state.stored.get(marker.ref));
  const { experienceId, changeSet, nameSnapshot, returnedFromMissing, groundMoved } = await upsertExperienceRecord({
    sourceId: LIFE_MARKERS_SOURCE_ID,
    externalId: marker.ref,
    name,
    nameLocal,
    subtitle: null,
    description: null,
    type,
    typeVocabulary: TYPES,
    tags: ['outdoor', ...types],
    lon: marker.lon,
    lat: marker.lat,
    imageUrl,
    admissionWhy: admittedFor(chosen),
    metadata: {
      // The object the marker was read from, the tag, the door and the day (ADR-0059 decision 2).
      // Its own key: `osm` is what the map said of a place's outline, and goes with the outline (ADR-0146).
      markerObject: {
        object: marker.ref, tag: 'historic=memorial', readAt: state.currentTo, door: 'local', ...(chosen.photo === undefined ? {} : { photo: chosen.photo }),
      },
      ...(marker.inscription === null ? {} : { inscription: marker.inscription }),
      ...credit,
    },
    subjects: { commemorates, depicts: null },
    ruleReads: imageUrl !== null && picture.photo ? { photo: picture.photo } : null,
  }, { dryRun: context.dryRun, syncLogId: context.syncLogId, lifetimes: context.lifetimes, readAt: context.readAt });
  if (!context.dryRun) {
    if (groundMoved) context.onLocationsChanged(experienceId);
    const address = state.addresses.get(marker.ref);
    if (address !== undefined) await writeRecordAddress(pool, { sourceId: LIFE_MARKERS_SOURCE_ID, externalId: marker.ref, origin: 'osm' }, address);
  }
  return { outcome: changeSet.changeType, experienceId: experienceId || null, nameSnapshot, changeSet, returnedFromMissing };
}

/** The source's run, as the orchestrator takes it. */
export function lifeMarkersSource(joinMarkers: JoinMarkers): SyncServiceConfig<ChosenMarker> {
  const state: RunState = {
    currentTo: '', photos: NO_PLACE_PHOTOS, credits: new Map(), stored: new Map(), acts: new Map(), actsWhy: null, who: new Map(), addresses: new Map(),
  };
  return {
    sourceId: LIFE_MARKERS_SOURCE_ID,
    logPrefix: LOG_PREFIX,
    // The rule chooses among the layer's markers, so one it no longer names has left the rule, not the ground.
    sourceCompleteness: 'ranked',
    recomputesMembership: true,
    fetchItems: progress => fetchMarkers(state, progress, joinMarkers),
    processItem: (chosen, _progress, context) => writeMarker(state, chosen, context),
    afterItems: refreshPortraits,
    getItemName: chosen => lifePlaceName(subjectsOf(chosen, state)) ?? chosen.marker.ref,
    getItemId: ({ marker }) => marker.ref,
  };
}

/** Run Famous people's markers, as the admin panel starts it, handing it the joining of a marker with its house. */
export async function syncLifeMarkers(triggeredBy: number | null, options: SyncRunOptions, joinMarkers: JoinMarkers): Promise<void> {
  await orchestrateSync(lifeMarkersSource(joinMarkers), triggeredBy, options);
}
