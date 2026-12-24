/**
 * A place's time as its card reads it (#2649, mock V2, ADR-0217): the
 * periods in which it stood and was used, and its standing in each kind it is
 * offered in. The card writes them as its dates line, "Built in 1883.
 * Destroyed on 5 December 1931. Rebuilt on 19 August 2000.", and shows nothing
 * where a place holds no period. Closures and occurrences are a curator's
 * entries the card does not print. Its past positions are the sites it stood at
 * before, which the card says under the dates line (#3044). An institution's
 * founding opens the dates line, "Founded in 1830." (#3105). Its ruins are a
 * condition it stood in (#3135, ADR-0267): "In ruins since 22 November 1943."
 * Its uses carry what it was used as (#3133): "A mosque since 2020." A place
 * of worship not in worship is a condition too (#3254, ADR-0274): "Not in
 * worship 1935–2020." Every start says whether it is an opening (#3355), so
 * the card of The Shard reads "Opened on 5 July 2012."
 */

import { KINDS, MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { stoodPeriodSql } from '../../db/readDays.js';
import type { PlaceTime } from '../../api/responses/experiences.js';
import { isOpening, PLACE_FOUNDED, PLACE_RUINED, PLACE_SECULAR, PLACE_SITED } from '@tyr/shared/lifetime';

/** One period as `json`, over the `place_periods` alias `p`: its ends to their precision with the property each was read from, and how it ended. */
function periodJsonSql(p: string): string {
  const end = (side: 'from' | 'until') => `CASE WHEN ${p}.${side}_year IS NULL THEN NULL ELSE json_build_object(
      'year', ${p}.${side}_year, 'month', ${p}.${side}_month, 'day', ${p}.${side}_day,
      'span', ${p}.${side}_span, 'circa', ${p}.${side}_circa, 'property', ${p}.${side}_property) END`;
  return `json_build_object('from', ${end('from')}, 'ended', ${p}.ended, 'until', ${end('until')}, 'ending', ${p}.ending)`;
}

/**
 * The place's time as one `json` value: its own standing periods (`stood`), its
 * uses (`used`), its ruins (`ruined`), its spans not in worship (`secular`), and per kind it is offered in, the periods its standing in
 * that kind holds (`kinds`), each list in time order. `place` is the
 * `experiences` alias.
 */
export function placeTimeSql(place = 'e'): string {
  const own = (says: string) => `COALESCE((SELECT json_agg(${periodJsonSql('tp')} ORDER BY tp.ordinal)
             FROM place_periods tp WHERE tp.experience_id = ${place}.id AND tp.kind_id IS NULL AND ${says}), '[]'::json)`;
  return `json_build_object(
      'stood', ${own(stoodPeriodSql('tp'))},
      -- Where it stood before, each past position with its site (#2893, #3044): the Arch of Neutrality's old site.
      'sited', COALESCE((SELECT json_agg(json_build_object('period', ${periodJsonSql('sp')},
                                                           'at', json_build_object('longitude', ST_X(sp.location), 'latitude', ST_Y(sp.location)))
                                         ORDER BY sp.ordinal)
             -- A past position always holds its point (place_periods_sited_holds_a_point).
             FROM place_periods sp WHERE sp.experience_id = ${place}.id AND sp.kind_id IS NULL AND sp.says = '${PLACE_SITED}'),
             '[]'::json),
      -- What it was used as (#3133): each use's type and its class, beside its days.
      'used', COALESCE((SELECT json_agg((${periodJsonSql('up')})::jsonb || jsonb_build_object('what', up.what, 'useClass', up.use_class)
                                        ORDER BY up.ordinal)
             FROM place_periods up WHERE up.experience_id = ${place}.id AND up.kind_id IS NULL AND up.says = 'used'), '[]'::json),
      -- The institution's founding (#3105): one open period from its date (place_periods_founded_is_a_date).
      'founded', (SELECT ${periodJsonSql('fp')} -> 'from' FROM place_periods fp
                   WHERE fp.experience_id = ${place}.id AND fp.kind_id IS NULL AND fp.says = '${PLACE_FOUNDED}'),
      -- When it stood in ruins (#3135): the Church of Our Lady in Dresden, 1945 until 2005.
      'ruined', ${own(`tp.says = '${PLACE_RUINED}'`)},
      -- When a place of worship was not in worship (#3254): Hagia Sophia, 1935 until 2020.
      'secular', ${own(`tp.says = '${PLACE_SECULAR}'`)},
      'kinds', COALESCE((SELECT json_agg(json_build_object('kind_id', tm.kind_id, 'periods', kinds.periods)
                                         ORDER BY tk.display_priority, tm.kind_id)
                  FROM ${MEMBERSHIPS} tm
                  JOIN ${KINDS} tk ON tk.id = tm.kind_id
                  CROSS JOIN LATERAL (SELECT json_agg(${periodJsonSql('kp')} ORDER BY kp.ordinal) AS periods
                                        FROM place_periods kp
                                       WHERE kp.experience_id = ${place}.id AND kp.kind_id = tm.kind_id
                                         AND ${stoodPeriodSql('kp')}) kinds
                 WHERE tm.experience_id = ${place}.id AND ${membershipOfferedSql('tm')} AND kinds.periods IS NOT NULL),
                '[]'::json))`;
}

type Read = PlaceTime['stood'][number];
type StoredDay = NonNullable<Read['until']> & { property: string | null };
type Stored = Omit<Read, 'from' | 'until'> & { from: StoredDay | null; until: StoredDay | null };
type StoredUse = Stored & Pick<PlaceTime['used'][number], 'what' | 'useClass'>;

/** What `placeTimeSql` gives: the answer's lists, each day with the property it was read from. */
export interface StoredTime {
  stood: Stored[]; ruined: Stored[]; secular: Stored[]; used: StoredUse[]; founded: StoredDay | null;
  sited: { period: Stored; at: PlaceTime['sited'][number]['at'] }[];
  kinds: { kind_id: number; periods: Stored[] }[];
}

/** One stored day, key by key: stored JSON reaches a reader only through the keys its schema names. */
const dayOf = (day: StoredDay) => ({ year: day.year, month: day.month, day: day.day, span: day.span, circa: day.circa });

/** A stored start, which reads as an opening or not in place of the property it was read from. */
const startOf = (day: StoredDay | null): Read['from'] => day && { ...dayOf(day), opening: isOpening(day) };

/** One stored period as a reader reads it. */
const periodOf = ({ from, ended, until, ending }: Stored): Read => ({ from: startOf(from), ended, until: until && dayOf(until), ending });

/** The place's time as `placeTimeSql` builds it, in the answer's shape. */
export function placeTimeOf(time: StoredTime | null): PlaceTime {
  return {
    stood: (time?.stood ?? []).map(periodOf),
    sited: (time?.sited ?? []).map(site => ({
      period: periodOf(site.period), at: { longitude: site.at.longitude, latitude: site.at.latitude },
    })),
    used: (time?.used ?? []).map((use) => ({ ...periodOf(use), what: use.what ?? null, useClass: use.useClass ?? null })),
    founded: startOf(time?.founded ?? null),
    ruined: (time?.ruined ?? []).map(periodOf),
    secular: (time?.secular ?? []).map(periodOf),
    kinds: (time?.kinds ?? []).map(kind => ({ kind_id: kind.kind_id, periods: kind.periods.map(periodOf) })),
  };
}
