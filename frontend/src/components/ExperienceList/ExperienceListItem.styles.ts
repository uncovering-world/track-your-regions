import {
  Box,
  Checkbox,
  Chip,
  ListItem,
  ListItemIcon,
  Typography,
  styled,
} from '@mui/material';
import PlaceIcon from '@mui/icons-material/Place';

/**
 * The row's chrome as classes made once, not as `sx` objects made per row.
 *
 * A sibling file rather than a block inside the row: it is the one part of
 * that component that is not JSX, and lifting it out keeps the row itself
 * under the size rule in `docs/tech/development-guide.md`.
 *
 * `sx` is emotion at runtime: every object is serialised on each render and its
 * rule inserted when the element mounts. That is affordable for a dialog and not
 * for a row of a 661-item list, where the window mounts twenty of them at a time
 * as the reader scrolls — measured on Europe, four scrolls cost 3.0 s of blocked
 * main thread in dev. `styled()` at module scope computes the class once, when
 * this file loads, and mounting a row is then DOM plus a class name.
 *
 * What varies per row goes through a CSS variable rather than a new class: the
 * kind's colour is set as `--tyr-row-color` in a plain inline style, which
 * costs nothing to serialise and — unlike an inline `color` — does not outrank
 * the `.Mui-checked` rule that turns a ticked box green.
 *
 * What varies per *state* goes through data attributes, so the class stays one
 * class: `data-selected`, `data-marked`, `data-visited`, `data-under-person`,
 * and the `data-hovered` the row writes on itself.
 */
// The generic re-declares `component`, which `styled()` drops from MUI's
// polymorphic props: this row renders a `div` for the reason given at its use.
export const RowItem = styled(ListItem)<{ component?: React.ElementType }>(({ theme }) => ({
  paddingLeft: theme.spacing(2),
  cursor: 'pointer',
  borderLeft: '0 solid',
  borderLeftColor: theme.palette.primary.main,
  borderBottom: '1px solid',
  borderBottomColor: theme.palette.divider,
  // A place under its person stands in from the person's name (#3462).
  '&[data-under-person="true"]': { paddingLeft: theme.spacing(4), backgroundColor: theme.palette.background.shade50 },
  '&:hover, &[data-hovered="true"]': { backgroundColor: theme.palette.action.hover },
  // No background of its own: the row has always been marked by the border
  // alone. The `sx` it replaced asked for `primary.50`, which this theme does
  // not define — `palette.primary` carries `main` only — so it resolved to
  // nothing and the selected row was already transparent. Kept as it looks
  // today rather than quietly given a colour it never had.
  '&[data-selected="true"]': { borderLeftWidth: 4, borderBottom: 0 },
  // An echo of the selected place, whose card is open elsewhere: the same mark,
  // with its divider kept, since no card opens under it (#1262).
  '&[data-marked="true"]': { borderLeftWidth: 4 },
}));

export const VisitIcon = styled(ListItemIcon)({
  minWidth: 36,
  display: 'flex',
  alignItems: 'center',
});

export const VisitCheckbox = styled(Checkbox)(({ theme }) => ({
  color: 'var(--tyr-row-color)',
  '&.Mui-checked': { color: theme.palette.success.main },
}));

export const KindIcon = styled(ListItemIcon)({ minWidth: 32 });

export const PlacePin = styled(PlaceIcon)({ fontSize: 20, color: 'var(--tyr-row-color)' });

// The marks wrap under the name where a narrow list has no room for them beside it:
// "In ruins since 1943" and "Not in worship since 1952" on a phone (#3254).
export const TitleRow = styled(Box)({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 2 });

export const TitleText = styled(Typography)(({ theme }) => ({
  fontWeight: 500,
  flex: 1,
  color: theme.palette.text.primary,
  // What a person did there, under their name in bold.
  '&[data-under-person="true"]': { fontWeight: 400 },
  '&[data-selected="true"]': { fontWeight: 600 },
  '&[data-visited="true"]': {
    textDecoration: 'line-through',
    color: theme.palette.text.secondary,
  },
  // A place closed today stays in the list and its count, greyed (#2649).
  '&[data-closed="true"]': { color: theme.palette.text.secondary },
}));

export const CountChip = styled(Chip)({
  height: 18,
  fontSize: '0.65rem',
  '& .MuiChip-label': { paddingLeft: 6, paddingRight: 6 },
});
