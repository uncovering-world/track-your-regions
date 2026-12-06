import { useState, type ComponentProps } from 'react';
import type { CurationDialog } from './CurationDialog';
import type { AddExperienceDialog } from './AddExperienceDialog';
import type { PinCorrectionDialog } from './PinCorrectionDialog';
import type { WorkPreviewDialog } from './WorkPreviewDialog';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from './ChunkBoundary';

const CurationDialogChunk = lazyChunk(() => import('./CurationDialog').then(m => ({ default: m.CurationDialog })));
const AddExperienceDialogChunk = lazyChunk(() => import('./AddExperienceDialog').then(m => ({ default: m.AddExperienceDialog })));
const PinCorrectionDialogChunk = lazyChunk(() => import('./PinCorrectionDialog').then(m => ({ default: m.PinCorrectionDialog })));
const WorkPreviewDialogChunk = lazyChunk(() => import('./WorkPreviewDialog').then(m => ({ default: m.WorkPreviewDialog })));

/**
 * The curation dialogs, loaded the first time a curator opens one (#643).
 *
 * Map mode and Discover mount them for curators, but a visitor never opens
 * one, so they are not part of the bundle the visitor downloads. Each wrapper
 * decides when its chunk is wanted and mounts it inside a `ChunkBoundary`, so a
 * call site mounts it as it would the dialog itself.
 */

/** `CurationDialog`, fetched once there is an experience to curate: it renders nothing without one. */
export function LazyCurationDialog(props: ComponentProps<typeof CurationDialog>) {
  if (!props.experience) return null;
  return (
    <ChunkBoundary>
      <CurationDialogChunk {...props} />
    </ChunkBoundary>
  );
}

/**
 * `AddExperienceDialog`, fetched on its first opening and kept mounted from
 * then on: the dialog keeps a half-typed new place across a close — Escape or
 * a click on the backdrop — and clears it only once the place is created, so
 * unmounting it on close would throw the draft away.
 */
export function LazyAddExperienceDialog(props: ComponentProps<typeof AddExperienceDialog>) {
  const [opened, setOpened] = useState(props.open);
  if (props.open && !opened) setOpened(true);
  if (!opened) return null;
  return (
    <ChunkBoundary>
      <AddExperienceDialogChunk {...props} />
    </ChunkBoundary>
  );
}

/**
 * `PinCorrectionDialog`, fetched when a curator opens a pin's correction: the
 * caller mounts it only then, and a visitor never does.
 */
export function LazyPinCorrectionDialog(props: ComponentProps<typeof PinCorrectionDialog>) {
  return (
    <ChunkBoundary>
      <PinCorrectionDialogChunk {...props} />
    </ChunkBoundary>
  );
}

/**
 * `WorkPreviewDialog`, fetched once a curator opens a work from a museum's
 * contents: it renders nothing without one, and a visitor never opens one.
 */
export function LazyWorkPreviewDialog(props: ComponentProps<typeof WorkPreviewDialog>) {
  if (!props.work) return null;
  return (
    <ChunkBoundary>
      <WorkPreviewDialogChunk {...props} />
    </ChunkBoundary>
  );
}
