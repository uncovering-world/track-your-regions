import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { placeCardQuery } from '../../api/placeCards';
import type { HoverPreview } from '../../hooks/useHoverContext';
import { subtitleOf } from '../shared/lifeWords';

/**
 * The hover card with the line and the picture read for its place. A part keeps its own picture and says no line.
 * While they are read, `waits`: the card keeps their room, since it stands on its foot and would push its words up.
 */
export function useWholePreview(preview: HoverPreview | null): { preview: HoverPreview | null; waits: boolean } {
  const row = preview?.apart;
  const { data, isPending } = useQuery({ ...placeCardQuery(row?.id ?? 0), enabled: row !== undefined });
  const whole = useMemo(() => {
    if (!preview || !row || !data) return preview;
    return {
      ...preview,
      ...(preview.subtitle === undefined ? {} : subtitleOf({ ...row, ...data })),
      ...(preview.imageUrl === null ? { imageUrl: data.image_url, imageCredit: data.image_credit } : {}),
    };
  }, [preview, row, data]);
  return { preview: whole, waits: row !== undefined && isPending };
}
