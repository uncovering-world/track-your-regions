/**
 * What a gated source is holding, and the one answer it has.
 *
 * Three of the queue's kinds come from a source that may not publish on its own
 * say (ADR-0025): an **arrival** nobody has passed, a **held** proposal against
 * a row readers already see, and **contents** — unread points and works under a
 * row that is visible. They share one sentence — nothing here has reached a
 * visitor — so they share one section rather than taking three.
 *
 * They do not share one row, and that is the whole shape of this file. The API
 * answers `held` and `contents` as two rows so each query stays simple; a museum
 * whose label is held *and* which gained twelve paintings is one object and one
 * decision to the curator looking at it, so the grouping happens here.
 *
 * A place in two kinds can be asked about by both (#1264): an Archaeology run
 * brings the Capitoline Museums while their Art Museums membership holds a new
 * picture. That is still one place and one row, but two questions, each
 * answered under its own kind's membership — so the card draws the place once
 * and a section per kind (`GatedSection.tsx`), and a place in one kind reads
 * exactly as it did.
 *
 * Every button on these cards calls `POST /:id/publish`, never `accept-source`.
 * That endpoint's lookup requires `curatedConflict: true` on the field, which a
 * field held purely by the gate does not have — nobody claimed it, the gate
 * refused it — so it would answer 409 to every click. A field the curator *has*
 * claimed is a different question with a different answer, and keeps its own
 * `conflict` card: the same museum can legitimately appear under both.
 */

import { Card, CardContent, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { fetchArticleLead } from '../../api/articleLeads';
import { queryKeys } from '../../api/queryKeys';
import { kindQuestion } from '../../utils/experienceTypes';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { ItemHeader } from './queueCard';
import { GatedSection } from './GatedSection';
import { sectionKind, sectionLabel, sectionsMemberships, type GatedGroup } from './gatedGroup';
import { liftSharedFacts } from './sharedFacts';

/**
 * Each place's open questions, a section per membership that asks, in the
 * order the places first appear.
 *
 * Which halves share a section is measured against the queries rather than
 * assumed: `held` fires only where the membership's `curation_state <>
 * 'pending'` (#822), so **an arrival is always alone** in its section; unread
 * contents name the membership whose run placed them (the backend's
 * `pointMembershipSql` / `linkMembershipSql`, #1290), so where that membership
 * also holds a proposal they share its section — the source wants to change the label *and* the
 * museum gained twelve paintings. A second section exists only where a second
 * kind asks. A fact two kinds' runs propose alike is lifted out of their
 * sections into a "This place" section ahead of them (`liftSharedFacts`, #1599).
 */
export function groupGated(
  arrivals: ReviewQueueItem[], held: ReviewQueueItem[], contents: ReviewQueueItem[],
): Map<number, GatedGroup[]> {
  const byMembership = new Map<string, GatedGroup>();
  const put = (item: ReviewQueueItem, key: 'arrival' | 'held' | 'contents') => {
    const at = `${item.id}:${item.membership_id ?? ''}`;
    const group = byMembership.get(at)
      ?? { id: item.id, name: item.name, membershipId: item.membership_id ?? null };
    byMembership.set(at, { ...group, [key]: item });
  };
  arrivals.forEach(item => put(item, 'arrival'));
  held.forEach(item => put(item, 'held'));
  contents.forEach(item => put(item, 'contents'));
  const byPlace = new Map<number, GatedGroup[]>();
  for (const group of byMembership.values()) byPlace.set(group.id, [...(byPlace.get(group.id) ?? []), group]);
  for (const [id, sections] of byPlace) byPlace.set(id, liftSharedFacts(sections));
  return byPlace;
}

/**
 * How long a card keeps its lead: a sentence for good, and no sentence a minute,
 * since none may only mean Wikipedia did not answer in time, and the card opened
 * again should ask again.
 */
export function leadStaleTime(query: { state: { data: unknown } }): number {
  return query.state.data ? Infinity : 60_000;
}

/**
 * One place's card: its header once, then a section per kind that asks. Each
 * section is keyed on its place and membership and starts afresh on the next row.
 */
export function GatedCard({ sections, onDone }: { sections: GatedGroup[]; onDone: (message?: string) => void }) {
  const first = sections[0];
  const item = (first.arrival ?? first.held ?? first.contents)!;
  const several = sections.length > 1;
  // A card that asks whether a place belongs in a kind opens with that question, then shows the place
  // in its article's first sentence (#2185); a card of several kinds asks each in its own section.
  const arrival = sections.find(group => group.arrival)?.arrival;
  // Keyed by the article too: a curator who corrects the place's Wikipedia URL reads the new article's sentence.
  const lead = useQuery({
    queryKey: queryKeys.curation.articleLead(item.id, item.wikipedia_url ?? null),
    queryFn: () => fetchArticleLead(item.id),
    enabled: arrival !== undefined && Boolean(item.wikipedia_url),
    staleTime: leadStaleTime,
  });

  return (
    <Card variant="outlined">
      <CardContent>
        {/* An arrival in a kind asks its question in its section, under its claim (`GatedSection`);
            a World Heritage arrival asks it here, above its own words. */}
        {arrival?.heritage && !several && (
          <Typography variant="h6" component="h3" sx={{ mb: 1 }}>{kindQuestion(arrival.kind_id, arrival.kind_name)}</Typography>
        )}
        <ItemHeader
          item={item}
          kinds={several || first.sharedBy ? sectionsMemberships(sections) : undefined}
          lead={lead.data ?? null}
        />
        <Stack spacing={2}>
          {sections.map(group => (
            <GatedSection
              // The place's section answers under one of its kinds' memberships,
              // whose own section may follow it, so it is keyed apart.
              key={`${group.id}:${group.membershipId ?? ''}${group.sharedBy ? ':place' : ''}`}
              group={group}
              heading={several ? headingOf(group) : undefined}
              onDone={onDone}
            />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

/** A section's heading on a card with several: the place's own facts, or the kind that asks. */
function headingOf(group: GatedGroup): string {
  if (group.sharedBy) return sectionLabel(group);
  return group.arrival ? kindQuestion(group.arrival.kind_id, group.arrival.kind_name) : `${sectionKind(group)} asks`;
}
