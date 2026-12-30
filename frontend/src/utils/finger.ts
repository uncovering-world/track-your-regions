/**
 * Whether the last thing that touched the page was a finger. A finger never points: a browser follows
 * its tap with a mouse's `mouseenter` and `mousemove` and with no leave, which would keep the tapped
 * place's card and ring on the map. Only a pointer's own event says what made it, and it comes first.
 */
let isFinger = false;

const heard = { capture: true, passive: true } as const;
const onPointer = (event: PointerEvent) => { isFinger = event.pointerType === 'touch'; };
window.addEventListener('pointerover', onPointer, heard);
window.addEventListener('pointerdown', onPointer, heard);
// A mouse that never left the map comes back with moves alone.
window.addEventListener('pointermove', onPointer, heard);
window.addEventListener('keydown', () => { isFinger = false; }, heard);

export const isFingerTouch = (): boolean => isFinger;
