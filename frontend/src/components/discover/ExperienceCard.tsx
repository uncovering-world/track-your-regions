/**
 * ExperienceCard — Compact horizontal layout for sidebar.
 * Shows thumbnail, kind, country, name, and visited status.
 */

import { Box, ButtonBase, Typography, Chip, Checkbox, Tooltip, IconButton } from '@mui/material';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import TuneIcon from '@mui/icons-material/Tune';
import BlockIcon from '@mui/icons-material/Block';
import PlaceIcon from '@mui/icons-material/Place';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { extractImageUrl, toThumbnailUrl } from '../../hooks/useExperienceContext';
import { experienceColors, shortKindName } from '../../utils/kindColors';
import { nameInKind } from '../../utils/placeKinds';
import { typeWordsOf } from '../../utils/typeChoices';
import { inDangerLabel } from '../../utils/dangerLabel';
import type { Experience } from '../../api/experiences';
import type { SectionMark } from '../shared/sectionMarks';
import { NoLongerChip } from '../shared/NoLongerChip';
import { OpeningMarks } from '../shared/OpeningMarks';
import { NO_TICK_BEFORE_1900 } from '../shared/noLongerWords';
import { TreasuresInsideChip } from '../shared/TreasuresInsideChip';
import { FindsOnViewChip } from '../shared/FindsOnViewChip';
import { KnownWorldwideChip } from '../shared/KnownWorldwideChip';
import { PlaceSubtitle } from '../shared/PlaceSubtitle';
import { PlaceTitleLine } from '../shared/PlaceTitle';
import { subtitleOf } from '../shared/lifeWords';
import { VisitStatusMark } from '../shared/VisitStatusMark';
import type { VisitedStatus } from '@tyr/shared/visits';
import type { WholeProgress } from '@tyr/shared/visits';
import { castGroupCount, placesCount, wholeCountLabel, type VisitCount } from '../shared/visitWords';

interface CardSurfaceInputs {
  isRejected: boolean | undefined;
  isVisited: boolean;
  /** Closed today (#2649): greyed, still counted. */
  isClosed: boolean;
  isHovered: boolean;
  isSelected: boolean;
  catStyle: { border: string };
}

interface CardSurfaceStyle {
  bgcolor: string;
  borderLeftColor: string;
  cardOpacity: number;
  titleColor: string;
}

function computeCardSurfaceStyle(input: CardSurfaceInputs): CardSurfaceStyle {
  const { isRejected, isVisited, isClosed, isHovered, isSelected, catStyle } = input;

  let bgcolor = 'transparent';
  if (isRejected) bgcolor = 'rgba(239, 68, 68, 0.04)';
  else if (isHovered) bgcolor = 'action.hover';
  else if (isSelected) bgcolor = 'primary.50';

  let borderLeftColor = 'transparent';
  if (isRejected) borderLeftColor = 'error.main';
  else if (isSelected) borderLeftColor = 'primary.main';
  else if (isHovered) borderLeftColor = catStyle.border;

  let cardOpacity = 1;
  if (isRejected) cardOpacity = 0.55;
  else if (isVisited) cardOpacity = 0.7;

  let titleColor = 'text.primary';
  if (isRejected) titleColor = 'error.main';
  else if (isVisited || isClosed) titleColor = 'text.secondary';

  return { bgcolor, borderLeftColor, cardOpacity, titleColor };
}

interface ExperienceCardProps {
  experience: Experience;
  /** Visited: a whole once one place of it is (ADR-0206). */
  isVisited: boolean;
  /** How far through the whole the traveller is (ADR-0206), absent where they have not been. */
  progress?: WholeProgress;
  isHovered?: boolean;
  isSelected?: boolean;
  onClick: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onVisitedToggle?: (e: React.MouseEvent) => void;
  /** A visit write is on its way: the checkbox waits for it (#2120). */
  visitDisabled?: boolean;
  showCheckbox: boolean;
  /** Curator: opens curation dialog */
  onCurate?: () => void;
  /** What ended, on a card of its kind's section (ADR-0217 decision 7): its chip, and no tick before 1900. */
  mark?: SectionMark;
}

export function ExperienceCard({
  experience,
  isVisited,
  progress,
  isHovered = false,
  isSelected = false,
  onClick,
  onMouseEnter,
  onMouseLeave,
  onVisitedToggle,
  visitDisabled = false,
  showCheckbox,
  onCurate,
  mark,
}: ExperienceCardProps) {
  const tickable = !mark || mark.tickable;
  // A whole visited at one of its places reads visited like any place, and
  // its count says how much of it is left (ADR-0206).
  const visitState: VisitedStatus = isVisited ? 'visited' : 'not_visited';
  // The count Map mode's row shows, from the same formatter: "1 of 34" for the
  // Struve Arc after one station, in every region's list (ADR-0206).
  let count: VisitCount | null = null;
  if (experience.cast_group) count = castGroupCount(experience.leaf_count);
  else if (experience.has_parts) count = wholeCountLabel(experience.leaf_count, progress, showCheckbox);
  else if (experience.location_count > 1) count = placesCount(experience.location_count);
  const isRejected = experience.is_rejected;
  const imageUrl = extractImageUrl(experience.image_url);
  // The kind's colour, refined by the type where the types are told apart —
  // one rule for the card's edge, its chip and its pin (#814).
  const colors = experienceColors(experience.kind_id, experience.type);
  const typeWords = typeWordsOf(experience);
  const catStyle = { bg: colors.bg, text: colors.text, border: colors.primary };

  const cardStyle = computeCardSurfaceStyle({
    isRejected, isVisited, isClosed: Boolean(experience.closure), isHovered, isSelected, catStyle,
  });
  const { bgcolor, borderLeftColor, cardOpacity, titleColor } = cardStyle;

  return (
    <Box
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      sx={{
        display: 'flex',
        gap: 1.5,
        p: 1.25,
        cursor: 'pointer',
        bgcolor,
        borderLeft: '3px solid',
        borderLeftColor,
        borderBottom: '1px solid',
        borderBottomColor: 'divider',
        transition: 'all 0.15s ease',
        '&:hover': { bgcolor: 'action.hover' },
        opacity: cardOpacity,
      }}
    >
      {/* Thumbnail */}
      <Box
        sx={{
          width: 56,
          height: 56,
          flexShrink: 0,
          borderRadius: 1,
          overflow: 'hidden',
          bgcolor: 'background.shade100',
          position: 'relative',
        }}
      >
        {imageUrl ? (
          <Box
            component="img"
            src={toThumbnailUrl(imageUrl, 120)}
            alt=""
            loading="lazy"
            sx={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              filter: isVisited ? 'saturate(0.4)' : 'none',
            }}
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
            }}
          />
        ) : (
          <Box
            sx={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: catStyle.bg,
            }}
          >
            <Typography sx={{ fontSize: '0.55rem', color: catStyle.text }}>
              {/* The type's initial, or the kind's where the kind has no types — a
                  museum is not "?", it is an art museum (#814). */}
              {(experience.type ?? shortKindName(experience.kind_name))?.charAt(0).toUpperCase() || '?'}
            </Typography>
          </Box>
        )}
        {isVisited && (
          <CheckCircleIcon
            sx={{
              position: 'absolute',
              bottom: 1,
              right: 1,
              fontSize: 14,
              color: 'success.main',
              bgcolor: 'white',
              borderRadius: '50%',
            }}
          />
        )}
      </Box>

      {/* Text content */}
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 0.25 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
          {/* The name is the card's one control that opens it, so a keyboard
              reaches every place: a whole's card holds no checkbox to stop on,
              and its parts are ticked on the panel this opens (#2120). */}
          <ButtonBase
            disableRipple
            onClick={(e) => {
              e.stopPropagation();
              onClick();
            }}
            sx={{ minWidth: 0, maxWidth: '100%', justifyContent: 'flex-start', textAlign: 'left', borderRadius: 0.5 }}
          >
            <PlaceTitleLine
              name={nameInKind(experience)}
              component="span"
              variant="body2"
              sx={{
                display: 'block',
                fontWeight: 600,
                fontSize: '0.8rem',
                lineHeight: 1.3,
                textDecoration: (isRejected || isVisited) ? 'line-through' : 'none',
                color: titleColor,
              }}
            />
          </ButtonBase>
          {experience.is_new && (
            <Chip
              label="New"
              size="small"
              color="success"
              sx={{
                height: 16,
                fontSize: '0.55rem',
                fontWeight: 700,
                '& .MuiChip-label': { px: 0.5 },
                flexShrink: 0,
              }}
            />
          )}
          {mark && <NoLongerChip mark={mark} kindId={experience.kind_id} kindName={experience.kind_name} />}
          <OpeningMarks closure={experience.closure} season={experience.season} ruin={experience.ruin} secular={experience.secular} />
          <TreasuresInsideChip count={experience.treasure_count} kindId={experience.kind_id} />
          <FindsOnViewChip count={experience.finds_count} />
          {count && (
            <Tooltip title={count.name}>
              <Chip
                icon={<PlaceIcon sx={{ fontSize: '0.6rem !important' }} />}
                label={count.text}
                size="small"
                sx={{
                  height: 16,
                  fontSize: '0.55rem',
                  fontWeight: 600,
                  '& .MuiChip-label': { px: 0.5 },
                  '& .MuiChip-icon': { ml: 0.25 },
                  flexShrink: 0,
                }}
              />
            </Tooltip>
          )}
        </Box>
        {/* What the place is, or who a famous person was and when they were there, under its name (#1795, #3363). */}
        <PlaceSubtitle {...subtitleOf(experience)} />
        <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
          {isRejected && (
            <Chip
              icon={<BlockIcon sx={{ fontSize: '0.6rem !important' }} />}
              label="Rejected"
              size="small"
              color="error"
              variant="outlined"
              sx={{
                height: 16,
                fontSize: '0.55rem',
                '& .MuiChip-label': { px: 0.5 },
                '& .MuiChip-icon': { ml: 0.25 },
              }}
            />
          )}
          {typeWords.length > 0 && (
            <Chip
              label={typeWords.join(' · ')}
              size="small"
              sx={{
                bgcolor: catStyle.bg,
                color: catStyle.text,
                fontWeight: 600,
                fontSize: '0.55rem',
                height: 16,
                '& .MuiChip-label': { px: 0.5 },
              }}
            />
          )}
          {experience.in_danger && (
            <Tooltip title={inDangerLabel(experience.danger_since)}>
              <WarningAmberIcon sx={{ fontSize: 12, color: 'error.main' }} />
            </Tooltip>
          )}
          {/* Beside the type and not the name, which it would cut on a narrow card. */}
          <KnownWorldwideChip place={experience} on="row" />
        </Box>
      </Box>

      {/* Actions: checkbox + curate */}
      <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0, gap: 0.25 }}>
        {onCurate && (
          <Tooltip title="Curate">
            <IconButton
              size="small"
              onClick={(e) => { e.stopPropagation(); onCurate(); }}
              sx={{ p: 0.25, opacity: 0.5, '&:hover': { opacity: 1 } }}
            >
              <TuneIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}
        {/* A whole is ticked by its parts, on its panel: its card shows the
            state and ticks nothing, as Map mode's row does (#2120). */}
        {showCheckbox && !tickable && (
          <Tooltip title={NO_TICK_BEFORE_1900}>
            <InfoOutlined fontSize="small" aria-label={NO_TICK_BEFORE_1900} sx={{ color: 'text.secondary', m: 0.25 }} />
          </Tooltip>
        )}
        {showCheckbox && tickable && experience.has_parts && (
          <Box sx={{ display: 'inline-flex', m: '-7px' }}>
            <VisitStatusMark status={visitState} size={20} />
          </Box>
        )}
        {showCheckbox && tickable && !experience.has_parts && (
          <Checkbox
            checked={isVisited}
            disabled={visitDisabled}
            size="small"
            onClick={(e) => {
              e.stopPropagation();
              onVisitedToggle?.(e);
            }}
            sx={{
              p: 0.25,
              '&.Mui-checked': { color: 'success.main' },
            }}
          />
        )}
      </Box>
    </Box>
  );
}
