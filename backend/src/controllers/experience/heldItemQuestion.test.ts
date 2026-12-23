/**
 * What Jev is told about an item a component holds by its World Heritage
 * number (ADR-0301): Trelleborg, 1660-004 of the Viking-Age Ring Fortresses,
 * and the ring fort of Trelleborg in Sweden, whose item carries the number.
 */

import { describe, expect, it } from 'vitest';
import type { HeldItem } from '../../services/sync/heldItems.js';
import {
  HELD_ITEM_QUESTION_VERSION, confirmingAsked, firstAsked, heldItemAsked, heldItemQuestion, heldItemSite,
} from './heldItemQuestion.js';

const TRELLEBORG: HeldItem = {
  recordId: 773, siteId: 724, ref: '1660-004', name: 'Trelleborg', item: 'Q2451282', label: 'Trelleborg',
  names: ['Trelleborg', 'Trelleborgen'], at: { lat: 55.3764, lon: 13.1475 }, metres: 119_040,
  evidence: {
    description: 'viking age ring fort in Trelleborg, Sweden', kinds: ['ringfort'], partOf: [], locatedIn: ['Trelleborg'],
    designations: [], references: ['1660-004'],
  } as unknown as HeldItem['evidence'],
  countries: ['Denmark'], itemCountries: ['Sweden'], neighbours: ['Fyrkat', 'Nonnebakken', 'Borgring'],
  nearest: [{ name: 'Borgring', metres: 65_300 }, { name: 'Nonnebakken', metres: 172_000 }],
  site: { name: 'Viking-Age Ring Fortresses', countries: ['Denmark'], description: '<p>These five   archaeological sites</p>', components: 5 },
};

describe('the question about an item held by its number', () => {
  it('compares the component with the item, field by field, and does not tell the number that is in question', () => {
    expect(heldItemQuestion(TRELLEBORG).instructions).toEqual({
      question: "A Wikidata item carries this component's World Heritage number. Such numbers are now and then written on the wrong item, "
        + 'usually on a neighbouring line of the same list or on a namesake. Compare `component` with `item`, reading the names in whatever '
        + 'language and spelling they stand, and what `site` says of its components. Is the item this component?',
      component: { name: 'Trelleborg', country: ['Denmark'], neighbouring_lines_of_the_list: ['Fyrkat', 'Nonnebakken', 'Borgring'] },
      item: {
        name: 'Trelleborg', other_names: ['Trelleborgen'], description: 'viking age ring fort in Trelleborg, Sweden', country: ['Sweden'],
        instance_of: ['ringfort'], part_of: undefined, located_in: ['Trelleborg'], heritage_designations: undefined,
        distance_from_component: '119 km', other_components_nearest_to_the_item: ['Borgring (65 km)', 'Nonnebakken (172 km)'],
      },
    });
    expect(Object.keys(heldItemQuestion(TRELLEBORG).criteria)).toEqual(['same', 'part_of', 'contains', 'other', 'unsure']);
    expect(JSON.stringify(heldItemQuestion(TRELLEBORG))).not.toContain('1660-004');
  });

  it('gives the site as its context, the list\'s text without its markup and cut', () => {
    expect(heldItemSite(TRELLEBORG)).toEqual({
      site: {
        name: 'Viking-Age Ring Fortresses', countries: ['Denmark'],
        what_the_world_heritage_list_says: 'These five archaeological sites', number_of_components: 5,
      },
    });
    const long = heldItemSite({ site: { ...TRELLEBORG.site, description: 'x'.repeat(4000) } }) as { site: Record<string, string> };
    expect(long.site.what_the_world_heritage_list_says).toHaveLength(1500);
  });

  it('says so where the item states no coordinate, and names an item without an English label by a name it has', () => {
    const { instructions } = heldItemQuestion({ ...TRELLEBORG, label: null, metres: null, at: null, nearest: [] });
    expect((instructions as { item: Record<string, unknown> }).item).toMatchObject({
      name: 'Trelleborg', other_names: ['Trelleborg', 'Trelleborgen'], distance_from_component: 'the item states no coordinate',
      other_components_nearest_to_the_item: undefined,
    });
  });

  const item = (held: HeldItem, everyName?: string[]) => (heldItemQuestion(held, everyName).instructions as { item: Record<string, unknown> }).item;

  it('tells every name the second time, the rest as the first: the museum in the office that line 1246bis-001b names', () => {
    const museum = { ...TRELLEBORG, name: 'Daikansho Site', label: 'Iwami Silver Mine Museum', names: ['Iwami Silver Mine Museum'] };
    const names = ['Iwami Ginzan Shiryōkan', 'Iwami Silver Mine Museum', '大森代官所跡'];
    expect(item(museum).other_names).toBeUndefined();
    expect(item(museum, names)).toEqual({ ...item(museum), other_names: ['Iwami Ginzan Shiryōkan', '大森代官所跡'] });
    expect(item(museum, Array.from({ length: 60 }, (_, i) => `name ${i}`)).other_names).toHaveLength(40);
  });

  it('says an item called only by an inventory code has no name: a segment of the Inca road', () => {
    const road = { ...TRELLEBORG, name: 'Segment Pulcas - Troya A', label: 'EC-PTA-02/CS-2011', names: ['EC-PTA-02/CS-2011'] };
    expect(item(road, ['EC-PTA-02/CS-2011'])).toMatchObject({ name: 'none: Wikidata gives it only an inventory code', inventory_code: 'EC-PTA-02/CS-2011' });
    expect(item(road, ['EC-PTA-02/CS-2011', 'Pulcas'])).toMatchObject({ name: 'EC-PTA-02/CS-2011', other_names: ['Pulcas'] });
    // A name in a script without capitals is a name, and so is one in capitals.
    expect(item({ ...road, label: null }, ['金鶏山'])).toMatchObject({ name: '金鶏山' });
    expect(item({ ...road, label: 'ALMA' }, ['ALMA'])).toMatchObject({ name: 'ALMA' });
  });

  it('keeps the second answer by the first question, so it falls with it', () => {
    expect(confirmingAsked(TRELLEBORG, ['Trelleborgen'])).toEqual({
      confirms: firstAsked(TRELLEBORG), item: { name: 'Trelleborg', other_names: ['Trelleborgen'] },
    });
    expect(firstAsked({ ...TRELLEBORG, metres: 400 })).not.toBe(firstAsked(TRELLEBORG));
  });

  it('keeps an answer under everything it was told: a neighbour, a country, a name or the site changed is another question', () => {
    const key = (held: HeldItem) => JSON.stringify(heldItemAsked(held));
    expect(heldItemAsked(TRELLEBORG)).toMatchObject({ heldQuestion: HELD_ITEM_QUESTION_VERSION, whole: 724 });
    expect(key({ ...TRELLEBORG })).toBe(key(TRELLEBORG));
    for (const changed of [
      { neighbours: ['Fyrkat'] }, { itemCountries: ['Denmark'] }, { countries: [] }, { names: ['Trelleborg'] }, { metres: 400 },
      { nearest: [] }, { name: 'Trelleborg, Slagelse' }, { site: { ...TRELLEBORG.site, components: 6 } },
      { site: { ...TRELLEBORG.site, description: 'Another text' } },
    ]) expect(key({ ...TRELLEBORG, ...changed })).not.toBe(key(TRELLEBORG));
  });
});
