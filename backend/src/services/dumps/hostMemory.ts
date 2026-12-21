/**
 * The memory a heavy job asks the host to have free before it starts (#3285).
 * The dump worker reads `MemAvailable` from `/proc/meminfo`, which a container
 * shares with its host, and a job waits while the host has less than its
 * floor (`startWhenHostIsFree`, `heavyJobs.ts`).
 *
 * The floors come from the development host, 28 GB with Postgres's 6 GB of
 * shared buffers. Idle, it had 16.8 GB available on 2026-12-21. A floor above
 * that would hold its job back for good, so none is a job's whole peak. Each
 * is what the job needs beside what an idle host already runs, and a host
 * busy with another heavy job falls under it.
 */

import { readFile } from 'node:fs/promises';

const GB = 1024 ** 3;

export const MEMORY_FLOORS = {
  /**
   * A cut of the OpenStreetMap layer from the planet: `osmium` reads it in
   * parts side by side, then osm2pgsql loads it with 4 GB of node locations
   * in memory. An `osmium` extract over the planet once held 18 GB.
   */
  layerCut: 12 * GB,
  /**
   * A build of the Wikidata copy: the worker streams the dump in under 2 GB,
   * but Postgres grows with the copy's indexes past its shared buffers. On
   * 2026-12-21 build 13 took the database from 0.4 to 16.6 GB and pushed 5 GB
   * into swap, from 15–17 GB available at its start. That memory is the
   * database's, so the worker's own limit does not hold it.
   */
  wikidataCopy: 12 * GB,
  /**
   * Every other build: the worker streams the dump, and the database builds
   * the copy's indexes with up to 2 GB per maintenance worker.
   */
  build: 6 * GB,
  /** A world view's geometry computation: the unions run in the database, one region at a time. */
  computation: 4 * GB,
  /**
   * The OpenStreetMap layer's outlines read again from the layer in place
   * (#3293): a computation's shape, statements in the database over the
   * layer's areas one at a time, with no index built, no file read and
   * nothing held in the worker.
   */
  outlines: 4 * GB,
} as const;

/** The build kinds that make a copy or cut the layer; a verify only reads the file. */
const LAYER_CUTS: ReadonlySet<string> = new Set(['keep', 'sample', 'trial']);

/** The floor of a build of `dump` of the `kind` asked for; a verify asks none (`runBuild`). */
export function buildFloor(dump: string, kind: string): number {
  if (dump === 'osm-planet' && kind === 'rederive') return MEMORY_FLOORS.outlines;
  if (!LAYER_CUTS.has(kind)) return MEMORY_FLOORS.build;
  if (dump === 'osm-planet') return MEMORY_FLOORS.layerCut;
  return dump === 'wikidata-entities' ? MEMORY_FLOORS.wikidataCopy : MEMORY_FLOORS.build;
}

/** `MemAvailable` of a `/proc/meminfo` text, in bytes; null where it holds none. */
export function memAvailableOf(meminfo: string): number | null {
  const kib = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(meminfo)?.[1];
  return kib === undefined ? null : Number(kib) * 1024;
}

/**
 * The bytes the host has available now, or null where it does not say: a
 * system with no `/proc/meminfo`, such as macOS, waits for no memory.
 */
export async function hostMemAvailable(): Promise<number | null> {
  return readFile('/proc/meminfo', 'utf8').then(memAvailableOf, () => null);
}
