/**
 * What a place is called in Famous people's places (ADR-0281 decision 7): what
 * happened there, and its own name after it in brackets, "Isaac Newton: born
 * here (Woolsthorpe Manor)". Made of the lives the place holds whenever it is
 * answered, and stored nowhere; the words are `nameInLives`'s. In every other
 * kind, and where no kind is chosen, a place has its own name.
 */

import { LIFE_MARKERS_SOURCE_ID, LIVES_NAME_PATTERN, nameInLives, type LifeAct } from '@tyr/shared/commemorates';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import { claimedSql } from './claims.js';
import { namesALifeSql } from './lifeSubjects.js';
import { MEMBERSHIPS, membershipAdmittedSql } from './membership.js';

/** One life the name is made of, as `namingLivesSql` builds it. */
export interface NamingLife {
  label: string;
  acts: LifeAct[];
  near: boolean;
}

/**
 * The lives the place `experience` is named by in Famous people's places, as a
 * JSON array in their order, or NULL where its own name stands alone there: no
 * life is held, or a curator named a marker. A marker is a place no admitted
 * record holds but Famous people's markers' own, and it has no name but the one
 * made for it, so the curator's words replace that name and are not a name to
 * put in brackets.
 */
export function namingLivesSql(experience = 'e'): string {
  return `(SELECT jsonb_agg(jsonb_build_object('label', nl.label, 'acts', nl.acts, 'near', nl.near) ORDER BY nl.ordinal)
            FROM experience_subjects nl
           WHERE nl.experience_id = ${experience}.id AND ${namesALifeSql('nl')}
             AND (NOT ${claimedSql(experience, 'name')}
                  OR EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own
                              WHERE own.experience_id = ${experience}.id AND ${membershipAdmittedSql('own')}
                                AND (own.source_id <> ${LIFE_MARKERS_SOURCE_ID} OR own.external_id LIKE 'curator-%'))))`;
}

/**
 * Whether `name`, a name of the place `placeId`, was made of the lives it was
 * part of: "John Wesley: lived here". Such a name says who, never what the
 * place is called. Asked of a place in Famous people's places alone, where
 * those names are made: a monument no record holds there may be called the
 * Birthplace of Charles de Gaulle by everybody. Both are SQL expressions.
 */
export function madeOfLivesSql(name: string, placeId: string): string {
  return `(${name} ~* '${LIVES_NAME_PATTERN}'
           AND EXISTS (SELECT 1 FROM ${MEMBERSHIPS} fp
                        WHERE fp.experience_id = ${placeId} AND fp.kind_id = ${FAMOUS_PEOPLES_PLACES_KIND_ID}))`;
}

/** What the place is called in the kind `kindId`: its own name in every kind but Famous people's places. */
export function nameInKind(kindId: number | null | undefined, ownName: string, lives: readonly NamingLife[] | null | undefined): string {
  return kindId === FAMOUS_PEOPLES_PLACES_KIND_ID ? nameInLives(ownName, lives ?? []) : ownName;
}
