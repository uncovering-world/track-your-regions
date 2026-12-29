import { alpha, type Theme } from '@mui/material/styles';

/**
 * A hairline inside the edge of a picture, so a white ground ends somewhere on a white page and a dark
 * one on a dark page (#3820). In the tone of the words, thin enough to be lost on a photograph that
 * fills its frame. An outline takes no room, and follows the picture's own rounded corners.
 */
export const pictureEdge = (theme: Theme) => ({
  outline: `1px solid ${alpha(theme.palette.text.primary, 0.2)}`,
  outlineOffset: '-1px',
});
