import type { ComponentProps } from 'react';
import type { BorderCountriesCard } from './BorderCountriesCard';
import { lazyChunk } from '../../../utils/lazyChunk';
import { ChunkBoundary } from '../../shared/ChunkBoundary';
import { LoadingSpinner } from '../../shared/LoadingSpinner';

const BorderCountriesChunk = lazyChunk(() => import('./BorderCountriesCard').then(m => ({ default: m.BorderCountriesCard })));

/**
 * The border card (#2135), fetched the first time a curator opens one: the
 * review page's chunk carries only this wrapper, and the card, its tables and
 * its region menu come with the row.
 */
export function LazyBorderCountriesCard(props: ComponentProps<typeof BorderCountriesCard>) {
  return (
    <ChunkBoundary fallback={<LoadingSpinner padding={4} />}>
      <BorderCountriesChunk {...props} />
    </ChunkBoundary>
  );
}
