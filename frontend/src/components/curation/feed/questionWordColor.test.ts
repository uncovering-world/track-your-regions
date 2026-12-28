/** Every kind of question is written so that it reads on an open row, in both themes (#3778). */

import { decomposeColor, getContrastRatio } from '@mui/material/styles';
import { describe, expect, it } from 'vitest';
import { createAppTheme } from '../../../theme/theme';
import { DARK, LIGHT } from '../../../theme/tokens';
import { questionWordColor } from './questionWordColor';
import { KIND_COLOR } from './rowSpecific';

describe.each([['light', LIGHT], ['dark', DARK]] as const)('in the %s theme', (mode, t) => {
  const theme = createAppTheme(mode);
  const { selectedOpacity, focusOpacity } = theme.palette.action;
  // Worked out here from the tokens: the row's tint of ink over the page.
  const ink = decomposeColor(t.ink).values;
  const page = decomposeColor(t.ground).values;
  const tint = selectedOpacity + focusOpacity;
  const row = `rgb(${ink.map((channel, i) => Math.round(channel * tint + page[i] * (1 - tint))).join(', ')})`;

  it.each(Object.entries(KIND_COLOR))('the word of %s reads on an open row', (_kind, color) => {
    expect(getContrastRatio(questionWordColor(color)(theme), row)).toBeGreaterThanOrEqual(4.5);
  });
});

it('leaves a colour that reads as it is', () => {
  expect(questionWordColor(KIND_COLOR.refused)(createAppTheme('light'))).toBe(KIND_COLOR.refused);
});
