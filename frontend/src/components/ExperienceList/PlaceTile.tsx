import { memo, useEffect, useRef, useState, type RefObject } from 'react';
import { Box, ButtonBase, styled } from '@mui/material';
import type { ListedPlace } from '../../utils/personRows';
import { subscribeToHoverTarget, useHoverActions } from '../../hooks/useHoverContext';
import { usePlaceCard } from '../../hooks/usePlaceCard';
import { extractImageUrl, toThumbnailUrl } from '../../utils/imageUrl';
import { preloadCardImage } from '../../utils/imagePreload';
import { nameInKind } from '../../utils/placeKinds';
import { ImageCreditLine } from '../shared/ImageCreditLine';
import { PlaceTitle } from '../shared/PlaceTitle';
import { subtitleOf, wordsUnderPerson } from '../shared/lifeWords';
import { PlaceMarks } from './PlaceMarks';
import { PAST_PORTRAIT } from './PersonHeader';
import { PlaceTick } from './PlaceTick';
import { drawnShape } from './wallRows';

export interface PlaceProps {
  place: ListedPlace;
  /** Shown among every kind: a place of several is called by its own name. */
  ownName: boolean;
  worldwideSaid: boolean;
  onOpen: (place: ListedPlace) => void;
  onTicked: (experienceId: number) => void;
  /** Of a place made of parts, the ids of those here, which its row answers for on the map; absent for any other. */
  partIds?: ReadonlySet<number>;
  /** Its parts are unfolded under it. */
  isUnfolded?: boolean;
  onUnfold: (experienceId: number) => void;
}

/** How long the pointer rests on a place before its page's picture is fetched: a sweep over the list fetches nothing (#557). */
const HOVER_INTENT_MS = 140;

/**
 * A place in the list and its pin on the map answer the pointer together. The list's own hover is
 * told to the store, and the mark of a hovered pin is written on the element, so neither renders.
 */
function usePlaceHover(place: ListedPlace, partIds?: ReadonlySet<number>): { ref: RefObject<HTMLDivElement | null>; onMouseEnter: () => void; onMouseLeave: () => void } {
  const { store, setHoveredFromList } = useHoverActions();
  const ref = useRef<HTMLDivElement>(null);
  const resting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => subscribeToHoverTarget(store, ({ hoveredExperienceId, hoveredLocationId }) => {
    ref.current?.toggleAttribute('data-hovered', hoveredExperienceId === place.id || (hoveredLocationId !== null && (partIds?.has(hoveredLocationId) ?? false)));
  }), [store, place.id, partIds]);
  useEffect(() => () => clearTimeout(resting.current), []);
  return {
    ref,
    onMouseEnter: () => {
      setHoveredFromList(place.id, null);
      clearTimeout(resting.current);
      resting.current = setTimeout(() => preloadCardImage(place.image_url), HOVER_INTENT_MS);
    },
    onMouseLeave: () => {
      setHoveredFromList(null, null);
      clearTimeout(resting.current);
    },
  };
}

const RING = { outline: '3px solid', outlineOffset: 2 } as const;

const Tile = styled(Box)(({ theme }) => ({
  position: 'relative',
  minWidth: 0,
  '& [data-photo]': { borderRadius: theme.shape.borderRadius },
  '&:hover [data-photo], &[data-hovered] [data-photo]': { ...RING, outlineColor: theme.palette.text.primary },
}));

const Open = styled(ButtonBase)({
  display: 'block', width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit', borderRadius: 4,
});

const Photo = styled('img')(({ theme }) => ({
  display: 'block', width: '100%', objectFit: 'cover', objectPosition: '50% 20%',
  backgroundColor: theme.palette.background.shade100,
}));

/** What a row may grow by to fill the list's width, which it is laid out a little under. A height, so a short row stays level. */
const HEIGHT_TO_SPARE = 8;

const TWO_LINES = { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', overflowWrap: 'anywhere' } as const;
const ONE_LINE = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const;

/** What a place is called and the line under it: what a person did there, under their name (#3462). */
function wordsOf(place: ListedPlace, ownName: boolean): { spoken: string; title: string; line: string | null } {
  if (place.under_person !== undefined) {
    const { title, line, name } = wordsUnderPerson(place.under_person, place);
    return { spoken: name, title, line };
  }
  const name = nameInKind(place, ownName && (place.kinds?.length ?? 0) > 1);
  return { spoken: name, title: name, line: subtitleOf(place).subtitle };
}

/** The widths Commons keeps a photograph at, those a list draws. */
const KEPT_WIDTHS = [120, 250, 330, 500, 960];
const keptWidth = (drawn: number): number => KEPT_WIDTHS.find(kept => kept >= drawn) ?? 960;

/** The photograph at the width it is drawn at, and at twice it for a dense screen. */
function photoSources(place: ListedPlace, width: number): { src: string; srcSet: string } {
  const url = extractImageUrl(place.image_url ?? null) ?? '';
  const [once, twice] = [keptWidth(width), keptWidth(width * 2)];
  return { src: toThumbnailUrl(url, once), srcSet: `${toThumbnailUrl(url, twice)} 2x` };
}

/** A place by its photograph, whole and as high as the rest of its row (ADR-0314, #3700). */
export const PlaceTile = memo(function PlaceTile({ place: listed, ownName, worldwideSaid, onOpen, onTicked, partIds, isUnfolded = false, onUnfold, height }: PlaceProps & { height: number }) {
  const { place, waits } = usePlaceCard(listed);
  const { spoken, title, line } = wordsOf(place, ownName);
  const hover = usePlaceHover(place, partIds);
  const shape = drawnShape(place);
  const width = shape * height;
  const sources = photoSources(place, width);
  // A photograph that did not load leaves its frame empty, with nobody credited for it.
  const [failed, setFailed] = useState<string | null>(null);
  const missing = sources.src === '' || failed === sources.src;
  return (
    // It grows and gives way by its shape, so a row stays level while the list is dragged wider.
    <Tile {...hover} sx={{ flex: `${shape} ${shape} ${width}px`, maxWidth: shape * (height + HEIGHT_TO_SPARE) }}>
      <Open data-place={place.id} onClick={() => onOpen(listed)}>
        {missing
          ? <Photo as="div" data-photo="" sx={{ aspectRatio: shape }} />
          : <Photo data-photo="" sx={{ aspectRatio: shape }} {...sources} alt="" loading="lazy" decoding="async" onError={() => setFailed(sources.src)} />}
        <Box sx={{ mt: 0.75, fontWeight: 600, lineHeight: 1.25, ...TWO_LINES }}><PlaceTitle name={title} /></Box>
        {line && <Box sx={{ typography: 'caption', color: 'text.secondary', lineHeight: 1.35, ...ONE_LINE }} title={line}>{line}</Box>}
        {/* Its room is kept while it is read, so the rows under it stay where they are. */}
        {!line && waits && listed.subtitle === undefined && <Box aria-hidden sx={{ typography: 'caption', lineHeight: 1.35 }}>{'\u00a0'}</Box>}
      </Open>
      <PlaceMarks place={place} worldwideSaid={worldwideSaid} parts={partIds && { open: isUnfolded, onToggle: () => onUnfold(place.id) }} />
      <Box sx={{ position: 'absolute', top: 0, left: 0 }}><PlaceTick place={place} name={spoken} onTicked={onTicked} onPhoto={!missing} /></Box>
      {/* The badge stands in the corner of a frame of the photograph's own shape. */}
      {!missing && (
        <Box sx={{ position: 'absolute', inset: '0 0 auto 0', aspectRatio: shape, pointerEvents: 'none', '& > *': { pointerEvents: 'auto' } }}>
          <ImageCreditLine credit={place.image_credit} surface="badge" />
        </Box>
      )}
    </Tile>
  );
});

const Row = styled(Box)(({ theme }) => ({
  display: 'flex', alignItems: 'center', gap: theme.spacing(1), minHeight: 56, padding: theme.spacing(0.5, 0),
  borderBottom: '1px solid', borderColor: theme.palette.divider,
  '&:hover, &[data-hovered]': { backgroundColor: theme.palette.action.hover },
}));

/** Under a person's head the name leads: their places are quieter, and no line parts them from it. */
const UNDER_PERSON = { pl: PAST_PORTRAIT, borderBottom: 0, minHeight: 48, '& [data-title]': { fontWeight: 400 } } as const;

/** A place by its name, where it has no photograph, or under the person whose place it was. */
export const PlaceRow = memo(function PlaceRow({ place: listed, ownName, worldwideSaid, onOpen, onTicked, partIds, isUnfolded = false, onUnfold }: PlaceProps) {
  const { place } = usePlaceCard(listed);
  const { spoken, title, line } = wordsOf(place, ownName);
  const hover = usePlaceHover(place, partIds);
  return (
    <Row {...hover} sx={place.under_person === undefined ? undefined : UNDER_PERSON}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Open data-place={place.id} onClick={() => onOpen(listed)} aria-label={place.under_person === undefined ? undefined : spoken}>
          <Box data-title="" sx={{ fontWeight: 600, lineHeight: 1.3, ...TWO_LINES }}><PlaceTitle name={title} /></Box>
          {line && <Box sx={{ typography: 'caption', color: 'text.secondary', ...TWO_LINES }}>{line}</Box>}
        </Open>
        <PlaceMarks place={place} worldwideSaid={worldwideSaid || place.under_person !== undefined} parts={partIds && { open: isUnfolded, onToggle: () => onUnfold(place.id) }} />
      </Box>
      <PlaceTick place={place} name={spoken} onTicked={onTicked} />
    </Row>
  );
});
