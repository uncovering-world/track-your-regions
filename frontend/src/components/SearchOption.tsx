import { useId, type ReactNode, type Ref } from 'react';
import { List, ListItemButton, ListSubheader } from '@mui/material';

/** The answers of one sort under their heading: a group of the search's one listbox. */
export function SearchGroup({ heading, children }: { heading: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <List
      dense
      role="group"
      aria-labelledby={headingId}
      subheader={<ListSubheader id={headingId} role="presentation" disableSticky sx={{ lineHeight: '28px' }}>{heading}</ListSubheader>}
    >
      {children}
    </List>
  );
}

/** One answer of the search. The keyboard's mark is a ring, since the pointer's ground is too faint to follow. */
export function SearchOption({ id, isActive, onClick, children, ref, ...rest }: {
  id: string;
  isActive: boolean;
  /** Absent on an answer nothing opens. */
  onClick?: () => void;
  children: ReactNode;
  ref?: Ref<HTMLLIElement>;
}) {
  return (
    <ListItemButton
      {...rest}
      ref={ref as Ref<never>}
      component="li"
      role="option"
      id={id}
      tabIndex={-1}
      aria-selected={isActive}
      aria-disabled={onClick ? undefined : true}
      disableRipple={!onClick}
      onClick={onClick}
      sx={{
        ...(!onClick && { cursor: 'default', '&:hover': { bgcolor: 'transparent' } }),
        ...(isActive && { boxShadow: theme => `inset 0 0 0 2px ${theme.palette.text.primary}` }),
      }}
    >
      {children}
    </ListItemButton>
  );
}
