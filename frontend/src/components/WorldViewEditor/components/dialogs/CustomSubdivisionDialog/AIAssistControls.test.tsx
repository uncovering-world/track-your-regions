/**
 * A selected model OpenAI no longer lists is kept, never replaced on its own,
 * and the controls say so (#2931): the admin chooses another.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AIAssistControls } from './AIAssistControls';
import type { UsageStats } from './aiAssistTypes';

const NONE: UsageStats = {
  tokens: 0, inputCost: 0, outputCost: 0, webSearchCost: 0, totalCost: 0, requests: 0, regionsProcessed: 0,
};

function renderControls(unlistedModels: string[], modelError: string | null = null) {
  render(
    <AIAssistControls
      batchProcessing={false} divisionsToProcessCount={0} forceReprocess={false} setForceReprocess={vi.fn()}
      onBatchProcess={vi.fn()} highConfidenceCount={0} onAutoAssign={vi.fn()}
      escalationLevel="fast" setEscalationLevel={vi.fn()} useWebSearch={false} setUseWebSearch={vi.fn()}
      effectiveWebSearch={false}
      currentModel="gpt-4.1" availableModels={[{ id: 'gpt-5-mini', name: 'gpt-5-mini', description: '' }]}
      webSearchModelId="gpt-4.1" webSearchModels={[]} unlistedModels={unlistedModels} modelError={modelError}
      changingModel={false} onModelChange={vi.fn()} onWebSearchModelChange={vi.fn()} onRefreshModels={vi.fn()}
      totalStats={NONE} singleRequestStats={NONE} batchRequestStats={NONE} lastOperation={null}
      onResetStats={vi.fn()} quotaError={null}
    />,
  );
}

describe('a selected model OpenAI no longer lists', () => {
  it('is named, with the call to choose another', () => {
    renderControls(['gpt-4.1']);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'OpenAI no longer lists gpt-4.1, so its calls may fail. Choose another model.',
    );
  });

  it('raises nothing while every selected model is listed', () => {
    renderControls([]);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a selected model the list does not offer', () => {
  it('stays shown in the picker, never blank, whether or not OpenAI lists it', () => {
    renderControls([]);
    expect(screen.getByRole('combobox')).toHaveTextContent('gpt-4.1');
  });
});

describe('a refused model change', () => {
  it('says why beside the selectors', () => {
    renderControls([], 'gpt-made-up has no price, so the AI spending limit could not count its calls. Choose a model from the list.');
    expect(screen.getByRole('alert')).toHaveTextContent('gpt-made-up has no price');
  });
});
