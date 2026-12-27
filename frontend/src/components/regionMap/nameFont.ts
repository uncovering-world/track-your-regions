/** The faces the map's lettering is written in, from the page's own files, and the wait for them. */

import { useEffect, useState } from 'react';

/**
 * Whether the files holding these letters are in. MapLibre keeps the first drawing of a
 * letter, so a name with an Ł written before its file came would keep another face's Ł.
 */
export function useNameFont(letters: string, face = '700 48px "Alegreya Sans"'): boolean {
  const [ready, setReady] = useState('');
  useEffect(() => {
    let current = true;
    const done = () => { if (current) setReady(held => [...new Set(held + letters)].join('')); };
    void (document.fonts?.load(face, letters) ?? Promise.resolve()).then(done, done);
    return () => { current = false; };
  }, [letters, face]);
  return letters !== '' && [...letters].every(letter => ready.includes(letter));
}
