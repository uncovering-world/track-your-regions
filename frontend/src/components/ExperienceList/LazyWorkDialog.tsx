import type { ComponentProps } from 'react';
import type { WorkDialog } from './WorkDialog';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from '../shared/ChunkBoundary';

const WorkDialogChunk = lazyChunk(() => import('./WorkDialog').then(m => ({ default: m.WorkDialog })));

/** `WorkDialog`, fetched the first time a work is opened: the map of the world shows none. */
export function LazyWorkDialog(props: ComponentProps<typeof WorkDialog>) {
  return (
    <ChunkBoundary>
      <WorkDialogChunk {...props} />
    </ChunkBoundary>
  );
}
