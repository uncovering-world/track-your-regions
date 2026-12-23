/**
 * Map mode's frame is read in the dark theme (#2774).
 *
 * The experience panel's header and its kinds' headers stood on `grey.100`,
 * which is the same light grey in both modes, under the dark theme's light
 * text; the map's attribution and the outline credit stood on a fixed white,
 * and the outline credit is one ADR-0059 decision 3 asks to be read without a
 * click. Each surface here is rendered in both themes and its words are held to
 * the contrast WCAG asks of body text, against the ground the page computes
 * for them. A box over the map is read over a white basemap, the light tiles
 * OpenStreetMap draws in either theme, with MapLibre's own stylesheet loaded.
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import maplibreCss from 'maplibre-gl/dist/maplibre-gl.css?raw';
import { render, screen } from '@testing-library/react';
import { CssBaseline } from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import type { ReactNode } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { createAppTheme, type ThemeMode } from './theme';

vi.mock('../hooks/useNavigation', () => ({ useNavigation: () => ({ selectedRegion: { id: 1, name: 'Scotland' } }) }));
vi.mock('../hooks/useExperienceContext', () => ({ useExperienceContext: () => ({ experiences: [], totalExperiences: 29, selectedExperienceId: null }) }));
vi.mock('../components/ExperienceList', () => ({ ExperienceList: () => null }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false }) }));

import { GroupHeader } from '../components/ExperienceList/GroupHeader';
import { RegionDescriptionSection } from '../components/RegionDescriptionSection';
import { GroundCredit } from '../components/experienceMarkers/GroundCredit';
import { LAYER_GROUND_FILL } from '../components/experienceMarkers/groundLayers';

type Rgba = [number, number, number, number];

/** A computed colour as RGBA; null where nothing is set. Anything else unread fails the spec rather than being skipped. */
function parse(colour: string): Rgba | null {
  if (colour === '' || colour === 'transparent') return null;
  const rgb = colour.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) {
    const [r, g, b, a = '1'] = rgb[1].split(',').map(s => s.trim());
    return [Number(r), Number(g), Number(b), Number(a)];
  }
  const hsl = colour.match(/^hsla?\(([^)]+)\)$/);
  if (hsl) {
    const [h, s, l, a = 1] = hsl[1].split(',').map(part => parseFloat(part));
    const k = (n: number) => (n + h / 30) % 12;
    const f = (n: number) => (l / 100) - (s / 100) * Math.min(l / 100, 1 - l / 100) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return [f(0) * 255, f(8) * 255, f(4) * 255, a];
  }
  const short = colour.match(/^#([0-9a-f]{3})$/i);
  const hex = short ? short[1].split('').map(c => c + c).join('') : colour.match(/^#([0-9a-f]{6})$/i)?.[1];
  if (hex) return [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).concat(1) as Rgba;
  throw new Error(`unread colour: ${colour}`);
}

/** `top` laid over `under`, which is opaque. */
function over([r, g, b, a]: Rgba, [ur, ug, ub]: Rgba): Rgba {
  return [r * a + ur * (1 - a), g * a + ug * (1 - a), b * a + ub * (1 - a), 1];
}

function luminance([r, g, b]: Rgba): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** The ground under an element: its own and its ancestors' backgrounds, laid over white from the outside in. */
function groundOf(element: Element): Rgba {
  const layers: Rgba[] = [];
  for (let el: Element | null = element; el; el = el.parentElement) {
    const bg = parse(getComputedStyle(el).backgroundColor);
    if (bg && bg[3] > 0) layers.push(bg);
  }
  return layers.reverse().reduce((under, layer) => over(layer, under), [255, 255, 255, 1] as Rgba);
}

function textColourOf(element: Element): Rgba {
  for (let el: Element | null = element; el; el = el.parentElement) {
    const colour = parse(getComputedStyle(el).color);
    if (colour) return colour;
  }
  throw new Error('no text colour');
}

function contrastOf(element: Element): number {
  const ground = groundOf(element);
  const text = over(textColourOf(element), ground);
  const [hi, lo] = [luminance(text), luminance(ground)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

function inTheme(mode: ThemeMode, children: ReactNode) {
  return render(
    <ThemeProvider theme={createAppTheme(mode)}>
      <CssBaseline />
      {children}
    </ThemeProvider>,
  );
}

const MODES: ThemeMode[] = ['light', 'dark'];

/** OpenStreetMap's tiles, which are light in either theme: what a box over the map is read against. */
const BASEMAP = { backgroundColor: '#ffffff' };

// MapLibre's own stylesheet, laid down first as the app's build lays it down
// ahead of the theme's styles: its half-white ground under the attribution is
// what the theme has to answer.
beforeAll(() => {
  const sheet = document.createElement('style');
  sheet.textContent = maplibreCss;
  document.head.prepend(sheet);
});

/** Just enough of a map for the credit: a corner to sit in and an outline on screen. */
function fakeMap(): maplibregl.Map {
  const corner = document.createElement('div');
  corner.className = 'maplibregl-map';
  Object.assign(corner.style, BASEMAP);
  document.body.appendChild(corner);
  return {
    addControl: (control: maplibregl.IControl) => { corner.appendChild(control.onAdd({} as maplibregl.Map)); },
    removeControl: (control: maplibregl.IControl) => { control.onRemove({} as maplibregl.Map); },
    on: () => {},
    off: () => {},
    getLayer: (id: string) => (id === LAYER_GROUND_FILL ? {} : undefined),
    queryRenderedFeatures: () => [{ properties: { shape: 'area', experienceId: 1 } }],
  } as unknown as maplibregl.Map;
}

describe.each(MODES)('in the %s theme', (mode) => {
  it('the panel header reads on its band', () => {
    const { unmount } = inTheme(mode, <RegionDescriptionSection onClose={() => {}} />);
    expect(contrastOf(screen.getByText('Experiences'))).toBeGreaterThanOrEqual(4.5);
    unmount();
  });

  it("a kind's header reads on its band", () => {
    const group = { kindName: 'Towers', experiences: new Array(4).fill({}) } as never;
    const { unmount } = inTheme(mode, (
      <GroupHeader group={group} expanded={false} onToggle={() => {}} regionTotal={null} canAdd={false} onAdd={() => {}} />
    ));
    expect(contrastOf(screen.getByText('Towers (4)'))).toBeGreaterThanOrEqual(4.5);
    unmount();
  });

  it("the outline's credit reads on its ground", () => {
    const { unmount } = inTheme(mode, <GroundCredit map={fakeMap()} />);
    expect(contrastOf(screen.getByText(/^Outline/))).toBeGreaterThanOrEqual(4.5);
    unmount();
  });

  it("the map's attribution reads on its ground", () => {
    const { unmount } = inTheme(mode, (
      <div className="maplibregl-map" style={BASEMAP}>
        <div className="maplibregl-ctrl maplibregl-ctrl-attrib">
          <span>© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors</span>
        </div>
      </div>
    ));
    expect(contrastOf(screen.getByText(/contributors/))).toBeGreaterThanOrEqual(4.5);
    expect(contrastOf(screen.getByRole('link', { name: 'OpenStreetMap' }))).toBeGreaterThanOrEqual(4.5);
    unmount();
  });
});

describe("the theme's shades", () => {
  it('are the light theme greys they replace, so the light theme draws as it did', () => {
    const { palette } = createAppTheme('light');
    expect([palette.background.shade50, palette.background.shade100, palette.background.shade200])
      .toEqual([palette.grey[50], palette.grey[100], palette.grey[200]]);
  });
});
