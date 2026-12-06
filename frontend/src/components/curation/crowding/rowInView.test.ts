/**
 * A row of the crowded-city window brought into view by its list's own box
 * alone (#2614): never the page, which carries the map with it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bringIntoView } from './rowInView';

/** A box's edges on the screen, as `getBoundingClientRect` gives them. */
function edges(top: number, bottom: number): DOMRect {
  return { top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) };
}

/** The scrolls a box takes, each the distance it moved: jsdom keeps every scrollTop at 0. */
function watch(box: HTMLElement): number[] {
  const scrolls: number[] = [];
  Object.defineProperty(box, 'scrollTop', { configurable: true, get: () => 0, set: (top: number) => { scrolls.push(top); } });
  return scrolls;
}

/**
 * A page box that scrolls, around the list's box, around a row standing at `top`–`bottom` on the screen.
 * The list's box scrolls, as from a tablet's width, unless `listScrolls` is false, as on a phone.
 */
function layout(top: number, bottom: number, { listScrolls = true, listEdges = edges(0, window.innerHeight) } = {}) {
  const page = document.createElement('main');
  page.style.overflowY = 'auto';
  const list = document.createElement('div');
  list.setAttribute('data-row-box', 'true');
  if (listScrolls) list.style.overflowY = 'auto';
  const row = document.createElement('div');
  list.append(row);
  page.append(list);
  document.body.append(page);
  vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(edges(top, bottom));
  vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(edges(0, window.innerHeight));
  vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(listEdges);
  return { page, list, row, pageScrolls: watch(page), listScrolls: watch(list) };
}

const scrollIntoView = vi.fn();

beforeEach(() => {
  scrollIntoView.mockReset();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
  document.body.innerHTML = '';
  expect(scrollIntoView).not.toHaveBeenCalled();
});

describe('a row brought into view (#2614)', () => {
  it('scrolls the list down until a row below the screen stands at its bottom, and the page not at all', () => {
    const { row, pageScrolls, listScrolls } = layout(1000, 1040);
    bringIntoView(row);
    expect(listScrolls).toEqual([1040 - window.innerHeight]);
    expect(pageScrolls).toEqual([]);
  });

  it('scrolls the list up until a row above the screen stands at its top', () => {
    const { row, listScrolls } = layout(-200, -160);
    bringIntoView(row);
    expect(listScrolls).toEqual([-200]);
  });

  it('scrolls nothing for a row already in view', () => {
    const { row, pageScrolls, listScrolls } = layout(300, 340);
    bringIntoView(row);
    expect(listScrolls).toEqual([]);
    expect(pageScrolls).toEqual([]);
  });

  it("brings a row into the part of the list's box on the screen, where the box reaches below it", () => {
    // A tablet's width: the list's box runs from 500 px to past the screen's bottom.
    const { row, listScrolls } = layout(300, 340, { listEdges: edges(500, 2000) });
    bringIntoView(row);
    expect(listScrolls).toEqual([-200]);
  });

  it('shows a row taller than the screen from its top', () => {
    const { row, listScrolls } = layout(100, 100 + 2 * window.innerHeight);
    bringIntoView(row);
    expect(listScrolls).toEqual([100]);
  });

  it('scrolls nothing where the list\'s box does not scroll, as on a phone, since the page would carry the map', () => {
    const { row, pageScrolls, listScrolls } = layout(1000, 1040, { listScrolls: false });
    bringIntoView(row);
    expect(listScrolls).toEqual([]);
    expect(pageScrolls).toEqual([]);
  });
});
