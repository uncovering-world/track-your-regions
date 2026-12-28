/**
 * The location batch is the cache most easily forgotten, because nothing about
 * it looks like a list: it answers "where are the pins", not "what is here".
 * But it answers for exactly the rows the list is showing, so anything that
 * changes that set leaves it wrong — and its key carries `includeChildren`,
 * so there are two entries to reach rather than one, and the prefix must not
 * depend on which of them happen to be cached.
 */

import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../api/queryKeys';
import { invalidateExperiences, invalidateAfterBatchPublication } from './queryInvalidation';

function makeClient() {
  const keys: unknown[][] = [];
  return {
    keys,
    client: {
      invalidateQueries: vi.fn(({ queryKey }: { queryKey: unknown[] }) => { keys.push(queryKey); }),
    },
  };
}

describe('invalidateExperiences', () => {
  it('refreshes pending questions, answered pages and the queue map after a manual edit', () => {
    const client = new QueryClient();
    const keys = ['questions', 'answered', 'map'].map(view =>
      queryKeys.curation.reviewQueue(view, { q: 'Baalbek' }));
    for (const key of keys) client.setQueryData(key, { name: 'Baalbek' });

    invalidateExperiences(client, { experienceId: 42 });

    for (const key of keys) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
    client.clear();
  });

  it("re-reads the kinds a review card's head names for the place answered (#2187)", () => {
    const client = new QueryClient();
    const kinds = queryKeys.curation.placeKinds(42);
    const other = queryKeys.curation.placeKinds(43);
    client.setQueryData(kinds, { kinds: [], addable: [] });
    client.setQueryData(other, { kinds: [], addable: [] });

    invalidateExperiences(client, { experienceId: 42 });

    expect(client.getQueryState(kinds)?.isInvalidated).toBe(true);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
    client.clear();
  });

  it('re-reads what may be dated of the place, which its kinds decide (#3353)', () => {
    const client = new QueryClient();
    const facts = queryKeys.curation.datedFacts(42);
    client.setQueryData(facts, { facts: [] });

    invalidateExperiences(client, { experienceId: 42 });

    expect(client.getQueryState(facts)?.isInvalidated).toBe(true);
    client.clear();
  });

  it('reaches the location batch for the region', () => {
    const { client, keys } = makeClient();

    invalidateExperiences(client as never, { regionId: 7 });

    expect(keys).toContainEqual(['region-locations', 7]);
  });

  it('stops at the region, so every variant of the key is covered', () => {
    const { client, keys } = makeClient();

    invalidateExperiences(client as never, { regionId: 7 });

    // The full key is ['region-locations', regionId, includeChildren] — Map
    // mode reads a region without its descendants, Discover reads it with them.
    // A key naming the flag would invalidate one entry and leave the other to
    // answer the next question from the pre-correction set.
    const batch = keys.find(k => k[0] === 'region-locations');
    expect(batch).toHaveLength(2);
  });

  it('marks every variant stale for real, and leaves another region alone', () => {
    // The assertion above proves the *shape* of the key we send. It cannot prove
    // the effect, because a captured call is not an invalidated cache — and the
    // effect is the whole point: the key stops at the region precisely to lean on
    // prefix matching. Asserted against a real client, so the guarantee is the
    // library's actual behaviour rather than our reading of it.
    const client = new QueryClient();
    // Both `includeChildren` variants: a prefix must not depend on which is cached.
    client.setQueryData(['region-locations', 7, false], ['pin']);
    client.setQueryData(['region-locations', 7, true], ['pin', 'descendant pin']);
    client.setQueryData(['region-locations', 8, false], ['another region']);

    invalidateExperiences(client, { regionId: 7 });

    expect(client.getQueryState(['region-locations', 7, false])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['region-locations', 7, true])?.isInvalidated).toBe(true);
    // The other half of "prefix": broad enough to catch every variant, narrow
    // enough that one region's edit does not refetch every region's pins.
    expect(client.getQueryState(['region-locations', 8, false])?.isInvalidated).toBe(false);
  });

  it("reaches the object's own points and works, which a publication is about", () => {
    const { client, keys } = makeClient();

    invalidateExperiences(client as never, { experienceId: 42 });

    // These two hold exactly what publishing releases, and `experience-contents`
    // keeps it for five minutes (`staleTime: 300000`). Without them a curator who
    // published twelve paintings reads "12 works now visible" and then opens the
    // object onto the list from before. The notice would be right and the page would contradict it.
    // Every object's: a part's card reads the part off its whole's points.
    expect(keys).toContainEqual(['experience-locations']);
    expect(keys).toContainEqual(['experience-contents', 42]);
  });

  it('reaches every region\'s pins when the caller cannot name a region', () => {
    // What the curation queue does: it publishes an object and knows no region,
    // so the pins it just released sit in caches it cannot name. The list would
    // refetch anyway — `['experiences']` prefix-matches the by-region key — and a
    // list that gained a museum next to a map that did not is the visible half
    // of this bug.
    const client = new QueryClient();
    client.setQueryData(['region-locations', 7, false], ['pin']);
    client.setQueryData(['region-locations', 8, true], ['another region']);

    invalidateExperiences(client, { experienceId: 42 });

    expect(client.getQueryState(['region-locations', 7, false])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['region-locations', 8, true])?.isInvalidated).toBe(true);
  });

  it('stays narrow when the caller does name a region', () => {
    // The other side of the same rule: a region-scoped edit knows exactly which
    // batch it invalidated, so it must not refetch every other region's pins.
    const client = new QueryClient();
    client.setQueryData(['region-locations', 7, false], ['pin']);
    client.setQueryData(['region-locations', 8, false], ['another region']);

    invalidateExperiences(client, { regionId: 7, experienceId: 42 });

    expect(client.getQueryState(['region-locations', 7, false])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['region-locations', 8, false])?.isInvalidated).toBe(false);
  });

  it("refreshes the traveller's count of a whole, whose N a curator's write can change", () => {
    const client = new QueryClient();
    const visits = queryKeys.visited.experiences(7, undefined);
    client.setQueryData(visits, { wholeProgress: [{ experienceId: 847, visited: 1, total: 34 }] });

    invalidateExperiences(client, { experienceId: 847 });

    expect(client.getQueryState(visits)?.isInvalidated).toBe(true);
    client.clear();
  });

  it("refreshes the crowded cities and their window, whose counts a place taken out or put back changes", () => {
    const client = new QueryClient();
    const groups = queryKeys.curation.crowdedGroupsWithin(12);
    const window = queryKeys.curation.crowdingGroup('12-4-church');
    client.setQueryData(groups, [{ shown: 30, shadowed: 94 }]);
    client.setQueryData(window, { shown: [], shadowed: [] });

    invalidateExperiences(client, { experienceId: 7377 });

    expect(client.getQueryState(groups)?.isInvalidated).toBe(true);
    expect(client.getQueryState(window)?.isInvalidated).toBe(true);
    client.clear();
  });

  it('leaves it alone when nothing is named', () => {
    // Not `{ experienceId: 3 }`, which would be the bug written down as a rule:
    // an object whose points just changed invalidates pins in regions the caller
    // cannot enumerate. "No region named" is not the condition — "nothing named"
    // is, and then there is nothing to invalidate.
    const { client, keys } = makeClient();

    invalidateExperiences(client as never);

    expect(keys.some(k => k[0] === 'region-locations')).toBe(false);
  });
});

describe('invalidateAfterBatchPublication', () => {
  it('reaches every published object by prefix, and the pins with them', () => {
    const client = new QueryClient();
    client.setQueryData(['experience', 6206], { name: 'Prado' });
    client.setQueryData(['experience-locations', 6206], ['pin']);
    client.setQueryData(['experience-contents', 6206], ['work']);
    client.setQueryData(['region-locations', 7, false], ['pin']);

    invalidateAfterBatchPublication(client);

    // The object form deliberately reaches none of these without an id — a caller
    // who changed one object should say which. A batch changed a source's worth, so
    // the prefixes cover exactly what changed plus cheap extras, and cannot miss one
    // the way a list of 1272 ids can.
    for (const key of [
      ['experience', 6206], ['experience-locations', 6206],
      ['experience-contents', 6206], ['region-locations', 7, false],
    ]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });

  it('reaches the audit log, which is where its one-row-per-object promise is read', () => {
    const client = new QueryClient();
    client.setQueryData(['curation-log', 6206], [{ action: 'published' }]);

    invalidateAfterBatchPublication(client);

    // "One `published` row per object, never one for the batch" is this endpoint's
    // headline decision, and this cache is where those rows are read. A batch that
    // wrote forty and left the log showing none would contradict itself on the first
    // object a curator opened.
    expect(client.getQueryState(['curation-log', 6206])?.isInvalidated).toBe(true);
  });

  it('clears the queue cards it just answered, from a screen that is not the queue', () => {
    const client = new QueryClient();
    client.setQueryData(['curation', 'reviewQueue', 0], { arrivals: [{ id: 1 }] });

    invalidateAfterBatchPublication(client);

    // The one publication path that does not start on the review page. Every verdict
    // taken *in* the queue invalidates this itself; a batch removes those cards in
    // bulk from the admin panel, and with `staleTime: 60000` and no refetch-on-focus
    // nothing else would recover them short of a reload.
    expect(client.getQueryState(['curation', 'reviewQueue', 0])?.isInvalidated).toBe(true);
  });

  it('still refetches the lists, since a released object joins them', () => {
    const client = new QueryClient();
    client.setQueryData(['experiences', 'by-region', 7, false], []);
    client.setQueryData(['discover-experiences'], []);

    invalidateAfterBatchPublication(client);

    expect(client.getQueryState(['experiences', 'by-region', 7, false])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['discover-experiences'])?.isInvalidated).toBe(true);
  });

  it('clears the map\'s world layer, whichever kind, tier or box it was drawn under', () => {
    // The layer's key carries none of the things a curator's verdict names, so
    // the reach is the prefix. This is the behaviour the layer stopped being a
    // tile source for: Martin cached a tile under its URL with no headers and
    // no way in, and a place marked lost was measured still drawn until the
    // server restarted.
    const client = new QueryClient();
    const overview = ['world-points', null, 'overview', null];
    const boxed = ['world-points', 1, 'markers', { west: 0, south: 40, east: 8, north: 48 }];
    client.setQueryData(overview, { count: 8830 });
    client.setQueryData(boxed, { count: 497 });

    invalidateExperiences(client, { experienceId: 1614 });

    expect(client.getQueryState(overview)?.isInvalidated).toBe(true);
    expect(client.getQueryState(boxed)?.isInvalidated).toBe(true);
  });

  it("refreshes every traveller's count of a whole, since a batch can publish a whole's leaves", () => {
    const client = new QueryClient();
    const visits = queryKeys.visited.experiences(7, 1);
    client.setQueryData(visits, { wholeProgress: [] });

    invalidateAfterBatchPublication(client);

    expect(client.getQueryState(visits)?.isInvalidated).toBe(true);
    client.clear();
  });

  it('clears it for a write that names nothing at all, since a batch changes it too', () => {
    const client = new QueryClient();
    const overview = ['world-points', null, 'overview', null];
    client.setQueryData(overview, { count: 8830 });

    invalidateExperiences(client);

    expect(client.getQueryState(overview)?.isInvalidated).toBe(true);
  });
});
