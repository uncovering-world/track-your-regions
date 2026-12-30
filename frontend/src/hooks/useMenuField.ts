import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A field that a menu's row opens: `takeFocus` is called as the row is picked, each time, the field
 * being open already included. `autoFocus` does not hold there: the menu hands the focus back to its
 * button as it closes, which is after the field mounts.
 */
export function useMenuField() {
  const field = useRef<HTMLInputElement>(null);
  const [picks, setPicks] = useState(0);
  useEffect(() => { if (picks > 0) field.current?.focus(); }, [picks]);
  return { field, takeFocus: useCallback(() => setPicks(count => count + 1), []) };
}
