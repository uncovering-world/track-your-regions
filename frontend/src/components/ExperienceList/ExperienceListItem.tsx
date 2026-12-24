import { memo, useEffect, useRef } from 'react';
import {
  Box,
  ListItemText,
  IconButton,
  Tooltip,
} from '@mui/material';
import ChevronRight from '@mui/icons-material/ChevronRight';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import type { Experience, ExperienceLocation } from '../../api/experiences';
import type { SectionMark } from '../shared/sectionMarks';
import { NewChip } from '../shared/NewChip';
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
import { nameInKind } from '../../utils/placeKinds';
import { preloadCardImage } from '../../utils/imagePreload';
import { endsTextSelectionIn } from '../../utils/textSelection';
import { subscribeToHoverTarget, useHoverActions } from '../../hooks/useHoverContext';
import {
  CountChip, KindIcon, PlacePin, RowItem, TitleRow, TitleText, VisitCheckbox, VisitIcon,
} from './ExperienceListItem.styles';
import { VisitStatusMark } from '../shared/VisitStatusMark';
import type { VisitedStatus } from '@tyr/shared/visits';
import type { WholeProgress } from '@tyr/shared/visits';
import { castGroupCount, placesCount, wholeCountLabel, type VisitCount } from '../shared/visitWords';
import { PlaceTitle } from '../shared/PlaceTitle';
import { LazyVisitDateLine } from '../shared/lazyVisitTrips';

/**
 * How long the pointer must rest on a row before its place's picture is fetched.
 *
 * Long enough that sweeping a list does not fetch, short enough that it is done
 * by the time a reader who meant to click has clicked.
 */
const HOVER_INTENT_MS = 140;


export interface ExperienceListItemProps {
  /** The place, under a person where its kind is listed by the person (#3462). */
  experience: ListedPlace;
  locations?: ExperienceLocation[];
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
  showCheckbox: boolean;
  isLoading: boolean;
  // Every callback takes the experience it concerns rather than closing over it.
  // A closure would be a new function on each parent render, and this component
  // is memoised — one unstable prop and the memo does nothing.
  onHover: (experience: Experience) => void;
  onLeave: () => void;
  onClick: (experience: ListedPlace) => void;
  /**
   * Tick the place itself, or take its own tick back: the checkbox of a place
   * of no parts, the same as Discover's (#2120).
   */
  onTogglePlace: (experienceId: number, tick: boolean) => void;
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
  visitedStatus,
  progress,
  showCheckbox,
  isLoading,
  onHover,
  onLeave,
  onClick,
  onTogglePlace,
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
  // A curator's rejected row is under no kind.
  const shownName = nameInKind(experience, isRejected);
  const color = experienceColor(experience.kind_id, experience.type);

  // Use batch locations from parent (shared hook) — no per-item fetch
  const totalLocations = locations?.length ?? (experience.location_count ?? 0);

  // The row's visited state is the place's own, read once for Map mode and
  // Discover alike: a visit to *Maman* in Bilbao marks it visited on Canada's
  // list too, and the Struve Arc after a station in Finland is visited in
  // Moldova's, "1 of 34" beside it (ADR-0206).
  const isVisited = visitedStatus === 'visited';
  // A whole is ticked by its parts, on its page, so its row shows the state
  // and ticks nothing (#2120).
  const isWhole = experience.has_parts;
  const { name: spokenName, underPerson, line } = rowWords(experience, shownName);
  // One count on the row, the same in every region's list: a whole's over its
  // leaves, "1 of 34" for the Struve Arc in Moldova's list after a station in
  // Finland; a work cast more than once how many places it stands in, each of
  // which is the work, so never "1 of 4" (ADR-0232 decision 4); any other
  // place's how many places it is shown at. How many of them lie in this
  // region is its page's to say.
  let count: VisitCount | null = null;
  if (experience.cast_group) count = castGroupCount(experience.leaf_count);
  else if (isWhole) count = wholeCountLabel(experience.leaf_count, progress, showCheckbox);
  else if (totalLocations > 1) count = placesCount(totalLocations);

  // The checkbox of a place of no parts is the place's own tick.
  const handleRootCheckboxClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onTogglePlace(experience.id, visitedStatus === 'not_visited');
  };

  return (
    <Box>
      {/* Main list item. A `div`, not the `li` MUI defaults to: the row is placed
          inside one already — by the virtualiser in the region list, and by the
          Rejected section below it — and an `li` inside an `li` is one item too
          many for anything reading the list aloud. */}
      <RowItem
        component="div"
        // `styled(ListItem)` types its ref as the `li` it defaults to; this one
        // renders a `div` (see the note below), which is what the cast says.
        ref={rowElRef as React.RefObject<HTMLLIElement>}
        data-under-person={underPerson !== null}
        // The one thing that differs per row, as a variable the classes read.
        style={{ '--tyr-row-color': color } as React.CSSProperties}
        onMouseEnter={() => {
          onHover(experience);
          // Fetch the picture, because this is the moment before the place is
          // opened and the picture is the slow part: measured at 1.3 s, against
          // ~150 ms for the page's own reads. Those are not warmed: they share
          // `publicReadLimiter` with the reads that draw the list, so a reader who
          // pauses over thirty rows in a minute could have the list refused.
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
        // A drag that selected the name opens nothing (#1190).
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
              {/* The head of the row's person says it itself. */}
              {!underPerson && !worldwideOnly && <KnownWorldwideChip place={experience} on="row" />}
              {experience.is_new && <NewChip />}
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

        {/* The row is a click target a keyboard cannot reach, so it holds a named
            button that opens the place, where the keyboard is put back when the
            place is closed (`useWayBack`). */}
        <IconButton
          size="small"
          data-place={experience.id}
          aria-label={`Open ${spokenName}`}
          disableRipple
          onClick={(event) => { event.stopPropagation(); onClick(experience); }}
          sx={{ p: 0.25, color: 'action.active' }}
        >
          <ChevronRight fontSize="small" />
        </IconButton>
      </RowItem>

      {showCheckbox && <LazyVisitDateLine at={experience.id} />}
    </Box>
  );
}

export const ExperienceListItem = memo(ExperienceListItemComponent);
