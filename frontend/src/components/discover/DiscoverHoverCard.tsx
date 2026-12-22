/**
 * Names what the pointer is over, over Discover's map.
 *
 * Its own component and its own subscriber to the hover store, the same shape
 * as map mode's `HoverPreviewCard`: the preview changes on every marker the
 * pointer crosses, and when `DiscoverExperienceView` held it as state, each
 * change re-rendered the view that owns the map and every card in the list
 * (#573). Positioned in the bottom-left corner.
 */

import { useState } from 'react';
import { Box, Typography, alpha } from '@mui/material';
import { useHoverSelector } from '../../hooks/useHoverContext';
import { ImageCreditLine } from '../shared/ImageCreditLine';
import { PlaceSubtitle } from '../shared/PlaceSubtitle';
import { PlaceTitleLine } from '../shared/PlaceTitle';
import { TreasuresInsideChip } from '../shared/TreasuresInsideChip';
import { FindsOnViewChip } from '../shared/FindsOnViewChip';
import { HoverMarks } from '../shared/OpeningMarks';
import { GroundPlacesList } from '../experienceMarkers/GroundChooser';

export function DiscoverHoverCard() {
  const hoverPreview = useHoverSelector(s => s.hoverPreview);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!hoverPreview) return null;
  const picture = hoverPreview.imageUrl && hoverPreview.imageUrl !== failedUrl
    ? hoverPreview.imageUrl : null;

  return (
    <Box
      sx={{
        position: 'absolute',
        bottom: 12,
        left: 12,
        zIndex: 3,
        width: 260,
        maxWidth: 'calc(100% - 24px)',
        // The theme's surface, so the card's text is read on it in either theme.
        bgcolor: theme => alpha(theme.palette.background.paper, 0.97),
        backdropFilter: 'blur(10px)',
        border: 1,
        borderColor: 'divider',
        borderRadius: 2,
        overflow: 'hidden',
        boxShadow: '0 10px 30px rgba(0,0,0,0.20)',
        pointerEvents: 'none',
        animation: 'tyrDiscoverHoverIn 170ms cubic-bezier(0.2, 0.8, 0.2, 1)',
      }}
    >
      {picture && (
        <Box
          component="img"
          // Keyed on the address: another object mounts a fresh <img>, which shows
          // nothing until its own picture decodes, where a reused one keeps drawing
          // the last object's photograph meanwhile (#844).
          key={picture}
          src={picture}
          alt={hoverPreview.experienceName}
          sx={{
            width: '100%',
            maxHeight: 180,
            objectFit: 'contain',
            display: 'block',
            backgroundColor: 'grey.100',
          }}
          // Held as *which* picture failed, not as a flag: this card stays mounted
          // while the pointer crosses objects, so a flag would blank every picture
          // after the first refusal — and four of these URLs in five refuse (#557).
          onError={() => setFailedUrl(hoverPreview.imageUrl)}
        />
      )}
      <Box sx={{ p: 1, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        {/* Wherever the work appears, including here. */}
        {picture && <ImageCreditLine credit={hoverPreview.imageCredit} surface="line" />}
        {/* Outlines overlap under the pointer: every place there, and a click asks which (#2776). */}
        {hoverPreview.placesHere && hoverPreview.placesHere.length > 1 ? (
          <GroundPlacesList places={hoverPreview.placesHere} />
        ) : (
          <>
            <PlaceTitleLine name={hoverPreview.experienceName} variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.2 }} />
            <PlaceSubtitle subtitle={hoverPreview.subtitle} saysWho={hoverPreview.saysWho} />
            <HoverMarks marks={hoverPreview.marks} />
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
        )}
      </Box>
      <style>{`
        @keyframes tyrDiscoverHoverIn {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>
    </Box>
  );
}
