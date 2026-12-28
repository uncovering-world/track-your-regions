import { useState, type ReactNode } from 'react';
import { Box, Button, Divider, ListItemIcon, ListItemText, Menu, MenuItem, type SxProps, type Theme } from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import CheckIcon from '@mui/icons-material/Check';

export interface MenuOption {
  key: string;
  label: string;
  count?: number;
  /** Chosen now; left out for a thing to do rather than to choose. */
  on?: boolean;
  pick: () => void;
}

interface ChoiceMenuProps {
  /** What is chosen now, or what the menu holds. */
  label: string;
  options: MenuOption[];
  /** Told as the menu opens: for a number that is read only then. */
  onOpen?: () => void;
  /** Drawn in place of the label, which is then only read out: for a row with no room for the word. */
  icon?: ReactNode;
  /** One more thing to do or to choose, set apart under the others. */
  last?: MenuOption;
  /** How the button stands on its ground, where that is not the panel. */
  sx?: SxProps<Theme>;
}

/** A button that says what is chosen, over a menu of the choices with how many each holds. */
export function ChoiceMenu({ label, icon, options, onOpen, last, sx }: ChoiceMenuProps) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const item = ({ key, label: words, count, on, pick }: MenuOption) => (
    <MenuItem key={key} selected={on} role={on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={on} onClick={() => { setAnchor(null); pick(); }}>
      <ListItemIcon>{on && <CheckIcon fontSize="small" />}</ListItemIcon>
      <ListItemText>{words}</ListItemText>
      {count !== undefined && <Box component="span" sx={{ pl: 3, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{count.toLocaleString()}</Box>}
    </MenuItem>
  );
  return (
    <>
      <Button
        variant="outlined"
        color="inherit"
        endIcon={icon ? undefined : <ArrowDropDownIcon />}
        aria-label={icon ? label : undefined}
        title={icon ? label : undefined}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={event => { setAnchor(event.currentTarget); onOpen?.(); }}
        sx={[icon ? { minWidth: 0, px: 1 } : {}, ...(Array.isArray(sx) ? sx : [sx])]}
      >
        {icon ?? label}
      </Button>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        {options.map(item)}
        {last && <Divider />}
        {last && item(last)}
      </Menu>
    </>
  );
}
