/**
 * Which OpenAI models are retired (#3140), from OpenAI's model list as last
 * read (`fetchAvailableModelsFromAPI` records it here). A model is retired
 * once its `shutdown_date` has come, or once the list no longer holds it.
 * Before any read answered, none is: a deployment that has not read the list
 * runs on what it was told.
 *
 * A module of its own, with nothing to import, so the settings service can ask
 * it without importing the OpenAI client's module, which imports the settings
 * service back.
 */

/** Each listed model's shutdown, in milliseconds since the epoch, or null where the list names none. */
let shutdowns: Map<string, number | null> | null = null;

/** One model as the list gives it: its id, and its shutdown date (`2027-01-14`) where it has one. */
export interface ListedModel {
  id: string;
  shutdownDate?: string | null;
}

/** Records the model list as OpenAI last answered it. */
export function recordModelList(models: readonly ListedModel[]): void {
  shutdowns = new Map(models.map(({ id, shutdownDate }) => {
    const at = shutdownDate ? Date.parse(shutdownDate) : Number.NaN;
    return [id, Number.isNaN(at) ? null : at];
  }));
}

/** Whether `modelId` is retired at `now`: unlisted, or past its shutdown date. False before a read answered. */
export function isRetiredModel(modelId: string, now = Date.now()): boolean {
  if (!shutdowns) return false;
  if (!shutdowns.has(modelId)) return true;
  const at = shutdowns.get(modelId);
  return at !== null && at !== undefined && at <= now;
}
