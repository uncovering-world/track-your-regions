/**
 * World Views API
 */

import type { DeleteImpact, WorldView, WorldViews } from './client.generated';
import { ApiError } from './fetchUtils';
import {
  deleteWorldViewsByWorldViewId, getWorldViews, getWorldViewsByWorldViewIdDeleteImpact, postWorldViews,
  putWorldViewsByWorldViewId, type CreateWorldViewBody, type UpdateWorldViewBody,
} from './client.generated';

// What every call here answers is declared once, as a backend schema (ADR-0066),
// and generated into `client.generated.ts`. Passed on from here, so a component
// imports a call's answer from the module of the call.
export type { DeleteImpact, WorldView, WorldViews } from './client.generated';
// And what the calls take, for the forms that build them (ADR-0076).
export type { CreateWorldViewBody, UpdateWorldViewBody } from './client.generated';

/**
 * Longest description the server keeps: `world_views.description` is
 * VARCHAR(1000) and the request schema bounds itself by that column. Mirrored
 * here so the field stops at the limit while it is being typed, rather than the
 * save coming back as a validation error.
 */
export const WORLD_VIEW_DESCRIPTION_MAX_LENGTH = 1000;

export async function fetchWorldViews(): Promise<WorldViews> {
  return getWorldViews();
}

export async function createWorldView(data: CreateWorldViewBody): Promise<WorldView> {
  return postWorldViews(data);
}

export async function updateWorldView(worldViewId: number, data: UpdateWorldViewBody): Promise<WorldView> {
  return putWorldViewsByWorldViewId(worldViewId, data);
}

/** A region a world view cannot be made visible without: it has nothing on the map yet. */
export interface RegionWithoutGeometry {
  id: number;
  name: string;
}

/**
 * The regions a refused publish names (`publishNeedsGeometry.ts`): the first
 * of them by name, and how many there are in all. Null for any other failure.
 * A refusal's body is not part of the generated client, which types answers
 * only, so its shape is checked here rather than trusted.
 */
export function regionsWithoutGeometryOf(error: unknown): { total: number; regions: RegionWithoutGeometry[] } | null {
  if (!(error instanceof ApiError) || error.code !== 'regions-without-geometry') return null;
  const { total, regions } = error.answer;
  if (typeof total !== 'number' || !Array.isArray(regions)) return null;
  const named = regions.filter((r): r is RegionWithoutGeometry =>
    typeof r === 'object' && r !== null && typeof r.id === 'number' && typeof r.name === 'string');
  return { total, regions: named };
}

export async function getDeleteImpact(worldViewId: number): Promise<DeleteImpact> {
  return getWorldViewsByWorldViewIdDeleteImpact(worldViewId);
}

/** The answer is a 204 with no body. */
export async function deleteWorldView(worldViewId: number): Promise<void> {
  await deleteWorldViewsByWorldViewId(worldViewId);
}
