import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Box, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Typography } from '@mui/material';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import ExploreIcon from '@mui/icons-material/Explore';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import LightModeIcon from '@mui/icons-material/LightMode';
import MenuIcon from '@mui/icons-material/Menu';
import { useAuth } from '../hooks/useAuth';
import { useGoToMode } from '../hooks/useGoToMode';
import { useAppTheme } from '../theme';
import { SCREEN_READER_ONLY } from '../theme/screenReaderOnly';
import { UserMenu } from './auth/UserMenu';
import { Search } from './Search';

/**
 * The top of the map's panel, over whatever it shows: the site's other pages, the search, and the
 * traveller's account. The map screen has no bar across the window, so the map has its height.
 */
export function PanelBar() {
  return (
    <Box component="header" data-panel-bar="" sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, px: { xs: 1, sm: 2 }, pt: 1.5, pb: 1 }}>
      <Typography component="h1" sx={SCREEN_READER_ONLY}>Track Your Regions</Typography>
      <SiteMenu />
      <Box sx={{ flex: 1, minWidth: 0 }}><Search /></Box>
      <UserMenu />
    </Box>
  );
}

function SiteMenu() {
  const { isCurator } = useAuth();
  const { mode, toggleMode } = useAppTheme();
  const goToMode = useGoToMode();
  const navigate = useNavigate();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const choose = (act: () => void) => () => { setAnchor(null); act(); };
  return (
    <>
      <IconButton aria-label="Menu" aria-haspopup="menu" aria-expanded={anchor !== null} onClick={event => setAnchor(event.currentTarget)}>
        <MenuIcon />
      </IconButton>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        <MenuItem onClick={choose(() => goToMode('discover'))}>
          <ListItemIcon><ExploreIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Discover</ListItemText>
        </MenuItem>
        {isCurator && (
          <MenuItem onClick={choose(() => navigate('/review'))}>
            <ListItemIcon><FactCheckIcon fontSize="small" /></ListItemIcon>
            <ListItemText>Review</ListItemText>
          </MenuItem>
        )}
        <MenuItem onClick={choose(toggleMode)}>
          <ListItemIcon>{mode === 'dark' ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}</ListItemIcon>
          <ListItemText>{mode === 'dark' ? 'Light theme' : 'Dark theme'}</ListItemText>
        </MenuItem>
      </Menu>
    </>
  );
}
