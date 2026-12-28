/** Both sides of a switch read on the page's ground (WCAG 1.4.3): MUI's own grey for the side not chosen does not. */

import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { decomposeColor, getContrastRatio, ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { createAppTheme } from './theme';
import { DARK, LIGHT } from './tokens';

/** A half-transparent colour as the eye gets it: laid over what is behind it, which `getContrastRatio` does not do. */
function seen(colour: string, behind: string): string {
  const [r, g, b, alpha = 1] = decomposeColor(colour).values;
  const under = decomposeColor(behind).values;
  return `rgb(${[r, g, b].map((channel, i) => Math.round(channel * alpha + under[i] * (1 - alpha))).join(', ')})`;
}

it.each([['light', LIGHT], ['dark', DARK]] as const)('both sides of a switch read in the %s theme', (mode, t) => {
  render(
    <ThemeProvider theme={createAppTheme(mode)}>
      <ToggleButtonGroup value="list" exclusive>
        <ToggleButton value="list">List</ToggleButton>
        <ToggleButton value="map">Map</ToggleButton>
      </ToggleButtonGroup>
    </ThemeProvider>,
  );
  const colour = (name: string) => getComputedStyle(screen.getByRole('button', { name })).color;
  expect(getContrastRatio(seen(colour('Map'), t.ground), t.ground)).toBeGreaterThanOrEqual(4.5);
  expect(getContrastRatio(seen(colour('List'), t.washStrong), t.washStrong)).toBeGreaterThanOrEqual(4.5);
  expect(colour('List')).not.toBe(colour('Map'));
});
