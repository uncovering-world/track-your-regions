/**
 * What the Region Assignment panel is answered when the backend places a world
 * view by itself (#494, ADR-0323): a press while it does starts nothing and
 * says so, and the status carries what a changed world view waits for only
 * while nothing runs.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const service = vi.hoisted(() => ({
  assignExperiencesToRegions: vi.fn(async () => undefined),
  getAssignmentStatus: vi.fn(),
  joinAssignment: vi.fn(() => false),
  placementWait: vi.fn(async (): Promise<unknown> => null),
}));

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(async () => ({ rows: [{ id: 5, name: 'Administrative' }] })), connect: vi.fn() },
}));
vi.mock('../../services/sync/regionAssignmentService.js', async (original) => ({
  ...await original<object>(), ...service,
}));
vi.mock('../../services/sync/regionChangePlacement.js', () => ({ placementWait: service.placementWait }));

import { AssignmentStarted, AssignmentStatus } from '../../api/responses/admin.js';
import { Operation } from '../../services/operationProgress.js';
import { getRegionAssignmentStatus, startRegionAssignment } from './syncController.js';

const WAIT = { reason: 'outlines', regionsWithoutOutline: 1, regionNames: ['Toscana'] };
const run = (status: string) => ({
  status, statusMessage: 'words', groundRows: 0, placeRows: 0, errors: 0,
  operation: new Operation('test', 2, () => {}),
});

beforeEach(() => {
  vi.clearAllMocks();
  service.joinAssignment.mockReturnValue(false);
  service.placementWait.mockResolvedValue(null);
});

describe('starting a region assignment', () => {
  it('starts one where none runs', async () => {
    const answer = await startRegionAssignment({ body: { worldViewId: 5 } });
    expect(AssignmentStarted.parse(answer)).toMatchObject({ started: true, worldViewName: 'Administrative' });
    expect(service.assignExperiencesToRegions).toHaveBeenCalledWith(5, undefined);
  });

  it('starts no second one beside a run under way, and says so with no error in the log', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    service.joinAssignment.mockReturnValue(true);
    const answer = await startRegionAssignment({ body: { worldViewId: 5 } });
    expect(AssignmentStarted.parse(answer)).toMatchObject({
      started: false, message: 'The places of this world view are being placed already.',
    });
    expect(service.assignExperiencesToRegions).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe('the status of a region assignment', () => {
  it('says what a changed world view waits for, with no run known and after one ended', async () => {
    service.placementWait.mockResolvedValue(WAIT);
    service.getAssignmentStatus.mockReturnValue(null);
    expect(AssignmentStatus.parse(await getRegionAssignmentStatus({ query: { worldViewId: 5 } }))).toEqual({ running: false, waiting: WAIT });

    service.getAssignmentStatus.mockReturnValue(run('failed'));
    expect(AssignmentStatus.parse(await getRegionAssignmentStatus({ query: { worldViewId: 5 } })))
      .toMatchObject({ running: false, status: 'failed', waiting: WAIT });
  });

  it('says nothing of waiting while a run is under way, nor where nothing changed', async () => {
    service.getAssignmentStatus.mockReturnValue(run('assigning'));
    expect((await getRegionAssignmentStatus({ query: { worldViewId: 5 } })).waiting).toBeUndefined();
    expect(service.placementWait).not.toHaveBeenCalled();

    service.getAssignmentStatus.mockReturnValue(null);
    expect(JSON.stringify(await getRegionAssignmentStatus({ query: { worldViewId: 5 } }))).toBe('{"running":false}');
  });
});
