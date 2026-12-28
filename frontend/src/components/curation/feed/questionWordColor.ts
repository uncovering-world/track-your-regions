/**
 * The colour a question's word is written in: its kind's own (`KIND_COLOR`),
 * deepened, or lightened in the dark theme, until it reads on the ground of a
 * row that is open and focused, the strongest a row gets (WCAG 1.4.3). A stripe
 * and a dot keep the kind's colour as it is: no words are read in them.
 */

import { alpha, darken, decomposeColor, getContrastRatio, lighten, type Theme } from '@mui/material/styles';

/** WCAG 1.4.3 for text of a caption's size. */
const WORD_CONTRAST = 4.5;
const STEP = 0.05;

/** What stands behind the words of an open, focused row: MUI's selected tint over the page, since the list paints no ground of its own. */
function openRowGround({ palette }: Theme): string {
  const { action, background, primary } = palette;
  const [r, g, b, a] = decomposeColor(alpha(primary.main, action.selectedOpacity + action.focusOpacity)).values as [number, number, number, number];
  const under = decomposeColor(background.default).values;
  return `rgb(${[r, g, b].map((channel, i) => Math.round(channel * a + under[i] * (1 - a))).join(', ')})`;
}

export const questionWordColor = (color: string) => (theme: Theme): string => {
  const ground = openRowGround(theme);
  const shift = theme.palette.mode === 'dark' ? lighten : darken;
  let word = color;
  for (let by = STEP; by < 1 && getContrastRatio(word, ground) < WORD_CONTRAST; by += STEP) word = shift(color, by);
  return word;
};
