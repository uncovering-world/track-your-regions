import { useEffect, useState } from 'react';
import { ChunkLoadError } from './lazyChunk';

/**
 * Code only some screens need, fetched beside the reads a screen waits for anyway, so it is drawn whole with
 * them. `lazyChunk` is for a screen of its own: it shows a fallback first, and React holds that for 0.3 s.
 *
 * `use(needed)` answers the code once it is here. A fetch that failed is thrown while the code is needed, for the
 * `ChunkBoundary` above, and is asked again by the next screen that needs it.
 */
export function codeAhead<T extends object>(load: () => Promise<T>) {
  let here: T | undefined;
  let coming: Promise<T> | undefined;

  const fetch = () => {
    coming ??= load().then(code => { here = code; return code; }, (err: unknown) => {
      coming = undefined;
      throw new ChunkLoadError(err);
    });
    return coming;
  };

  function useFetch(needed: boolean): { waits: boolean; failure: unknown } {
    const [, setArrived] = useState(false);
    const [failure, setFailure] = useState<unknown>(null);
    const waits = needed && here === undefined;
    useEffect(() => {
      if (!waits) return undefined;
      let isMounted = true;
      fetch().then(() => { if (isMounted) setArrived(true); }, (err: unknown) => { if (isMounted) setFailure(err); });
      return () => { isMounted = false; };
    }, [waits]);
    return { waits, failure };
  }

  function useCode(needed: boolean): T | undefined {
    const { waits, failure } = useFetch(needed);
    if (waits && failure) throw failure;
    return here;
  }

  function useIsOnItsWay(needed: boolean): boolean {
    const { waits, failure } = useFetch(needed);
    return waits && !failure;
  }

  return {
    /** Asks for the code before anything needs it. A failure says nothing here: whoever needs it asks again. */
    ask: (): Promise<unknown> => fetch().catch(() => undefined),
    use: useCode,
    /** Whether it is needed and still coming, for the screen around it, which waits no longer once it failed. */
    isOnItsWay: useIsOnItsWay,
  };
}
