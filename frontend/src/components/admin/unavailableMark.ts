import type { ModelSettingKey, UnavailableMark } from '@tyr/shared/aiSettings';

/**
 * The mark a run left that the provider no longer serves a feature's model
 * (#3086), or null where there is none or it cannot be read. Shown only while
 * the feature still runs on that model: a new choice clears it on the server.
 */
export function unavailableMark(settings: Record<string, string>, key: ModelSettingKey, current: string): UnavailableMark | null {
  const raw = settings[`unavailable.${key.slice('model.'.length)}`];
  if (!raw) return null;
  try {
    const mark = JSON.parse(raw) as Partial<UnavailableMark>;
    return typeof mark.model === 'string' && mark.model === current && typeof mark.at === 'string'
      ? { model: mark.model, reason: typeof mark.reason === 'string' ? mark.reason : '', at: mark.at }
      : null;
  } catch {
    return null;
  }
}
