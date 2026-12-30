import { Box, Chip, FormControl, InputLabel, MenuItem, Select } from '@mui/material';
import { useNavigation } from '../hooks/useNavigation';
import { useAuth } from '../hooks/useAuth';
import { lazyChunk } from '../utils/lazyChunk';
import { ChunkBoundary } from './shared/ChunkBoundary';
import { ViewCreditLine } from './shared/ViewCreditLine';

/** The height of the small *World View* select, which its placeholder holds while the world views load. */
const SELECT_HEIGHT = 40;

/** How wide the button of an admin's actions is, which its place holds until their code is here. */
const ACTIONS_WIDTH = 34;

// An admin's tools: a visitor's bundle carries none of them (#643).
const WorldViewActions = lazyChunk(() => import('./WorldViewActions').then(m => ({ default: m.WorldViewActions })));

export function HierarchySwitcher() {
  // The server already filters by visibility (a route's world view scope and
  // getWorldViews); whatever arrived here is what this user may see.
  const { worldViews, selectedWorldView, setSelectedWorldView, isLoading } = useNavigation();
  const { isAdmin } = useAuth();

  // The select needs the world views loaded and a valid selection. Until then
  // its place is held at its own height (#2376): rendered late, it would push
  // the list above it up under the reader. A catalogue that holds no world view shows nothing.
  const selectedValueExists = selectedWorldView && worldViews.some(w => w.id === selectedWorldView.id);
  if (!selectedWorldView || !selectedValueExists) {
    if (!isLoading && worldViews.length === 0) return null;
    return <Box sx={{ height: SELECT_HEIGHT }} aria-hidden data-testid="world-view-select-placeholder" />;
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
        <FormControl size="small" sx={{ flex: 1 }}>
          <InputLabel id="world-view-select-label">World View</InputLabel>
          <Select
            labelId="world-view-select-label"
            id="world-view-select"
            value={selectedWorldView.id}
            label="World View"
            onChange={(e) => {
              const worldView = worldViews.find(w => w.id === Number(e.target.value));
              if (worldView) {
                setSelectedWorldView(worldView);
              }
            }}
          >
            {worldViews.map((worldView) => (
              <MenuItem key={worldView.id} value={worldView.id}>
                {worldView.name}
                {worldView.isDefault && ' (Default)'}
                {worldView.isPublic === false && (
                  <Chip label="Hidden" size="small" sx={{ ml: 1 }} />
                )}
              </MenuItem>
            ))}
          </Select>
          {/* Whose work the view is, under the picker that offers it (#2086, ADR-0248). */}
          <ViewCreditLine credit={selectedWorldView.credit} />
        </FormControl>

        {isAdmin && (
          <ChunkBoundary fallback={<Box sx={{ width: ACTIONS_WIDTH, flexShrink: 0 }} />}>
            <WorldViewActions />
          </ChunkBoundary>
        )}
      </Box>
    </Box>
  );
}
