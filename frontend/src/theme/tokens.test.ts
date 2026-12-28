/**
 * The interface's colours read (ADR-0314): WCAG's 4.5:1 for words on every
 * surface they stand on, 3:1 for an edge or a ring that is all there is to see.
 */

import { getContrastRatio } from '@mui/material/styles';
import { describe, expect, it } from 'vitest';
import { DARK, GROUND, HOVERED_PLACE, LIGHT, MAP, OPEN_PLACE, PHOTO_SCRIM, PIN } from './tokens';

describe.each([['light', LIGHT], ['dark', DARK]] as const)('in the %s theme', (_, t) => {
  const surfaces = [t.ground, t.panel, t.raised, t.wash, t.washStrong];

  it.each(['ink', 'inkSoft', 'been', 'error', 'info', 'warning'] as const)('%s reads as words on every surface', (name) => {
    for (const surface of surfaces) expect([surface, getContrastRatio(t[name], surface) >= 4.5]).toEqual([surface, true]);
  });

  it('words read on the tints that say how something went', () => {
    for (const tint of [t.washStrong, t.beenTint, t.infoTint, t.warningTint, t.errorTint]) {
      expect([tint, getContrastRatio(t.ink, tint) >= 4.5, getContrastRatio(t.inkSoft, tint) >= 4.5]).toEqual([tint, true, true]);
    }
  });

  it('words on a filled control read', () => {
    for (const [words, fill] of [[t.panel, t.ink], [t.panel, t.inkHover], [t.onBeen, t.been], [t.onBeen, t.beenHover], [t.onError, t.error], [t.panel, t.warning], [t.panel, t.info], [t.fresh, t.freshTint]]) {
      expect([fill, getContrastRatio(words, fill) >= 4.5]).toEqual([fill, true]);
    }
  });

  it("a field's edge and the focus ring are seen on every surface", () => {
    for (const surface of [t.ground, t.panel, t.raised]) {
      expect(getContrastRatio(t.fieldLine, surface)).toBeGreaterThanOrEqual(3);
      expect(getContrastRatio(t.focus, surface)).toBeGreaterThanOrEqual(3);
    }
  });
});

it('a white ring is seen on a photograph, whose own colour may be white', () => {
  const [r, g, b, alpha] = PHOTO_SCRIM.match(/[\d.]+/g)!.map(Number);
  const over = (channel: number) => Math.round(channel * alpha + 255 * (1 - alpha));
  expect(getContrastRatio('#ffffff', `rgb(${over(r)}, ${over(g)}, ${over(b)})`)).toBeGreaterThanOrEqual(3);
});

describe.each(['light', 'dark'] as const)('on the %s map', (mode) => {
  it('the open place, the pointed one and a visited region stand out from the ground', () => {
    for (const mark of [OPEN_PLACE, HOVERED_PLACE, MAP[mode].been, MAP[mode].ink]) {
      expect([mark, getContrastRatio(mark, MAP[mode].land) >= 3]).toEqual([mark, true]);
    }
  });

  it('the names of regions, waters and mountains read on what they name, and of a visited region on its glow', () => {
    const { name, water, shape, beenName, beenHalo, land, sea } = MAP[mode];
    for (const [ink, under] of [[name, land], [water, land], [water, sea], [shape, land], [beenName, beenHalo]]) {
      expect([ink, getContrastRatio(ink, under) >= 4.5]).toEqual([ink, true]);
    }
  });

  it('a visited pin is told from the others by its lightness, not by its colour alone', () => {
    expect(getContrastRatio(PIN.place, PIN.been)).toBeGreaterThanOrEqual(3);
  });

  it("an outline's edge stands out from the ground, a visited one's too", () => {
    const { place, been } = GROUND[mode];
    for (const edge of [place, been]) {
      for (const under of [MAP[mode].land, MAP[mode].town]) expect([edge, under, getContrastRatio(edge, under) >= 3]).toEqual([edge, under, true]);
    }
  });

  it('each step of the heat stands farther from the ground than the one before', () => {
    const ratios = MAP[mode].heat.map(step => getContrastRatio(step, MAP[mode].land));
    expect([...ratios].sort((a, b) => a - b)).toEqual(ratios);
  });
});
