/** The faces the map's lettering is written in, from the page's own files, and the wait for them. */

import { useEffect, useState } from 'react';

/** Whether every letter of `text` is among those whose files are in. */
export const canWrite = (lettersIn: string, text: string): boolean => [...text].every(letter => lettersIn.includes(letter));

/**
 * The letters whose files are in, of these and of those asked for before. MapLibre keeps the first
 * drawing of a letter, so a name with an Ł written before its file came would keep another face's Ł.
 * A file that fails is waited for no longer: a name in the next face of its list is better than none.
 */
export function useLettersIn(letters: string, face: string): string {
  const [ready, setReady] = useState('');
  useEffect(() => {
    let current = true;
    const done = () => { if (current) setReady(held => [...new Set(held + letters)].join('')); };
    void (document.fonts?.load(face, letters) ?? Promise.resolve()).then(done, done);
    return () => { current = false; };
  }, [letters, face]);
  return ready;
}

/** Whether the files holding all these letters are in. */
export function useNameFont(letters: string, face = '700 48px "Alegreya Sans"'): boolean {
  const lettersIn = useLettersIn(letters, face);
  return letters !== '' && canWrite(lettersIn, letters);
}
