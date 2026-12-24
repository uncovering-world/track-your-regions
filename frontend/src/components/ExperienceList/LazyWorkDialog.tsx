import type { WorkDialog } from './WorkDialog';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from '../shared/ChunkBoundary';

const WorkDialogChunk = lazyChunk(() => import('./WorkDialog').then(m => ({ default: m.WorkDialog }))) as unknown as typeof WorkDialog;

/** `WorkDialog`, fetched the first time a work is opened: the map of the world shows none. */
export const LazyWorkDialog: typeof WorkDialog = props => (
  <ChunkBoundary>
    <WorkDialogChunk {...props} />
  </ChunkBoundary>
);
