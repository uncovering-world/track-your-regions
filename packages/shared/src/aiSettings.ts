/**
 * The AI settings an admin writes through `PUT /api/admin/ai/settings/:key`
 * (#2931): the model of each AI feature that reads one, stored as
 * `model.<feature>`, the CV pipeline's implementation, and whether Jev reads
 * component candidates and near places by itself (#3138, #3370). Any other key is
 * refused, so a setting nothing reads is never written; the spending limits
 * have a route of their own.
 */

/** The AI features whose model an admin chooses on the AI Settings page, each read by `getModelForFeature`. */
export const MODEL_FEATURES = [
  'hierarchy_review',
  'review_children',
  'extraction',
  'extraction_interview',
  'rule_review',
  'vision_match',
  'cv_cluster_match',
  'lead_dedication',
] as const;

export type ModelFeature = (typeof MODEL_FEATURES)[number];

/** A feature's model setting, as `ai_settings` keys it. */
export type ModelSettingKey = `model.${ModelFeature}`;

export const MODEL_SETTING_KEYS: readonly ModelSettingKey[] = MODEL_FEATURES.map((feature) => `model.${feature}` as const);

/**
 * Where a run marks that the provider no longer serves a feature's model
 * (#3086): `unavailable.<feature>`, a JSON `{ model, reason, at }` the run
 * writes and AI Settings shows beside the feature's model. It is not a key the
 * settings route writes: choosing another model for the feature clears it.
 */
export type UnavailableSettingKey = `unavailable.${ModelFeature}`;

/** A model a run found unserved, as `unavailable.<feature>` holds it. */
export interface UnavailableMark {
  model: string;
  reason: string;
  /** When the run found it, ISO 8601. */
  at: string;
}

/** The setting that picks where the CV color match runs. */
export const CV_PIPELINE_SETTING = 'cv_pipeline_implementation' as const;

/**
 * Whether Jev reads by itself, with no card opened: a World Heritage
 * component's new candidates (#3138), after a World Heritage run and after each
 * new Wikidata copy, the ones it is sure of answered (ADR-0264, ADR-0271), and
 * the open pairs of near places (#3370), after every source's run, the ones it is
 * sure are two places standing apart answered (ADR-0291). On where no value is stored. The key names the first of the two.
 */
export const JEV_COMPONENT_RUNS_SETTING = 'jev_component_runs' as const;

/** The values `JEV_COMPONENT_RUNS_SETTING` takes. */
export const JEV_COMPONENT_RUNS_VALUES = ['on', 'off'] as const;

/** A key the settings route writes. */
export type AISettingKey = ModelSettingKey | typeof CV_PIPELINE_SETTING | typeof JEV_COMPONENT_RUNS_SETTING;

/** The values `CV_PIPELINE_SETTING` takes. */
export const CV_PIPELINE_IMPLEMENTATIONS = ['javascript', 'python'] as const;
