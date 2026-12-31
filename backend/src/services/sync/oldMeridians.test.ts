import { describe, expect, it } from 'vitest';
import type { PointGround } from '../../db/countriesOfPoints.js';
import { readOldMeridians } from './oldMeridians.js';
import type { ParsedLocation } from './types.js';

/**
 * Coordinates counted from Madrid (#3894, ADR-0360), on the World Heritage
 * list's own lines around Aldeaquemada, as UNESCO gives them on 2027-01-01.
 */

const SPAIN: PointGround = { onLand: true, country: 'ES' };
const SEA: PointGround = { onLand: false, country: null };

type Row = [ref: string, name: string, lat: number, lon: number, ground: PointGround];
/** Beside Aldeaquemada, given from Greenwich. */
const APOLINARIO: Row = ['874-104', 'Cueva de Apolinario', 38.4788, -3.3491, SPAIN];
const POYO_MEDIO: Row = ['874-107', 'Poyo medio Cimbarra', 38.3891, -3.3761, SPAIN];
/** Aldeaquemada too, counted from Madrid. */
const MARTIN_PEREZ: Row = ['874-105', 'Arroyo de martín Pérez', 38.387, -0.316, SEA];
const POYO_INFERIOR: Row = ['874-106', 'Poyo Inf. de la Cimbarra', 38.3883, -0.3192, SEA];
const MOSQUITOS: Row = ['874-108', 'Cueva de los mosquitos', 38.3862, -0.3137, SEA];
/** In the Valencian Community, where it stands. */
const FINESTRES: Row = ['874-130', 'Abric de les finestres IV', 38.7851, -0.5857, SPAIN];
const STRETCH = [APOLINARIO, MARTIN_PEREZ, POYO_INFERIOR, POYO_MEDIO, MOSQUITOS, FINESTRES];

const read = (rows: Row[]): ParsedLocation[] => readOldMeridians(
  rows.map(([externalRef, name, lat, lon]) => ({ externalRef, name, lat, lon })), rows.map(row => row[4]),
);
/** The references of the lines the rule read again. */
const converted = (rows: Row[]): string[] => read(rows).filter(line => line.oldMeridian).map(line => line.externalRef);

describe('a longitude counted from an old national meridian', () => {
  it('is read from Greenwich, keeps what the list gave, and leaves every other line as it is', () => {
    const lines = read(STRETCH);
    expect(lines[2]).toMatchObject({ externalRef: '874-106', lat: 38.3883, oldMeridian: { meridian: 'Madrid', publishedLon: -0.3192 } });
    // 0.7 km from the middle Cimbarra shelter, not 267 km.
    expect(lines[2].lon).toBeCloseTo(-3.3687, 4);
    expect(converted(STRETCH)).toEqual(['874-105', '874-106', '874-108']);
    expect(lines[3]).toEqual({ externalRef: '874-107', name: 'Poyo medio Cimbarra', lat: 38.3891, lon: -3.3761 });
  });

  it('is found by the list\'s numbering, in whatever order the source hands the lines over', () => {
    // Unsorted, the lines in the sea would have only the shelter in Valencia for a neighbour.
    expect(converted([APOLINARIO, POYO_MEDIO, FINESTRES, MARTIN_PEREZ, POYO_INFERIOR, MOSQUITOS]))
      .toEqual(['874-105', '874-106', '874-108']);
  });

  it('is told by three lines of a site, not two', () => {
    const two = STRETCH.filter(row => row !== MOSQUITOS);
    expect(converted(two)).toEqual([]);
    // A line the list repeats is no third.
    expect(converted([...two, POYO_INFERIOR])).toEqual([]);
  });

  it('is never read of a line on land, where the same reading would move a right shelter', () => {
    const onLand = STRETCH.map((row): Row => (row[4] === SEA ? [row[0], row[1], row[2], row[3], SPAIN] : row));
    expect(converted(onLand)).toEqual([]);
  });

  it('is counted from the meridian of the country the neighbours stand in alone', () => {
    const abroad = STRETCH.map((row): Row => (row[4] === SPAIN ? [row[0], row[1], row[2], row[3], { onLand: true, country: 'PT' }] : row));
    expect(converted(abroad)).toEqual([]);
    const noCountry = STRETCH.map((row): Row => (row[4] === SPAIN ? [row[0], row[1], row[2], row[3], { onLand: true, country: null }] : row));
    expect(converted(noCountry)).toEqual([]);
  });

  it('leaves alone parts that belong in the sea: the pearl beds of Bahrain, and lines no neighbour on land tells of', () => {
    const BAHRAIN: PointGround = { onLand: true, country: 'BH' };
    expect(converted([
      ['1364rev-001', 'Hayr Bū-l-Thāmah', 26.7904, 50.9119, SEA],
      ['1364rev-002', 'Hayr Bū ‘Amāmah', 26.8075, 50.8036, SEA],
      ['1364rev-003', 'Hayr Shtayyah', 26.6114, 50.8155, SEA],
      ['1364rev-004', 'Bū Māhir Seashore', 26.24, 50.6136, BAHRAIN],
    ])).toEqual([]);
    expect(converted([MARTIN_PEREZ, POYO_INFERIOR, MOSQUITOS])).toEqual([]);
  });

  it('is left as given where both signs would put it by a neighbour, which tells nothing', () => {
    // On the meridian of Madrid itself, a line at 0.05° falls 9 km apart east and west of it, by one neighbour.
    const near: Row = ['1-001', 'On the meridian', 38.4, -3.6879, SPAIN];
    const unclear = (n: number): Row => [`1-00${n}`, `Unclear ${n}`, 38.4, 0.05, SEA];
    expect(converted([near, unclear(2), unclear(3), unclear(4)])).toEqual([]);
  });
});
