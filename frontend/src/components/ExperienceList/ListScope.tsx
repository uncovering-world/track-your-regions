import { Box, Button, Typography } from '@mui/material';

export interface ListScopeProps {
  /** What the list is of: places, or the works they show. */
  of?: 'place' | 'work';
  /** How many of the places chosen above are listed, and how many of them the region holds. */
  listed: number;
  total: number;
  /** How many points the map marks for those listed, or null where it marks none: a place of parts stands at several. */
  points: number | null;
  /**
   * The region has more places than one list holds, so `total` is only of those read so far and is not said:
   * the rest are read as the map comes nearer.
   */
  isCut: boolean;
  /** The list is of what the map shows; of the whole region otherwise. */
  followsMap: boolean;
  /** The map shows the region's main land, and its far islands are listed with it (`viewWithFarIslands`). */
  withFarIslands?: boolean;
  /** Some of what the list keeps folded lies outside the map, which `total` does not count. */
  hidesFolded: boolean;
  /** Absent while a name is looked for, which is asked of the whole region. */
  onToggle?: () => void;
  /** The map has moved while the list was being read, and the list has waited (#3637). */
  waiting: {
    /** How many of the chosen places the map shows now, null where that could not be read. */
    onMap: number | null;
    /** None of the places on screen in the list is among them. */
    isAway: boolean;
    onCatchUp: () => void;
    /** Takes the map back to the places listed. */
    onGoBack?: () => void;
  } | null;
  /** Whose places the map shows together (`useShownPerson`): all of them are listed, wherever it stands. */
  person?: { name: string; places: number; onEnd: () => void } | null;
}

const LINE = {
  display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, rowGap: 0.5, minHeight: 40, mt: 0.5, mb: -1, mx: -1, px: 1, py: 0.5, whiteSpace: 'nowrap',
} as const;
const ON_A_GROUND = { bgcolor: 'primary.light', borderRadius: 1 } as const;

/** What the map shows while it shows one person's places, and the way back to every place: over the list, and on the map where the list is out of sight. */
export const shownWords = ({ name, places }: { name: string; places: number }) => `Showing the ${counted(places)} of ${name}`;
export const SHOW_ALL = 'Show all places';

/** Said only where the points on the map are more than the places on the list. */
const atPoints = (listed: number, points: number | null) => (points !== null && points > listed ? `, at ${points.toLocaleString()} points` : '');

type Listed = NonNullable<ListScopeProps['of']>;

const counted = (count: number, of: Listed = 'place') => `${count.toLocaleString()} ${of}${count === 1 ? '' : 's'}`;

function scopeWords(props: ListScopeProps): string {
  const { of = 'place', listed, total, points, onToggle, waiting } = props;
  if (!onToggle) return `${counted(total, of)} found${atPoints(listed, points)}`;
  if (waiting) return waiting.isAway ? `These ${of}s are off the map` : 'The map has moved';
  return `${listedWords(props)}${atPoints(listed, points)}`;
}

function listedWords({ of = 'place', listed, total, isCut, followsMap, withFarIslands }: ListScopeProps): string {
  if (isCut && !followsMap) return `The best known ${of}s`;
  // Far islands are listed with the main land, and the map does not show them.
  const where = withFarIslands ? '' : ' on the map';
  if (isCut) return `${counted(listed, of)}${where}`;
  if (!followsMap || (withFarIslands && listed === total)) return total === 1 ? `1 ${of}` : `All ${counted(total, of)}`;
  if (listed < total) return `${listed.toLocaleString()} of ${counted(total, of)}${where}`;
  return total === 1 ? `1 ${of}, on the map` : `All ${counted(total, of)} on the map`;
}

function catchUpWords(count: number | null, of?: Listed, withFarIslands?: boolean): string {
  if (count === null) return `List the ${of ?? 'place'}s on the map`;
  if (withFarIslands) return `List ${counted(count, of)}`;
  return count === 1 ? 'List the one on the map' : `List the ${count.toLocaleString()} on the map`;
}

/**
 * How much of the region the list holds, and the way to the other answer: the map's part of it, or all of
 * it. While the list waits for its reader it says so here, and offers what the map shows now. The line
 * stands whatever it says, as high with its ground as without, so nothing under it moves.
 *
 * While the map shows one person's places together it says that instead, with the way out of it: their
 * own button may be scrolled out of sight.
 */
export function ListScope(props: ListScopeProps) {
  const { of, listed, total, isCut, followsMap, withFarIslands, hidesFolded, onToggle, waiting, person } = props;
  if (person) {
    return (
      <Box sx={{ ...LINE, ...ON_A_GROUND, whiteSpace: 'normal' }}>
        <Typography variant="body2" role="status" sx={{ flex: '1 1 0', minWidth: 160 }}>{shownWords(person)}</Typography>
        <Button size="small" variant="outlined" onClick={person.onEnd} sx={{ flexShrink: 0 }}>{SHOW_ALL}</Button>
      </Box>
    );
  }
  const canSwitch = onToggle !== undefined && ((isCut && total > 0) || listed < total || hidesFolded || !followsMap);
  if (total === 0 && !canSwitch) return null;
  let all = listed < total ? `List all ${total.toLocaleString()}` : 'List the whole region';
  if (isCut) all = 'List the best known';
  const back = withFarIslands ? 'Follow the map' : 'Only those on the map';
  return (
    <Box
      // A list that answers an earlier map says so on a ground of its own, or it reads as today's count (#3697).
      sx={{ ...LINE, ...(waiting && ON_A_GROUND) }}
    >
      {/* With nothing to list, the list says why; folded places may still lie off the map. */}
      {total > 0 && <Typography variant="body2" color={waiting ? 'text.primary' : 'text.secondary'} role="status">{scopeWords(props)}</Typography>}
      {waiting && (
        <>
          {waiting.isAway && waiting.onGoBack && <Button size="small" variant="outlined" onClick={waiting.onGoBack}>Go back to them</Button>}
          {waiting.onMap !== 0 && <Button size="small" variant="contained" onClick={waiting.onCatchUp}>{catchUpWords(waiting.onMap, of, withFarIslands)}</Button>}
        </>
      )}
      {!waiting && canSwitch && (
        <Button size="small" onClick={onToggle}>{followsMap ? all : back}</Button>
      )}
    </Box>
  );
}
