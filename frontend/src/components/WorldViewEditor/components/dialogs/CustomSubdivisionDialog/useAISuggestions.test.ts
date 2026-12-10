/**
 * The editor's AI assist stops at the AI spending limit (#2930): a refused
 * batch, single suggestion or group description says which limit was reached
 * above the controls,
 * as a provider's exhausted quota does, rather than only logging it.
 */

import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ApiError } from '@/api/fetchUtils';
import type { RegionMember } from '@/api/regions';
import { useAISuggestions } from './useAISuggestions';
import { useGroupDescriptions } from './useGroupDescriptions';

const SENTENCE = 'This month’s AI spending limit is reached. An admin can raise it under AI Settings.';
const refusal = new ApiError(SENTENCE, 429, SENTENCE, 'spending_limit');

vi.mock('@/api', () => ({
  suggestGroupForRegion: vi.fn(() => Promise.reject(refusal)),
  suggestGroupsForMultipleRegions: vi.fn(() => Promise.reject(refusal)),
  generateGroupDescriptions: vi.fn(() => Promise.reject(refusal)),
}));

const TATARSTAN = { id: 7, name: 'Tatarstan', memberRowId: 70 } as unknown as RegionMember;

function assist() {
  return renderHook(() => useAISuggestions({
    selectedRegionName: 'Russia',
    worldViewDescription: undefined,
    worldViewSource: undefined,
    groupNames: ['Volga Region', 'Siberia'],
    groupDescriptions: {},
    unassignedDivisions: [TATARSTAN],
    setUnassignedDivisions: vi.fn(),
    subdivisionGroups: [],
    setSubdivisionGroups: vi.fn(),
    suggestions: new Map(),
    setSuggestions: vi.fn(),
    aiAvailable: true,
    setSingleRequestStats: vi.fn(),
    setBatchRequestStats: vi.fn(),
    setLastOperation: vi.fn(),
  } as unknown as Parameters<typeof useAISuggestions>[0]));
}

describe('the AI assist at the spending limit', () => {
  it('says which limit stopped a batch', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    const { result } = assist();
    await act(() => result.current.batchProcess());
    expect(result.current.quotaError).toBe(SENTENCE);
  });

  it('says which limit stopped a single suggestion', async () => {
    const { result } = assist();
    await act(() => result.current.askAI(TATARSTAN));
    expect(result.current.quotaError).toBe(SENTENCE);
  });

  it('says which limit stopped the group descriptions', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {});
    const setQuotaError = vi.fn();
    const { result } = renderHook(() => useGroupDescriptions({
      regionId: undefined,
      regionName: 'Russia',
      groupNames: ['Volga Region', 'Siberia'],
      aiAvailable: true,
      setSingleRequestStats: vi.fn(),
      setQuotaError,
    }));
    await act(() => result.current.handleGenerateDescriptions(false));
    expect(setQuotaError).toHaveBeenCalledWith(SENTENCE);
  });
});
