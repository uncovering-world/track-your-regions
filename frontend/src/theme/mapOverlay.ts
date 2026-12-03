import { alpha, type Theme } from '@mui/material/styles';

/**
 * The ground of a box drawn over a map — a label, a note, a control — as an
 * `sx` colour: the theme's paper, a little see-through so the map shows at its
 * edge. A fixed white here put the dark theme's light text on white (#2774);
 * the paper carries the theme's own text in either mode.
 */
export function mapOverlaySurface(opacity: number) {
  return (theme: Theme) => alpha(theme.palette.background.paper, opacity);
}
