import { describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router';
import type { ReactNode } from 'react';
import { AppAddressProvider, useAppAddress } from './useAppAddress';

function makeWrapper(entry: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <MemoryRouter initialEntries={[entry]}>{children}</MemoryRouter>;
  };
}

/** The hook beside what the router says, so a write can be checked on both sides. */
function useUnderTest() {
  const { address, go } = useAppAddress();
  const location = useLocation();
  return { address, go, at: `${location.pathname}${location.search}`, key: location.key, type: useNavigationType() };
}

/** Two instances of the hook in one tree, as the experience context and the navigation provider are. */
function useTwoWriters() {
  const chooser = useAppAddress();
  const provider = useAppAddress();
  const location = useLocation();
  return { chooser, provider, at: `${location.pathname}${location.search}` };
}

describe('useAppAddress', () => {
  it('reads the address of the page', () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5/r/6737-europe') });
    expect(result.current.address).toEqual({ worldViewId: 5, regionId: 6737, experienceId: null, pointId: null, kindId: null });
  });

  it('answers null on a page that is not a place', () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/account') });
    expect(result.current.address).toBeNull();
  });

  it('rewrites a legacy ?wv= address in place, without a history entry', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/?wv=5') });
    await waitFor(() => expect(result.current.at).toBe('/wv/5'));
    expect(result.current.type).toBe('REPLACE');
  });

  it('opens an old link to Discover at the place it names on the map, without a history entry', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/discover/wv/5/r/7100-malta/e/1234?cat=1') });
    expect(result.current.address).toEqual({ worldViewId: 5, regionId: 7100, experienceId: 1234, pointId: null, kindId: 1 });
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/7100-malta/e/1234?kind=1'));
    expect(result.current.type).toBe('REPLACE');
  });

  it('pushes a new address by default', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5') });
    act(() => { result.current.go({ ...result.current.address!, regionId: 9 }); });
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/9'));
    expect(result.current.type).toBe('PUSH');
  });

  it('replaces when asked', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5/r/424242') });
    act(() => { result.current.go({ ...result.current.address!, regionId: null }, { replace: true }); });
    await waitFor(() => expect(result.current.at).toBe('/wv/5'));
    expect(result.current.type).toBe('REPLACE');
  });

  it('hangs the slugs it is given on the ids', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5') });
    act(() => {
      result.current.go(
        { ...result.current.address!, regionId: 6737, experienceId: 1234 },
        { names: { region: 'Europe', experience: 'Stonehenge' } },
      );
    });
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1234-stonehenge'));
  });

  it('keeps the slugs already in the address for the ids it does not rename', async () => {
    // Opening a card names the card and not the region; the region's slug must
    // not be lost to a write that had nothing to say about it.
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5/r/6737-europe') });
    act(() => {
      result.current.go({ ...result.current.address!, experienceId: 1 }, { names: { experience: 'Stonehenge' } });
    });
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe/e/1-stonehenge'));
  });

  it("drops the open part when a write changes the card without naming a part (#1271)", async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/2/r/7200-aargau/e/418-pile-dwellings/p/8189-riesi') });
    act(() => { result.current.go({ ...result.current.address!, experienceId: 1 }); });
    await waitFor(() => expect(result.current.at).toBe('/wv/2/r/7200-aargau/e/1'));
  });

  it("keeps the part's slug for a write that leaves the part as it is", async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/2/r/7200-aargau/e/418/p/8189-riesi') });
    act(() => { result.current.go(at => at, { names: { experience: 'Pile Dwellings' } }); });
    await waitFor(() => expect(result.current.at).toBe('/wv/2/r/7200-aargau/e/418-pile-dwellings/p/8189-riesi'));
  });

  it('drops a slug whose id changed', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5/r/6737-europe') });
    act(() => { result.current.go({ ...result.current.address!, regionId: 9 }); });
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/9'));
  });

  it('builds on what it last wrote, not on a render that has not happened yet', async () => {
    // The window that made this necessary: `navigate` updates the browser's URL
    // through `history.replaceState` at once, while React re-renders through a
    // transition. So the address bar can already read `/wv/5` while every
    // component still holds the address parsed from `/` — and a click landing
    // there would build its next address on the old one and undo the write. The
    // functional form asks for the latest instead.
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/') });

    act(() => {
      result.current.go({ worldViewId: 5, regionId: null, experienceId: null, pointId: null, kindId: null }, { replace: true });
      result.current.go(at => ({ ...at, kindId: 1 }));
    });

    await waitFor(() => expect(result.current.at).toBe('/wv/5?kind=1'));
  });

  it('writes nothing where a function target finds nothing to write (#2257)', async () => {
    // The slug correction for a region the reader has already left: Malta's
    // list is closed back to Europe before Malta's name arrives. Built on the
    // address the late render held, the correction would put the list back;
    // asked of the latest address, it finds another region there and stands down.
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5/r/7100?kind=1') });
    const malta = result.current.address!;

    act(() => {
      result.current.go({ ...malta, regionId: 6737, kindId: null }, { names: { region: 'Europe' } });
      result.current.go(at => (at.regionId === malta.regionId ? at : null), { replace: true, names: { region: 'Malta' } });
    });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/6737-europe'));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(result.current.at).toBe('/wv/5/r/6737-europe');
  });

  it('brings the slug of the region it still names up to date, in place', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5/r/7100?kind=1') });

    act(() => { result.current.go(at => (at.regionId === 7100 ? at : null), { replace: true, names: { region: 'Malta' } }); });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/7100-malta?kind=1'));
    expect(result.current.type).toBe('REPLACE');
  });

  it("builds one instance's relative write on another instance's write, under the router's provider (#2308)", async () => {
    // A kind is chosen on Malta's page through one instance, and the slug correction
    // follows through the navigation provider's, before React has rendered the first
    // write: it must find the kind there, not drop it.
    const { result } = renderHook(useTwoWriters, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={['/wv/5/r/7100']}><AppAddressProvider>{children}</AppAddressProvider></MemoryRouter>
      ),
    });

    act(() => {
      result.current.chooser.go(at => ({ ...at, kindId: 1 }));
      result.current.provider.go(at => (at.regionId === 7100 ? at : null), { replace: true, names: { region: 'Malta' } });
    });

    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/7100-malta?kind=1'));
  });

  it('keeps a latest address of its own under a bare router, which another instance does not see', async () => {
    const { result } = renderHook(useTwoWriters, { wrapper: makeWrapper('/wv/5/r/7100') });

    act(() => {
      result.current.chooser.go(at => ({ ...at, kindId: 1 }));
      result.current.provider.go(at => (at.regionId === 7100 ? at : null), { replace: true, names: { region: 'Malta' } });
    });

    // What #2308 is about, kept where no provider is mounted: the second instance
    // never saw the first one's write.
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/7100-malta'));
  });

  it('follows a navigation made from outside it', async () => {
    // The other half of the write-ahead ref: what `go` wrote is authoritative
    // only until the location moves on its own — Back, a link, the legacy
    // redirect. Then the address is whatever arrived, and a relative write
    // builds on that rather than on the last thing this hook wrote.
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5') });
    act(() => { result.current.go(at => ({ ...at, regionId: 9 })); });
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/9'));

    act(() => { result.current.go(at => ({ ...at, regionId: null })); });
    await waitFor(() => expect(result.current.at).toBe('/wv/5'));

    act(() => { result.current.go(at => ({ ...at, kindId: 1 })); });
    await waitFor(() => expect(result.current.at).toBe('/wv/5?kind=1'));
  });

  it('does nothing for the address the page is already at', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5/r/6737-europe') });
    const before = result.current.key;
    act(() => { result.current.go(result.current.address!, { names: { region: 'Europe' } }); });
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(result.current.key).toBe(before);
  });

  it('keeps one identity for go across navigations, so effects can depend on it', async () => {
    const { result } = renderHook(useUnderTest, { wrapper: makeWrapper('/wv/5') });
    const go = result.current.go;
    act(() => { go({ ...result.current.address!, regionId: 9 }); });
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/9'));
    expect(result.current.go).toBe(go);
  });
});
