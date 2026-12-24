import { AppBar, Toolbar, Typography, Box, IconButton, Tooltip, Button } from '@mui/material';
import PublicIcon from '@mui/icons-material/Public';
import MapIcon from '@mui/icons-material/Map';
import ExploreIcon from '@mui/icons-material/Explore';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import { useAuth } from '../hooks/useAuth';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import { useNavigate, useLocation } from 'react-router';
import { UserMenu } from './auth/UserMenu';
import { useAppTheme } from '../theme';
import { useAppAddress } from '../hooks/useAppAddress';
import { useNavigation } from '../hooks/useNavigation';
import type { AppMode } from '../utils/appUrl';

/** Out of sight but still the page's name to a screen reader: on a phone the bar has no room for it. */
const PHONE_HIDDEN = {
  position: 'absolute', width: '1px', height: '1px', margin: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap',
} as const;

/** How a view's button looks: underlined where that view is the page on screen, and faded elsewhere. */
const tab = (current: boolean) => ({
  'aria-current': current ? 'page' as const : undefined,
  sx: { opacity: current ? 1 : 0.7, borderBottom: current ? '2px solid currentColor' : 'none', borderRadius: 0, px: 1.5, pb: 0.5 },
});

export function Header() {
  const { mode, toggleMode } = useAppTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const { address, go } = useAppAddress();
  const { selectedWorldView } = useNavigation();
  const { isCurator } = useAuth();

  // The place carries over between the two views: the world view and the region
  // stay, and so does an open card — Discover finds its kind from the
  // object. Asked of `go` rather than built from this render's `address`, which
  // can be one write behind it (see `GoTarget`) — the failure that costs is a
  // click landing just after the root named its world view, which would carry
  // over no place at all. Off the map (the review queue, the account page) there
  // is no address to carry, so the world view comes from the selection instead:
  // a bare `/` would read as the default world view, which is not the one on
  // screen.
  const goToMode = (nextMode: AppMode) => {
    if (address === null) {
      go({
        mode: nextMode,
        worldViewId: selectedWorldView && !selectedWorldView.isDefault ? selectedWorldView.id : null,
        regionId: null,
        experienceId: null,
        pointId: null,
        kindId: null,
      });
      return;
    }
    go(at => ({ ...at, mode: nextMode, kindId: null }));
  };

  return (
    <AppBar
      position="static"
      color="inherit"
      elevation={0}
      sx={{ bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}
    >
      <Toolbar>
        <PublicIcon sx={{ mr: 2 }} />
        <Typography variant="h6" component="h1" sx={theme => ({ mr: 3, [theme.breakpoints.down('sm')]: PHONE_HIDDEN })}>
          Track Your Regions
        </Typography>
        {/* View toggle. On a phone the buttons drop their icons, as the title drops out of
            sight above: at 400 px the bar was 516 px wide and pushed the page sideways (#2700). */}
        <Box sx={{ display: 'flex', gap: 0.5, mr: 'auto', '& .MuiButton-startIcon': { display: { xs: 'none', sm: 'inherit' } } }}>
          <Button
            color="inherit"
            size="small"
            startIcon={<MapIcon />}
            onClick={() => goToMode('map')}
            {...tab(address?.mode === 'map')}
          >
            Map
          </Button>
          <Button
            color="inherit"
            size="small"
            startIcon={<ExploreIcon />}
            onClick={() => goToMode('discover')}
            {...tab(address?.mode === 'discover')}
          >
            Discover
          </Button>
          {/* Only curators can act on the queue, so only they are offered it —
              the API refuses everyone else regardless. */}
          {isCurator && (
            <Button
              color="inherit"
              size="small"
              startIcon={<FactCheckIcon />}
              onClick={() => navigate('/review')}
              {...tab(location.pathname === '/review')}
            >
              Review
            </Button>
          )}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Tooltip title={mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
            <IconButton onClick={toggleMode} color="inherit" size="small">
              {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
            </IconButton>
          </Tooltip>
          <UserMenu />
        </Box>
      </Toolbar>
    </AppBar>
  );
}
