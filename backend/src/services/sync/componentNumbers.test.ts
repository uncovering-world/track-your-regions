/**
 * Which World Heritage numbers a run does not believe (#1944, ADR-0298), over
 * the lines the List gives and the labels and points their items state on
 * Wikidata.
 */

import { describe, expect, it } from 'vitest';
import { numbersNotBelieved, type NumberedLine } from './componentNumbers.js';

type At = [lon: number, lat: number];

/** A line of the list, and the label and the point of the one item stating its number. */
const line = (name: string, [lon, lat]: At, item?: { label: string | null; at?: At }): NumberedLine => ({
  name, lon, lat, item: item ? { label: item.label, points: item.at ? [{ lon: item.at[0], lat: item.at[1] }] : [] } : null,
});

/** The names of the lines whose number is not believed, in the list's order. */
const refused = (lines: NumberedLine[]) => {
  const not = numbersNotBelieved(lines);
  return lines.filter((_, i) => not.has(i)).map(one => one.name);
};

describe('a number the site\'s own list gives to another part', () => {
  it("refuses Cornwall's numbers from the line they are shifted at, and believes the ones before it", () => {
    expect(refused([
      line('St Just Mining District (A1)', [-5.6719, 50.1464], { label: 'St Just Mining District', at: [-5.65, 50.1333] }),
      line('The Port of Hayle (A2)', [-5.4217, 50.1853], { label: 'Hayle Harbour', at: [-5.4167, 50.1833] }),
      line('Tregonning and Gwinear Mining Districts (A3i)', [-5.375, 50.14],
        { label: 'Tregonning and Gwinear Mining Districts with Trewavas', at: [-5.3833, 50.1333] }),
      line('Trewavas (A3ii)', [-5.3647, 50.0939], { label: 'Wendron Mining District', at: [-5.2, 50.15] }),
      line('Wendron Mining District (A4)', [-5.2144, 50.1589],
        { label: 'Camborne and Redruth Mining District with Wheal Peevor and Portreath Harbour', at: [-5.25, 50.2167] }),
      line('Camborne and Redruth Mining District (A5i)', [-5.2594, 50.2156],
        { label: 'Gwennap Mining District with Devoran and Perran and Kennall Vale', at: [-5.15, 50.2333] }),
      line('Wheal Peevor (A5ii)', [-5.2194, 50.2522], { label: 'Caradon Mining District', at: [-4.4333, 50.5] }),
      line('Gwennap Mining District (A6i)', [-5.1656, 50.2403]),
      line('Caradon Mining District (A9)', [-4.4114, 50.4972]),
    ])).toEqual([
      'Trewavas (A3ii)', 'Wendron Mining District (A4)', 'Camborne and Redruth Mining District (A5i)', 'Wheal Peevor (A5ii)',
    ]);
  });

  it('refuses it for one line and believes it for another where the list gives both the number: Mongol Daguur and Daursky', () => {
    const daursky = { label: 'Daursky SNBR and Valley of Dzeren Nature Refuge', at: [116, 50.1972] as At };
    expect(refused([
      line('Mongol Daguur SPNA', [115.0675, 49.8294], daursky),
      line('Forest steppe part of Daursky SNBR', [115.2869, 50.3628], { label: 'Forest steppe part of Daursky SNBR', at: [115.2869, 50.3628] }),
      line('Daursky SNBR and Valley of Dzeren Nature Refuge', [116, 50.1972], daursky),
    ])).toEqual(['Mongol Daguur SPNA']);
  });

  it("refuses the second of two numbers Khajuraho's statue states, and believes a temple whose label is spelt otherwise", () => {
    const statue = { label: 'Colossal statue of Shri Hanuman', at: [79.9303, 24.8506] as At };
    expect(refused([
      line('Chausath Jogini Temple. Western Group', [79.918117, 24.849742],
        { label: 'Chausath Yogini Temple, Khajuraho', at: [79.918056, 24.848611] }),
      line('Colossal statue of Shri Hanuman. Eastern Group.', [79.92863, 24.850031], statue),
      line('Kakra Marh. Eastern group', [79.949444, 24.853333], statue),
    ])).toEqual(['Kakra Marh. Eastern group']);
  });

  it('judges the rest of a site in doubt by the nearest line or the best name alone, as Kaesong\'s', () => {
    // "Sonjuk Bridge" contradicts the mausoleum's number. Chomsongdae is then refused by its name and by
    // distance alone; neither line it could be answers its name well enough for the first step.
    const kaesong = [
      line('Manwoldae & Kaesong Chomsongdae', [126.542443, 37.985911], { label: 'Manwoldae', at: [126.543333, 37.985] }),
      line('Kaesong Walls', [126.535313, 37.987202], { label: 'Chomsongdae', at: [126.530556, 37.974722] }),
      line('Koryo Songgyungwan', [126.570723, 37.991994]),
      line('Sungyang Sowon', [126.561148, 37.974972], { label: 'Koryo Songgyungwan University', at: [126.568615, 37.991096] }),
      line('Sonjuk Bridge and Phyochung Monuments', [126.56612, 37.976941], { label: 'Sungyang Academy', at: [126.5678, 37.9739] }),
      line('Mausoleum of King Wang Kon, Seven Tombs Cluster & Myongrung Cluster', [126.505203, 37.985589],
        { label: 'Sonjuk Bridge', at: [126.5081, 37.9817] }),
      line('Mausoleum of King Kongmin', [126.473288, 37.982019], { label: 'Tomb of King Wanggon', at: [126.506, 37.9847] }),
    ];
    expect(refused(kaesong)).toEqual([
      'Kaesong Walls', 'Sungyang Sowon', 'Sonjuk Bridge and Phyochung Monuments',
      'Mausoleum of King Wang Kon, Seven Tombs Cluster & Myongrung Cluster', 'Mausoleum of King Kongmin',
    ]);
  });

  it('believes every number of a site with none contradicted, however rough a point: Khor Rori, 110 km from its item', () => {
    expect(refused([
      line('Archaeological site of Shisr', [53.6353, 18.2511], { label: 'Archaeological Site of Shisr', at: [53.6489, 18.2551] }),
      line('Archaeological site and natural environment of Khor Rori', [55.4333, 17.0417], { label: 'Khor Rori', at: [54.4344, 17.039] }),
      line('Archaeological site of al-Balid', [54.05, 17.0167], { label: 'Al Baleed Archeological Park', at: [54.1346, 17.0089] }),
      line('Frankencense Park of Wadi Dawkah', [54.0667, 17.35], { label: 'Wadi Dawkah Frankincense Trees', at: [54.0667, 17.35] }),
    ])).toEqual([]);
  });

  it('refuses an item for the line it was refused for alone, and doubts no other line for it: Trelleborg', () => {
    const lines = [
      line('Aggersborg', [9.255, 56.9956], { label: 'Aggersborg', at: [9.2553, 56.9954] }),
      // The church of another place, 30 km from its line: believed while nothing contradicts the site's numbers.
      line('Fyrkat', [9.7703, 56.6233], { label: 'Hobro', at: [9.8, 56.9] }),
      { ...line('Trelleborg', [11.2653, 55.3942], { label: 'Trelleborg', at: [13.1475, 55.3764] }), refused: true },
    ];
    expect(refused(lines)).toEqual(['Trelleborg']);
    expect(refused(lines.map(one => ({ ...one, refused: false })))).toEqual([]);
  });

  it('takes the nearest of the points an item states', () => {
    const twoPoints = (own: At): NumberedLine => ({
      name: 'Trewavas', lon: -5.3647, lat: 50.0939,
      item: { label: 'Wendron Mining District', points: [{ lon: -5.2, lat: 50.15 }, { lon: own[0], lat: own[1] }] },
    });
    const wendron = line('Wendron Mining District', [-5.2144, 50.1589]);
    expect(refused([twoPoints([-5.2, 50.15]), wendron])).toEqual(['Trewavas']);
    expect(refused([twoPoints([-5.3647, 50.0939]), wendron])).toEqual([]);
  });

  it('contradicts nothing by an item that states no point, nor by one that states no label, and keeps one that states neither', () => {
    const wendron = line('Wendron Mining District', [-5.2144, 50.1589]);
    expect(refused([line('Trewavas', [-5.3647, 50.0939], { label: 'Wendron Mining District' }), wendron])).toEqual([]);
    expect(refused([line('Trewavas', [-5.3647, 50.0939], { label: null, at: [-5.2, 50.15] }), wendron])).toEqual([]);
    // In a site in doubt the silent item is still kept, and one with a point alone is judged by its point.
    expect(refused([
      line('Trewavas', [-5.3647, 50.0939], { label: 'Wendron Mining District', at: [-5.2, 50.15] }), wendron,
      line('Portreath Harbour', [-5.2869, 50.2611], { label: null }),
      line('Wheal Peevor', [-5.2194, 50.2522], { label: null, at: [-5.2869, 50.2611] }),
    ])).toEqual(['Trewavas', 'Wheal Peevor']);
  });

  it('believes an item that stands where the list gives the line, or where the run read it from an old meridian (ADR-0360)', () => {
    const wendron = line('Wendron Mining District', [-5.2144, 50.1589]);
    // The contradicted line puts the site in doubt, so the shelter's item is asked where it stands.
    const inDoubt = [line('Trewavas', [-5.3647, 50.0939], { label: 'Wendron Mining District', at: [-5.2, 50.15] }), wendron];
    const shelter = (at: At) => ({ ...line('Poyo Inf. de la Cimbarra', [-3.3687, 38.3883], { label: null, at }), publishedLon: -0.3192 });
    const near = line('Poyo medio Cimbarra', [-3.3761, 38.3891]);
    expect(refused([...inDoubt, near, shelter([-0.3192, 38.3883])])).toEqual(['Trewavas']);
    expect(refused([...inDoubt, near, shelter([-3.3687, 38.3883])])).toEqual(['Trewavas']);
    expect(refused([...inDoubt, near, shelter([-3.3761, 38.3891])])).toEqual(['Trewavas', 'Poyo Inf. de la Cimbarra']);
  });
});
