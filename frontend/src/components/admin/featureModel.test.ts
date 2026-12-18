import { describe, expect, it } from 'vitest';
import { featureModel } from './featureModel';

const DEFAULTS = { 'model.extraction': 'gpt-5.4-mini', 'model.cv_cluster_match': 'gpt-5.4-mini' };

describe('a feature\'s model on AI Settings (#3140)', () => {
  it('runs a feature whose chosen model OpenAI retired on its default, and keeps the choice shown', () => {
    expect(featureModel({ settings: { 'model.extraction': 'gpt-4.1' }, defaults: DEFAULTS, retired: ['gpt-4.1'] }, 'model.extraction'))
      .toEqual({ chosen: 'gpt-4.1', retired: true, runsOn: 'gpt-5.4-mini' });
  });

  it('runs a current choice as chosen, and a feature with none on its default', () => {
    expect(featureModel({ settings: { 'model.extraction': 'gpt-5.4' }, defaults: DEFAULTS, retired: [] }, 'model.extraction'))
      .toEqual({ chosen: 'gpt-5.4', retired: false, runsOn: 'gpt-5.4' });
    expect(featureModel({ settings: {}, defaults: DEFAULTS, retired: [] }, 'model.cv_cluster_match'))
      .toEqual({ chosen: 'gpt-5.4-mini', retired: false, runsOn: 'gpt-5.4-mini' });
  });
});
