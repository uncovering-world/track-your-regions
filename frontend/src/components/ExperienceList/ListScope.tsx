import { Box, Button, Typography } from '@mui/material';

interface ListScopeProps {
  /** How many of the places chosen above are listed, and how many of them the region holds. */
  listed: number;
  total: number;
  /** The list is of what the map shows; of the whole region otherwise. */
  followsMap: boolean;
  /** Some of what the list keeps folded lies outside the map, which `total` does not count. */
  hidesFolded: boolean;
  /** Absent while a name is looked for, which is asked of the whole region. */
  onToggle?: () => void;
}

const places = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'place' : 'places'}`;

function scopeWords({ listed, total, followsMap, onToggle }: ListScopeProps): string {
  if (!onToggle) return `${places(total)} found`;
  if (!followsMap) return total === 1 ? '1 place' : `All ${places(total)}`;
  if (listed < total) return `${listed.toLocaleString()} of ${places(total)} on the map`;
  return total === 1 ? '1 place, on the map' : `All ${places(total)} on the map`;
}

/**
 * How much of the region the list holds, and the way to the other answer: the map's part of it, or all of
 * it. The line stands whatever it says, so nothing under it moves.
 */
export function ListScope(props: ListScopeProps) {
  const { listed, total, followsMap, hidesFolded, onToggle } = props;
  const listAll = listed < total ? `List all ${total.toLocaleString()}` : 'List the whole region';
  const canSwitch = onToggle !== undefined && (listed < total || hidesFolded || !followsMap);
  if (total === 0 && !canSwitch) return null;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, minHeight: 32, mt: 1, mb: -0.5 }}>
      {/* With nothing to list, the list says why; folded places may still lie off the map. */}
      {total > 0 && <Typography variant="body2" color="text.secondary" role="status">{scopeWords(props)}</Typography>}
      {canSwitch && (
        <Button size="small" onClick={onToggle}>{followsMap ? listAll : 'Only those on the map'}</Button>
      )}
    </Box>
  );
}
