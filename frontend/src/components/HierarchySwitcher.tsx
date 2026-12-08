import { useState } from 'react';
import {
  Box,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Typography,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Menu,
  ListItemIcon,
  ListItemText,
  CircularProgress,
  FormControlLabel,
  Switch,
  Chip,
  Alert,
  List,
  ListItem,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import SettingsIcon from '@mui/icons-material/Settings';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigation } from '../hooks/useNavigation';
import { useAuth } from '../hooks/useAuth';
import { createWorldView, updateWorldView, deleteWorldView } from '../api';
import { getDeleteImpact, regionsWithoutGeometryOf, WORLD_VIEW_DESCRIPTION_MAX_LENGTH } from '../api/worldViews';
import type { CreateWorldViewBody, DeleteImpact, RegionWithoutGeometry, UpdateWorldViewBody } from '../api/worldViews';
import { useEditForm } from '../hooks/useEditForm';
import { lazyChunk } from '../utils/lazyChunk';
import { ChunkBoundary } from './shared/ChunkBoundary';
import { queryKeys } from '../api/queryKeys';
import { plural } from '../utils/plural';
import { ViewCreditLine } from './shared/ViewCreditLine';

/** The height of the small *World View* select, which its placeholder holds while the world views load. */
const SELECT_HEIGHT = 40;

// The editor is an admin's tool: loaded the first time it is opened, so a
// visitor's bundle carries none of it (#643).
const WorldViewEditor = lazyChunk(() => import('./WorldViewEditor').then(m => ({ default: m.WorldViewEditor })));

export function HierarchySwitcher() {
  // The server already filters by visibility (a route's world view scope and
  // getWorldViews); whatever arrived here is what this user may see.
  const { worldViews, selectedWorldView, setSelectedWorldView, invalidateTileCache, isLoading } = useNavigation();
  const { isAdmin } = useAuth();
  const queryClient = useQueryClient();
  const [editorOpen, setEditorOpen] = useState(false);
  // Mounted from its first opening on, as it always was mounted, so closing it
  // keeps its state; before that nothing of it is loaded.
  const [editorLoaded, setEditorLoaded] = useState(false);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [adminMenuEl, setAdminMenuEl] = useState<HTMLElement | null>(null);
  const [deleteImpact, setDeleteImpact] = useState<DeleteImpact | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(false);
  // The regions a refused publish named: the view stays hidden until each has
  // something on the map (#2631).
  const [withoutGeometry, setWithoutGeometry] = useState<{ total: number; regions: RegionWithoutGeometry[] } | null>(null);

  // Each dialog's fields and its refusal come from the form layer (ADR-0076):
  // it opens on blanks (create) or the stored values (settings), sends what
  // changed, and shows a refused field under that field.
  const createForm = useEditForm<Required<Pick<CreateWorldViewBody, 'name' | 'description'>>>({
    initial: { name: '', description: '' },
    resetKey: createDialogOpen,
    required: ['name'],
  });
  const settingsForm = useEditForm<Required<Pick<UpdateWorldViewBody, 'name' | 'description' | 'isPublic'>>>({
    initial: {
      name: selectedWorldView?.name ?? '',
      description: selectedWorldView?.description ?? '',
      isPublic: selectedWorldView?.isPublic ?? false,
    },
    resetKey: settingsDialogOpen ? selectedWorldView?.id ?? null : null,
    required: ['name'],
  });

  const createMutation = useMutation({
    mutationFn: (data: CreateWorldViewBody) => createWorldView(data),
    onSuccess: (newWorldView) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.worldViews.all });
      setCreateDialogOpen(false);
      // Auto-select the new world view
      setSelectedWorldView(newWorldView);
    },
  });

  const updateMutation = useMutation({
    mutationFn: (data: UpdateWorldViewBody) => updateWorldView(selectedWorldView!.id, data),
    onSuccess: (updatedWorldView) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.worldViews.all });
      setSettingsDialogOpen(false);
      setSelectedWorldView(updatedWorldView);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteWorldView(selectedWorldView!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.worldViews.all });
      setDeleteDialogOpen(false);
      // Switch to default world view
      const defaultWorldView = worldViews.find(w => w.isDefault);
      if (defaultWorldView) {
        setSelectedWorldView(defaultWorldView);
      }
    },
  });

  // A create opens on blanks, so what changed is what was filled in, and
  // `required` keeps Create asleep until the name is.
  const handleCreateWorldView = () =>
    createForm.submit(changes => createMutation.mutateAsync(changes as CreateWorldViewBody));

  const handleOpenCreate = () => setCreateDialogOpen(true);

  const handleOpenSettings = () => {
    if (!selectedWorldView) return;
    setWithoutGeometry(null);
    setSettingsDialogOpen(true);
  };

  // A publish refused for regions with nothing on the map shows them in place
  // of the sentence, and turns the switch back off: the view stays hidden.
  const handleUpdateWorldView = () => {
    setWithoutGeometry(null);
    return settingsForm.submit(changes => updateMutation.mutateAsync(changes).catch((err: unknown) => {
      const refused = regionsWithoutGeometryOf(err);
      if (refused) {
        setWithoutGeometry(refused);
        settingsForm.set('isPublic', false);
      }
      throw err;
    }));
  };

  const handleDeleteWorldView = () => {
    deleteMutation.mutate();
  };

  // Check if selected world view is custom (not GADM)
  const isCustomWorldView = selectedWorldView && !selectedWorldView.isDefault;

  // The select needs the world views loaded and a valid selection. Until then
  // its place is held at its own height (#2376): rendered late, it pushed the
  // search and the region list 56 px down under the reader, the map view's
  // whole layout shift. A catalogue that holds no world view shows nothing.
  const selectedValueExists = selectedWorldView && worldViews.some(w => w.id === selectedWorldView.id);
  if (!selectedWorldView || !selectedValueExists) {
    if (!isLoading && worldViews.length === 0) return null;
    return <Box sx={{ height: SELECT_HEIGHT, mb: 2 }} aria-hidden data-testid="world-view-select-placeholder" />;
  }

  return (
    <Box sx={{ mb: 2 }}>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', pr: 4.5 }}>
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

        {/* Admin-only: actions menu */}
        {isAdmin && (
          <>
            <IconButton aria-label="World view actions" onClick={(e) => setAdminMenuEl(e.currentTarget)} size="small">
              <MoreVertIcon />
            </IconButton>
            <Menu
              anchorEl={adminMenuEl}
              open={Boolean(adminMenuEl)}
              onClose={() => setAdminMenuEl(null)}
            >
              <MenuItem onClick={() => { setAdminMenuEl(null); handleOpenCreate(); }}>
                <ListItemIcon><AddIcon fontSize="small" /></ListItemIcon>
                <ListItemText>Create world view</ListItemText>
              </MenuItem>
              {isCustomWorldView && (
                <MenuItem onClick={() => { setAdminMenuEl(null); setEditorLoaded(true); setEditorOpen(true); }}>
                  <ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>
                  <ListItemText>Edit regions</ListItemText>
                </MenuItem>
              )}
              {isCustomWorldView && (
                <MenuItem onClick={() => { setAdminMenuEl(null); handleOpenSettings(); }}>
                  <ListItemIcon><SettingsIcon fontSize="small" /></ListItemIcon>
                  <ListItemText>Settings</ListItemText>
                </MenuItem>
              )}
            </Menu>
          </>
        )}
      </Box>

      {/* World View Editor Dialog */}
      {isCustomWorldView && editorLoaded && (
        <ChunkBoundary>
          <WorldViewEditor
            open={editorOpen}
            onClose={() => {
              setEditorOpen(false);
              invalidateTileCache();
            }}
            worldView={selectedWorldView}
          />
        </ChunkBoundary>
      )}

      {/* Create New World View Dialog */}
      <Dialog open={createDialogOpen} onClose={() => setCreateDialogOpen(false)}>
        <DialogTitle>Create New World View</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            label="Name"
            {...createForm.field('name')}
            sx={{ mt: 1, mb: 2 }}
            placeholder="e.g., Cultural Regions"
          />
          <TextField
            fullWidth
            label="Description (optional)"
            {...createForm.field('description', {
              helperText: `${createForm.values.description.length}/${WORLD_VIEW_DESCRIPTION_MAX_LENGTH}`,
            })}
            multiline
            rows={2}
            placeholder="e.g., Regions grouped by cultural similarities"
            slotProps={{ htmlInput: { maxLength: WORLD_VIEW_DESCRIPTION_MAX_LENGTH } }}
          />
          {createForm.formError && (
            <Alert severity="error" sx={{ mt: 2 }}>{createForm.formError}</Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleCreateWorldView}
            disabled={createForm.missing || createMutation.isPending}
          >
            Create
          </Button>
        </DialogActions>
      </Dialog>

      {/* World View Settings Dialog */}
      <Dialog open={settingsDialogOpen} onClose={() => setSettingsDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>World View Settings</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            label="Name"
            {...settingsForm.field('name')}
            sx={{ mt: 1, mb: 2 }}
          />
          <TextField
            fullWidth
            label="Description (optional)"
            {...settingsForm.field('description', {
              helperText: `${settingsForm.values.description.length}/${WORLD_VIEW_DESCRIPTION_MAX_LENGTH}`,
            })}
            multiline
            rows={3}
            slotProps={{ htmlInput: { maxLength: WORLD_VIEW_DESCRIPTION_MAX_LENGTH } }}
          />
          <FormControlLabel
            control={
              <Switch
                checked={settingsForm.values.isPublic}
                onChange={(e) => {
                  setWithoutGeometry(null);
                  settingsForm.set('isPublic', e.target.checked);
                }}
              />
            }
            label="Visible to everyone"
          />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: -0.5 }}>
            Off: only admins can see or read this world view.
          </Typography>
          {withoutGeometry ? (
            <RegionsWithoutGeometry {...withoutGeometry} />
          ) : settingsForm.formError && (
            <Alert severity="error" sx={{ mt: 2 }}>{settingsForm.formError}</Alert>
          )}

          <Box sx={{ mt: 3, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
            <Typography variant="subtitle2" color="error" gutterBottom>
              Danger Zone
            </Typography>
            <Button
              variant="outlined"
              color="error"
              startIcon={<DeleteIcon />}
              onClick={async () => {
                setSettingsDialogOpen(false);
                deleteMutation.reset();
                setDeleteDialogOpen(true);
                setDeleteImpact(null);
                setLoadingImpact(true);
                try {
                  const impact = await getDeleteImpact(selectedWorldView!.id);
                  setDeleteImpact(impact);
                } catch (err) {
                  // Impact fetch failed (network / 4xx / 5xx). Leave deleteImpact
                  // null so the generic warning text stays visible — the admin
                  // can still proceed but should know counts couldn't be loaded.
                  console.error('[HierarchySwitcher] delete-impact fetch failed:', err);
                } finally {
                  setLoadingImpact(false);
                }
              }}
            >
              Delete World View
            </Button>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSettingsDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={handleUpdateWorldView}
            disabled={!settingsForm.dirty || settingsForm.missing || updateMutation.isPending}
          >
            Save Changes
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)}>
        <DialogTitle>Delete World View?</DialogTitle>
        <DialogContent>
          <Typography>
            Are you sure you want to delete &quot;{selectedWorldView?.name}&quot;?
          </Typography>
          {loadingImpact && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 2 }}>
              <CircularProgress size={16} />
              <Typography variant="body2" color="text.secondary">Loading impact data...</Typography>
            </Box>
          )}
          {deleteImpact && !loadingImpact && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                This will permanently delete:
              </Typography>
              <Typography variant="body2">
                &bull; {plural(deleteImpact.regionCount, 'region')}
              </Typography>
              {deleteImpact.experienceAssignmentCount > 0 && (
                <Typography variant="body2" color="warning.main">
                  &bull; {plural(deleteImpact.experienceAssignmentCount, 'experience-to-region assignment')}
                </Typography>
              )}
              {deleteImpact.userVisitCount > 0 && (
                <Typography variant="body2" sx={{ mt: 1 }}>
                  {plural(deleteImpact.userVisitCount, 'traveller visit')} on its regions move to the regions of
                  another world view that hold the same ground.
                </Typography>
              )}
              {deleteImpact.visitsWithNowhereToGo.length > 0 && (
                <Alert severity="error" sx={{ mt: 1 }}>
                  Travellers marked {deleteImpact.visitsWithNowhereToGo.join(', ')} visited, and no other world view
                  holds that ground. This world view cannot be deleted while those visits have nowhere to go.
                </Alert>
              )}
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                Experiences themselves are not deleted, only their region assignments. This action cannot be undone.
              </Typography>
            </Box>
          )}
          {!loadingImpact && !deleteImpact && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              This will permanently delete this world view and all its custom regions. This action cannot be undone.
            </Typography>
          )}
          {deleteMutation.isError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {deleteMutation.error.message}
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleDeleteWorldView}
            disabled={loadingImpact || deleteMutation.isPending || (deleteImpact?.visitsWithNowhereToGo.length ?? 0) > 0}
          >
            {deleteMutation.isPending ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

/**
 * Why the world view stays hidden: the regions with nothing on the map, by
 * name, as the server named them, and how many more there are. The editor has
 * no address for a region, so the names are plain.
 */
function RegionsWithoutGeometry({ total, regions }: { total: number; regions: RegionWithoutGeometry[] }) {
  const more = total - regions.length;
  return (
    <Alert severity="warning" sx={{ mt: 2 }}>
      This world view cannot be made visible while {total.toLocaleString()} of its regions {total === 1 ? 'has' : 'have'} nothing
      on the map. Add divisions to each or draw its boundary in the editor, then save again.
      <List dense disablePadding sx={{ mt: 1, maxHeight: 200, overflowY: 'auto' }}>
        {regions.map(region => (
          <ListItem key={region.id} disableGutters sx={{ py: 0 }}>{region.name}</ListItem>
        ))}
      </List>
      {more > 0 && <Typography variant="body2">and {more.toLocaleString()} more</Typography>}
    </Alert>
  );
}
