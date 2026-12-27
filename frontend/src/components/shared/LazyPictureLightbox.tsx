import { useState, type ComponentProps } from 'react';
import type { PictureLightbox } from './PictureLightbox';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from './ChunkBoundary';

const PictureLightboxChunk = lazyChunk(() => import('./PictureLightbox').then(m => ({ default: m.PictureLightbox })));

/**
 * `PictureLightbox`, fetched the first time a picture is pressed: every page
 * draws thumbnails, and few of them are opened. It stays mounted from then on,
 * so the dialog closes with its own transition.
 */
export function LazyPictureLightbox(props: ComponentProps<typeof PictureLightbox>) {
  const [opened, setOpened] = useState(props.open);
  if (props.open && !opened) setOpened(true);
  if (!opened) return null;
  return (
    <ChunkBoundary>
      <PictureLightboxChunk {...props} />
    </ChunkBoundary>
  );
}
