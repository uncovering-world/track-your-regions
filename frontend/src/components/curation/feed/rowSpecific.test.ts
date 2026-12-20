import { describe, it, expect } from 'vitest';
import type { ReviewQueueItem } from '../../../api/reviewQueue';
import { rowSpecific } from './rowSpecific';

/** A visible object with unread contents, as the queue sends it. */
function contents(extra: Partial<ReviewQueueItem>): ReviewQueueItem {
  return {
    id: 14724, external_id: 'Q47611', name: 'Ephesus', kind_id: 5, kind_name: 'Archaeology', kind_type: null,
    missing_since: null, source_membership: 'present', gone: false,
    kind: 'contents', proposed: null,
    pending_locations: 0, pending_treasures: 0, pending_points: [], pending_works: [],
    ...extra,
  };
}

function line(item: ReviewQueueItem, held?: ReviewQueueItem): string {
  return rowSpecific({ kind: 'waiting', sections: [{ id: item.id, name: item.name, contents: item, held }] });
}

describe('a waiting row counts its contents as the card does', () => {
  it('names what arrived and leaves out a count of nothing', () => {
    // Boy with Thorn, unread under the Capitoline Museums' Archaeology row.
    expect(line(contents({ name: 'Capitoline Museums', pending_treasures: 1 }))).toBe('1 work arrived');
  });

  it('counts the new points, beside the works', () => {
    expect(line(contents({ pending_locations: 3, pending_treasures: 2 }))).toBe('2 works arrived, 3 new points');
  });
});

describe('a waiting row two kinds ask about (#1264)', () => {
  it('names each kind with its own question', () => {
    // The Capitoline Museums: an Archaeology run has just brought them, while
    // their Art Museums membership holds a new picture.
    const arrival = contents({ name: 'Capitoline Museums', kind: 'arrival', kind_name: 'Archaeology' });
    const held = contents({
      name: 'Capitoline Museums', kind: 'held', kind_name: 'Art Museums', kind_type: null,
      proposed: [{ field: 'imageUrl', old: null, new: 'https://commons.wikimedia.org/wiki/Special:FilePath/Capitoline_Museums.jpg' }],
    });
    expect(rowSpecific({
      kind: 'waiting',
      sections: [
        { id: 6214, name: 'Capitoline Museums', membershipId: 1, arrival },
        { id: 6214, name: 'Capitoline Museums', membershipId: 2, held },
      ],
    })).toBe('Archaeology: new arrival; Art Museums: picture');
  });
});

describe('a held row names only the facts its card asks about (#1774)', () => {
  it('names a subject line in words, never by its key (#2700)', () => {
    // The Statue of Liberty on dev, 1 December 2026: what it commemorates and what it depicts.
    const held = contents({
      id: 382, name: 'Statue of Liberty (New York)', kind: 'held', kind_name: 'Monuments & memorials', kind_type: null,
      proposed: [
        { field: 'subjects.commemorates', old: null, new: { via: 'lead', subjects: [] } },
        { field: 'subjects.depicts', old: null, new: { via: 'depicts', subjects: [] } },
      ],
    });
    expect(rowSpecific({ kind: 'waiting', sections: [{ id: 382, name: held.name, held }] }))
      .toBe('what it commemorates, what it depicts');
  });


  it('leaves out a fact empty on both sides', () => {
    // An empty list of makers stored and none proposed, beside a Wikipedia link
    // the run no longer gives.
    const held = contents({
      id: 1438, name: 'Museo Nacional Centro de Arte Reina Sofía', kind: 'held', kind_name: 'Art Museums', kind_type: null,
      proposed: [{ field: 'makers', old: [], new: undefined }, { field: 'metadata.wikipediaUrl', old: 'https://en.wikipedia.org/wiki/Museo_Reina_Sof%C3%ADa', new: null }],
    });
    expect(rowSpecific({ kind: 'waiting', sections: [{ id: 1438, name: held.name, held }] })).toBe('Wikipedia link');
  });

  it('counts only the parts the card draws a group for', () => {
    const held = contents({
      id: 1438, name: 'Museo Nacional Centro de Arte Reina Sofía', kind: 'held', kind_name: 'Art Museums', kind_type: null,
      proposed: [{ field: 'metadata.wikipediaUrl', old: 'https://en.wikipedia.org/wiki/Museo_Reina_Sof%C3%ADa', new: null }],
      proposed_parts: [{
        kind: 'treasures', item: { name: 'Guernica', ref: 'Q175036' },
        fields: [{ field: 'artists', old: [], new: undefined }],
      }] as ReviewQueueItem['proposed_parts'],
    });
    expect(rowSpecific({ kind: 'waiting', sections: [{ id: 1438, name: held.name, held }] })).toBe('Wikipedia link');
  });

  it('does not call a held section that asks nothing a new arrival', () => {
    // Two kinds ask about the place; the held one carries only a fact with no value on
    // either side, so it names nothing, and the line still says it holds a change.
    const arrival = contents({ name: 'Capitoline Museums', kind: 'arrival', kind_name: 'Archaeology' });
    const held = contents({
      name: 'Capitoline Museums', kind: 'held', kind_name: 'Art Museums', kind_type: null,
      proposed: [{ field: 'makers', old: [], new: undefined }],
    });
    expect(rowSpecific({
      kind: 'waiting',
      sections: [
        { id: 6214, name: 'Capitoline Museums', membershipId: 1, arrival },
        { id: 6214, name: 'Capitoline Museums', membershipId: 2, held },
      ],
    })).toBe('Archaeology: new arrival; Art Museums: holds a change');
  });
});


describe('a near-places row says what its card is headed by (#3263)', () => {
  it('names the region holding every place, never a word the names only share', () => {
    // The Lower German Limes and Saalburg Roman Fort, on dev on 20 December 2026: both in Germany, and "Roman" names neither ground.
    const place = (id: number, name: string, regionNames: string[]) => ({
      id, name, kinds: [], partOf: null, imageUrl: null, imageCredit: null, latitude: null, longitude: null,
      wikidataItem: null, itemClaimed: false, wikidataLabel: null, wikidataDescription: null, nearestM: null, regionNames,
    });
    const item = contents({
      id: 1104, name: 'Frontiers of the Roman Empire – The Lower German Limes', kind: 'merge-proposals',
      merge_group: {
        places: [
          place(1104, 'Frontiers of the Roman Empire – The Lower German Limes', ['Utrecht', 'Netherlands', 'Germany', 'Europe']),
          place(17384, 'Saalburg Roman Fort', ['Hessen', 'Germany', 'Europe']),
        ],
        pairs: [], spreadM: null, commonRegion: 'Germany', wholes: [],
      },
    });
    expect(rowSpecific({ kind: 'merge-proposals', item })).toBe('2 places in Germany');
  });
});
