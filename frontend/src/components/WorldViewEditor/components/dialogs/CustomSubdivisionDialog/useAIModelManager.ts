/**
 * Hook: AI model selection, provider config, status checking.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  checkAIStatus,
  setAIModel,
  setWebSearchModel,
  getAIModels,
  type AIModel,
} from '@/api';

export function useAIModelManager() {
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [aiMessage, setAiMessage] = useState('');
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [currentModel, setCurrentModel] = useState('gpt-4.1');
  const [availableModels, setAvailableModels] = useState<AIModel[]>([]);
  const [webSearchModelId, setWebSearchModelId] = useState('gpt-4.1');
  const [webSearchModels, setWebSearchModels] = useState<AIModel[]>([]);
  const [unlistedModels, setUnlistedModels] = useState<string[]>([]);
  const [changingModel, setChangingModel] = useState(false);
  // Why the last model change was refused, shown beside the selectors until the next change
  const [modelError, setModelError] = useState<string | null>(null);

  // Check AI availability on mount
  useEffect(() => {
    const checkStatus = async () => {
      setCheckingStatus(true);
      try {
        const status = await checkAIStatus();
        setAiAvailable(status.available);
        setAiMessage(status.message);
        setCurrentModel(status.currentModel);
        setAvailableModels(status.availableModels);
        setWebSearchModelId(status.webSearchModel);
        setWebSearchModels(status.webSearchModels);
        setUnlistedModels(status.unlistedModels);
      } catch {
        setAiAvailable(false);
        setAiMessage('Failed to connect to AI service');
      } finally {
        setCheckingStatus(false);
      }
    };
    checkStatus();
  }, []);

  // Handle model change
  const handleModelChange = useCallback(async (modelId: string) => {
    setChangingModel(true);
    setModelError(null);
    try {
      const result = await setAIModel(modelId);
      setCurrentModel(result.currentModel);
    } catch (error) {
      setModelError(error instanceof Error ? error.message : 'The model could not be changed.');
    } finally {
      setChangingModel(false);
    }
  }, []);

  // Handle web search model change
  const handleWebSearchModelChange = useCallback(async (modelId: string) => {
    setChangingModel(true);
    setModelError(null);
    try {
      const result = await setWebSearchModel(modelId);
      setWebSearchModelId(result.webSearchModel);
    } catch (error) {
      setModelError(error instanceof Error ? error.message : 'The model could not be changed.');
    } finally {
      setChangingModel(false);
    }
  }, []);

  // Refresh available models
  const refreshModels = useCallback(async () => {
    setChangingModel(true);
    try {
      const result = await getAIModels();
      setCurrentModel(result.currentModel);
      setAvailableModels(result.availableModels);
      setWebSearchModelId(result.webSearchModel);
      setWebSearchModels(result.webSearchModels);
      setUnlistedModels(result.unlistedModels);
      setModelError(null);
    } catch (error) {
      console.error('Failed to refresh models:', error);
    } finally {
      setChangingModel(false);
    }
  }, []);

  return {
    aiAvailable,
    aiMessage,
    checkingStatus,
    currentModel,
    availableModels,
    webSearchModelId,
    webSearchModels,
    // A selected model OpenAI no longer lists, until another is chosen in its place (#2931)
    unlistedModels: unlistedModels.filter(id => id === currentModel || id === webSearchModelId),
    modelError,
    changingModel,
    handleModelChange,
    handleWebSearchModelChange,
    refreshModels,
  };
}
