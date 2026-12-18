import type { AISettings } from '../../api/admin/ai';

/** A feature's model as AI Settings shows it (#3140). */
export interface FeatureModel {
  /** The model chosen for the feature, or its default where none was chosen. */
  chosen: string;
  /** Whether OpenAI has retired the chosen model. */
  retired: boolean;
  /** The model the feature runs on: the chosen one, or the default where the chosen one is retired. */
  runsOn: string;
}

/** The model the setting `key` names, and the one the feature runs on. */
export function featureModel(data: Pick<AISettings, 'settings' | 'defaults' | 'retired'>, key: string): FeatureModel {
  const chosen = data.settings[key] ?? data.defaults[key];
  const retired = data.retired.includes(chosen);
  return { chosen, retired, runsOn: retired ? data.defaults[key] : chosen };
}
