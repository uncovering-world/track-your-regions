import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import {
  deleteRegions, inRegionTransaction, lockRegion, retireRegions, setRegionParent, shareViewTrees, type RegionTx,
} from './regionWriter.js';
import { answerHandPlacement, queryHandPlacements } from '../controllers/experience/handPlacements.js';
import { mergePlaces, undoMerge } from '../controllers/experience/placeMerge.js';
import { flattenSubregion } from '../controllers/worldView/regionMemberOperations.js';
import { deleteRegion } from '../controllers/worldView/regionCrud.js';
import { dismissChildren, mergeChildIntoParent } from '../controllers/admin/wvImportTreeOpsController.js';
import { smartFlatten } from '../controllers/admin/wvImportFlattenController.js';
import { undoLastOperation } from '../controllers/admin/wvImportHierarchyController.js';
import {
  ADMIN, VOYAGE, D, A, V, THIEBOUDIENNE, KORA, CEEBU_JEN, caller, box, clear, regions, seed, everyRow, place,
  withdraw, redrawChianti, reparent, regionIds, settlesWithin,
} from './seed/handPlacement.fixtures.js';

/**
 * What a hand placement lists in the other world views follows the trees and
 * the placement (#2652, #2833, #2836, #3351, ADR-0219 decision 7), against
 * PostgreSQL: a placement beside a region edit of another view, an import's
 * undo, a placement asked about, and a merge with its undo. The two views and
 * the places are `seed/handPlacement.fixtures.ts`.
 */

beforeEach(seed);
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a hand placement and a region edit of another view, at once (#2833)', () => {
  /** The editor's move of Senegambia from West Africa to Africa, locked and then moved, in `tx`. */
  async function moveSenegambia(tx: RegionTx): Promise<void> {
    await lockRegion(tx, V.SENEGAMBIA, 'id');
    await setRegionParent(tx, V.SENEGAMBIA, V.AFRICA);
  }

  it('lists a placement made while the edit is open by the tree the edit commits', async () => {
    let placing: Promise<unknown> = Promise.resolve();
    try {
      await inRegionTransaction(async (tx) => {
        await moveSenegambia(tx);
        placing = place(THIEBOUDIENNE, A.SENEGAL);
        // The placement waits for the edit's tree.
        expect(await settlesWithin(placing, 300)).toBe(false);
      });
    } finally {
      // Settled whatever the edit did, so no write lands in a later spec.
      await placing.catch(() => undefined);
    }
    await placing;
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.SENEGAMBIA, V.SENEGAL]);
  });

  it('lists again a placement committed while the edit waits to read the places', async () => {
    const placing = await pool.connect();
    let committed = false;
    let editing: Promise<unknown> = Promise.resolve();
    try {
      // A placement open on its own connection, as assignExperienceToRegion writes it.
      await placing.query('BEGIN');
      await shareViewTrees(placing);
      await placing.query(
        "INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by, listing) VALUES ($1, $2, 'manual', $3, 'offered')",
        [THIEBOUDIENNE, A.SENEGAL, caller.id],
      );
      await placing.query('SELECT refresh_place_named_regions(ARRAY[$1::int])', [THIEBOUDIENNE]);
      editing = inRegionTransaction(moveSenegambia);
      // The edit waits for the placement before it locks the region and reads the places to list again.
      expect(await settlesWithin(editing, 300)).toBe(false);
      await placing.query('COMMIT');
      committed = true;
      await editing;
    } finally {
      // A failed expectation leaves the placement open, its keys held: roll it back so the edit and the next specs go on.
      if (!committed) {
        await placing.query('ROLLBACK');
        await editing.catch(() => undefined);
      }
      placing.release();
    }
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.SENEGAMBIA, V.SENEGAL]);
  });

  it('orders a placement begun after the edit locked its region, with no deadlock', async () => {
    // The edit holds Senegambia before it moves it; the placement in the Administrative view writes rows
    // naming Senegambia, which wait for that lock, so the edit must not then wait for the placement.
    let placing: Promise<unknown> = Promise.resolve();
    try {
      await inRegionTransaction(async (tx) => {
        await lockRegion(tx, V.SENEGAMBIA, 'id');
        placing = place(THIEBOUDIENNE, A.SENEGAL);
        expect(await settlesWithin(placing, 300)).toBe(false);
        await setRegionParent(tx, V.SENEGAMBIA, V.AFRICA);
      });
    } finally {
      await placing.catch(() => undefined);
    }
    await placing;
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.SENEGAMBIA, V.SENEGAL]);
  });

  it('lists a placement made while a branch goes with its land by the tree the delete commits', async () => {
    let placing: Promise<unknown> = Promise.resolve();
    try {
      await inRegionTransaction(async (tx) => {
        await deleteRegions(tx, await retireRegions(tx, [V.SENEGAL, V.CASAMANCE], {
          act: 'deleted', landHanded: false, decidedBy: caller.id,
        }));
        placing = place(THIEBOUDIENNE, A.SENEGAL);
        expect(await settlesWithin(placing, 300)).toBe(false);
      });
    } finally {
      await placing.catch(() => undefined);
    }
    await placing;
    // No Wikivoyage region holds the Administrative Senegal any more.
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([]);
  });
});

describe("an import's undo lists a hand-placed record again where the regions back put it (#2836)", () => {
  /** Where the admin panel's full placement lists the record in the Wikivoyage view, the regions as they stand. */
  async function afterFullPlacement(id: number): Promise<number[]> {
    await pool.query('SELECT refresh_place_named_regions(NULL)');
    return regionIds(id, VOYAGE);
  }

  it('lists a record placed in the Administrative Toscana as before a smart flatten undone', async () => {
    // Central Italy's one child holds the northern half of Toscana; the flatten gives it all of Toscana.
    await pool.query('DELETE FROM region_members WHERE region_id = $1', [V.TUSCANY]);
    await regions(VOYAGE, [[8250, 'Central Italy', V.ITALY, []], [8251, 'Toscana north', 8250, []]]);
    await pool.query(
      `INSERT INTO region_members (region_id, division_id, custom_geom) VALUES ($1, $2, ${box(10, 43.5, 12, 44)})`, [8251, D.TOSCANA],
    );
    await place(KORA, A.TOSCANA);
    await smartFlatten({ params: { worldViewId: VOYAGE }, body: { regionId: 8250 }, caller });
    expect(await regionIds(KORA, VOYAGE)).toEqual([V.ITALY, 8250]);

    await undoLastOperation({ params: { worldViewId: VOYAGE } });
    expect(await regionIds(KORA, VOYAGE)).toEqual(await afterFullPlacement(KORA));
    expect(await regionIds(KORA, VOYAGE)).not.toEqual([V.ITALY, 8250]);
  });

  it('lists a record placed in the Administrative Senegal in the Wikivoyage Senegal again once its dismissal is undone', async () => {
    await place(THIEBOUDIENNE, A.SENEGAL);
    const before = await regionIds(THIEBOUDIENNE, VOYAGE);
    expect(before).toContain(V.SENEGAL);
    await dismissChildren({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).not.toContain(V.SENEGAL);

    await undoLastOperation({ params: { worldViewId: VOYAGE } });
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual(before);
    expect(await afterFullPlacement(THIEBOUDIENNE)).toEqual(before);
  });

  it('waits for a placement open in another view before it lists again, so the placement counts the regions back', async () => {
    await dismissChildren({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    const placing = await pool.connect();
    let committed = false;
    let undoing: Promise<unknown> = Promise.resolve();
    try {
      // A placement in the Administrative Senegal, open on its own connection, as assignExperienceToRegion writes it.
      await placing.query('BEGIN');
      await shareViewTrees(placing);
      await placing.query(
        "INSERT INTO experience_regions (experience_id, region_id, assignment_type, assigned_by, listing) VALUES ($1, $2, 'manual', $3, 'offered')",
        [THIEBOUDIENNE, A.SENEGAL, caller.id],
      );
      await placing.query('SELECT refresh_place_named_regions(ARRAY[$1::int])', [THIEBOUDIENNE]);
      undoing = undoLastOperation({ params: { worldViewId: VOYAGE } });
      // The undo holds its view's tree before anything else, so it waits for the placement.
      expect(await settlesWithin(undoing, 300)).toBe(false);
      await placing.query('COMMIT');
      committed = true;
      await undoing;
    } finally {
      if (!committed) await placing.query('ROLLBACK').then(() => undoing.catch(() => undefined));
      placing.release();
    }
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toContain(V.SENEGAL);
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual(await afterFullPlacement(THIEBOUDIENNE));
  });
});


describe('what a placement asked about goes on listing (ADR-0219 decision 7)', () => {
  it('keeps its own list, while another placement of the same place follows its region', async () => {
    // Placed in both views; Wikivoyage's Senegal goes into Senegambia, and only that placement is asked about.
    await place(THIEBOUDIENNE, A.SENEGAL);
    await place(THIEBOUDIENNE, V.SENEGAL);
    await mergeChildIntoParent({ params: { worldViewId: VOYAGE }, body: { regionId: V.SENEGAMBIA }, caller });
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.WEST, V.SENEGAMBIA]);
    // Senegambia leaves West Africa, and so does what the Administrative placement lists there.
    await reparent(V.SENEGAMBIA, V.AFRICA);
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.AFRICA, V.SENEGAMBIA]);
    // That placement withdrawn, the one asked about still lists the dish where it did.
    await withdraw(THIEBOUDIENNE, A.SENEGAL);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([A.AFRICA, A.SENEGAL]);
    expect(await regionIds(THIEBOUDIENNE, VOYAGE)).toEqual([V.SENEGAMBIA]);
  });

  it('lists what two placements did when both go into one region, until the one question left is answered', async () => {
    await regions(VOYAGE, [[8209, 'Gambia River', V.SENEGAMBIA, [D.GAMBIA]]]);
    await place(KORA, V.SENEGAL);
    await place(KORA, 8209);
    expect(await regionIds(KORA, ADMIN)).toEqual([A.AFRICA, A.SENEGAL, A.GAMBIA]);
    await flattenSubregion({ params: { parentRegionId: V.WEST, subregionId: V.SENEGAMBIA }, caller });
    expect((await queryHandPlacements([KORA], everyRow)).rows).toHaveLength(1);
    expect(await regionIds(KORA, ADMIN)).toEqual([A.AFRICA, A.SENEGAL, A.GAMBIA]);
    await answerHandPlacement({ params: { id: KORA }, body: { regionId: V.WEST, answer: 'keep' }, caller });
    expect(await regionIds(KORA, ADMIN)).toEqual([A.AFRICA]);
  });
});

describe("a merge's undo leaves each place the listings its own placements give (#2836)", () => {
  /** The two places made one, Thieboudienne kept, and the merge's id. */
  const merge = async () => (await mergePlaces({
    survivorId: THIEBOUDIENNE, foldedId: CEEBU_JEN, mergedBy: caller.id, reason: 'curator',
  })).result!.mergeId;

  beforeEach(async () => {
    // Dakar beside Senegal, on the same ground: each placed dish is in the Administrative Senegal.
    await regions(VOYAGE, [[8209, 'Dakar', V.SENEGAMBIA, [D.SENEGAL]]]);
    await place(CEEBU_JEN, 8209);
  });

  it('takes back a listing both places had once only the folded one gives it, though another placement is asked about', async () => {
    await place(THIEBOUDIENNE, V.SENEGAL);
    await place(THIEBOUDIENNE, V.CHIANTI);
    await redrawChianti();
    const mergeId = await merge();
    await withdraw(THIEBOUDIENNE, V.SENEGAL);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([A.AFRICA, A.SENEGAL]);

    await undoMerge(mergeId, caller.id);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([]);
    expect(await regionIds(CEEBU_JEN, ADMIN)).toEqual([A.AFRICA, A.SENEGAL]);
  });

  it('keeps a listing the survivor gained again by a placement of its own that is asked about', async () => {
    const mergeId = await merge();
    await withdraw(THIEBOUDIENNE, 8209);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([]);
    await place(THIEBOUDIENNE, V.SENEGAL);
    await deleteRegion({ params: { regionId: V.SENEGAL }, query: { moveChildrenToParent: 'true' }, caller });
    expect((await queryHandPlacements([THIEBOUDIENNE], everyRow)).rows).toHaveLength(1);

    await undoMerge(mergeId, caller.id);
    expect(await regionIds(THIEBOUDIENNE, ADMIN)).toEqual([A.AFRICA, A.SENEGAL]);
    expect(await regionIds(CEEBU_JEN, ADMIN)).toEqual([]);
  });
});
