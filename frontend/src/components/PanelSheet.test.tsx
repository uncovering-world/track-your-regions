/**
 * The phone's sheet over the map (ADR-0314): the height it settles on after a drag, a flick and a
 * press, and what brings it up by itself.
 */

import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PanelSheet } from './PanelSheet';
import { mapCovered, nearestStop, sheetPixels, type SheetStop } from './sheetStops';

const FRAME = 800;
type HappyWindow = Window & { happyDOM: { setViewport: (size: { width: number; height: number }) => void } };
const view = window as unknown as HappyWindow;

// The test DOM has no layout: the frame is a phone's screen, and the sheet the height its style says.
const real = (['clientHeight', 'offsetHeight'] as const).map(name => [name, Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)] as const);
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => FRAME });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) { return this.style.height ? parseFloat(this.style.height) : sheetPixels(this.dataset.sheet as SheetStop, FRAME); },
  });
  HTMLElement.prototype.setPointerCapture ??= () => {};
});
afterAll(() => {
  for (const [name, held] of real) {
    if (held) Object.defineProperty(HTMLElement.prototype, name, held);
    else Reflect.deleteProperty(HTMLElement.prototype, name);
  }
});
afterEach(() => view.happyDOM.setViewport({ width: 1024, height: 768 }));

function Sheet({ from }: { from: SheetStop }) {
  const [stop, setStop] = useState(from);
  return (
    <PanelSheet stop={stop} onStop={setStop}>
      <div data-panel-bar=""><input type="text" aria-label="Find a region or a place" /></div>
      <button type="button">Kunsthistorisches Museum</button>
    </PanelSheet>
  );
}

function open(from: SheetStop = 'half', width = 390) {
  view.happyDOM.setViewport({ width, height: 844 });
  render(<Sheet from={from} />);
  const sheet = () => screen.getByRole('textbox').closest('[data-sheet]') as HTMLElement;
  return { stop: () => sheet().dataset.sheet, grip: document.querySelector('[data-sheet-grip]') as HTMLElement };
}

/** A finger from one height of the screen to another, `slow` where it stops before it lets go. */
function drag(element: Element, from: number, to: number, slow = true) {
  const at = { pointerId: 1, isPrimary: true, bubbles: true, buttons: 1 };
  fireEvent.pointerDown(element, { ...at, clientY: from });
  fireEvent.pointerMove(element, { ...at, clientY: (from + to) / 2 });
  fireEvent.pointerMove(element, { ...at, clientY: to });
  if (slow) fireEvent.pointerMove(element, { ...at, clientY: to });
  fireEvent.pointerUp(element, { ...at, clientY: to });
}

describe('the sheet', () => {
  it('settles on the height nearest to where it is let go', () => {
    const { stop, grip } = open();
    drag(grip, 310, 600);
    expect(stop()).toBe('low');
    drag(grip, 620, 20);
    expect(stop()).toBe('full');
  });

  it('is carried on by a flick, and not by a finger that stopped before it let go', () => {
    const at = { pointerId: 1, isPrimary: true, bubbles: true, buttons: 1 };
    const later = (type: string, clientY: number, timeStamp: number) => {
      const event = new PointerEvent(type, { ...at, clientY });
      Object.defineProperty(event, 'timeStamp', { value: timeStamp });
      return event;
    };
    const pullDown = (letGoAt: number) => {
      const { stop, grip } = open();
      fireEvent(grip, later('pointerdown', 304, 1000));
      fireEvent(grip, later('pointermove', 354, 1050));
      fireEvent(grip, later('pointermove', 404, 1100));
      fireEvent(grip, later('pointerup', 404, letGoAt));
      const settled = stop();
      cleanup();
      return settled;
    };
    expect(pullDown(1110)).toBe('low');
    expect(pullDown(2100)).toBe('half');
  });

  it('is not dragged by a mouse that let go outside it and came back', () => {
    const { stop, grip } = open();
    fireEvent.pointerDown(grip, { pointerId: 1, isPrimary: true, buttons: 1, clientY: 304 });
    fireEvent.pointerMove(grip, { pointerId: 1, isPrimary: true, buttons: 0, clientY: 500 });
    fireEvent.pointerMove(grip, { pointerId: 1, isPrimary: true, buttons: 0, clientY: 700 });
    fireEvent.pointerUp(grip, { pointerId: 1, isPrimary: true, clientY: 700 });
    expect(stop()).toBe('half');
  });

  it('is dragged by the bar with the search too, and not by a row of its list', () => {
    const { stop } = open();
    drag(screen.getByRole('button', { name: 'Kunsthistorisches Museum' }), 500, 790);
    expect(stop()).toBe('half');
    drag(screen.getByRole('textbox'), 340, 700);
    expect(stop()).toBe('low');
  });

  it('answers a press and the arrow keys as well as a drag', () => {
    const { stop, grip } = open();
    fireEvent.click(grip);
    expect(stop()).toBe('full');
    fireEvent.click(grip);
    expect(stop()).toBe('half');
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    expect(stop()).toBe('low');
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    expect(stop()).toBe('low');
  });

  it('takes the whole screen for typing', () => {
    const { stop } = open('low');
    fireEvent.focus(screen.getByRole('textbox'));
    expect(stop()).toBe('full');
  });

  it('is no sheet beside the map: a drag there moves nothing', () => {
    const { stop } = open('half', 1280);
    drag(screen.getByRole('textbox'), 40, 700);
    expect(stop()).toBe('half');
  });
});

describe('the heights', () => {
  it('leave the map a third of the screen at half, and cover no more than that at full', () => {
    expect(FRAME - mapCovered('half', FRAME)).toBeGreaterThanOrEqual(FRAME / 3);
    expect(mapCovered('full', FRAME)).toBe(mapCovered('half', FRAME));
  });

  it('cover the map no less than the sheet as it is drawn, whose height is a share of the screen', () => {
    expect(mapCovered('half', 844)).toBeGreaterThanOrEqual(844 * 0.62);
  });

  it('are never taller than a screen turned on its side', () => {
    expect(sheetPixels('low', 150)).toBe(150);
    expect(nearestStop(150, 150)).not.toBeUndefined();
    expect(sheetPixels('half', 250)).toBe(sheetPixels('low', 250));
  });
});
