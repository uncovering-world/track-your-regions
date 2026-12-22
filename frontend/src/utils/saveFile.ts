/** How long the browser is given to take the file from memory: Safari starts reading it only after the click has returned. */
export const HANDOVER_MS = 40_000;

/**
 * Save `file` to the reader's device under `name`, for bytes an authenticated
 * fetch brought, which a plain link could not ask for. The address it is saved
 * from is given back, so the file does not stay in the tab's memory.
 */
export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), HANDOVER_MS);
}
