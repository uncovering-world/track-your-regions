import { Box, Button, Typography } from '@mui/material';

interface ListScopeProps {
  /** How many of the places chosen above are listed, and how many of them the region holds. */
  listed: number;
  total: number;
  /** The list is of what the map shows; of the whole region otherwise. */
  followsMap: boolean;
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
  const { listed, total, followsMap, onToggle } = props;
  if (total === 0) return null;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1, minHeight: 32, mt: 1, mb: -0.5 }}>
      <Typography variant="body2" color="text.secondary" role="status">{scopeWords(props)}</Typography>
      {onToggle && (listed < total || !followsMap) && (
        <Button size="small" onClick={onToggle}>{followsMap ? `List all ${total.toLocaleString()}` : 'Only those on the map'}</Button>
      )}
    </Box>
  );
}
