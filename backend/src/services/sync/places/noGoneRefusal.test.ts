/**
 * #2649: no kind refuses a place for having gone. A place that stood and
 * went keeps its record and its periods end (`places/gone.ts`), so Nelson's
 * Pillar is a place destroyed in 1966, never a refusal that says so. This
 * reads every kind's refusal vocabulary, and the facts every verdict reads,
 * and fails on a gone class or an end of existence among them; the negative
 * tests plant one of each to show the guard sees it.
 */

import { describe, expect, expectTypeOf, it } from 'vitest';
import { UNBUILT, type Refusal } from './declaredKind.js';
import { TOWERS_DECLARATION } from '../towers/classes.js';
import { BRIDGES_DECLARATION } from '../bridges/classes.js';
import { SQUARES_DECLARATION } from '../squares/classes.js';
import { SKYSCRAPERS_DECLARATION } from '../skyscrapers/classes.js';
import { WORSHIP_KILL_CLASSES } from '../worship/classes.js';
import { HOLY_SITE_KILL_CLASSES } from '../worship/holyPlaces.js';
import {
  SITE_KILL_BY_NAME, SITE_KILL_CLASSES, SITE_KILL_NATURAL, SITE_KILL_UNLESS_SITE,
} from '../archaeology/siteClasses.js';
import { KILL_CLASSES as PUBLIC_ART_KILLS, LOST_CLASSES, MEMORIAL_LIFTED_KILLS, VETO_CLASSES } from '../publicArt/classes.js';
import { KILL_CLASSES as VENUE_KILLS, type VenueFacts } from '../museum/venueTest.js';
import { LOST_WORK_ROOT } from '../museum/worksGather.js';
import type { PlaceFacts } from './declaredKind.js';
import type { SiteFacts } from '../archaeology/siteTest.js';
import type { MuseumFacts } from '../archaeology/museumTest.js';
import type { PublicArtFacts } from '../publicArt/publicArtTest.js';
import type { StreetArtFacts } from '../publicArt/streetArtTest.js';
import type { WorshipFacts } from '../worship/worshipTest.js';
import type { KindFacts } from '../publicArt/kindRules.js';

/** What says a place went: a destroyed building or structure, a lost artwork, the classes that end a work, a demolished state. */
const GONE: ReadonlySet<string> = new Set(['Q19860854', LOST_WORK_ROOT, 'Q56556915', ...Object.keys(LOST_CLASSES)]);

const rootsOf = (refusals: Readonly<Record<string, Refusal>> | undefined) => Object.values(refusals ?? {}).map((refusal) => refusal.root);

/** Each kind's refusal vocabulary, by the name a failure reports it under. */
const VOCABULARIES: Readonly<Record<string, readonly string[]>> = {
  'the unbuilt, every place kind': rootsOf(UNBUILT),
  Towers: rootsOf(TOWERS_DECLARATION.kills),
  'Bridges & engineering marvels': rootsOf(BRIDGES_DECLARATION.kills),
  // Squares & streets refuses nothing of its own (`SQUARES_DECLARATION`): the unbuilt is all it kills.
  ...(SQUARES_DECLARATION.kills ? { 'Squares & streets': rootsOf(SQUARES_DECLARATION.kills) } : {}),
  // Skyscrapers refuses nothing of its own either (`SKYSCRAPERS_DECLARATION`).
  ...(SKYSCRAPERS_DECLARATION.kills ? { Skyscrapers: rootsOf(SKYSCRAPERS_DECLARATION.kills) } : {}),
  'Places of worship': Object.keys(WORSHIP_KILL_CLASSES),
  'Places of worship, holy sites': Object.keys(HOLY_SITE_KILL_CLASSES),
  Archaeology: [SITE_KILL_CLASSES, SITE_KILL_UNLESS_SITE, SITE_KILL_NATURAL, SITE_KILL_BY_NAME].flatMap(Object.keys),
  'Public art': [PUBLIC_ART_KILLS, VETO_CLASSES, MEMORIAL_LIFTED_KILLS].flatMap(Object.keys),
  'Art Museums, venues': Object.keys(VENUE_KILLS),
};

/** Every gone class a vocabulary refuses for, as "vocabulary: class". */
function goneRefusals(vocabularies: Readonly<Record<string, readonly string[]>>): string[] {
  return Object.entries(vocabularies).flatMap(([name, classes]) => classes.filter((cls) => GONE.has(cls)).map((cls) => `${name}: ${cls}`));
}

/** What a verdict's facts would carry of an end of existence. */
type EndKeys<T> = Extract<keyof T, 'ended' | 'endedYear' | 'endedAt' | 'dissolved' | 'lost' | 'destroyed'>;

describe('no kind refuses a place for having gone (#2649)', () => {
  it('finds no gone class in any kind\'s refusals', () => {
    expect(Object.values(VOCABULARIES).every((classes) => classes.length > 0)).toBe(true);
    expect(goneRefusals(VOCABULARIES)).toEqual([]);
  });

  it('sees one planted: a destroyed class among Places of worship\'s kills, a lost artwork among Public art\'s', () => {
    expect(goneRefusals({
      ...VOCABULARIES,
      'Places of worship': [...VOCABULARIES['Places of worship'], 'Q19860854'],
      'Public art': [...VOCABULARIES['Public art'], LOST_WORK_ROOT],
    })).toEqual(['Places of worship: Q19860854', 'Public art: Q4140840']);
  });

  it('gives no verdict an end of existence to refuse on', () => {
    expectTypeOf<EndKeys<PlaceFacts>>().toEqualTypeOf<never>();
    expectTypeOf<EndKeys<SiteFacts>>().toEqualTypeOf<never>();
    expectTypeOf<EndKeys<MuseumFacts>>().toEqualTypeOf<never>();
    expectTypeOf<EndKeys<PublicArtFacts>>().toEqualTypeOf<never>();
    expectTypeOf<EndKeys<StreetArtFacts>>().toEqualTypeOf<never>();
    expectTypeOf<EndKeys<WorshipFacts>>().toEqualTypeOf<never>();
    expectTypeOf<EndKeys<KindFacts>>().toEqualTypeOf<never>();
    expectTypeOf<EndKeys<VenueFacts>>().toEqualTypeOf<never>();
    // Planted: facts that carry a dissolution, as a venue's did, are seen.
    expectTypeOf<EndKeys<VenueFacts & { dissolved: string | null }>>().toEqualTypeOf<'dissolved'>();
  });
});
