/**
 * The open place, in the whole of the panel (ADR-0314): its name, the traveller's own tick and
 * what a curator may do at the top, then its picture and everything the catalogue says of it.
 *
 * The head is drawn at once from the list's row. The rest waits for the reads that decide its
 * height (`useExperienceCardReady`), so it arrives whole and nothing on the page moves after it.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Box,
  Typography,
  Chip,
  Alert,
  Skeleton,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { cardImageUrl, isImageSettled, preloadedSize, type PictureSize } from '../../utils/imagePreload';
import { useExperienceCardReady } from '../../hooks/useExperienceCardReady';
import { inDangerLabel } from '../../utils/dangerLabel';
import { useAuth } from '../../hooks/useAuth';
import {
  type Experience,
  type ExperienceDetail,
  type PersonPortrait,
  type ExperienceLocation,
  type ExperienceTreasure,
} from '../../api/experiences';
import type { VisitedStatus } from '@tyr/shared/visits';
import {
  cardListsPlaces, cardPlacesQuery, experienceContentsQuery, experienceDetailsQuery, siteFindsQuery,
} from '../../api/experienceCardQueries';
import { ImageCreditLine } from '../shared/ImageCreditLine';
import { ReadFailedNote } from '../shared/ReadFailedNote';
import { PlaceMapCredit } from '../shared/PlaceMapCredit';
import { AddressLine } from '../shared/AddressLine';
import { CommemoratesLine } from '../shared/CommemoratesLine';
import { MarkedLives } from '../shared/MarkedLives';
import { KnownWorldwideChip } from '../shared/KnownWorldwideChip';
import { DescriptionText } from '../shared/DescriptionText';
import { DatesLine } from '../shared/DatesLine';
import { PastSitesLine, seenYears } from '../shared/PastSitesLine';
import { useSeeInYear } from '../ExperienceList/useSeeInYear';
import { InscribedLine } from '../shared/InscribedLine';
import { MakersList } from '../shared/MakersList';
import { OpeningMarksLine } from '../shared/OpeningMarks';
import { OtherRegionsLine } from '../shared/OtherRegionsLine';
import { PartOfLine } from '../shared/PartOfLine';
import { LiesWithinLines } from '../shared/LiesWithinLines';
import { ReplacementLines } from '../shared/ReplacementLines';
import { PlaceLinks } from '../shared/PlaceLinks';
import { descriptionBeyondSubtitle } from '../shared/PlaceSubtitle';
import { PlaceTitle } from '../shared/PlaceTitle';
import { cardSubtitleOf } from '../shared/lifeWords';
import { NewChip } from '../shared/NewChip';
import { NoLongerChip } from '../shared/NoLongerChip';
import { OpeningMarks } from '../shared/OpeningMarks';
import { NO_TICK_BEFORE_1900 } from '../shared/noLongerWords';
import type { SectionMark } from '../shared/sectionMarks';
import { WholeVisitAsk } from '../shared/WholeVisitAsk';
import { OpenInMapsLink } from '../shared/OpenInMapsLink';
import { ApproximateLocationNote } from '../shared/ApproximateLocationNote';
import { NoPlaceShownNote } from '../shared/NoPlaceShownNote';
import type { Reasoned } from '../shared/reasonList';
import type { REGION_REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';
import { ArtworksList } from '../ExperienceList/ArtworksList';
import { SiteFinds } from '../shared/SiteFinds';
import { PersonPictures } from './PersonPictures';
import { PlaceActions } from './PlaceActions';
import { placePersonOf, type PlacePerson } from '../shared/placePerson';
import { cardVisitCount, progressInRow } from '../shared/visitWords';
import { CastGroupLine } from '../shared/CastGroupNote';
import { PlaceSidesOnCard } from '../shared/PlaceSidesOnCard';
import { LazyTripsSection, LazyVisitDateLine } from '../shared/lazyVisitTrips';
import { useVisitedExperiences } from '../../hooks/useVisitedExperiences';
import { CardLocationList } from '../ExperienceList/CardLocationList';
import type { LocationRowData } from '../ExperienceList/LocationRow';
import { kindWordsOf } from './kindWords';
import { cardAsksFinds, nameInKind } from '../../utils/placeKinds';
import { pictureEdge } from '../../theme/pictureEdge';

export interface PlacePageProps {
  experience: Experience;
  /** Its line and picture are still being read, as for a row a long list sent without them (ADR-0342). */
  cardWaits?: boolean;
  locations?: ExperienceLocation[];
  /** The batch settled — an in-region count derived from `locations` is meaningful. */
  locationsResolved: boolean;
  isLocationVisited: (locationId: number) => boolean;
  locationRefs: React.MutableRefObject<Map<number, HTMLElement>>;
  showCheckbox: boolean;
  /** The world view whose regions the card asks which side of a place in two of them (#2892); undefined for none. */
  sidesIn?: number;
  /** The region the list is of, which the card's list of places is read about (`cardPlacesQuery`, #657). */
  regionId?: number | null;
  /** Tick the place itself, or take its own tick back (#2120). */
  onTogglePlace: (experienceId: number, tick: boolean) => void;
  /** What ended, on a place of its kind's section (ADR-0217 decision 7): said by its name, with no tick where it ended before visits can be recorded. */
  mark?: SectionMark;
  /** Mark or unmark a whole's places in the region (#2120). */
  onToggleAllLocations: (experienceId: number, markAsVisited: boolean) => void;
  /** A visit write is on its way, as the row's controls know it. */
  visitWritePending?: boolean;
  onLocationVisitedToggle: (locationId: number, isVisited: boolean) => void;
  onLocationHover: (locationId: number | null) => void;
  onCurate?: () => void;
  /** Open one of the places listed below on a card of its own (#1271). */
  onOpenPlace?: (pointId: number, pointName: string) => void;
  /** A curator's way into correcting one of the places listed below. */
  onCorrectPlace?: (location: LocationRowData) => void;
  /** And into correcting one of the works, which is the same rule one level over (#731). */
  onCorrectWork?: (work: ExperienceTreasure) => void;
  onUnreject?: () => void;
  /** Take a rejected place out of the region, saying why (#863). */
  onRemoveFromRegion?: (why: Reasoned<typeof REGION_REFUSAL_REASON_CODES>) => void;
  isRejected?: boolean;
}

export function PlacePage({
  experience,
  cardWaits = false,
  locations,
  locationsResolved,
  isLocationVisited,
  locationRefs,
  showCheckbox,
  sidesIn,
  regionId = null,
  onTogglePlace,
  onToggleAllLocations,
  visitWritePending = false,
  onLocationVisitedToggle,
  onLocationHover,
  onCurate,
  onOpenPlace,
  onCorrectPlace,
  onCorrectWork,
  onUnreject,
  onRemoveFromRegion,
  isRejected,
  mark,
}: PlacePageProps) {
  const { isAuthenticated } = useAuth();
  // Whoever opened the place, by a tile, a pin or a link, lands on its name (#644).
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, [experience.id]);

  // The reads the page waits for are `useExperienceCardReady`'s, by the same keys.
  const detailsQuery = useQuery(experienceDetailsQuery(experience.id));
  const details = detailsQuery.data;
  const seeInYear = useSeeInYear(experience.id, seenYears(details));
  // The paragraph is the place's own read's, which the card waited for (#657).
  const description = descriptionBeyondSubtitle(details ?? {});
  const { data: contentsData } = useQuery(experienceContentsQuery(experience.id));
  // The third, for a site (#894) or a place a curator linked finds to (#2242):
  // the finds of the place and where they are shown. Decided off the row,
  // before any read, and waited on by the same gate (`cardAsksFinds`), so the
  // list is in the card the frame it opens.
  const { data: findsData } = useQuery({
    ...siteFindsQuery(experience.id),
    enabled: cardAsksFinds(experience),
  });

  // Use batch locations from parent + global isLocationVisited
  const totalLocations = locations?.length ?? (experience.location_count ?? 0);
  // A whole lists its places even where it shows one, since they are what a
  // traveller ticks it by (#2120).
  const listsPlaces = cardListsPlaces(experience, locations);
  // What the list writes beside each pin, which the region's batch leaves out:
  // the object's own read of its places, waited on by the same gate (#657).
  const placesQuery = useQuery({ ...cardPlacesQuery(experience.id, regionId), enabled: listsPlaces });
  const placesData = placesQuery.data;

  // One stable callback for every row's ref, so a memoised row is not
  // invalidated by a fresh closure on each render.
  const registerLocationRef = useCallback((locationId: number, element: HTMLElement | null) => {
    if (element) locationRefs.current.set(locationId, element);
    else locationRefs.current.delete(locationId);
  }, [locationRefs]);

  // Build location display data with visited + in_region info from shared data,
  // and what the card's own read writes beside each pin.
  const locationsWithRegionInfo = useMemo(() => {
    if (!locations || locations.length === 0) return [];
    const written = new Map((placesData?.locations ?? []).map(place => [place.id, place]));
    return locations.map(loc => ({
      id: loc.id,
      name: loc.name,
      externalRef: loc.external_ref,
      longitude: loc.longitude,
      latitude: loc.latitude,
      curatedFields: written.get(loc.id)?.curated_fields ?? [],
      approximate: loc.approximate,
      hasPicture: Boolean(loc.image_url),
      articleUrl: written.get(loc.id)?.wikipedia_url ?? null,
      isVisited: isLocationVisited(loc.id),
      inRegion: loc.in_region,
      // Unread, not unplaced, where the card's read of its places failed (#657).
      regionPath: placesData ? (written.get(loc.id)?.region_path ?? null) : undefined,
    }));
  }, [locations, placesData, isLocationVisited]);

  const onlyPoint = totalLocations === 1 ? locationsWithRegionInfo[0] ?? null : null;

  // Split into in-region and out-of-region
  const inRegionLocs = useMemo(
    () => locationsWithRegionInfo.filter(l => l.inRegion),
    [locationsWithRegionInfo],
  );
  const outOfRegionLocs = useMemo(
    () => locationsWithRegionInfo.filter(l => !l.inRegion),
    [locationsWithRegionInfo],
  );
  // Count in-region locations
  const inRegionCount = inRegionLocs.length;
  const inRegionVisitedCount = inRegionLocs.filter(l => l.isVisited).length;

  // The place's own state, the one read its row draws from too (#2120).
  const visitedLocations = locationsWithRegionInfo.filter(l => l.isVisited).length;
  const visits = useVisitedExperiences();
  const visitedStatus: VisitedStatus = visits.visitedStatusOf(experience.id);
  // The count its row shows, a whole's over its leaves (ADR-0206).
  const visitCount = cardVisitCount(
    experience, progressInRow(experience, visits), { visited: visitedLocations, total: totalLocations },
  );

  const ready = useExperienceCardReady(
    experience.id, experience.image_url, true, locationsResolved, cardAsksFinds(experience), listsPlaces ? regionId : undefined, cardWaits,
  );
  const detailsFailed = detailsQuery.isError;
  const placesFailed = listsPlaces && placesQuery.isError;

  // A whole's places in this region, marked or unmarked together; its places
  // elsewhere are left alone (#2120). The write marks today's places, so a page
  // of a past year that leaves some of them out marks each by itself (#3775).
  const inRegionActions = experience.has_parts && !experience.cast_group && !experience.later_parts
    ? {
      onMarkAllInRegion: () => onToggleAllLocations(experience.id, true),
      onUnmarkAllInRegion: () => onToggleAllLocations(experience.id, false),
    }
    : {};

  const { showsOnlyPerson, ...leading } = useLeadingFace(experience.name, details);
  const kindWords = kindWordsOf(experience);
  // A place of several kinds stands under none of them here, and a curator's rejected one under none at all.
  const shownName = nameInKind(experience, isRejected || (experience.kinds?.length ?? 0) > 1);
  const subtitle = cardSubtitleOf(experience);
  const canTick = isAuthenticated && showCheckbox && (!mark || mark.tickable);
  const partsHere = locationsResolved && !experience.cast_group ? partsHereWords(inRegionCount, totalLocations) : null;

  return (
    <Box component="article" data-place-page="" sx={{ px: { xs: 2, sm: 3 }, pb: 3 }}>
      <Typography ref={titleRef} variant="h4" component="h2" tabIndex={-1} sx={{ outline: 'none', overflowWrap: 'anywhere', textWrap: 'balance' }}>
        <PlaceTitle name={shownName} />
      </Typography>
      {subtitle && <Typography color="text.secondary" sx={{ mt: 0.5 }}>{subtitle}</Typography>}
      {/* Its room is kept while it is read, so what is under it stays where it is. A place without a line says `null`. */}
      {cardWaits && experience.subtitle === undefined && !subtitle && <Typography aria-hidden sx={{ mt: 0.5 }}>{'\u00a0'}</Typography>}
      <Marks>
        {mark && <NoLongerChip mark={mark} kindId={experience.kind_id} kindName={experience.kind_name} />}
        <OpeningMarks closure={experience.closure} season={experience.season} ruin={experience.ruin} secular={experience.secular} />
        {experience.in_danger && <Chip label={inDangerLabel(experience.danger_since)} size="small" color="error" variant="outlined" />}
        <KnownWorldwideChip place={experience} on="card" />
        {experience.is_new && <NewChip />}
      </Marks>
      {/* Rejection reason (when viewing rejected item) */}
      {isRejected && experience.rejection_reason && (
        <Alert severity="warning" sx={{ mt: 1.5, py: 0 }} variant="outlined">Rejected: {experience.rejection_reason}</Alert>
      )}

      <PlaceActions
        experience={experience}
        shownName={shownName}
        canTick={canTick}
        listsPlaces={listsPlaces}
        locationsResolved={locationsResolved}
        details={details}
        visitCount={visitCount}
        visitWritePending={visitWritePending}
        onTogglePlace={onTogglePlace}
        onCurate={onCurate}
        onUnreject={isRejected ? onUnreject : undefined}
        onRemoveFromRegion={isRejected ? onRemoveFromRegion : undefined}
      />
      {mark && !mark.tickable && isAuthenticated && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{NO_TICK_BEFORE_1900}</Typography>
      )}
      {canTick && <LazyVisitDateLine at={experience.id} />}
      {/* Which places, after "Visited, not sure which part" (#2121). */}
      {canTick && experience.has_parts && <WholeVisitAsk experienceId={experience.id} />}

      {!ready ? <BodyOnItsWay /> : (
      <Box sx={{ mt: 2.5 }}>
      <PlacePictures key={experience.id} {...leading} place={experience} name={shownName} waits={cardWaits} />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        {[kindWords, partsHere].filter(Boolean).map(line => <Box component="span" key={line} sx={{ display: 'block' }}>{line}</Box>)}
      </Typography>

      {/* A failed read is said, never drawn as a place with nothing to say (#657). */}
      {detailsFailed && (
        <ReadFailedNote onRetry={() => { void detailsQuery.refetch(); }}>
          This place&apos;s details did not load, so its description, dates and links are missing here.
        </ReadFailedNote>
      )}

      <AddressLine place={experience} details={details} />
      {/* A whole's list of places says it for each of them. */}
      {!listsPlaces && <OtherRegionsLine place={experience} regions={details?.regions} />}

      {/* When it stood, and when it opened and closed as what its kind holds (#2649). */}
      <OpeningMarksLine row={experience} details={details} />
      <DatesLine details={details} />
      {/* What stands where it stood, and what stood where it stands (#3022). */}
      <ReplacementLines details={details} />
      <PastSitesLine details={details} onSeeIn={seeInYear.seeIn} canSeeIn={seeInYear.canSeeIn} />
      {/* Who made it, in what role (#2651). */}
      <MakersList details={details} />
      {/* A work cast more than once says where it stands, to every reader (ADR-0232 decision 4). */}
      {experience.cast_group && <CastGroupLine details={details} places={experience.leaf_count} />}

      {/* The paragraph; the one-line description stands under the name. */}
      <DescriptionText text={description} source={details?.description_source} adapted={details?.description_adapted} />
      {/* The whole it is a part of, and how many places that is (#2118). */}
      <PartOfLine partOf={details?.part_of} />
      {/* What it stands in, and what stands in it (#2125). */}
      <LiesWithinLines details={details} />

      {/* When it joined the World Heritage List, a site or a part of one (#3560). */}
      <InscribedLine details={details} />

      {/* Whom or what it commemorates (#2144), and the people and figures the
          work shows (#2404, #2436), from the same detail read. On a famous
          person's marker, what happened there and what the marker says. */}
      <MarkedLives details={details} faceAbove={showsOnlyPerson} />
      <CommemoratesLine subjects={details?.depicts} word="Depicts" />

      {/* How much ground it covers, and whose map says so, or the map's credit
          alone on a place read from it (ADR-0059). */}
      <PlaceMapCredit details={details} />

      {/* The place's pages, in words, on a line of their own (#1190). */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1, ml: -0.5, '&:empty': { display: 'none' } }}>
        <PlaceLinks metadata={details?.metadata} websites={details?.websites} />
        {/* A place of one point goes to a maps app from here; a place of several,
            from each place's row (#1194). */}
        {onlyPoint && <OpenInMapsLink point={onlyPoint} label={experience.name} />}
      </Box>
      {/* Where the maps link leads only roughly, the card says so (#1912). */}
      <ApproximateLocationNote reason={onlyPoint?.approximate} />
      {/* A whole with no place on the map yet, which the map cannot show (#2122). */}
      <NoPlaceShownNote place={experience} />

      {/* What comes from this site and where a traveller sees it — a site's
          counterpart of the works list below, which a site never has. */}
      {findsData && findsData.finds.length > 0 && (
        <SiteFinds finds={findsData.finds} />
      )}

      {/* Artworks / Contents list, there too where its only works left it (#2622) */}
      {contentsData && (contentsData.treasures.length > 0 || contentsData.noLonger.length > 0) && (
        <ArtworksList
          contents={contentsData.treasures}
          total={contentsData.total}
          noLonger={contentsData.noLonger}
          experienceId={experience.id}
          placeKinds={experience.kinds}
          onCorrect={onCorrectWork}
        />
      )}

      {/* Multi-location list, still drawn from the region's batch where its own read failed */}
      {placesFailed && (
        <ReadFailedNote onRetry={() => { void placesQuery.refetch(); }}>
          The regions and articles of its places did not load, so they are not shown here.
        </ReadFailedNote>
      )}
      {listsPlaces && locationsWithRegionInfo.length > 0 && (
        <CardLocationList
          experienceId={experience.id}
          objectName={experience.name}
          inRegionLocs={inRegionLocs}
          outOfRegionLocs={outOfRegionLocs}
          showCheckbox={showCheckbox}
          isAuthenticated={isAuthenticated}
          inRegionVisitedCount={inRegionVisitedCount}
          castGroup={experience.cast_group ? { seen: visitedStatus === 'visited', museums: details?.cast_museums } : undefined}
          {...inRegionActions}
          visitWritePending={visitWritePending}
          onLocationHover={onLocationHover}
          onLocationVisitedToggle={onLocationVisitedToggle}
          registerRef={registerLocationRef}
          onOpen={onOpenPlace}
          onCorrect={onCorrectPlace}
        />
      )}

      {/* Which side of a place in two regions the traveller was on (#2892), above its trips. */}
      {canTick && <PlaceSidesOnCard placeId={experience.id} worldViewId={sidesIn} />}
      {/* The trips of the traveller's own visit, newest first, each with its date (#2120). */}
      {canTick && <LazyTripsSection visitOf={{ of: 'place', id: experience.id }} />}
      </Box>
      )}
    </Box>
  );
}

/** How many of a place's parts stand in the region, where some do not. */
function partsHereWords(here: number, all: number): string | null {
  if (all <= 1 || here >= all) return null;
  return `${here} of its ${all.toLocaleString()} places ${here === 1 ? 'is' : 'are'} in this region`;
}

/**
 * The person whose face the page opens with, where the place is called by them (#3836): null on any
 * other, and once the portrait did not load. Held as which one failed, since the page is reused.
 */
function useLeadingFace(name: string, details: ExperienceDetail | undefined) {
  const [failed, setFailed] = useState<PersonPortrait | null>(null);
  const person = useMemo(() => {
    const lives = (details?.commemorates ?? []).filter(subject => subject.acts);
    const portraits = Object.fromEntries(lives.flatMap(({ qid, portrait }) => (portrait ? [[qid, portrait]] : [])));
    return placePersonOf({ name, people: lives }, portraits);
  }, [details, name]);
  const face = person?.leads && person.portrait !== failed ? person : null;
  return { face, onNoFace: () => setFailed(person?.portrait ?? null), showsOnlyPerson: face?.others === 0 };
}

/** The picture a place is shown by: its own, or the face of the person it is called by, with its own beside it. */
function PlacePictures({ face, onNoFace, ...picture }: { face: PlacePerson | null; onNoFace: () => void; place: Experience; name: string; waits: boolean }) {
  return face ? <PersonPictures person={face} onNoPortrait={onNoFace} {...picture} /> : <PlacePicture {...picture} />;
}

/** How high a place's picture may stand. */
const PICTURE_HEIGHT = 420;
/** The shape a picture's room takes where nobody has read its own. */
const UNREAD = 4 / 3;

/** The room of a picture not drawn yet: its own where its bytes are here, else by the shape the catalogue holds. */
function pictureRoom(size: PictureSize | undefined, held: number | undefined) {
  if (size && size.width > 0 && size.height > 0) {
    const shape = size.width / size.height;
    return { aspectRatio: shape, width: Math.min(size.height, PICTURE_HEIGHT) * shape };
  }
  const shape = held ?? UNREAD;
  return { aspectRatio: shape, width: PICTURE_HEIGHT * shape };
}

/**
 * The place's picture at its own shape, with whose it is under it. Its room is kept until it is drawn, whether
 * the page opened before it had come, on a slow line, or has it from the cache, so what is read under it does
 * not move (#3718, #3692); a picture that never comes gives the room back.
 */
function PlacePicture({ place, name, waits }: { place: Experience; name: string; waits: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const [drawnUrl, setDrawnUrl] = useState<string | null>(null);
  // Empty for a host the product may not draw from (ADR-0043), which an `src` would resolve to this very page.
  const url = cardImageUrl(place.image_url);
  const isComing = waits && Boolean(place.has_picture);
  // Whose the picture is came after its room: the credit's line stays, for a picture that asks for none too.
  const [keepsCreditLine] = useState(!url);
  const isDrawn = Boolean(url) && drawnUrl === url;
  const size = preloadedSize(url);
  const isRefused = Boolean(url) && (failedUrl === url || (!isDrawn && !size && isImageSettled(url)));
  if (isRefused || (!url && !isComing)) return null;
  const room = pictureRoom(size, place.image_shape);
  return (
    <Box component="figure" sx={{ m: 0, mb: 2 }}>
      <Box data-picture-room={isDrawn ? undefined : ''} sx={isDrawn ? undefined : { ...room, maxWidth: '100%', borderRadius: 1, bgcolor: size ? undefined : 'action.hover' }}>
        {url && (
          <Box
            component="img"
            src={url}
            alt={name}
            onLoad={() => setDrawnUrl(url)}
            onError={() => setFailedUrl(url)}
            sx={[{ display: 'block', maxWidth: '100%', maxHeight: PICTURE_HEIGHT, borderRadius: 1 }, isDrawn && pictureEdge]}
          />
        )}
      </Box>
      <Box component="figcaption" sx={{ mt: 0.5, typography: 'caption', minHeight: keepsCreditLine ? '1lh' : undefined }}>
        <ImageCreditLine credit={place.image_credit} surface="line" />
      </Box>
    </Box>
  );
}

/** What is true of the place today, in a row that is not there where nothing is. */
function Marks({ children }: { children: ReactNode }) {
  return <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1, '&:empty': { display: 'none' } }}>{children}</Box>;
}

/** The picture and the text while the place's reads are on their way. */
function BodyOnItsWay() {
  return (
    <Box aria-busy data-testid="place-on-its-way" sx={{ mt: 2.5 }}>
      <Skeleton variant="rounded" height={260} sx={{ mb: 2 }} />
      <Skeleton width="80%" />
      <Skeleton width="60%" />
    </Box>
  );
}
