import { createContext, Fragment, use, useEffect, useRef, useState, type DOMAttributes, type ReactNode, type RefObject } from 'react';
import { Box, ButtonBase } from '@mui/material';
import type { ImageCredit } from '../../api/experiences';
import { pictureEdge } from '../../theme/pictureEdge';
import { extractImageUrl, toThumbnailUrl } from '../../utils/imageUrl';
import { ImageCreditLine } from './ImageCreditLine';
import { drawnShape, inRow, keptWidth, PHOTO_GAP, photoRows, useRowsWidth } from './photoRows';

/** Whether there is a picture this app may draw: `toThumbnailUrl` answers with nothing for another host. */
export const mayDraw = (stored: string | null | undefined): boolean => {
  const url = extractImageUrl(stored ?? null);
  return url !== null && toThumbnailUrl(url, 250) !== '';
};

/** How high a row of works wants to be, and the first of them, where the best known hang. */
const ROW_HEIGHT = 190;
const OPENING_HEIGHT = 260;

/** How many rows ask for their pictures as the page opens: the wall may start low on it, and a browser loads a lazy picture up to three screens ahead. */
const OPENING_ROWS = 2;

/** Whether the row a tile stands in asks for its picture yet. Its frame stands from the start. */
const RowAsks = createContext(true);

/**
 * Whether the reader has come to the wall; from then on the browser loads ahead of them. Told by any
 * row past the first being on screen by its edge: the first may peep out as the page opens, and a
 * reader who jumps down the page may pass any one of them.
 */
function useHasCome(wall: RefObject<HTMLElement | null>, rows: string): boolean {
  const [hasCome, setHasCome] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (hasCome || !wall.current) return undefined;
    const watch = new IntersectionObserver(seen => { if (seen.some(({ isIntersecting }) => isIntersecting)) setHasCome(true); });
    [...wall.current.children].slice(1).forEach(row => watch.observe(row));
    return () => watch.disconnect();
  }, [wall, hasCome, rows]);
  return hasCome;
}

/** Works by their pictures (ADR-0314), in rows of one height across the page, the best known first and larger. */
export function PictureWall<T extends { id: number; image_shape?: number }>({ works, opensLarge = false, children }: {
  works: readonly T[];
  opensLarge?: boolean;
  /** One work, drawn as a `WallTile` of this height. */
  children: (work: T, height: number) => ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useRowsWidth(ref);
  const opening = opensLarge ? OPENING_HEIGHT : ROW_HEIGHT;
  const rows = width === null ? [] : photoRows(works, width, ROW_HEIGHT, opening);
  const hasCome = useHasCome(ref, rows.map(({ pictures }) => pictures[0].id).join());
  return (
    <Box ref={ref}>
      {rows.map(({ pictures, height }, row) => (
        <RowAsks key={pictures[0].id} value={hasCome || row < OPENING_ROWS}>
          <Box sx={{ display: 'flex', columnGap: `${PHOTO_GAP}px`, pb: 2 }}>
            {pictures.map(work => <Fragment key={work.id}>{children(work, height)}</Fragment>)}
          </Box>
        </RowAsks>
      ))}
    </Box>
  );
}

/** What an element answers when it is pointed at, by the pointer or the keyboard. */
export type Pointed = Pick<DOMAttributes<HTMLElement>, 'onMouseEnter' | 'onMouseLeave' | 'onFocus' | 'onBlur'>;

/**
 * One work of the wall: its picture whole, and its words. A picture longer or taller than any frame
 * stands whole in it, with room left beside it: a work is never trimmed. One that does not arrive
 * takes its credit with it (#557).
 */
export function WallTile({ work, credit, height, onOpen, pointed, corner, children }: {
  /** One whose picture `mayDraw` passes. */
  work: { image_url: string | null; image_shape?: number };
  credit: ImageCredit | null;
  height: number;
  /** Opens the work, as a press on the picture. The words under it hold the way in for the keyboard and a screen reader. */
  onOpen: () => void;
  /** Told when the pointer or the keyboard comes to the work and leaves it. */
  pointed?: Pointed;
  /** What stands in the picture's corner; told whether there is a picture under it. */
  corner?: (onPicture: boolean) => ReactNode;
  children: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const asks = use(RowAsks);
  const shape = drawnShape(work);
  const width = shape * height;
  const url = extractImageUrl(work.image_url) ?? '';
  const mark = corner?.(!failed);
  return (
    <Box sx={inRow(shape, height)} {...pointed}>
      <Box sx={{ position: 'relative', aspectRatio: shape, mb: 0.75, borderRadius: 1, overflow: 'hidden', bgcolor: 'background.shade100' }}>
        {!failed && (
          <ButtonBase tabIndex={-1} aria-hidden onClick={onOpen} sx={{ display: 'block', width: '100%', height: '100%' }}>
            <Box
              component="img"
              src={asks ? toThumbnailUrl(url, keptWidth(width)) : undefined}
              srcSet={asks ? `${toThumbnailUrl(url, keptWidth(width * 2))} 2x` : undefined}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setFailed(true)}
              sx={[{ display: 'block', width: '100%', height: '100%', objectFit: 'contain', borderRadius: 1 }, pictureEdge]}
            />
          </ButtonBase>
        )}
        {mark && <Box sx={{ position: 'absolute', top: 0, left: 0 }}>{mark}</Box>}
        {!failed && <ImageCreditLine credit={credit} surface="badge" />}
      </Box>
      {children}
    </Box>
  );
}
