import { describe, expect, it } from 'vitest';
import { buildFloor, hostMemAvailable, memAvailableOf, MEMORY_FLOORS } from './hostMemory.js';

/**
 * The memory a heavy job asks the host to have before it starts (#3285): read
 * from `/proc/meminfo`'s `MemAvailable`, and each job's floor.
 */

const GB = 1024 ** 3;
/** The development host's `/proc/meminfo` on 2026-12-21, idle, its first lines. */
const MEMINFO = 'MemTotal:       30380600 kB\nMemFree:          912420 kB\nMemAvailable:   17602832 kB\nBuffers:            4120 kB\n';

describe("the host's available memory (#3285)", () => {
  it('reads MemAvailable in bytes, and nothing where the file holds none', () => {
    expect(memAvailableOf(MEMINFO)).toBe(17_602_832 * 1024);
    expect(memAvailableOf('MemTotal:       30380600 kB\n')).toBeNull();
  });

  it("reads this host's, or nothing where it does not say", async () => {
    const available = await hostMemAvailable();
    expect(available === null || available > 0).toBe(true);
  });
});

describe("each job's floor (#3285)", () => {
  it("asks the layer cut's floor of a build that cuts the planet, the Wikidata copy's of a build of that copy, and a build's of everything else", () => {
    expect(buildFloor('osm-planet', 'keep')).toBe(12 * GB);
    expect(buildFloor('osm-planet', 'trial')).toBe(12 * GB);
    expect(buildFloor('osm-planet', 'verify')).toBe(6 * GB);
    expect(buildFloor('wikidata-entities', 'keep')).toBe(12 * GB);
    expect(buildFloor('wikidata-entities', 'verify')).toBe(6 * GB);
    expect(buildFloor('wikipedia-redirects', 'keep')).toBe(6 * GB);
  });

  it("asks a computation's floor of the layer's outlines read again, and a build's of the subset derived again (#3293)", () => {
    expect(buildFloor('osm-planet', 'rederive')).toBe(4 * GB);
    expect(buildFloor('wikidata-entities', 'rederive')).toBe(6 * GB);
  });

  it('holds every floor under what the idle development host had available, so none waits for good', () => {
    const idle = memAvailableOf(MEMINFO) as number;
    for (const floor of Object.values(MEMORY_FLOORS)) expect(floor).toBeLessThan(idle);
  });
});
