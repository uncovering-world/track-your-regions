import { Box, Button, Typography } from '@mui/material';

export interface ListScopeProps {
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
  /** Some of what the list keeps folded lies outside the map, which `total` does not count. */
  hidesFolded: boolean;
  /** Absent while a name is looked for, which is asked of the whole region. */
  onToggle?: () => void;
  /** The map has moved while the list was being read, and the list has waited (#3637). */
  waiting: {
    /** How many of the chosen places the map shows now. */
    onMap: number;
    /** None of the places on screen in the list is among them. */
    isAway: boolean;
    onCatchUp: () => void;
    /** Takes the map back to the places listed. */
    onGoBack?: () => void;
  } | null;
}

/** Said only where the points on the map are more than the places on the list. */
const atPoints = (listed: number, points: number | null) => (points !== null && points > listed ? `, at ${points.toLocaleString()} points` : '');

const places = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'place' : 'places'}`;

function scopeWords(props: ListScopeProps): string {
  const { listed, total, points, onToggle, waiting } = props;
  if (!onToggle) return `${places(total)} found${atPoints(listed, points)}`;
  if (waiting) return waiting.isAway ? 'These places are off the map' : 'The map has moved';
  return `${listedWords(props)}${atPoints(listed, points)}`;
}

function listedWords({ listed, total, isCut, followsMap }: ListScopeProps): string {
  if (isCut) return followsMap ? `${places(listed)} on the map` : 'The best known places';
  if (!followsMap) return total === 1 ? '1 place' : `All ${places(total)}`;
  if (listed < total) return `${listed.toLocaleString()} of ${places(total)} on the map`;
  return total === 1 ? '1 place, on the map' : `All ${places(total)} on the map`;
}

/**
 * How much of the region the list holds, and the way to the other answer: the map's part of it, or all of
 * it. While the list waits for its reader it says so here, and offers what the map shows now. The line
 * stands whatever it says, so nothing under it moves.
 */
export function ListScope(props: ListScopeProps) {
  const { listed, total, isCut, followsMap, hidesFolded, onToggle, waiting } = props;
  const canSwitch = onToggle !== undefined && ((isCut && total > 0) || listed < total || hidesFolded || !followsMap);
  if (total === 0 && !canSwitch) return null;
  let all = listed < total ? `List all ${total.toLocaleString()}` : 'List the whole region';
  if (isCut) all = 'List the best known';
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, minHeight: 32, mt: 1, mb: -0.5, whiteSpace: 'nowrap' }}>
      {/* With nothing to list, the list says why; folded places may still lie off the map. */}
      {total > 0 && <Typography variant="body2" color={waiting ? 'text.primary' : 'text.secondary'} role="status">{scopeWords(props)}</Typography>}
      {waiting && (
        <>
          {waiting.isAway && waiting.onGoBack && <Button size="small" onClick={waiting.onGoBack}>Go back to them</Button>}
          {waiting.onMap > 0 && <Button size="small" onClick={waiting.onCatchUp}>{waiting.onMap === 1 ? 'List the one on it' : `List the ${waiting.onMap.toLocaleString()} on it`}</Button>}
        </>
      )}
      {!waiting && canSwitch && (
        <Button size="small" onClick={onToggle}>{followsMap ? all : 'Only those on the map'}</Button>
      )}
    </Box>
  );
}
