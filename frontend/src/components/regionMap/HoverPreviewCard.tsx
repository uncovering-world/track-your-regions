/**
 * The card that names what the pointer is over, drawn on top of the map.
 *
 * Its own component, and its own subscriber to the hover context, so that the
 * map does not have to be. Read as `hoverPreview` in `RegionMapVT` and rendered
 * inline, a mouse move across a list of places re-renders the
 * whole map — react-map-gl reconciling every `<Source>` and `<Layer>` per event,
 * which on the Historic Centre of Saint Petersburg's 112 places is seconds of
 * lag between the pointer and the ring. Here, the only thing a hover re-renders
 * on the map side is this card.
 *
 * It keeps one corner, so the eye knows where to look, and leaves the dot its
 * ring alone: a card or a name at the dot covers the places round it (#3722).
 * It still needs the map, which says whether the place lies in that corner.
 */

import { useEffect, useMemo, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { Box, Typography, alpha, keyframes } from '@mui/material';
import type { MapRef } from 'react-map-gl/maplibre';
import { useHoverActions, useHoverSelector, type HoverPreview } from '../../hooks/useHoverContext';
import { extractImageUrl, toThumbnailUrl } from '../../utils/imageUrl';
import { ImageCreditLine } from '../shared/ImageCreditLine';
import { PlaceSubtitle } from '../shared/PlaceSubtitle';
import { PlaceTitleLine } from '../shared/PlaceTitle';
import { TreasuresInsideChip } from '../shared/TreasuresInsideChip';
import { FindsOnViewChip } from '../shared/FindsOnViewChip';
import { HoverMarks } from '../shared/OpeningMarks';
import { useVisitedExperiences } from '../../hooks/useVisitedExperiences';
import { GroundPlacesList } from '../experienceMarkers/GroundChooser';

/**
 * The card's entrance, defined next to the thing that plays it.
 *
 * A `<style>` block inside `RegionMapVT` would work only while that component
 * is the sole renderer and the block renders unconditionally. This component is
 * exported and standalone: a second caller would get a card that appears with
 * no animation and no error to say why.
 */
const cardIn = keyframes`
  from { opacity: 0; transform: translateY(8px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
`;

const WIDTH = 260;
const EDGE = 16;
/** The tallest the card gets, with its picture, and the ring round a dot. */
const TALLEST = 340;
const RING = 24;

/** The card's own corner, beside the list and clear of the map's buttons, and above its credits. */
const CORNER = { left: EDGE, bottom: 'calc(32px + var(--map-covered, 0px))' } as const;
/** Where it stands aside to. The world layer's controls say how far down they reach. */
const ABOVE = { left: EDGE, top: 'calc(var(--tyr-map-chrome-bottom, 8px) + 8px)' } as const;

/** Whether the card in its corner would lie over this point of the map. */
function underTheCorner(map: maplibregl.Map, { x, y }: { x: number; y: number }): boolean {
  const foot = map.getCanvas().clientHeight - (map.getPadding().bottom ?? 0);
  return x < EDGE + WIDTH + RING && y > foot - EDGE * 2 - TALLEST - RING;
}

/**
 * Whether the card has to stand aside: the place it describes lies in its corner, or the pointer has
 * moved there along an outline.
 */
function useInTheWay(preview: HoverPreview | null, map: maplibregl.Map | undefined): boolean {
  const [pointed, setPointed] = useState(false);
  const shown = preview !== null;
  useEffect(() => {
    if (!map || !shown) return undefined;
    const follow = (event: maplibregl.MapMouseEvent) => setPointed(underTheCorner(map, event.point));
    map.on('mousemove', follow);
    return () => {
      map.off('mousemove', follow);
      setPointed(false);
    };
  }, [map, shown]);
  return pointed || (preview !== null && map !== undefined && underTheCorner(map, map.project([preview.longitude, preview.latitude])));
}

interface HoverPreviewCardProps {
  mapRef: React.RefObject<MapRef | null>;
  mapLoaded: boolean;
}

export function HoverPreviewCard({ mapRef, mapLoaded }: HoverPreviewCardProps) {
  // The store holds this object, so the selector hands back the same reference
  // until the preview itself changes — which is what keeps the card still while
  // the pointer crosses places of the object it already describes.
  const hoverPreview = useHoverSelector(s => s.hoverPreview);

  // Held as *which* picture failed, not as a flag: this card stays mounted while
  // the pointer crosses objects, so a flag would blank every picture after the
  // first refusal — and four of these URLs in five refuse (#557).
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const image = useMemo(() => {
    if (!hoverPreview) return null;
    const imageUrl = extractImageUrl(hoverPreview.imageUrl);
    const url = imageUrl ? toThumbnailUrl(imageUrl, 720) : null;
    return url && url !== failedUrl ? url : null;
  }, [hoverPreview, failedUrl]);

  const inTheWay = useInTheWay(hoverPreview, mapLoaded ? mapRef.current?.getMap() : undefined);
  const { setHoverPreview } = useHoverActions();
  const shown = hoverPreview !== null;
  useEffect(() => {
    if (!shown) return undefined;
    const away = (event: KeyboardEvent) => { if (event.key === 'Escape') setHoverPreview(null); };
    window.addEventListener('keydown', away);
    return () => window.removeEventListener('keydown', away);
  }, [shown, setHoverPreview]);

  if (!hoverPreview) return null;

  return (
    <Box
      data-hover-card=""
      sx={{
        position: 'absolute',
        ...(inTheWay ? ABOVE : CORNER),
        zIndex: 3,
        width: WIDTH,
        maxWidth: 'calc(100% - 32px)',
        // The theme's surface, so the card's text is read on it in either theme.
        bgcolor: theme => alpha(theme.palette.background.paper, 0.97),
        backdropFilter: 'blur(10px)',
        border: 1,
        borderColor: 'divider',
        borderRadius: 2,
        overflow: 'hidden',
        boxShadow: '0 10px 30px rgba(0,0,0,0.20)',
        pointerEvents: 'none',
        // Late, so that a pointer crossing a crowd of dots flashes no cards; from one dot straight to
        // the next the card stays mounted and only its words change.
        animation: `${cardIn} 170ms cubic-bezier(0.2, 0.8, 0.2, 1) 100ms backwards`,
      }}
    >
      {image && (
        <Box
          component="img"
          // Keyed on the address: another object mounts a fresh <img>, which shows
          // nothing until its own picture decodes, where a reused one keeps drawing
          // the last object's photograph meanwhile (#844).
          key={image}
          src={image}
          alt={hoverPreview.words?.title ?? hoverPreview.experienceName}
          sx={{
            width: '100%',
            maxHeight: 180,
            objectFit: 'contain',
            display: 'block',
            backgroundColor: 'action.hover',
          }}
          onError={() => setFailedUrl(image)}
        />
      )}
      <Box sx={{ p: 1, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        {/* Outlines overlap under the pointer: every place there, under the
            first one's picture, and a click asks which (#2776). */}
        {hoverPreview.placesHere && hoverPreview.placesHere.length > 1
          ? <GroundPlacesList places={hoverPreview.placesHere} />
          : <OnePlace preview={hoverPreview} />}
        {/* The largest picture the map ever shows, so the licence condition
            applies here as much as on the detail panel: the author is named
            wherever the work appears. */}
        {image && hoverPreview.pictureOfObject && hoverPreview.locationName && (
          // A part with no picture of its own shows the whole site's, and says
          // so where the credit is read (#1270): one pile dwelling's photograph
          // standing for another's is the claim this would otherwise make.
          <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.2 }}>
            The whole site's picture; this part has none of its own
          </Typography>
        )}
        {image && <ImageCreditLine credit={hoverPreview.imageCredit} surface="line" />}
      </Box>
    </Box>
  );
}

/** The card's body for one place: what a pin's hover names. */
function OnePlace({ preview: hoverPreview }: { preview: HoverPreview }) {
  const { title, under } = hoverPreview.words ?? { title: hoverPreview.experienceName, under: hoverPreview.locationName };
  return (
    <>
      <PlaceTitleLine name={title} variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.2 }} />
      <PlaceSubtitle subtitle={hoverPreview.subtitle} saysWho={hoverPreview.saysWho} />
      {under && (
        // Two lines, since a World Heritage site's name is long and this is where a part says it.
        <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.3, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', overflowWrap: 'anywhere' }}>
          {under}
        </Typography>
      )}
      <HoverMarks marks={hoverPreview.marks} />
      {hoverPreview.castGroup && <SeenWorkLine experienceId={hoverPreview.experienceId} />}
      {Boolean(hoverPreview.kindName || hoverPreview.treasureCount || hoverPreview.findsCount) && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
          {hoverPreview.kindName && (
            <Typography variant="caption" sx={{ color: 'text.secondary', opacity: 0.85 }} noWrap>
              {hoverPreview.kindName}
            </Typography>
          )}
          <TreasuresInsideChip count={hoverPreview.treasureCount} kindId={hoverPreview.kindId} />
          <FindsOnViewChip count={hoverPreview.findsCount} />
        </Box>
      )}
    </>
  );
}

/**
 * "You have seen it" on a cast's pin of a work the traveller has seen at any
 * one cast (ADR-0232 decision 4): *Maman*'s pin in Minato, after a tick in
 * Bilbao. Nothing for a work not seen, nor for a visitor not signed in. Its own
 * component, so the visit read is asked only of a work cast more than once.
 */
function SeenWorkLine({ experienceId }: { experienceId: number }) {
  const { visitedStatusOf } = useVisitedExperiences();
  if (visitedStatusOf(experienceId) !== 'visited') return null;
  return (
    <Typography variant="caption" sx={{ color: 'success.main', fontWeight: 600, lineHeight: 1.2 }}>
      You have seen it
    </Typography>
  );
}
