/**
 * The first two sentences of a place's English Wikipedia article, as a review
 * card's head shows them (#2185, #2187): what the place is, in its article's
 * words, read when the card opens. The server keeps each article's sentences
 * for a day and answers only for places the curator has a question about.
 */

import { useQuery } from '@tanstack/react-query';
import { fetchArticleLead, type ArticleLead } from '../../api/articleLeads';
import { queryKeys } from '../../api/queryKeys';
import type { ReviewQueueItem } from '../../api/reviewQueue';

/**
 * How long a card keeps its lead: a sentence for good, and no sentence a minute,
 * since none may only mean Wikipedia did not answer in time, and the card opened
 * again should ask again.
 */
export function leadStaleTime(query: { state: { data: unknown } }): number {
  return query.state.data ? Infinity : 60_000;
}

/** The place's lead, or null where it names no article or none was read. */
export function useArticleLead(item: Pick<ReviewQueueItem, 'id' | 'wikipedia_url'>): ArticleLead | null {
  // Keyed by the article too: a curator who corrects the place's Wikipedia URL reads the new article's sentences.
  const { data } = useQuery({
    queryKey: queryKeys.curation.articleLead(item.id, item.wikipedia_url ?? null),
    queryFn: () => fetchArticleLead(item.id),
    enabled: Boolean(item.wikipedia_url),
    staleTime: leadStaleTime,
  });
  return data ?? null;
}
