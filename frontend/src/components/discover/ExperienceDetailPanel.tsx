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
  fetchExperienceLocations,
  fetchExperienceTreasures,
  type Experience,
} from '../../api/experiences';
import { siteFindsQuery } from '../../api/experienceCardQueries';
import { typeWordFor } from '../../utils/experienceTypes';
import { cardAsksFinds } from '../../utils/placeKinds';
import { SiteFinds } from '../shared/SiteFinds';
import { useAuth } from '../../hooks/useAuth';
import { PointPreviewDialog } from '../shared/PointPreviewDialog';
import { WorkPreviewDialog } from '../shared/WorkPreviewDialog';
import { workToCorrect, type WorkToCorrect } from '../shared/WorkCorrection';
import { LocationsSection, type PanelLocation } from './LocationsSection';
import {
  useVisitedExperiences,
  useVisitedLocations,
  useVisitWritePending,
  useExperienceVisitedStatus,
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
import { ExtentLine } from '../shared/ExtentLine';
import { CommemoratesLine } from '../shared/CommemoratesLine';
import { DescriptionText } from '../shared/DescriptionText';
import { DatesLine } from '../shared/DatesLine';
import { MakersList } from '../shared/MakersList';
import { OpeningMarksLine } from '../shared/OpeningMarks';
import { PartOfLine } from '../shared/PartOfLine';
import { LazyPlaceParts } from '../curation/parts/LazyPlaceParts';
import { standsInWorldHeritage } from '../../utils/placeKinds';
import { ContentsSection } from './ContentsSection';
import { locationLabel, pointOfRow } from '../../utils/locationLabel';
import { inDangerLabel } from '../../utils/dangerLabel';
import { queryKeys } from '../../api/queryKeys';
import { VISIT_BUTTON_LABEL, cardVisitCount, offersWholeTick, visitedLabel } from '../shared/visitWords';
import { CastGroupLine } from '../shared/CastGroupNote';
import { WholeVisitButton } from '../shared/WholeVisitButton';
import { WholeVisitAsk } from '../shared/WholeVisitAsk';
import { LazyTripsSection } from '../shared/lazyVisitTrips';

interface ExperienceDetailPanelProps {
  experience: Experience;
  onClose: () => void;
  /** Curator: opens curation dialog */
  onCurate?: () => void;
  /** Open one of the object's places on a card of its own (#1271). */
  onOpenPoint?: (pointId: number, pointName: string) => void;
}

export function ExperienceDetailPanel({ experience, onClose, onCurate, onOpenPoint }: ExperienceDetailPanelProps) {
  const { isAuthenticated } = useAuth();
  // The place a curator opened from the list below, held as the place; and what
  // the last correction did, said here because the panel has no other line for it.
  const [correcting, setCorrecting] = useState<PanelLocation | null>(null);
  // The work a curator opened from the contents grid. Its own state: a museum's
  // panel shows both lists, and the two dialogs ask different questions.
  const [correctingWork, setCorrectingWork] = useState<WorkToCorrect | null>(null);
  const [correctionNotice, setCorrectionNotice] = useState<string | null>(null);

  // Fetch full details
  const { data: details } = useQuery({
    queryKey: queryKeys.experience.one(experience.id),
    queryFn: () => fetchExperience(experience.id),
    staleTime: 300000,
  });
  const description = descriptionBeyondSubtitle(experience);

  // Fetch locations
  const { data: locationsData } = useQuery({
    queryKey: queryKeys.experience.locations(experience.id),
    queryFn: () => fetchExperienceLocations(experience.id),
    staleTime: 300000,
  });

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
  const { visitedStatusOf, isWholeTicked, progressOf, markVisited, unmarkVisited } = useVisitedExperiences();
  // Any visit write of this traveller on its way: every control here that
  // writes one waits on it (#2120).
  const visitWritePending = useVisitWritePending();
  const {
    markLocationVisited,
    unmarkLocationVisited,
    markAllLocations,
    unmarkAllLocations,
    // A part's tick here is dated on the object's row in Discover's list (#2120).
  } = useVisitedLocations(undefined, experience.id);
  const {
    totalLocations: visitedTotalLocations,
    visitedLocations: visitedLocationCount,
    locations: locationsWithVisitedStatus,
  } = useExperienceVisitedStatus(experience.id);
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

  const totalLocations = locationsData?.totalLocations || 0;
  const isMultiLocation = totalLocations > 1;
  // A whole lists its places even where it shows one: they are what a
  // traveller ticks it by (#2120).
  const listsPlaces = isMultiLocation || experience.has_parts;
  // The count the place's row shows, a whole's over its leaves (ADR-0206): the
  // summary and the list of places read it, never a count of their own.
  const visitCount = cardVisitCount(
    experience, progressOf(experience.id), { visited: visitedLocationCount, total: visitedTotalLocations },
  );

  // The region's batch, as Discover's map reads it — lost places' points
  // included (#609) — so the same key and no second request: the region path and
  // whether each part lies in the region, a revealed lost place's parts too.
  const { address } = useAppAddress();
  const { locationsByExperience } = useRegionLocations(address?.regionId ?? null, true);
  const regionPlaces = locationsByExperience[experience.id];

  // Build location list: use public locations as base, overlay visited status when authenticated
  const displayLocations = useMemo((): PanelLocation[] => {
    const publicLocs = locationsData?.locations || [];
    // Where each part lies and whether it has a picture of its own, for the
    // groups and the photo filter of a long list (#1271): the region path off the
    // region's batch the map already holds, the picture off the public read.
    const where = new Map((regionPlaces ?? []).map(loc => [loc.id, { regionPath: loc.region_path, inRegion: loc.in_region }]));
    const picturedIds = new Set(publicLocs.filter(loc => loc.image_url).map(loc => loc.id));
    // And its own article (#1963), off the public read as the picture is.
    const articleById = new Map(publicLocs.map(loc => [loc.id, loc.wikipedia_url]));
    const placed = (loc: PanelLocation): PanelLocation => ({
      ...loc,
      regionPath: where.get(loc.id)?.regionPath ?? null,
      inRegion: where.get(loc.id)?.inRegion ?? true,
      hasPicture: picturedIds.has(loc.id),
      articleUrl: articleById.get(loc.id) ?? null,
    });
    // The place's claims travel on the public read only; the visited-status read
    // is about the visit. Joined by id here, so a corrected pin says so on a
    // signed-in reader's row as on anyone else's.
    const claimsById = new Map(publicLocs.map(loc => [loc.id, loc.curated_fields]));
    // And how roughly the source placed it (#1912), which the visit read lacks too.
    const approximateById = new Map(publicLocs.map(loc => [loc.id, loc.approximate]));
    // And the source's reference, which names a part the source left unnamed
    // (#1268): the public read carries it, the visited-status read does not.
    const refsById = new Map(publicLocs.map(loc => [loc.id, loc.external_ref]));
    if (locationsWithVisitedStatus.length > 0) {
      // Auth data available — use it (has isVisited field)
      return locationsWithVisitedStatus.map(loc => placed({
        ...loc, curatedFields: claimsById.get(loc.id), externalRef: refsById.get(loc.id) ?? null,
        approximate: approximateById.get(loc.id) ?? null,
      }));
    }
    // Not authenticated or auth data not yet loaded — map public locations
    return publicLocs.map(loc => placed({
      id: loc.id,
      name: loc.name,
      ordinal: loc.ordinal,
      longitude: loc.longitude,
      latitude: loc.latitude,
      isVisited: false,
      curatedFields: loc.curated_fields,
      externalRef: loc.external_ref,
      approximate: loc.approximate,
    }));
  }, [locationsData?.locations, locationsWithVisitedStatus, regionPlaces]);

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

        {/* When it stood, and when it opened and closed as what its kind holds (#2649). */}
        <OpeningMarksLine closure={details?.closure} season={details?.season} />
        <DatesLine details={details} />
        {/* Who made it, in what role (#2651). */}
        <MakersList details={details} />

        {/* Description: the paragraph, the subtitle being under the name */}
        <DescriptionText text={description} source={experience.description_source} adapted={experience.description_adapted} mb={2} />
        {/* The whole it is a part of, and how many places that is (#2118). */}
        <PartOfLine partOf={details?.part_of} />

        {/* Date inscribed */}
        {details?.date_inscribed != null && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
            Inscribed: {details.date_inscribed}
          </Typography>
        )}

        {/* Whom or what it commemorates, and the people and figures the work
            shows: the lines Map mode's card carries too (#2144, #2404, #2436). */}
        <CommemoratesLine subjects={details?.commemorates} mb={2} />
        <CommemoratesLine subjects={details?.depicts} word="Depicts" mb={2} />

        {/* The same line Map mode's card carries: one place described two ways
            is two claims about one thing (#731's rule, one level up). */}
        <ExtentLine areaKm2={details?.area_km2} />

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

        {/* The trips of the traveller's own visit, as on Map mode's card (#2120). */}
        {isAuthenticated && <LazyTripsSection experienceId={experience.id} />}

        {/* Locations section */}
        {listsPlaces && (
          <LocationsSection
            experienceId={experience.id}
            objectName={experience.name}
            locations={displayLocations}
            totalCount={totalLocations}
            visitCount={visitCount}
            castGroup={experience.cast_group ? { seen: isVisited } : undefined}
            isAuthenticated={isAuthenticated}
            onMarkLocation={markLocationVisited}
            onUnmarkLocation={unmarkLocationVisited}
            onMarkAll={() => markAllLocations({ experienceId: experience.id })}
            onUnmarkAll={() => unmarkAllLocations({ experienceId: experience.id })}
            visitWritePending={visitWritePending}
            // A place is corrected wherever a curator whose scope reaches it is
            // looking at one (#583, #613); the single place has no row here and is
            // reached through the object screen.
            onCorrect={experience.can_curate ? setCorrecting : undefined}
            onOpen={onOpenPoint}
          />
        )}
        {correcting && (
          <PointPreviewDialog
            open
            onClose={() => setCorrecting(null)}
            name={locationLabel(pointOfRow(correcting))}
            latitude={correcting.latitude}
            longitude={correcting.longitude}
            correction={{
              place: {
                locationId: correcting.id,
                experienceId: experience.id,
                objectName: experience.name,
                name: correcting.name,
                latitude: correcting.latitude,
                longitude: correcting.longitude,
              },
              onDone: setCorrectionNotice,
            }}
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
              variant={visitedStatusOf(experience.id) === 'not_visited' ? 'contained' : 'outlined'}
              size="small"
              disabled={visitWritePending}
              onClick={() => {
                if (visitedStatusOf(experience.id) === 'not_visited') markVisited(experience.id);
                else unmarkVisited(experience.id);
              }}
              startIcon={visitedStatusOf(experience.id) === 'visited' ? <CheckCircleIcon /> : undefined}
              color={visitedStatusOf(experience.id) === 'visited' ? 'success' : 'primary'}
            >
              {VISIT_BUTTON_LABEL[visitedStatusOf(experience.id)]}
            </Button>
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
        <WorkPreviewDialog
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
