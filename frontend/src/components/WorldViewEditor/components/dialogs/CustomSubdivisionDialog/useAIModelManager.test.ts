/**
 * A model change the server refuses keeps the previous selection and says
 * why (#2931): the editor never shows a choice that did not take.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const api = vi.hoisted(() => ({
  checkAIStatus: vi.fn(),
  setAIModel: vi.fn(),
  setWebSearchModel: vi.fn(),
  getAIModels: vi.fn(),
}));
vi.mock('@/api', () => api);

import { useAIModelManager } from './useAIModelManager';

const REFUSAL = 'gpt-4.1-nano is not among the chat models OpenAI lists. Choose a model from the list.';

beforeEach(() => {
  vi.resetAllMocks();
  api.checkAIStatus.mockResolvedValue({
    available: true, message: '', currentModel: 'gpt-4.1', availableModels: [],
    webSearchModel: 'gpt-4.1', webSearchModels: [], unlistedModels: [],
  });
});

describe('a refused model change', () => {
  it('keeps the previous model and says why, until the next change lands', async () => {
    const { result } = renderHook(() => useAIModelManager());
    await waitFor(() => expect(result.current.checkingStatus).toBe(false));

    api.setAIModel.mockRejectedValueOnce(new Error(REFUSAL));
    await act(() => result.current.handleModelChange('gpt-4.1-nano'));
    expect(result.current.currentModel).toBe('gpt-4.1');
    expect(result.current.modelError).toBe(REFUSAL);

    api.setAIModel.mockResolvedValueOnce({ currentModel: 'gpt-5-mini' });
    await act(() => result.current.handleModelChange('gpt-5-mini'));
    expect(result.current.currentModel).toBe('gpt-5-mini');
    expect(result.current.modelError).toBeNull();
  });

  it('says why for the web-search model too', async () => {
    const { result } = renderHook(() => useAIModelManager());
    await waitFor(() => expect(result.current.checkingStatus).toBe(false));

    api.setWebSearchModel.mockRejectedValueOnce(new Error(REFUSAL));
    await act(() => result.current.handleWebSearchModelChange('gpt-4.1-nano'));
    expect(result.current.webSearchModelId).toBe('gpt-4.1');
    expect(result.current.modelError).toBe(REFUSAL);
  });
});
