import { afterEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { PictureWall, WallTile } from './PictureWall';

vi.mock('./photoRows', async real => ({
  ...await real<object>(),
  useRowsWidth: () => 500,
  photoRows: (works: { id: number }[]) => works.map(work => ({ pictures: [work], height: 190 })),
}));

afterEach(() => { vi.unstubAllGlobals(); });

/** The rows of a wall that ask for their picture. */
const asking = () => [...document.querySelectorAll('img')].map(picture => picture.hasAttribute('src'));

const hang = () => render(
  <PictureWall works={[1, 2, 3, 4].map(id => ({ id }))}>
    {({ id }, height) => <WallTile work={{ image_url: `http://commons.wikimedia.org/wiki/Special:FilePath/${id}.jpg` }} credit={null} height={height} onOpen={() => {}}>{id}</WallTile>}
  </PictureWall>,
);

it('asks for the pictures of its first rows, and for the rest once any row past the first is on screen', () => {
  let see: (seen: { isIntersecting: boolean }[]) => void = () => {};
  const watched: Element[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(tell: typeof see) { see = tell; }
    observe(row: Element) { watched.push(row); }
    disconnect() { /* nothing is held */ }
  });
  hang();
  expect(watched.map(row => row.textContent)).toEqual(['2', '3', '4']);
  act(() => see([{ isIntersecting: false }]));
  expect(asking()).toEqual([true, true, false, false]);
  act(() => see([{ isIntersecting: true }]));
  expect(asking()).toEqual([true, true, true, true]);
});

it('asks for every picture where a browser cannot tell what is on screen', () => {
  vi.stubGlobal('IntersectionObserver', undefined);
  hang();
  expect(asking()).toEqual([true, true, true, true]);
});
