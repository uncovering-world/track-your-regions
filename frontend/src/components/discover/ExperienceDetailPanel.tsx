/**
 * ExperienceDetailPanel — Right-side slide-out showing full experience details.
 * Handles large location/content lists with collapse + search.
 */

import { useAppAddress } from '../../hooks/useAppAddress';
import { useRegionLocations } from '../../hooks/useRegionLocations';
import { useState, useMemo } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Chip,
  Button,
  Divider,
  LinearProgress,
  Snackbar,
  Alert,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import TuneIcon from '@mui/icons-material/Tune';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import { useQuery } from '@tanstack/react-query';
import {
  fetchExperience,
  fetchExperienceTreasures,
  type Experience,
} from '../../api/experiences';
import { cardPlacesQuery, siteFindsQuery } from '../../api/experienceCardQueries';
import { typeWordFor } from '../../utils/experienceTypes';
import { cardAsksFinds } from '../../utils/placeKinds';
import { SiteFinds } from '../shared/SiteFinds';
import { useAuth } from '../../hooks/useAuth';
import { LazyPinCorrectionDialog, LazyWorkPreviewDialog } from '../shared/lazyCurationDialogs';
import { workToCorrect, type WorkToCorrect } from '../shared/workToCorrect';
import { LocationsSection, type PanelLocation } from './LocationsSection';
import {
  usePinVisits,
  useVisitedExperiences,
  useVisitWritePending,
  useViewedTreasures,
} from '../../hooks/useVisitedExperiences';
import { extractImageUrl, toThumbnailUrl } from '../../hooks/useExperienceContext';

import { experienceColors } from '../../utils/kindColors';
import { PlaceLinks } from '../shared/PlaceLinks';
import { PlaceSubtitle, descriptionBeyondSubtitle } from '../shared/PlaceSubtitle';
import { OpenInMapsLink } from '../shared/OpenInMapsLink';
import { ApproximateLocationNote } from '../shared/ApproximateLocationNote';
import { NoPlaceShownNote } from '../shared/NoPlaceShownNote';
import { ImageCreditLine } from '../shared/ImageCreditLine';
import { ReadFailedNote } from '../shared/ReadFailedNote';
import { PlaceMapCredit } from '../shared/PlaceMapCredit';
import { CommemoratesLine } from '../shared/CommemoratesLine';
import { MarkedLives } from '../shared/MarkedLives';
import { KnownWorldwideChip } from '../shared/KnownWorldwideChip';
import { DescriptionText } from '../shared/DescriptionText';
import { DatesLine } from '../shared/DatesLine';
import { PastSitesLine } from '../shared/PastSitesLine';
import { MakersList } from '../shared/MakersList';
import { OpeningMarksLine } from '../shared/OpeningMarks';
import { PartOfLine } from '../shared/PartOfLine';
import { CountedFromCaption, LiesWithinLines } from '../shared/LiesWithinLines';
import { LazyPlaceParts } from '../curation/parts/LazyPlaceParts';
import { standsInWorldHeritage } from '../../utils/placeKinds';
import { ContentsSection } from './ContentsSection';
import { inDangerLabel } from '../../utils/dangerLabel';
import { queryKeys } from '../../api/queryKeys';
import { VISIT_BUTTON_LABEL, cardVisitCount, offersWholeTick, visitedLabel } from '../shared/visitWords';
import { CastGroupLine } from '../shared/CastGroupNote';
import { WholeVisitButton } from '../shared/WholeVisitButton';
import { WholeVisitAsk } from '../shared/WholeVisitAsk';
import { LazyTripsSection } from '../shared/lazyVisitTrips';
import { PlaceSidesOnCard } from '../shared/PlaceSidesOnCard';
import type { VisitedStatus } from '@tyr/shared/visits';

interface ExperienceDetailPanelProps {
  experience: Experience;
  onClose: () => void;
  /** Curator: opens curation dialog */
  onCurate?: () => void;
  /** Open one of the object's places on a card of its own (#1271). */
  onOpenPoint?: (pointId: number, pointName: string) => void;
  /** The world view whose regions the panel asks which side of a place in two of them (#2892). */
  sidesIn?: number;
}

export function ExperienceDetailPanel({ experience, onClose, onCurate, onOpenPoint, sidesIn }: ExperienceDetailPanelProps) {
  const { isAuthenticated } = useAuth();
  // The place a curator opened from the list below, held as the place; and what
  // the last correction did, said here because the panel has no other line for it.
  const [correcting, setCorrecting] = useState<PanelLocation | null>(null);
  // The work a curator opened from the contents grid. Its own state: a museum's
  // panel shows both lists, and the two dialogs ask different questions.
  const [correctingWork, setCorrectingWork] = useState<WorkToCorrect | null>(null);
  const [correctionNotice, setCorrectionNotice] = useState<string | null>(null);

  // Fetch full details
  const detailsQuery = useQuery({
    queryKey: queryKeys.experience.one(experience.id),
    queryFn: () => fetchExperience(experience.id),
    staleTime: 300000,
  });
  const details = detailsQuery.data;
  // The paragraph is the place's own read's, as the map's card reads it (#657).
  const description = descriptionBeyondSubtitle(details ?? {});

  // The object's places, asked about the region on screen, whose world view
  // names the path written under a place outside it (#657).
  const { address } = useAppAddress();
  const placesQuery = useQuery(cardPlacesQuery(experience.id, address?.regionId ?? null));
  const locationsData = placesQuery.data;

  // Fetch contents
  const { data: contentsData } = useQuery({
    queryKey: queryKeys.experience.contents(experience.id),
    queryFn: () => fetchExperienceTreasures(experience.id),
    staleTime: 300000,
  });

  // The finds of a site (#894), or of a place a curator linked finds to
  // (#2242), which the row's count says — the same read, the same key and the
  // same rule as the map's card, so one site is not described two ways.
  const { data: findsData } = useQuery({
    ...siteFindsQuery(experience.id),
    enabled: cardAsksFinds(experience, false),
  });

  // Visited state
  const { visitedStatusOf, isWholeTicked, progressOf, countedFromOf, markVisited, unmarkVisited } = useVisitedExperiences();
  // Visited only through a place within it (#2125): its own tick is still to give.
  const countedFrom = countedFromOf(experience.id);
  const ownTick: VisitedStatus = countedFrom ? 'not_visited' : visitedStatusOf(experience.id);
  // Any visit write of this traveller on its way: every control here that
  // writes one waits on it (#2120).
  const visitWritePending = useVisitWritePending();
  // A pin's tick here is dated on the object's row in Discover's list (#2120).
  const { isPinTicked, tickPin, untickPin, markAllPlaces, unmarkAllPlaces } = usePinVisits(experience.id);
  const { viewedIds, markViewed, unmarkViewed } = useViewedTreasures(experience.id);

  const imageUrl = extractImageUrl(experience.image_url);
  // Keyed by the URL, so opening the next object does not inherit the last
  // one's failure — the panel is reused rather than remounted.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageFailed = !!imageUrl && failedUrl === imageUrl;
  const setImageFailed = () => setFailedUrl(imageUrl);
  // The kind's colour, refined by the type where the types are told apart (#814).
  const colors = experienceColors(experience.kind_id, experience.type);
  const catStyle = { bg: colors.bg, text: colors.text };

  // The place's state from the one read every list draws from: a whole is
  // visited once one place of it is, and its count says how much is left
  // (ADR-0206).
  const isVisited = visitedStatusOf(experience.id) === 'visited';

  // The pins a reader is shown: a curator's read also holds the unread parts,
  // which no traveller can tick yet.
  const readerPins = useMemo(
    () => (locationsData?.locations ?? []).filter(loc => !loc.unread), [locationsData?.locations],
  );
  const totalLocations = readerPins.length;
  const isMultiLocation = totalLocations > 1;
  // A whole lists its places even where it shows one: they are what a
  // traveller ticks it by (#2120).
  const listsPlaces = isMultiLocation || experience.has_parts;
  // The count the place's row shows, a whole's over its leaves (ADR-0206): the
  // summary and the list of places read it, never a count of their own.
  const visitCount = cardVisitCount(
    experience, progressOf(experience.id),
    { visited: readerPins.filter(loc => isPinTicked(loc.id)).length, total: totalLocations },
  );

  // The region's batch, as Discover's map reads it — lost places' points
  // included (#609) — so the same key and no second request: whether each part
  // lies in the region or one below it, a revealed lost place's parts too.
  const { locationsByExperience } = useRegionLocations(address?.regionId ?? null, true);
  const regionPlaces = locationsByExperience[experience.id];

  // The card's list of places, each a pin with its visit (ADR-0232 decision 3).
  const displayLocations = useMemo((): PanelLocation[] => {
    const inRegion = new Map((regionPlaces ?? []).map(loc => [loc.id, loc.in_region]));
    return readerPins.map(loc => ({
      id: loc.id,
      name: loc.name,
      longitude: loc.longitude,
      latitude: loc.latitude,
      isVisited: isPinTicked(loc.id),
      curatedFields: loc.curated_fields,
      externalRef: loc.external_ref,
      approximate: loc.approximate,
      // Where each part lies, for the groups of a long list (#1271).
      regionPath: loc.region_path,
      inRegion: inRegion.get(loc.id) ?? true,
      hasPicture: Boolean(loc.image_url),
      articleUrl: loc.wikipedia_url,
    }));
  }, [readerPins, isPinTicked, regionPlaces]);

  // Regions from detail
  const regions = details?.regions || [];

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          p: 1.5,
          borderBottom: '1px solid',
          borderColor: 'divider',
          flexShrink: 0,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }} noWrap>
            {experience.name}
          </Typography>
          <PlaceSubtitle subtitle={experience.subtitle} />
        </Box>
        <IconButton aria-label="Close" size="small" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </Box>

      {/* Scrollable content */}
      <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
        {/* Image */}
        {imageUrl && !imageFailed && (
          <Box sx={{ mb: 2 }}>
            <Box
              component="img"
              // Keyed on the address: another object mounts a fresh <img>, which shows
              // nothing until its own picture decodes, where a reused one keeps drawing
              // the last object's photograph meanwhile (#844).
              key={imageUrl}
              src={toThumbnailUrl(imageUrl, 960)}
              alt={experience.name}
              sx={{
                width: '100%',
                maxHeight: 300,
                objectFit: 'contain',
                borderRadius: 1.5,
                bgcolor: 'background.shade100',
              }}
              // State rather than hiding the element, because the credit has to
              // go with it: a line naming a photographer under a picture the
              // reader cannot see credits nothing and explains less.
              onError={setImageFailed}
            />
            {/* Under the picture rather than over it: the credit belongs to the
                photograph, and this is the largest the catalogue ever shows one. */}
            <ImageCreditLine credit={experience.image_credit} surface="line" />
          </Box>
        )}

        {/* Kind + country chips */}
        <Box sx={{ display: 'flex', gap: 0.75, mb: 2, flexWrap: 'wrap' }}>
          {experience.type && (
            <Chip
              label={typeWordFor(experience.kind_id, experience.type)}
              size="small"
              sx={{ bgcolor: catStyle.bg, color: catStyle.text, fontWeight: 600 }}
            />
          )}
          {experience.in_danger && (
            <Chip label={inDangerLabel(experience.danger_since)} size="small" color="error" />
          )}
          <KnownWorldwideChip place={experience} on="card" />
        </Box>

        {/* A work cast more than once says where it stands, to every reader (ADR-0232 decision 4). */}
        {experience.cast_group && <CastGroupLine details={details} places={experience.leaf_count} />}

        {/* Visited summary for multi-location */}
        {isAuthenticated && listsPlaces && (
          <Box sx={{ mb: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
              {/* A work cast more than once is seen at any one cast: no fraction of casts to reach. */}
              <Typography variant="caption" color="text.secondary">
                {visitCount && `${visitCount.text} visited`}
              </Typography>
              <Chip
                label={visitedLabel(experience, isVisited)}
                size="small"
                color={isVisited ? 'success' : 'default'}
                sx={{ height: 22, fontSize: '0.65rem' }}
              />
            </Box>
            {visitCount && <LinearProgress
              variant="determinate"
              aria-label={visitCount.name}
              value={visitCount.share * 100}
              sx={{
                height: 4,
                borderRadius: 2,
                bgcolor: 'background.shade200',
                '& .MuiLinearProgress-bar': { bgcolor: 'success.main' },
              }}
            />}
          </Box>
        )}

        {/* A failed read is said, never drawn as a place with nothing to say (#657). */}
        {detailsQuery.isError && (
          <ReadFailedNote onRetry={() => { void detailsQuery.refetch(); }} sx={{ mb: 2 }}>
            This place&apos;s details did not load, so its description, dates and links are missing here.
          </ReadFailedNote>
        )}

        {/* When it stood, and when it opened and closed as what its kind holds (#2649). */}
        <OpeningMarksLine closure={details?.closure} season={details?.season} />
        <DatesLine details={details} />
        <PastSitesLine details={details} />
        {/* Who made it, in what role (#2651). */}
        <MakersList details={details} />

        {/* Description: the paragraph, the subtitle being under the name */}
        <DescriptionText text={description} source={details?.description_source} adapted={details?.description_adapted} mb={2} />
        {/* The whole it is a part of, and how many places that is (#2118). */}
        <PartOfLine partOf={details?.part_of} />
      {/* What it stands in, and what stands in it (#2125). */}
      <LiesWithinLines details={details} />

        {/* Date inscribed */}
        {details?.date_inscribed != null && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
            Inscribed: {details.date_inscribed}
          </Typography>
        )}

        {/* Whom or what it commemorates, and the people and figures the work
            shows: the lines Map mode's card carries too (#2144, #2404, #2436).
            On a famous person's marker, what happened there and what it says. */}
        <MarkedLives details={details} mb={2} />
        <CommemoratesLine subjects={details?.depicts} word="Depicts" mb={2} />

        {/* The same line Map mode's card carries: one place described two ways
            is two claims about one thing (#731's rule, one level up). */}
        <PlaceMapCredit details={details} />

        {/* Regions */}
        {regions.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, mb: 0.5, display: 'block' }}>
              Regions
            </Typography>
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
              {regions.map((r) => (
                <Chip key={r.id} label={r.name} size="small" variant="outlined" sx={{ fontSize: '0.7rem' }} />
              ))}
            </Box>
          </Box>
        )}

        <Divider sx={{ my: 2 }} />

        {/* A whole ticked without naming a part, on its panel as on Map mode's card. */}
        {isAuthenticated && offersWholeTick(
          experience, details, { ticked: isWholeTicked(experience.id), progress: progressOf(experience.id) },
        ) && (
          <Box sx={{ mb: 2 }}>
            <WholeVisitButton
              experienceId={experience.id}
              disabled={visitWritePending}
              ticked={isWholeTicked(experience.id)}
              onToggle={() => (isWholeTicked(experience.id) ? unmarkVisited(experience.id) : markVisited(experience.id))}
            />
            {/* Which places, under the tick: the date it offers stands under
                the place's row in the list, so nothing comes between (#2121). */}
            <WholeVisitAsk experienceId={experience.id} />
          </Box>
        )}

        {/* Which side of a place in two regions, and the trips of the traveller's own visit, as on Map mode's card. */}
        {isAuthenticated && <PlaceSidesOnCard placeId={experience.id} worldViewId={sidesIn} />}
        {isAuthenticated && <LazyTripsSection visitOf={{ of: 'place', id: experience.id }} />}

        {/* Locations section, or what its failed read leaves out (#657) */}
        {placesQuery.isError && (
          <ReadFailedNote onRetry={() => { void placesQuery.refetch(); }} sx={{ mb: 2 }}>
            This place&apos;s locations did not load, so they are not listed here.
          </ReadFailedNote>
        )}
        {listsPlaces && (
          <LocationsSection
            experienceId={experience.id}
            objectName={experience.name}
            locations={displayLocations}
            totalCount={totalLocations}
            visitCount={visitCount}
            castGroup={experience.cast_group ? { seen: isVisited } : undefined}
            isAuthenticated={isAuthenticated}
            onMarkLocation={tickPin}
            onUnmarkLocation={untickPin}
            onMarkAll={() => markAllPlaces({ experienceId: experience.id })}
            onUnmarkAll={() => unmarkAllPlaces({ experienceId: experience.id })}
            visitWritePending={visitWritePending}
            // A place is corrected wherever a curator whose scope reaches it is
            // looking at one (#583, #613); the single place has no row here and is
            // reached through the object screen.
            onCorrect={experience.can_curate ? setCorrecting : undefined}
            onOpen={onOpenPoint}
          />
        )}
        {correcting && (
          <LazyPinCorrectionDialog
            experience={experience}
            pin={correcting}
            onClose={() => setCorrecting(null)}
            onDone={setCorrectionNotice}
          />
        )}
        <Snackbar
          open={correctionNotice !== null}
          autoHideDuration={12000}
          onClose={() => setCorrectionNotice(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        >
          <Alert severity="info" onClose={() => setCorrectionNotice(null)} sx={{ maxWidth: 480 }}>
            {correctionNotice}
          </Alert>
        </Snackbar>

        {/* Single-location visited button */}
        {isAuthenticated && !listsPlaces && (
          <Box sx={{ mb: 2 }}>
            {/* The place's own tick, as Map mode's card writes it (#2120). */}
            <Button
              variant={ownTick === 'not_visited' ? 'contained' : 'outlined'}
              size="small"
              disabled={visitWritePending}
              onClick={() => {
                if (ownTick === 'not_visited') markVisited(experience.id);
                else unmarkVisited(experience.id);
              }}
              startIcon={ownTick === 'visited' ? <CheckCircleIcon /> : undefined}
              color={ownTick === 'visited' ? 'success' : 'primary'}
            >
              {VISIT_BUTTON_LABEL[ownTick]}
            </Button>
            {countedFrom && <CountedFromCaption name={countedFrom} />}
          </Box>
        )}

        {/* What comes from this site and where a traveller sees it; no overlay on
            this surface, so the thumbnail is a picture and nothing more. */}
        {findsData && findsData.finds.length > 0 && (
          <SiteFinds finds={findsData.finds} />
        )}

        {/* Contents / Artworks section, there too where its only works left it (#2622) */}
        {contentsData && (contentsData.treasures.length > 0 || contentsData.noLonger.length > 0) && (
          <ContentsSection
            experienceId={experience.id}
            contents={contentsData.treasures}
            totalCount={contentsData.total}
            noLonger={contentsData.noLonger}
            kindId={experience.kind_id}
            placeKinds={experience.kinds}
            isAuthenticated={isAuthenticated}
            viewedIds={viewedIds}
            onMarkViewed={(id) => markViewed({ treasureId: id, experienceId: experience.id })}
            onUnmarkViewed={unmarkViewed}
            visitWritePending={visitWritePending}
            // The same rule one level over (#731): a work is corrected wherever a
            // curator whose scope reaches its place is looking at one, and this
            // grid is one of the places.
            onCorrect={experience.can_curate
              ? (work) => setCorrectingWork(workToCorrect(experience, work))
              : undefined}
          />
        )}
        {/* Mounted beside the point's dialog and reporting into the same line:
            the panel has one place to say what a correction did. */}
        <LazyWorkPreviewDialog
          work={correctingWork}
          onClose={() => setCorrectingWork(null)}
          onDone={setCorrectionNotice}
        />

        {/* A curator's Parts and Part of, on the card itself (#2118). */}
        {onCurate && (
          <Box sx={{ mt: 2 }}>
            <LazyPlaceParts
              experienceId={experience.id}
              regionId={address?.regionId ?? null}
              isSite={standsInWorldHeritage(experience)}
            />
          </Box>
        )}

        <Divider sx={{ my: 2 }} />

        {/* Actions */}
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {onCurate && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<TuneIcon />}
              onClick={onCurate}
            >
              Curate
            </Button>
          )}
          <PlaceLinks metadata={details?.metadata} />
          {/* A place of one point goes to a maps app from here, one of several from each row (#1194). */}
          {displayLocations.length === 1 && <OpenInMapsLink point={displayLocations[0]} label={experience.name} />}
        </Box>
        {/* Where the maps link leads only roughly, the panel says so (#1912). */}
        {displayLocations.length === 1 && <ApproximateLocationNote reason={displayLocations[0].approximate} />}
        {/* A whole with no place on the map yet, which the map cannot show (#2122). */}
        <NoPlaceShownNote place={experience} />
      </Box>
    </Box>
  );
}
