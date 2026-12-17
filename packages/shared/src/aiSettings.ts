/**
 * The AI settings an admin writes through `PUT /api/admin/ai/settings/:key`
 * (#2931): the model of each AI feature that reads one, stored as
 * `model.<feature>`, and the CV pipeline's implementation. Any other key is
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

/** A key the settings route writes. */
export type AISettingKey = ModelSettingKey | typeof CV_PIPELINE_SETTING;

/** The values `CV_PIPELINE_SETTING` takes. */
export const CV_PIPELINE_IMPLEMENTATIONS = ['javascript', 'python'] as const;
