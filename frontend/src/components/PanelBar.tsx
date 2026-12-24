import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Box, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip, Typography } from '@mui/material';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import LightModeIcon from '@mui/icons-material/LightMode';
import MenuIcon from '@mui/icons-material/Menu';
import { useAuth } from '../hooks/useAuth';
import { useAppTheme } from '../theme';
import { SCREEN_READER_ONLY } from '../theme/screenReaderOnly';
import { UserMenu } from './auth/UserMenu';
import { Search } from './Search';

/**
 * The top of the map's panel, over whatever it shows: the search, the theme and the
 * traveller's account, and for a curator a menu with the site's other pages. The map screen has no bar across the window, so the map has its height.
 */
export function PanelBar() {
  const { isCurator } = useAuth();
  return (
    <Box component="header" data-panel-bar="" sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, pr: { xs: 1, sm: 2 }, pl: isCurator ? { xs: 1, sm: 2 } : { xs: 2, sm: 3 }, pt: 1.5, pb: 1 }}>
      <Typography component="h1" sx={SCREEN_READER_ONLY}>Track Your Regions</Typography>
      {isCurator && <SiteMenu />}
      <Box sx={{ flex: 1, minWidth: 0 }}><Search /></Box>
      {!isCurator && <ThemeButton />}
      <UserMenu />
    </Box>
  );
}

/** For a traveller the menu would hold this alone, and one choice is a button. */
function ThemeButton() {
  const { mode, toggleMode } = useAppTheme();
  const name = mode === 'dark' ? 'Light theme' : 'Dark theme';
  return (
    <Tooltip title={name}>
      <IconButton aria-label={name} onClick={toggleMode}>{mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}</IconButton>
    </Tooltip>
  );
}

function SiteMenu() {
  const { mode, toggleMode } = useAppTheme();
  const navigate = useNavigate();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const choose = (act: () => void) => () => { setAnchor(null); act(); };
  return (
    <>
      <IconButton aria-label="Menu" aria-haspopup="menu" aria-expanded={anchor !== null} onClick={event => setAnchor(event.currentTarget)}>
        <MenuIcon />
      </IconButton>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        <MenuItem onClick={choose(() => navigate('/review'))}>
          <ListItemIcon><FactCheckIcon fontSize="small" /></ListItemIcon>
          <ListItemText>Review</ListItemText>
        </MenuItem>
        <MenuItem onClick={choose(toggleMode)}>
          <ListItemIcon>{mode === 'dark' ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}</ListItemIcon>
          <ListItemText>{mode === 'dark' ? 'Light theme' : 'Dark theme'}</ListItemText>
        </MenuItem>
      </Menu>
    </>
  );
}
