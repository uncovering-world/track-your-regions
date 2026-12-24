import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  Box,
  Chip,
  ListItemText,
  IconButton,
  CircularProgress,
  Tooltip,
} from '@mui/material';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import type {
  Experience,
  ExperienceLocation,
  ExperienceTreasure,
} from '../../api/experiences';
import type { SectionMark } from '../shared/sectionMarks';
import { NoLongerChip } from '../shared/NoLongerChip';
import { OpeningMarks } from '../shared/OpeningMarks';
import { NO_TICK_BEFORE_1900 } from '../shared/noLongerWords';
import { TreasuresInsideChip } from '../shared/TreasuresInsideChip';
import { FindsOnViewChip } from '../shared/FindsOnViewChip';
import { KnownWorldwideChip } from '../shared/KnownWorldwideChip';
import { PlaceSubtitle } from '../shared/PlaceSubtitle';
import { subtitleOf, wordsUnderPerson, type PlaceLine } from '../shared/lifeWords';
import type { ListedPlace } from '../../utils/personRows';
import { experienceColor } from '../../utils/kindColors';
import { cardAsksFinds, nameInKind } from '../../utils/placeKinds';
import { cardListsPlaces } from '../../api/experienceCardQueries';
import { preloadCardImage } from '../../utils/imagePreload';
import { endsTextSelectionIn } from '../../utils/textSelection';
import { useExperienceCardReady } from '../../hooks/useExperienceCardReady';
import { subscribeToHoverTarget, useHoverActions } from '../../hooks/useHoverContext';
import {
  CountChip, KindIcon, PlacePin, RowItem, TitleRow, TitleText, VisitCheckbox, VisitIcon,
} from './ExperienceListItem.styles';
import { ExperienceExpandedDetails } from './ExperienceExpandedDetails';
import { PointCard } from '../shared/PointCard';
import { VisitStatusMark } from '../shared/VisitStatusMark';
import type { LocationRowData } from './LocationRow';
import type { VisitedStatus } from '@tyr/shared/visits';
import type { WholeProgress } from '@tyr/shared/visits';
import { castGroupCount, placesCount, wholeCountLabel, type VisitCount } from '../shared/visitWords';
import { PlaceTitle } from '../shared/PlaceTitle';
import { LazyVisitDateLine } from '../shared/lazyVisitTrips';
import { WholeVisitAsk } from '../shared/WholeVisitAsk';
import type { Reasoned } from '../shared/reasonList';
import type { REGION_REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';

/**
 * How long the pointer must rest on a row before its card is warmed.
 *
 * Long enough that sweeping a list does not fetch, short enough that it is done
 * by the time a reader who meant to click has clicked.
 */
const HOVER_INTENT_MS = 140;


export interface ExperienceListItemProps {
  /** The place, under a person where its kind is listed by the person (#3462). */
  experience: ListedPlace;
  locations?: ExperienceLocation[];
  /** The batch settled — an in-region count derived from `locations` is meaningful. */
  locationsResolved: boolean;
  isLocationVisited: (locationId: number) => boolean;
  /**
   * The place's own state, from the one read Discover draws from too
   * (`useVisitedExperiences().visitedStatusOf`, #2120): a serial site with
   * one of its parts visited is visited in every region's list (ADR-0206).
   */
  visitedStatus: VisitedStatus;
  /**
   * How far through the whole the traveller is (`useVisitedExperiences().progressOf`,
   * ADR-0206), absent where they have not been: the row's "1 of 34".
   */
  progress?: WholeProgress;
  isSelected: boolean;
  /**
   * The row is one of the selected place's echoes: its card is open elsewhere —
   * above the groups, or in another kind's row — so this row is marked as the
   * selected one and stays folded (#1262).
   */
  isMarked?: boolean;
  /** The row is the card above the groups, over every kind of its place (#1262). */
  isAboveGroups?: boolean;
  locationRefs: React.MutableRefObject<Map<number, HTMLElement>>;
  /**
   * Registered by the row itself: a parent wrapping each row in a `<Box>`
   * carrying this ref puts one unmemoised MUI component per experience
   * on the hover path — 148 of them re-rendering on every mouse move, worth
   * about 400 ms a hover even with this component memoised.
   */
  itemRefs: React.MutableRefObject<Map<number, HTMLDivElement>>;
  showCheckbox: boolean;
  /** The world view whose regions the card asks which side of a place in two of them (#2892); undefined for none. */
  sidesIn?: number;
  /** The region the list is of, which the card's list of places is read about (`cardPlacesQuery`, #657). */
  regionId: number | null;
  isLoading: boolean;
  // Every callback takes the experience it concerns rather than closing over it.
  // A closure would be a new function on each parent render, and this component
  // is memoised — one unstable prop and the memo does nothing.
  onHover: (experience: Experience) => void;
  onLeave: () => void;
  onClick: (experience: ListedPlace) => void;
  onLocationVisitedToggle: (locationId: number, isVisited: boolean) => void;
  /** Mark or unmark the object's places in the region. */
  onToggleAllLocations: (experienceId: number, markAsVisited: boolean) => void;
  /**
   * Tick the place itself, or take its own tick back: the checkbox of a place
   * of no parts and the card's buttons, the same as Discover's (#2120).
   */
  onTogglePlace: (experienceId: number, tick: boolean) => void;
  onLocationHover: (experienceId: number, locationId: number | null) => void;
  onCurate?: (experience: Experience) => void;
  /** The part of this object whose own card is open in place of the object's (#1271), or null. */
  selectedPointId?: number | null;
  /** Open one part's own card, from its row or a step on another part's card. */
  onOpenPoint?: (experienceId: number, pointId: number, pointName: string) => void;
  /** Back from a part's card to the object's. */
  onClosePoint?: () => void;
  /** The parts the open part's steps go through, and where they are (`PointCard`'s `steps`). */
  pointSteps?: { ids: readonly number[]; within: string } | null;
  /** A part this object does not hold, dropped from the address. */
  onDropPoint?: () => void;
  /** A curator's way into correcting one place of this object. */
  onCorrectPlace?: (experience: Experience, location: LocationRowData) => void;
  /** And one of its works, which is the same rule one level over (#731). */
  onCorrectWork?: (experience: Experience, work: ExperienceTreasure) => void;
  onUnreject?: (experience: Experience) => void;
  /** Take a rejected place out of the region, saying why (#863). */
  onRemoveFromRegion?: (experience: Experience, why: Reasoned<typeof REGION_REFUSAL_REASON_CODES>) => void;
  /**
   * Called when this row's card has opened — the moment the list may scroll to
   * it, and the only place that knows it. Readiness is per row, and a second
   * opinion kept elsewhere drifts: two gates start their patience at different
   * moments, so the other one can call a card open while this row still has it
   * closed, which is a scroll to a row that is still waiting.
   */
  onCardOpened?: (experienceId: number) => void;
  /**
   * Called in the layout phase of the commit that opens or closes this card, so
   * the virtualiser learns the row's new height before the browser paints. It has
   * to be driven from here: this row's readiness is state of this component, so
   * the ancestors that place it do not re-render in that commit and cannot
   * measure it in time.
   */
  onCardLayout?: (experienceId: number) => void;
  isRejected?: boolean;
  /**
   * What ended, on a row of its kind's section (ADR-0217 decision 7): its
   * chip, and no tick where it ended before visits can be recorded.
   */
  mark?: SectionMark;
  /** The list is narrowed to people known worldwide, so no row of it says so again. */
  worldwideOnly?: boolean;
}

/**
 * What the row says of its place, which a list calls `shownName`: under a
 * person its address and what they did there, whose head above it says who they
 * were (#3462), and otherwise the place's name with its line. Under an address
 * the line may take two, since a place's own name comes before what they did.
 * `name` is the row's name for its controls, which say whose place it is.
 */
function rowWords(place: ListedPlace, shownName: string): { name: string; underPerson: string | null; line: PlaceLine } {
  if (place.under_person === undefined) return { name: shownName, underPerson: null, line: subtitleOf(place) };
  const { title, line, name } = wordsUnderPerson(place.under_person, place);
  return { name, underPerson: title, line: { subtitle: line, saysWho: place.address !== undefined } };
}

/**
 * Memoised, and that is the point rather than a nicety: hovering one row changes
 * state the whole list reads, so without this every row in the region re-renders
 * its MUI subtree on every mouse move between rows. Measured at 200 experiences
 * before this: a single hover cost a 2.5 s frame, with React attributing 1.7 s
 * to MuiPaperRoot alone.
 *
 * The memo only holds while every prop is referentially stable across a parent
 * render — see the callback signatures above. Hover is not a prop at all: this
 * row subscribes to the one boolean it draws with, so a pointer crossing the
 * list does not re-render the list to hand new props to every row in it.
 */
function ExperienceListItemComponent({
  experience,
  locations,
  locationsResolved,
  isLocationVisited,
  visitedStatus,
  progress,
  isSelected,
  isMarked = false,
  isAboveGroups = false,
  locationRefs,
  itemRefs,
  showCheckbox,
  sidesIn,
  regionId,
  isLoading,
  onHover,
  onLeave,
  onClick,
  onLocationVisitedToggle,
  onToggleAllLocations,
  onTogglePlace,
  onLocationHover,
  onCurate,
  selectedPointId = null,
  pointSteps = null,
  onOpenPoint,
  onClosePoint,
  onDropPoint,
  onCorrectPlace,
  onCorrectWork,
  onUnreject,
  onRemoveFromRegion,
  onCardOpened,
  onCardLayout,
  isRejected,
  mark,
  worldwideOnly = false,
}: ExperienceListItemProps) {
  /**
   * The hovered row is marked on its element, not re-rendered.
   *
   * What a hover changes about a row is one background colour, and the pointer's
   * own case is already pure CSS (`&:hover` below). React was needed only for the
   * other direction — hovering a *marker* highlights its row — and paying a
   * render for it meant two rows rebuilding their MUI subtrees on every move of
   * the pointer: 296 fibers per hover, measured on Northwestern Federal District.
   * An attribute on the row costs two attribute writes and no render at all, and
   * `&[data-hovered]` keeps the colour a theme token rather than a literal.
   */
  const { store: hoverStore } = useHoverActions();
  const rowElRef = useRef<HTMLElement | null>(null);
  useEffect(() => subscribeToHoverTarget(hoverStore, ({ hoveredExperienceId }) => {
    const el = rowElRef.current;
    if (!el) return;
    if (hoveredExperienceId === experience.id) el.setAttribute('data-hovered', 'true');
    else el.removeAttribute('data-hovered');
  }), [hoverStore, experience.id]);
  const warmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A windowed row leaves the document without a `mouseleave`: the virtualiser
  // recycles it on a fast scroll, a group above it collapses, the region refetches.
  // A timer that outlives the row would fetch for something nobody is looking at.
  useEffect(() => () => {
    if (warmTimer.current) clearTimeout(warmTimer.current);
    warmTimer.current = null;
  }, []);
  // A curator's rejected row and the card above the groups are under no kind.
  const shownName = nameInKind(experience, isAboveGroups || isRejected);
  // False until the card's size is decided. A hovered row shortens that wait to
  // whatever its two queries take, having already fetched the picture below.
  const cardReady = useExperienceCardReady(
    experience.id, experience.image_url, isSelected, locationsResolved,
    cardAsksFinds(experience, isAboveGroups),
    cardListsPlaces(experience, locations) ? regionId : undefined,
  );

  const cardOpen = isSelected && cardReady;
  useLayoutEffect(() => {
    onCardLayout?.(experience.id);
  }, [cardOpen, experience.id, onCardLayout]);
  // The same measurement, for the things inside an open card that change its
  // height from state this component cannot see.
  const reportHeightChange = useCallback(() => onCardLayout?.(experience.id), [onCardLayout, experience.id]);
  useEffect(() => {
    if (cardOpen) onCardOpened?.(experience.id);
  }, [cardOpen, experience.id, onCardOpened]);

  // Waiting is shown where the chevron already is, so a card being fetched moves
  // nothing at all — the row keeps its size until it can open at its final one.
  let expandIndicator = <ExpandMore fontSize="small" />;
  if (isSelected && !cardReady) {
    expandIndicator = <CircularProgress size={16} thickness={5} sx={{ color: 'text.disabled' }} />;
  } else if (isSelected) {
    expandIndicator = <ExpandLess fontSize="small" />;
  }
  const color = experienceColor(experience.kind_id, experience.type);

  // Use batch locations from parent (shared hook) — no per-item fetch
  const totalLocations = locations?.length ?? (experience.location_count ?? 0);

  // The row's visited state is the place's own, read once for Map mode and
  // Discover alike: a visit to *Maman* in Bilbao marks it visited on Canada's
  // list too, and the Struve Arc after a station in Finland is visited in
  // Moldova's, "1 of 34" beside it (ADR-0206).
  const isVisited = visitedStatus === 'visited';
  // A whole is ticked by its parts, on its card, so its row shows the state
  // and ticks nothing (#2120).
  const isWhole = experience.has_parts;
  const { name: spokenName, underPerson, line } = rowWords(experience, shownName);
  // One count on the row, the same in every region's list: a whole's over its
  // leaves, "1 of 34" for the Struve Arc in Moldova's list after a station in
  // Finland; a work cast more than once how many places it stands in, each of
  // which is the work, so never "1 of 4" (ADR-0232 decision 4); any other
  // place's how many places it is shown at. How many of them lie in this
  // region is the open card's to say.
  let count: VisitCount | null = null;
  if (experience.cast_group) count = castGroupCount(experience.leaf_count);
  else if (isWhole) count = wholeCountLabel(experience.leaf_count, progress, showCheckbox);
  else if (totalLocations > 1) count = placesCount(totalLocations);

  /**
   * The card's hover handler, bound to this experience once rather than per render.
   *
   * Written inline as `(locationId) => onLocationHover(experience.id, locationId)`
   * it was a new function every time this row rendered — and this row renders on
   * every hover, because the hovered place is its prop. That new function reached
   * every `LocationRow` as `onHover`, which is a changed prop, which is a memo that
   * cannot hold: all of an open card's places re-rendered with their MUI subtrees
   * on each move of the pointer. Profiled in the browser on the Historic Centre of
   * Saint Petersburg, that was 23 rows and about 1500 fibers per hover.
   */
  const handleLocationHover = useCallback((locationId: number | null) => {
    onLocationHover(experience.id, locationId);
  }, [onLocationHover, experience.id]);

  // The card's three curator actions, bound once for the same reason: the card
  // is memoised, and `onCurate && (() => onCurate(experience))` written inline
  // was a fresh function on every render of this row — which happens whenever
  // the pointer enters or leaves it. `undefined` when the caller passes none, so
  // the card still reads the absence as "this reader cannot curate".
  const handleCurate = useMemo(
    () => (onCurate ? () => onCurate(experience) : undefined),
    [onCurate, experience],
  );
  // A part's own card (#1271), opened from its row and stepped through on the
  // part's card; bound once per object, like the curator's handler below.
  const handleOpenPoint = useMemo(
    () => (onOpenPoint
      ? (pointId: number, pointName: string) => onOpenPoint(experience.id, pointId, pointName)
      : () => {}),
    [onOpenPoint, experience.id],
  );
  // Bound once per object for the same reason, and handed down unchanged to
  // every place row — which is memoised too, and would re-render on a fresh
  // closure per row.
  const handleCorrectPlace = useMemo(
    () => (onCorrectPlace
      ? (location: LocationRowData) => onCorrectPlace(experience, location)
      : undefined),
    [onCorrectPlace, experience],
  );
  // The works half of the same thing: the dialog needs the museum the curator
  // came from, and only the card knows which object its list belongs to.
  const handleCorrectWork = useMemo(
    () => (onCorrectWork
      ? (work: ExperienceTreasure) => onCorrectWork(experience, work)
      : undefined),
    [onCorrectWork, experience],
  );
  const handleUnreject = useMemo(
    () => (onUnreject ? () => onUnreject(experience) : undefined),
    [onUnreject, experience],
  );
  const handleRemoveFromRegion = useMemo(
    () => (onRemoveFromRegion
      ? (why: Reasoned<typeof REGION_REFUSAL_REASON_CODES>) => onRemoveFromRegion(experience, why)
      : undefined),
    [onRemoveFromRegion, experience],
  );

  // The checkbox of a place of no parts is the place's own tick.
  const handleRootCheckboxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onTogglePlace(experience.id, visitedStatus === 'not_visited');
  };

  return (
    <Box
      ref={(el: HTMLDivElement | null) => {
        if (el) {
          itemRefs.current.set(experience.id, el);
        } else {
          itemRefs.current.delete(experience.id);
        }
      }}
    >
      {/* Main list item. A `div`, not the `li` MUI defaults to: the row is placed
          inside one already — by the virtualiser in the region list, and by the
          Rejected section below it — and an `li` inside an `li` is one item too
          many for anything reading the list aloud. */}
      <RowItem
        component="div"
        // `styled(ListItem)` types its ref as the `li` it defaults to; this one
        // renders a `div` (see the note below), which is what the cast says.
        ref={rowElRef as React.RefObject<HTMLLIElement>}
        data-selected={isSelected}
        data-marked={isMarked}
        data-under-person={underPerson !== null}
        // Reachable by script and not by Tab: the list puts the focus in the
        // card a link named once it has opened, and nowhere else.
        tabIndex={-1}
        // The one thing that differs per row, as a variable the classes read.
        style={{ '--tyr-row-color': color } as React.CSSProperties}
        onMouseEnter={() => {
          onHover(experience);
          // Fetch the picture, because this is the moment before the card is
          // opened and the picture is the slow part: measured at 1.3 s, against
          // ~150 ms for the card's two queries. A card cannot open until its size
          // is known, so warming this is what turns a second of spinner into none.
          //
          // The queries are deliberately not warmed. They belong to
          // `publicReadLimiter`, and so do the reads that draw the list itself —
          // `by-region`, its locations batch, the region counts. Two requests per
          // rested row against that pot means a reader who pauses over thirty rows
          // in a minute can have the list itself refused; a spinner for 150 ms is
          // the cheaper end of that trade. The picture costs nothing there: it goes
          // to Wikimedia's CDN, not to us.
          //
          // Still only once the pointer has rested. Sweeping a 467-row list crosses
          // dozens of rows, and a picture fetched for a row the reader never opens
          // is someone else's bandwidth, spent to learn nothing (#557).
          if (warmTimer.current) clearTimeout(warmTimer.current);
          warmTimer.current = setTimeout(() => {
            warmTimer.current = null;
            preloadCardImage(experience.image_url);
          }, HOVER_INTENT_MS);
        }}
        onMouseLeave={() => {
          if (warmTimer.current) clearTimeout(warmTimer.current);
          warmTimer.current = null;
          onLeave();
        }}
        // A drag that selected the name is not a toggle (#1190).
        onClick={(event) => { if (!endsTextSelectionIn(event.currentTarget)) onClick(experience); }}
      >
        {/* A place of no parts: its checkbox. A whole: its state. */}
        {showCheckbox && (
          <VisitIcon>
            {mark && !mark.tickable && (
              <Tooltip title={NO_TICK_BEFORE_1900}>
                <InfoOutlined fontSize="small" aria-label={NO_TICK_BEFORE_1900} sx={{ color: 'text.secondary', ml: '-3px' }} />
              </Tooltip>
            )}
            {(!mark || mark.tickable) && (isWhole ? (
              // Where the checkbox's `edge="start"` puts its box.
              <Box sx={{ display: 'inline-flex', ml: '-12px' }}>
                <VisitStatusMark status={visitedStatus} idleColor="var(--tyr-row-color)" />
              </Box>
            ) : (
            <VisitCheckbox
              edge="start"
              // No ripple in a list row. MUI mounts `TouchRipple` for every
              // `ButtonBase` a render after the button itself, so each row's
              // checkbox cost a second render and a subtree — for nothing a
              // reader scrolling past it will ever see.
              disableRipple
              checked={isVisited}
              disabled={isLoading}
              onClick={handleRootCheckboxClick}
            />
            ))}
          </VisitIcon>
        )}

        {/* Kind color indicator */}
        <KindIcon>
          <PlacePin />
        </KindIcon>

        {/* Experience name */}
        <ListItemText
          primary={
            <TitleRow>
              <TitleText
                variant="body2"
                data-selected={isSelected || isMarked}
                data-visited={isVisited}
                data-closed={Boolean(experience.closure)}
                data-under-person={underPerson !== null}
              >
                {underPerson ?? <PlaceTitle name={shownName} />}
              </TitleText>
              {mark && <NoLongerChip mark={mark} kindId={experience.kind_id} kindName={experience.kind_name} />}
              <OpeningMarks closure={experience.closure} season={experience.season} ruin={experience.ruin} secular={experience.secular} />
              <TreasuresInsideChip count={experience.treasure_count} kindId={experience.kind_id} />
              <FindsOnViewChip count={experience.finds_count} />
              {/* An open card says it itself, right under the row, and so does the head of the row's person. */}
              {!cardOpen && !underPerson && !worldwideOnly && <KnownWorldwideChip place={experience} on="row" />}
              {experience.is_new && (
                <Chip
                  label="New"
                  size="small"
                  color="success"
                  sx={{
                    height: 18,
                    fontSize: '0.6rem',
                    fontWeight: 700,
                    '& .MuiChip-label': { px: 0.5 },
                  }}
                />
              )}
              {count && (
                <Tooltip title={count.name}>
                  <CountChip label={count.text} size="small" variant="outlined" color="info" />
                </Tooltip>
              )}
            </TitleRow>
          }
          // What the place is, or who a famous person was and when they were there, under its name (#1795, #3363).
          secondary={line.subtitle ? <PlaceSubtitle {...line} /> : undefined}
          secondaryTypographyProps={{ component: 'div' }}
        />

        {/* Expand indicator, and the whole of what a reader sees while a card is
            being fetched. It sits inside the row that already exists, at the size
            the chevron already occupied, so waiting costs no movement at all —
            which is the point: the card opens once, at its final size, rather than
            opening early and growing three times underneath the reader. */}
        {/* The row's explicit toggle, named and stating whether the card is open,
            since the row itself is a click target a keyboard cannot reach. */}
        <IconButton
          size="small"
          aria-expanded={isSelected}
          aria-label={`${isSelected ? 'Close' : 'Open'} ${spokenName}`}
          disableRipple
          onClick={(event) => { event.stopPropagation(); onClick(experience); }}
          sx={{ p: 0.25, color: 'action.active' }}
        >
          {expandIndicator}
        </IconButton>
      </RowItem>

      {/* Rendered directly, with no `Collapse` around it. There is no animation to
          run — the height cannot be animated because it is measured, and the
          content is not either (see `ExperienceExpandedDetails`) — and the wrapper
          was not free: MUI sets the wrapper's height through its transition
          machinery, a task later than the commit that inserted the card. The row
          therefore grew in a commit where nothing re-rendered to measure it, and
          the rows below were painted once at offsets for a collapsed row: the row
          under an opening card drawn inside it, for one frame, every time.
          Mounting the content straight into the row puts the insertion, the new
          height and the layout effect that reports it in one commit.
          Mounted only once everything that decides its size is here — see
          `useExperienceCardReady`. */}
      {cardOpen && selectedPointId != null && onClosePoint && onDropPoint && (
        <PointCard
          object={experience}
          pointId={selectedPointId}
          onBack={onClosePoint}
          onOpenPoint={handleOpenPoint}
          onPointGone={onDropPoint}
          steps={pointSteps}
          visited={showCheckbox ? {
            isVisited: isLocationVisited(selectedPointId),
            onToggle: () => onLocationVisitedToggle(selectedPointId, isLocationVisited(selectedPointId)),
            disabled: isLoading,
          } : null}
          onHeightChange={reportHeightChange}
          sidesIn={sidesIn}
        />
      )}
      {cardOpen && selectedPointId == null && (
        <ExperienceExpandedDetails
          experience={experience}
          everyKind={isAboveGroups}
          addressInRow={underPerson !== null && experience.address !== undefined}
          locations={locations}
          locationsResolved={locationsResolved}
          isLocationVisited={isLocationVisited}
          locationRefs={locationRefs}
          showCheckbox={showCheckbox}
          sidesIn={sidesIn}
          regionId={regionId}
          onTogglePlace={onTogglePlace}
          onToggleAllLocations={onToggleAllLocations}
          visitWritePending={isLoading}
          onLocationVisitedToggle={onLocationVisitedToggle}
          onLocationHover={handleLocationHover}
          onCurate={handleCurate}
          onOpenPlace={onOpenPoint ? handleOpenPoint : undefined}
          onCorrectPlace={handleCorrectPlace}
          onCorrectWork={handleCorrectWork}
          onUnreject={handleUnreject}
          onRemoveFromRegion={handleRemoveFromRegion}
          onHeightChange={reportHeightChange}
          isRejected={isRejected}
        />
      )}
      {showCheckbox && <LazyVisitDateLine at={experience.id} />}
      {/* Which places, after "Visited, not sure which part" on the open card:
          under the date that tick offers, never between it and the card (#2121). */}
      {showCheckbox && experience.has_parts && <WholeVisitAsk experienceId={experience.id} inset />}
    </Box>
  );
}

export const ExperienceListItem = memo(ExperienceListItemComponent);
