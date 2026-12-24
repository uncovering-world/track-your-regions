import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import type { ReactNode } from 'react';

const { mockFetchWorldViews, authState } = vi.hoisted(() => ({
  mockFetchWorldViews: vi.fn(),
  authState: { isLoading: true, isAdmin: false, user: null as { id: number } | null },
}));

vi.mock('../api', () => ({
  fetchWorldViews: mockFetchWorldViews,
  fetchDivisionAncestors: vi.fn().mockResolvedValue([]),
  fetchRootRegions: vi.fn().mockResolvedValue([]),
  fetchRegionAncestors: vi.fn().mockResolvedValue([]),
}));

vi.mock('./useAuth', () => ({
  useAuth: () => authState,
}));

import { NavigationProvider, useNavigation } from './useNavigation';

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <NavigationProvider>{children}</NavigationProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
}

/**
 * The world view list is not the same for everyone: `getWorldViews` filters on
 * `is_public` unless the caller is an admin. Asking before the session is
 * restored gets the anonymous answer — and, crucially, gets it as a **200 with a
 * shorter list** rather than a 401, so `apiFetch`'s only recovery path (its
 * 401 retry) never runs and `staleTime: Infinity` then freezes that answer for
 * the rest of the session. The observed symptom was an admin whose world view
 * picker offered only the one published world view, with the hidden base-layer
 * mirror missing for the whole session.
 */
const HIDDEN_WV = { id: 5, name: 'Administrative', isDefault: false, isPublic: false };
const PUBLIC_WV = { id: 2, name: 'Wikivoyage Regions', isDefault: false, isPublic: true };
const OTHER_WV = { id: 7, name: 'Cultural Regions', isDefault: false, isPublic: true };

/** A wrapper whose provider stays mounted across rerenders, starting at /wv/5. */
function makeWrapper(entry = '/wv/5') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter initialEntries={[entry]}>
        <QueryClientProvider client={queryClient}>
          <NavigationProvider>{children}</NavigationProvider>
        </QueryClientProvider>
      </MemoryRouter>
    );
  }
  Wrapper.queryClient = queryClient;
  return Wrapper;
}

describe('useNavigation world view fetching', () => {
  beforeEach(() => {
    mockFetchWorldViews.mockReset();
    mockFetchWorldViews.mockResolvedValue([]);
    authState.isLoading = true;
    authState.isAdmin = false;
    authState.user = null;
  });

  it('does not ask for world views while the session is still being restored', async () => {
    renderHook(() => useNavigation(), { wrapper });

    // Give React Query a chance to fire it if the gate is missing.
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(mockFetchWorldViews).not.toHaveBeenCalled();
  });

  it('asks once the session has resolved', async () => {
    authState.isLoading = false;
    renderHook(() => useNavigation(), { wrapper });

    await waitFor(() => expect(mockFetchWorldViews).toHaveBeenCalled());
  });

  it('tells a list that never came from one that is empty, and asks again when told to', async () => {
    authState.isLoading = false;
    mockFetchWorldViews.mockRejectedValueOnce(new Error('429'));
    const { result } = renderHook(() => useNavigation(), { wrapper });

    await waitFor(() => expect(result.current.worldViewsFailed).toBe(true));
    expect(result.current.isLoading).toBe(false);

    act(() => result.current.retryWorldViews());
    await waitFor(() => expect(mockFetchWorldViews).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.worldViewsFailed).toBe(false);
    expect(result.current.worldViews).toEqual([]);
  });

  it('caches under a different key per identity, so one answer cannot serve another', async () => {
    // The bug this replaces: one shared key, so whichever answer arrived first
    // held the entry. Keyed by identity, an anonymous list and an admin list are
    // different entries and neither can stand in for the other.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapWith = ({ children }: { children: ReactNode }) => (
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <NavigationProvider>{children}</NavigationProvider>
        </QueryClientProvider>
      </MemoryRouter>
    );

    authState.isLoading = false;
    authState.user = null;
    const { unmount } = renderHook(() => useNavigation(), { wrapper: wrapWith });
    await waitFor(() => expect(mockFetchWorldViews).toHaveBeenCalledTimes(1));
    unmount();

    authState.user = { id: 1 };
    renderHook(() => useNavigation(), { wrapper: wrapWith });
    await waitFor(() => expect(mockFetchWorldViews).toHaveBeenCalledTimes(2));
  });

  it('drops a selected world view that the new identity cannot see', async () => {
    // The half the cache key does not fix: `selectedWorldView` is component
    // state. NavigationProvider sits under AuthProvider and is never remounted
    // when a session ends, so the selection *survives* — which is why this test
    // keeps one provider alive and rerenders it rather than mounting a second
    // one. Mounting fresh would start from a null selection and pass through the
    // initial-pick branch, which behaved the same before this change: the test
    // would be green either way and prove nothing.
    const wrapWith = makeWrapper();

    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([HIDDEN_WV, PUBLIC_WV]);

    const { result, rerender } = renderHook(() => useNavigation(), { wrapper: wrapWith });
    await waitFor(() => expect(result.current.selectedWorldView?.id).toBe(5));

    // Session ends. Same provider, same component state — only the identity and
    // what the server will answer have changed.
    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV]);
    rerender();

    await waitFor(() => expect(result.current.selectedWorldView?.id).toBe(2));
  });

  it('clears the previous world view\'s region when reconciling, not just the world view', async () => {
    // A half-applied switch is worse than none: the world view flips while the
    // old one's region and breadcrumbs stay on screen, which is the very thing
    // the reconciliation exists to remove.
    const wrapWith = makeWrapper();

    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([HIDDEN_WV, PUBLIC_WV]);

    const { result, rerender } = renderHook(() => useNavigation(), { wrapper: wrapWith });
    await waitFor(() => expect(result.current.selectedWorldView?.id).toBe(5));

    act(() => {
      result.current.setSelectedRegion({ id: 99, name: 'A region of world view 5' } as never);
    });
    expect(result.current.selectedRegion?.id).toBe(99);

    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV]);
    rerender();

    // One settled state, asked for whole: the world view is component state,
    // while the region follows the address, which the router writes in a
    // transition and so commits a render later (#499).
    await waitFor(() => {
      expect(result.current.selectedWorldView?.id).toBe(2);
      expect(result.current.selectedRegion).toBeNull();
      expect(result.current.regionBreadcrumbs).toEqual([]);
    });
  });

  it('clears the old context when the list comes back empty, not just the world view', async () => {
    // Dropping only `selectedWorldView` is worse than dropping nothing: both
    // derived values fall back to the URL, so isCustomWorldView turns true and
    // selectedWorldViewId becomes the departed id — rootRegions stays enabled
    // and keeps asking for it as an anonymous caller.
    const wrapWith = makeWrapper();
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([HIDDEN_WV]);

    const { result, rerender } = renderHook(() => useNavigation(), { wrapper: wrapWith });
    await waitFor(() => expect(result.current.selectedWorldView?.id).toBe(5));
    act(() => {
      result.current.setSelectedRegion({ id: 99, name: 'A region of world view 5' } as never);
    });

    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([]);
    rerender();

    // Asked for whole, as in the switch above: selectedWorldViewId and the
    // region follow the address, and a render with the selection dropped but
    // the address not yet rewritten is committed in between (#499).
    await waitFor(() => {
      expect(result.current.selectedWorldView).toBeNull();
      expect(result.current.selectedRegion).toBeNull();
      expect(result.current.regionBreadcrumbs).toEqual([]);
      expect(result.current.selectedWorldViewId).toBeNull();
    });
  });

  it('does not wipe a region chosen before the list arrives', async () => {
    // The sidebar renders outside MainDisplay's loading gate and rootRegions is
    // enabled from the URL, so a region can be picked while the world view list
    // is still in flight — a window this change widened by making the list wait
    // on the session. The first pick must not be treated as a switch.
    const wrapWith = makeWrapper();
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    let release: (v: unknown) => void = () => {};
    mockFetchWorldViews.mockImplementation(() => new Promise(r => { release = r; }));

    const { result } = renderHook(() => useNavigation(), { wrapper: wrapWith });
    act(() => {
      result.current.setSelectedRegion({ id: 42, name: 'Chosen early' } as never);
    });
    expect(result.current.selectedRegion?.id).toBe(42);

    // The list confirms the world view the address named — the only way a
    // region of it could have been chosen, since rootRegions is read from it.
    act(() => release([HIDDEN_WV]));
    await waitFor(() => expect(result.current.selectedWorldView?.id).toBe(5));
    expect(result.current.selectedRegion?.id).toBe(42);
  });

  it('drops a region chosen early when its world view turns out invisible', async () => {
    // The other outcome of the same window. The region is in the address now,
    // under the world view it belongs to; when that world view is replaced by
    // one the caller can see, the region cannot stay on screen under it.
    const wrapWith = makeWrapper();
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    let release: (v: unknown) => void = () => {};
    mockFetchWorldViews.mockImplementation(() => new Promise(r => { release = r; }));

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname }),
      { wrapper: wrapWith },
    );
    act(() => {
      result.current.nav.setSelectedRegion({ id: 42, name: 'Chosen early' } as never);
    });
    await waitFor(() => expect(result.current.at).toBe('/wv/5/r/42-chosen-early'));

    act(() => release([PUBLIC_WV]));
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(2));
    await waitFor(() => expect(result.current.at).toBe('/wv/2'));
    expect(result.current.nav.selectedRegion).toBeNull();
  });

  it('writes the world view it adopts on a bare /, so everything under it is addressable', async () => {
    // The entry every visitor without a link uses. Nothing is published to an
    // anonymous caller but custom world views, so the first pick here is one —
    // and if it is not written, the address holds no world view, `buildAppUrl`
    // drops every segment under it, and a region can never be addressed. Since
    // the address is now the only store for the open card, that also leaves
    // the experience list unable to open one at all.
    const wrapWith = makeWrapper('/');
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname }),
      { wrapper: wrapWith },
    );

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(2));
    await waitFor(() => expect(result.current.at).toBe('/wv/2'));

    // And the region under it reaches the address.
    act(() => { result.current.nav.setSelectedRegion({ id: 42, name: 'Somewhere' } as never); });
    await waitFor(() => expect(result.current.at).toBe('/wv/2/r/42-somewhere'));
  });

  it('leaves a bare / bare when the world view it adopts is the default one', async () => {
    // An admin's GADM default writes no segment, so `/` is its address.
    const wrapWith = makeWrapper('/');
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([{ id: 1, name: 'GADM', isDefault: true, isPublic: false }, PUBLIC_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname }),
      { wrapper: wrapWith },
    );

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(1));
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(result.current.at).toBe('/');
  });

  it('follows a bare address back to the default world view', async () => {
    // A bare `/` is the default world view's address, not the absence of one —
    // that is what adopting made true. So Back across a switch away from the
    // default, and typing `/` in the address bar, both have to land on it.
    // Left unfollowed, the picker says one world view and the address another:
    // the map keeps drawing the custom one while the link shares GADM, and a
    // refresh silently changes which.
    const GADM = { id: 1, name: 'GADM', isDefault: true, isPublic: false };
    const wrapWith = makeWrapper('/');
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([GADM, OTHER_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname, navigate: useNavigate() }),
      { wrapper: wrapWith },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(1));

    act(() => { result.current.nav.setSelectedWorldView(OTHER_WV as never); });
    await waitFor(() => expect(result.current.at).toBe('/wv/7'));

    act(() => { result.current.navigate(-1); });

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(1));
    expect(result.current.at).toBe('/');
    // And it settles there rather than writing its way back out.
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(result.current.at).toBe('/');
    expect(result.current.nav.selectedWorldView?.id).toBe(1);
  });

  it('names the world view it adopted off the map once the app arrives at an address', async () => {
    // `/verify-email`, the OAuth callback and `/admin` bouncing a non-admin all
    // adopt a world view on a page that has nowhere to write it, and then
    // navigate to `/`. Arriving there is not a *change* of world view, so
    // nothing re-attempts the write — and the session is left in the state the
    // bare-`/` fix exists to prevent: no region addressable, no card openable.
    const wrapWith = makeWrapper('/verify-email');
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname, navigate: useNavigate() }),
      { wrapper: wrapWith },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(2));
    // Nothing was written where there is no place to write it.
    expect(result.current.at).toBe('/verify-email');

    act(() => { result.current.navigate('/', { replace: true }); });

    await waitFor(() => expect(result.current.at).toBe('/wv/2'));
  });

  it('canonicalises an address naming the default world view explicitly', async () => {
    // `buildAppUrl` never writes `/wv/1` — the default writes no segment — so a
    // hand-typed one is an address the app would not produce and cannot keep.
    // Typed while the default is *already* selected, which is the path the
    // first-pick adopt does not cover: the address names the selection, so
    // nothing reads it as a switch.
    const GADM = { id: 1, name: 'GADM', isDefault: true, isPublic: false };
    const wrapWith = makeWrapper('/');
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([GADM, OTHER_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname, navigate: useNavigate() }),
      { wrapper: wrapWith },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(1));

    act(() => { result.current.navigate('/wv/1'); });

    await waitFor(() => expect(result.current.at).toBe('/'));
    expect(result.current.nav.selectedWorldView?.id).toBe(1);
  });

  it('does not switch the world view when a page that carries no place is opened', async () => {
    // `/account`, `/admin` and `/review` name no place at all, which is a
    // different thing from naming the default world view. Reading them as a
    // bare address would switch an admin off the world view they were on the
    // moment they open the admin panel.
    const wrapWith = makeWrapper('/wv/7');
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([{ id: 1, name: 'GADM', isDefault: true, isPublic: false }, OTHER_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname, navigate: useNavigate() }),
      { wrapper: wrapWith },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(7));

    act(() => { result.current.navigate('/account'); });

    await new Promise(resolve => setTimeout(resolve, 40));
    expect(result.current.nav.selectedWorldView?.id).toBe(7);
    expect(result.current.at).toBe('/account');
  });

  it('reconciles a selection that goes invalid without the list changing', async () => {
    // The only case the id-joined dep array cannot reach by itself: the list never changes, so
    // `selectedWorldView` in the deps is the whole reason the effect fires.
    //
    // The assertion is the invariant, not a particular id. setSelectedWorldView
    // *is* applyWorldView, so it writes `/wv/5` on the way in, and react-router
    // v7 defers that through startTransition — whether the effect re-reads the
    // URL before or after that lands decides between two answers that are both
    // correct. What must hold either way is that the selection ends up as one
    // the caller can actually see.
    const wrapWith = makeWrapper('/wv/7');
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV, OTHER_WV]);

    const { result } = renderHook(() => useNavigation(), { wrapper: wrapWith });
    // The initial pick is what proves URL preference: worldViews[0] is 2, ?wv is 7.
    await waitFor(() => expect(result.current.selectedWorldView?.id).toBe(7));

    act(() => { result.current.setSelectedWorldView(HIDDEN_WV as never); });

    await waitFor(() => {
      const id = result.current.selectedWorldView?.id;
      expect([PUBLIC_WV.id, OTHER_WV.id]).toContain(id);
    });
  });

  it('leaves an optimistically selected world view alone while the list refetches', async () => {
    // Creating a world view invalidates the list and selects the new one in the
    // same batch. invalidateQueries keeps status 'success' with the previous
    // data, so without the isFetching gate the reconciliation runs against a list
    // that cannot contain the id just created, and bounces the admin off it.
    const wrapWith = makeWrapper('/');
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV]);

    const { result } = renderHook(() => useNavigation(), { wrapper: wrapWith });
    await waitFor(() => expect(result.current.selectedWorldView?.id).toBe(2));

    // What createMutation.onSuccess does, in its order.
    const created = { id: 42, name: 'Freshly created', isDefault: false, isPublic: false };
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV, created]);
    act(() => {
      wrapWith.queryClient.invalidateQueries({ queryKey: ['worldViews'] }).catch(() => {});
      result.current.setSelectedWorldView(created as never);
    });

    expect(result.current.selectedWorldView?.id).toBe(42);
    await waitFor(() => expect(result.current.selectedWorldView?.id).toBe(42));
  });

  it('gives the selected world view as the refetched list holds it, so a rename shows (#284)', async () => {
    const wrapWith = makeWrapper('/wv/2');
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV, OTHER_WV]);

    const { result } = renderHook(() => useNavigation(), { wrapper: wrapWith });
    await waitFor(() => expect(result.current.selectedWorldView?.name).toBe('Wikivoyage Regions'));

    // What the editor's save does: write, then invalidate the list.
    mockFetchWorldViews.mockResolvedValue([
      { ...PUBLIC_WV, name: 'Wikivoyage', description: 'Regions as travellers split them' },
      OTHER_WV,
    ]);
    act(() => {
      wrapWith.queryClient.invalidateQueries({ queryKey: ['worldViews'] }).catch(() => {});
    });

    await waitFor(() => expect(result.current.selectedWorldView?.name).toBe('Wikivoyage'));
    expect(result.current.selectedWorldView?.description).toBe('Regions as travellers split them');
    expect(result.current.worldViews.find((w) => w.id === 2)).toBe(result.current.selectedWorldView);
  });

  it('drops a world view from the address when it is not visible', async () => {
    // A bookmarked /wv/5 opened after the session ends. The selection corrects
    // to a visible world view; the URL has to follow, or the address bar keeps
    // advertising one the picker does not show, re-shares a dead link, and
    // leaves selectedWorldViewId falling back to that id on every load — one
    // 404 root-regions request per visit before it corrects itself.
    //
    // Asserted on the path rather than selectedWorldViewId: that is
    // `selectedWorldView?.id ?? urlWorldViewId`, so it reads 2 from the
    // selection alone and would pass with the URL left untouched.
    const wrapWith = makeWrapper('/wv/5');
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname }),
      { wrapper: wrapWith },
    );

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(2));
    await waitFor(() => expect(result.current.at).toBe('/wv/2'));
  });

  it('drops the world view from the address when there is nothing visible at all', async () => {
    // A fresh install, or every world view hidden, plus a bookmarked /wv/5.
    // Nothing was ever selected, so there is no context to clear — but the URL
    // still names a world view this caller cannot see, and no later branch runs
    // to correct it: no selection is made, so the effect has no reason to fire
    // again. Until it is cleared, selectedWorldViewId reads 5 and rootRegions
    // keeps requesting a world view that answers 404.
    const wrapWith = makeWrapper('/wv/5');
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname }),
      { wrapper: wrapWith },
    );

    await waitFor(() => expect(result.current.at).toBe('/'));
    expect(result.current.nav.selectedWorldView).toBeNull();
    expect(result.current.nav.selectedWorldViewId).toBeNull();
  });

  it('follows the address when it changes to another visible world view', async () => {
    // #465: the guard on "selection still visible" sat above the only line that
    // reads the address, so a URL naming a different — but perfectly visible —
    // world view was ignored. Editing the address bar, opening a shared link in a
    // tab that already has a selection, and going back across a switch all land
    // here.
    const wrapWith = makeWrapper('/wv/2');
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV, OTHER_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), navigate: useNavigate() }),
      { wrapper: wrapWith },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(2));

    act(() => {
      result.current.nav.setSelectedRegion({ id: 55, name: 'A region of world view 2' } as never);
    });

    // The address bar changes, and nothing calls into the hook.
    act(() => { result.current.navigate('/wv/7'); });

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(7));
    // A switch, so the previous world view's context goes with it.
    expect(result.current.nav.selectedRegion).toBeNull();
  });

  it('retires an address naming something invisible, keeping the selection', async () => {
    // The other half of the same branch: following the URL must not mean trusting
    // it. An id absent from the visible list is not a switch target — but leaving
    // it in the address bar is the same disagreement in the other direction, and
    // nothing downstream corrects it, since the guard below returns precisely
    // because the selection is still visible.
    const wrapWith = makeWrapper('/wv/2');
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV, OTHER_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname, navigate: useNavigate() }),
      { wrapper: wrapWith },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(2));

    act(() => { result.current.navigate('/wv/5'); });  // hidden world view

    await waitFor(() => expect(result.current.at).toBe('/wv/2'));
    expect(result.current.nav.selectedWorldView?.id).toBe(2);
  });

  it('never parks the address on an invisible id when neither it nor the selection survives', async () => {
    // Back to an entry naming one hidden world view, then a logout — the param
    // and the selection differ and both vanish at once. Retiring the param
    // against a selection that is itself about to be replaced writes another id
    // this caller cannot see, and costs a second pass to undo it.
    //
    // The end state is the same either way, so this records what the address bar
    // held on every render rather than only where it settled.
    const wrapWith = makeWrapper('/wv/7');
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
    mockFetchWorldViews.mockResolvedValue([HIDDEN_WV, OTHER_WV]);

    const seen: string[] = [];
    const { result, rerender } = renderHook(
      () => {
        const nav = useNavigation();
        const at = useLocation().pathname;
        seen.push(at);
        return { nav, at, navigate: useNavigate() };
      },
      { wrapper: wrapWith },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(7));

    // The address moves to the other hidden world view and the session ends in
    // the same pass, so the selection is 7 and the address names 5, neither now
    // visible.
    act(() => {
      result.current.navigate('/wv/5');
      authState.isAdmin = false;
      authState.user = null;
      mockFetchWorldViews.mockResolvedValue([PUBLIC_WV]);
    });
    rerender();

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(2));
    await waitFor(() => expect(result.current.at).toBe('/wv/2'));

    // 7 was legitimate while it was visible; what must never appear is 7 written
    // back after the list that hid it had already arrived.
    const afterSwitch = seen.slice(seen.lastIndexOf('/wv/5') + 1);
    expect(afterSwitch).not.toContain('/wv/7');
  });

  it('does not undo a picker switch made from a URL that already names one', async () => {
    // applyWorldView sets the selection urgently and writes the address through
    // the router's startTransition, so there is a commit carrying the new
    // selection beside the old address. Reacting to that as though the URL had
    // moved sends the user straight back to the world view they just left — and
    // every shared link, and every switch after the first, arrives with an
    // address already set.
    const wrapWith = makeWrapper('/wv/2');
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV, OTHER_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname }),
      { wrapper: wrapWith },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(2));

    // What the picker does.
    act(() => { result.current.nav.setSelectedWorldView(OTHER_WV as never); });

    // Long enough for the deferred param write to land and the effect to re-run
    // on it; the failure this guards against shows up as a revert, not a delay.
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(result.current.nav.selectedWorldView?.id).toBe(7);
    await waitFor(() => expect(result.current.at).toBe('/wv/7'));
  });

  it('honours a legacy ?wv= link and brings it to the path', async () => {
    // Every link shared before #644 carried the world view as `?wv=`. It still
    // opens on that world view, and the address bar is corrected in place.
    const wrapWith = makeWrapper('/?wv=7');
    authState.isLoading = false;
    authState.isAdmin = false;
    authState.user = null;
    mockFetchWorldViews.mockResolvedValue([PUBLIC_WV, OTHER_WV]);

    const { result } = renderHook(
      () => ({ nav: useNavigation(), location: useLocation() }),
      { wrapper: wrapWith },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(7));
    await waitFor(() => expect(result.current.location.pathname).toBe('/wv/7'));
    expect(result.current.location.search).toBe('');
  });

  it('asks for an anonymous visitor too, once auth has settled', async () => {
    // "Session restored" and "logged in" are different things: a visitor with no
    // session must still get the public list rather than an empty picker.
    authState.isLoading = false;
    authState.isAdmin = false;
    renderHook(() => useNavigation(), { wrapper });

    await waitFor(() => expect(mockFetchWorldViews).toHaveBeenCalled());
  });
});

/**
 * Closing the editor takes the tile version the database now holds (ADR-0075):
 * every edit that changed a tile bumped it there, once per transaction. A local
 * +1 on the version read at load would name one the database had already given
 * to an earlier write, whose tiles Martin may hold drawn before the later edits.
 */
describe('invalidateTileCache', () => {
  beforeEach(() => {
    mockFetchWorldViews.mockReset();
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
  });

  it('takes the tile version the world view now holds', async () => {
    mockFetchWorldViews.mockResolvedValue([{ ...HIDDEN_WV, tileVersion: 3 }]);
    const { result } = renderHook(() => useNavigation(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.tileVersion).toBe(3));

    mockFetchWorldViews.mockResolvedValue([{ ...HIDDEN_WV, tileVersion: 8 }]);
    await act(() => result.current.invalidateTileCache());
    await waitFor(() => expect(result.current.tileVersion).toBe(8));
  });

  it('steps the version locally when the list cannot be read', async () => {
    mockFetchWorldViews.mockResolvedValue([{ ...HIDDEN_WV, tileVersion: 3 }]);
    const { result } = renderHook(() => useNavigation(), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.tileVersion).toBe(3));

    mockFetchWorldViews.mockRejectedValue(new Error('offline'));
    await act(() => result.current.invalidateTileCache());
    await waitFor(() => expect(result.current.tileVersion).toBe(4));
  });
});

/**
 * Discover lists a world view's regions, and the default world view — GADM's
 * division tree — owns none (#466). An admin's first pick is the default on the
 * map, where it is exactly right; on Discover it drew a blank picker over "No
 * regions with experiences at this level".
 */
describe('the world view Discover picks (#466)', () => {
  const GADM = { id: 1, name: 'GADM', isDefault: true, isPublic: false };

  beforeEach(() => {
    mockFetchWorldViews.mockReset();
    authState.isLoading = false;
    authState.isAdmin = true;
    authState.user = { id: 1 };
  });

  it("opens an admin's Discover on a world view it can show, and names it", async () => {
    mockFetchWorldViews.mockResolvedValue([GADM, OTHER_WV]);
    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname }),
      { wrapper: makeWrapper('/discover') },
    );

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(7));
    await waitFor(() => expect(result.current.at).toBe('/discover/wv/7'));
  });

  it('moves off the default when an admin carries it from the map into Discover', async () => {
    mockFetchWorldViews.mockResolvedValue([GADM, OTHER_WV]);
    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname, navigate: useNavigate() }),
      { wrapper: makeWrapper('/') },
    );
    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(1));

    act(() => { result.current.navigate('/discover'); });

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(7));
    await waitFor(() => expect(result.current.at).toBe('/discover/wv/7'));
  });

  it('reads an address naming the default on Discover as one it cannot show', async () => {
    mockFetchWorldViews.mockResolvedValue([GADM, OTHER_WV]);
    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname }),
      { wrapper: makeWrapper('/discover/wv/1') },
    );

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(7));
    await waitFor(() => expect(result.current.at).toBe('/discover/wv/7'));
  });

  it('follows Back with the tile version the list holds after a refetch (ADR-0075)', async () => {
    // A boundary saved on world view 7 refetches the list with the same ids and its tile
    // version moved from 3 to 4; Back onto it after a switch must ask for version 4.
    mockFetchWorldViews.mockResolvedValue([GADM, { ...OTHER_WV, tileVersion: 3 }, { ...PUBLIC_WV, tileVersion: 1 }]);
    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname, navigate: useNavigate() }),
      { wrapper: makeWrapper('/wv/7') },
    );
    await waitFor(() => expect(result.current.nav.tileVersion).toBe(3));

    mockFetchWorldViews.mockResolvedValue([GADM, { ...OTHER_WV, tileVersion: 4 }, { ...PUBLIC_WV, tileVersion: 1 }]);
    await act(() => result.current.nav.invalidateTileCache());
    await waitFor(() => expect(result.current.nav.tileVersion).toBe(4));

    act(() => { result.current.nav.setSelectedWorldView({ ...PUBLIC_WV, tileVersion: 1 } as never); });
    await waitFor(() => expect(result.current.at).toBe('/wv/2'));
    act(() => { result.current.navigate(-1); });

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(7));
    expect(result.current.nav.tileVersion).toBe(4);
  });

  it('offers on Discover the world views it reconciles among', async () => {
    mockFetchWorldViews.mockResolvedValue([GADM, OTHER_WV]);
    const { result } = renderHook(() => useNavigation(), { wrapper: makeWrapper('/discover') });
    await waitFor(() => expect(result.current.worldViewsHere.map(w => w.id)).toEqual([7]));
  });

  it('keeps the default on Discover when it is the only world view there is', async () => {
    mockFetchWorldViews.mockResolvedValue([GADM]);
    const { result } = renderHook(
      () => ({ nav: useNavigation(), at: useLocation().pathname }),
      { wrapper: makeWrapper('/discover') },
    );

    await waitFor(() => expect(result.current.nav.selectedWorldView?.id).toBe(1));
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(result.current.at).toBe('/discover');
  });
});
