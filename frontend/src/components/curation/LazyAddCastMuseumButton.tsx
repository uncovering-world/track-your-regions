import type { ComponentProps } from 'react';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from '../shared/ChunkBoundary';
import type { AddCastMuseumButton } from './AddCastMuseumButton';

const AddCastMuseumButtonChunk = lazyChunk(() => import('./AddCastMuseumButton').then(m => ({ default: m.AddCastMuseumButton })));

/** `AddCastMuseumButton`, fetched where a curator opens a cast with a pin of its own: a visitor is never shown one. */
export function LazyAddCastMuseumButton(props: ComponentProps<typeof AddCastMuseumButton>) {
  return (
    <ChunkBoundary>
      <AddCastMuseumButtonChunk {...props} />
    </ChunkBoundary>
  );
}
