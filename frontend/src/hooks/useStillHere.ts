import { useEffect, useRef, type RefObject } from 'react';

/**
 * Whether the page that started something is still on screen when it ends. `useNavigate` works after its
 * component is gone, so a redirect due later would take a person off the page they went to meanwhile.
 */
export function useStillHere(): RefObject<boolean> {
  const here = useRef(true);
  useEffect(() => {
    // Set again on mount: StrictMode runs the cleanup once before the page is left.
    here.current = true;
    return () => { here.current = false; };
  }, []);
  return here;
}
