import { describe, expect, it } from 'vitest';
import { ReviewQueueItem } from '../../api/responses/reviewQueue.js';
import { changedFieldOf, queueItemOf, type QueueRow } from './reviewQueueItem.js';

/** Bamiyan Valley's conflict card, as the driver hands the row over. */
function conflictRow(over: Record<string, unknown> = {}): QueueRow {
  return {
    id: 208, external_id: '208', name: 'Cultural Landscape and Archaeological Remains of the Bamiyan Valley',
    kind_id: 1, kind_name: 'World Heritage Sites',
    missing_since: null, source_membership: 'present', gone: false, kind: 'conflict',
    run_completed_at: new Date('2026-08-21T09:12:00.000Z'), sync_log_id: 98,
    proposed: [{
      field: 'name', old: 'Bamiyan Valley', new: 'Cultural Landscape of the Bamiyan Valley',
      significance: 'minor', curatedConflict: true, held: false,
      claim: { by: 'a curator', at: '2026-08-04T15:01:24.341+00:00' }, decidedBefore: [],
      // What runs before 2026-08-31 stored beside the field.
      protectedByClaim: true,
    }],
    ...over,
  } as QueueRow;
}

describe('queueItemOf', () => {
  it('answers a card the schema accepts, the run time as an ISO string', () => {
    const card = queueItemOf(conflictRow());
    expect(card.run_completed_at).toBe('2026-08-21T09:12:00.000Z');
    expect(ReviewQueueItem.safeParse(JSON.parse(JSON.stringify(card))).success).toBe(true);
  });

  it('serves a proposed field without the writer key a run once stored beside it', () => {
    const [field] = queueItemOf(conflictRow()).proposed!;
    expect(field).not.toHaveProperty('protectedByClaim');
    expect(field).toMatchObject({ field: 'name', claim: { by: 'a curator' } });
  });

  it('carries the object\'s description to the card (#1780)', () => {
    const card = queueItemOf(conflictRow({ object_description: 'museum in Saint Petersburg, Russia' }));
    expect(card.object_description).toBe('museum in Saint Petersburg, Russia');
    expect(ReviewQueueItem.parse(card).object_description).toBe('museum in Saint Petersburg, Russia');
  });

  it("says whether that line is Wikidata's description, for the card to label it (#2187)", () => {
    const wikidatas = queueItemOf(conflictRow({ object_description: 'river in Turkey', object_description_wikidata: true }));
    expect(ReviewQueueItem.parse(wikidatas).object_description_wikidata).toBe(true);
    const curators = queueItemOf(conflictRow({ object_description: 'Site of the battle of 405 BC', object_description_wikidata: false }));
    expect(ReviewQueueItem.parse(curators).object_description_wikidata).toBe(false);
  });

  it('names a curator the regions of the views readers see, and an admin every view\'s (#2830)', () => {
    const row = conflictRow({
      region_names: ['Bamyan Province'], top_region_names: ['Afghanistan'],
      every_region_names: ['Bamyan Province', 'Bamiyan Valley (draft)'], every_top_region_names: ['Afghanistan', 'Hazarajat (draft)'],
    });
    expect(queueItemOf(row)).toMatchObject({ region_names: ['Bamyan Province'], top_region_names: ['Afghanistan'] });
    const admin = queueItemOf(row, { admin: true });
    expect(admin).toMatchObject({
      region_names: ['Bamyan Province', 'Bamiyan Valley (draft)'], top_region_names: ['Afghanistan', 'Hazarajat (draft)'],
    });
    expect(JSON.parse(JSON.stringify(admin))).not.toHaveProperty('every_region_names');
  });

  it('does not serve a column the schema does not name', () => {
    const card = queueItemOf(conflictRow({ source_id: 1 }));
    expect(JSON.parse(JSON.stringify(card))).not.toHaveProperty('source_id');
  });

  it('answers an arrival no run first saw, whose run is null', () => {
    // `first_seen_sync_log_id` is nullable, and the smoke lane's seeded
    // arrivals are two rows with none.
    const card = queueItemOf(conflictRow({ kind: 'arrival', proposed: null, curation_state: 'pending', sync_log_id: null }));
    expect(card.sync_log_id).toBeNull();
    expect(ReviewQueueItem.safeParse(JSON.parse(JSON.stringify(card))).success).toBe(true);
  });

  it("carries a held work's stored article to the card (#1777)", () => {
    const card = queueItemOf(conflictRow({
      kind: 'held',
      proposed: null,
      proposed_parts: [{
        kind: 'treasures', item: { name: 'The Coronation of Napoleon', ref: 'Q1231009' },
        wikipediaUrl: 'https://en.wikipedia.org/wiki/The_Coronation_of_Napoleon',
        fields: [{ field: 'name', old: 'Le Sacre', new: 'The Coronation of Napoleon', significance: 'minor', curatedConflict: false, held: true, protectedByClaim: false }],
      }],
    }));
    const parsed = ReviewQueueItem.parse(JSON.parse(JSON.stringify(card)));
    expect(parsed.proposed_parts?.[0].wikipediaUrl).toBe('https://en.wikipedia.org/wiki/The_Coronation_of_Napoleon');
  });

  it('keeps a held part and maps its fields key by key', () => {
    const card = queueItemOf(conflictRow({
      kind: 'held',
      proposed: null,
      proposed_parts: [{
        kind: 'locations', item: { name: null, ref: '1239-003' }, storedName: 'Siemensstadt',
        fields: [{ field: 'name', old: null, new: 'Siemensstadt Housing', significance: 'minor', curatedConflict: false, held: true, protectedByClaim: false }],
      }],
    }));
    expect(card.proposed_parts?.[0].fields[0]).not.toHaveProperty('protectedByClaim');
    expect(card.proposed_parts?.[0].item).toEqual({ name: null, ref: '1239-003' });
    expect(ReviewQueueItem.safeParse(JSON.parse(JSON.stringify(card))).success).toBe(true);
  });
});

describe('a stored change that passed the gate (#1353)', () => {
  it('carries its class to the answer, and a field that passed nothing carries none', () => {
    const passed = changedFieldOf({
      field: 'metadata.imageCredit', old: { author: 'No machine-readable author provided. Ansgar Walk' },
      new: { author: 'Ansgar Walk' }, significance: 'minor', curatedConflict: false, held: false,
      passedTheGate: 'same-file-credit',
    } as never);
    const held = changedFieldOf({
      field: 'name', old: 'A', new: 'B', significance: 'major', curatedConflict: false, held: true,
    } as never);

    expect(passed.passedTheGate).toBe('same-file-credit');
    expect(held).not.toHaveProperty('passedTheGate');
  });
});
