/**
 * What Jev has cost, and how often curators chose what it suggested (#1260,
 * #1272, #1249, #1768, #1913, #2342).
 * GET /api/admin/jev/usage
 *
 * Its questions are counted apart and added up. The sources
 * card's: the rows of `experience_view_suggestions`, one per call, and the
 * agreement compares each curator's choice of a source with the newest
 * suggestion made for the same views — a choice that kept the place's own
 * value (no source) has nothing to compare and is left out. The component
 * items card's: the rows of `experience_component_item_suggestions`, one per
 * candidate judged, each carrying its share of its call's cost, and the
 * agreement compares each candidate a curator answered with the newest
 * judgement of it as it stood — confirmed against *same*, turned down against
 * *other*, *a part inside* or *a wider place* (#1944); a judgement the client
 * refused, or one the facts do not decide, compares with nothing — or, where
 * there was none, with the hint's reading the card showed in its place, the
 * newest asked before the answer (#2188). The near
 * places card's: the rows of `experience_merge_suggestions`, one per pair
 * judged, and the agreement compares each pair a curator answered with the
 * newest judgement of it as it stood, in the same three words — *one*, *two*,
 * *part of*; a pair a merge's undo opened again has no answer and compares
 * with nothing until it is answered again. The arriving place's (#1768): the
 * rows of `experience_visit_suggestions`, one per call, and the agreement
 * compares a curator's first answer to an arrival after the place's newest
 * reading — a kept-out arrival (its log row) against *nothing*, *not a place*
 * or *an object*, a membership first published after it against *something to
 * see*; a reading of a part, of another kind or of a place gone says neither,
 * and compares with nothing. The same readings raise a run's questions about
 * an offered place with nothing to see (#1770), and each answered question is
 * compared too: a refusal agrees with the reading it was raised on, a place
 * kept does not; a place read as gone (#3085) agrees when the curator says it
 * went, and not when it still stands.
 * The hints of where a roughly placed component stands (#1913): the rows of
 * `experience_point_hint_suggestions`, one per hint judged, and the agreement
 * compares each component a curator has placed with the newest judgement of each
 * of its hints — a placement within `HINT_TAKEN_M` of the hint against *same*,
 * one elsewhere, the list's point kept included, against *other*; a candidate
 * hint the component-items card ever read as *same* or *other*, or without a
 * reading, is left out, since the card showed that reading in place of its own
 * and which one stood beside the placement is not recorded; it is compared
 * with the candidate's answer (#2188, #1944). Each reading is counted once among the calls, wherever it was
 * shown. The kind
 * an arriving place belongs to (#2342): the rows of
 * `experience_kind_suggestions`, one per call, and the agreement compares the
 * place's newest reading with what a curator did after it — a planned kind
 * with their answer about it (*belongs* agrees); a live kind, once the arrival
 * is answered, with whether the place is published in that kind; *none*, once
 * answered, with an arrival kept out and no kind added. What a marker's
 * inscription says of a famous person (ADR-0277): the rows of
 * `life_marker_readings`, one per call, and what that person did there, for the
 * marker's card: the rows of `life_act_readings`, one per call of six questions.
 * And when the parts of an extended World Heritage site joined the List
 * (ADR-0322): the rows of `part_year_readings`, one per call of up to thirty parts.
 * And in which year a place was finished (ADR-0362): the rows of
 * `article_year_readings`, one per article.
 * A run applies these readings and asks no curator, so nothing is compared.
 */

import type { JevUsage } from '../../api/responses/admin.js';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS, membershipAdmittedSql } from '../../db/membership.js';
import { jevConfigured } from '../../services/jev/jevClient.js';
import { JEV_USD_PER_MILLION_INPUT_TOKENS } from '../../services/jev/jevSpend.js';
import { HINT_TAKEN_M } from '../experience/pointHintSuggestions.js';
import { claimedSql } from '../../db/claims.js';

interface Counted {
  calls: number;
  input_tokens: number;
  compared: number;
  agreed: number;
}

const usd = (inputTokens: number) => Math.round(inputTokens * JEV_USD_PER_MILLION_INPUT_TOKENS) / 1_000_000;

function figures(question: JevUsage['byQuestion'][number]['question'], row: Counted) {
  return {
    question, calls: row.calls, inputTokens: row.input_tokens, usd: usd(row.input_tokens),
    compared: row.compared, agreed: row.agreed,
  };
}

export async function getJevUsage(): Promise<JevUsage> {
  const views = await pool.query<Counted>(`
    SELECT (SELECT count(*) FROM experience_view_suggestions)::int AS calls,
           -- float8: a sum of tokens outgrows int, and node-postgres hands int8 back as a string.
           (SELECT COALESCE(sum(input_tokens), 0) FROM experience_view_suggestions)::float8 AS input_tokens,
           count(g.suggested)::int AS compared,
           count(*) FILTER (WHERE g.suggested = c.chosen_membership_id)::int AS agreed
      FROM experience_view_choices c
      JOIN LATERAL (
        SELECT s.suggested_membership_id AS suggested
          FROM experience_view_suggestions s
         WHERE s.experience_id = c.experience_id AND s.field = c.field AND s.views = c.views
         ORDER BY s.asked_at DESC, s.id DESC LIMIT 1
      ) g ON true
     WHERE c.chosen_membership_id IS NOT NULL
  `);
  const items = await pool.query<Counted>(`
    SELECT (SELECT count(*) FROM experience_component_item_suggestions)::int AS calls,
           (SELECT COALESCE(sum(input_tokens), 0) FROM experience_component_item_suggestions)::float8 AS input_tokens,
           -- A reading that the facts do not decide holds no view to agree with.
           count(*) FILTER (WHERE g.judgement <> 'unsure')::int AS compared,
           -- A part inside the component and a wider place holding it are not the component either.
           count(*) FILTER (WHERE (p.answer = 'accepted' AND g.judgement = 'same')
                               OR (p.answer = 'refused' AND g.judgement IN ('other', 'part_of', 'contains')))::int AS agreed
      FROM experience_component_item_proposals p
      JOIN LATERAL (
        SELECT r.judgement FROM (
          -- The newest judgement of the pair asked before the answer, else the
          -- newest hint reading: what the card most likely showed. Not the one
          -- the candidate's question would match now (askedSql), which a
          -- renamed component or a new wording of the question no longer finds
          -- for an answered candidate, since an answered one is never asked again.
          (SELECT s.judgement, 1 AS rank
             FROM experience_component_item_suggestions s
            WHERE s.record_id = p.record_id AND s.wikidata_item = p.wikidata_item AND s.asked_at <= p.answered_at
            ORDER BY s.asked_at DESC, s.id DESC LIMIT 1)
          UNION ALL
          -- Where the card had none of its own, it showed the *Where is it?*
          -- card's reading of the candidate as a hint (candidateReading.ts): the
          -- newest asked before the answer, since the hint went with the answer.
          (SELECT s.judgement, 2
             FROM experience_point_hint_suggestions s
            WHERE s.record_id = p.record_id AND s.source = 'candidate' AND s.ref = p.wikidata_item
              AND s.asked_at <= p.answered_at
            ORDER BY s.asked_at DESC, s.id DESC LIMIT 1)
        ) r ORDER BY r.rank LIMIT 1
      ) g ON true
     -- A curator's answers only: the catalogue's own acceptance (ADR-0141) is no
     -- curator agreeing with anyone.
     WHERE p.answer IS NOT NULL AND NOT p.answered_by_catalogue
  `);
  const pairs = await pool.query<Counted>(`
    SELECT (SELECT count(*) FROM experience_merge_suggestions)::int AS calls,
           (SELECT COALESCE(sum(input_tokens), 0) FROM experience_merge_suggestions)::float8 AS input_tokens,
           count(g.judgement)::int AS compared,
           count(*) FILTER (WHERE p.answer = g.judgement)::int AS agreed
      FROM experience_merge_proposals p
      JOIN experiences a ON a.id = p.place_a
      JOIN experiences b ON b.id = p.place_b
      -- The judgement the curator saw: the newest asked before the answer. Not
      -- a match on the question's key (askedPairSql), which reads the places as
      -- they stand now: a *one place* answer folds the other place, whose claim
      -- on its item then reads false, and a *part of* answer makes one place a
      -- part of the other, so the key no longer matches (#2194, #2847).
      JOIN LATERAL (
        SELECT s.judgement
          FROM experience_merge_suggestions s
         WHERE s.place_a = p.place_a AND s.place_b = p.place_b AND s.asked_at <= p.answered_at
         ORDER BY s.asked_at DESC, s.id DESC LIMIT 1
      ) g ON true
     -- A curator's answers only: a part of read off Wikidata (ADR-0150) is no
     -- curator agreeing with Jev.
     WHERE p.answer IS NOT NULL AND NOT p.answered_by_catalogue
  `);
  const arrivals = await pool.query<Counted>(`
    SELECT (SELECT count(*) FROM experience_visit_suggestions)::int AS calls,
           (SELECT COALESCE(sum(input_tokens), 0) FROM experience_visit_suggestions)::float8 AS input_tokens,
           count(*)::int AS compared,
           count(*) FILTER (WHERE (a.action = 'arrival_refused') = (g.reading IN ('nothing', 'not-a-place', 'object')))::int AS agreed
      FROM (SELECT DISTINCT ON (s.experience_id) s.experience_id, s.reading, s.asked_at
              FROM experience_visit_suggestions s
             ORDER BY s.experience_id, s.asked_at DESC, s.id DESC) g
      JOIN LATERAL (
        SELECT answer.action
          FROM (SELECT l.action, l.created_at AS at
                  FROM experience_curation_log l
                 WHERE l.experience_id = g.experience_id AND l.action = 'arrival_refused' AND l.created_at >= g.asked_at
                UNION ALL
                -- An arrival is passed when its membership is first published:
                -- a publication of the place's other kind, or of its held fields,
                -- leaves a time set before the reading.
                SELECT 'published', m.published_at
                  FROM ${MEMBERSHIPS} m
                 WHERE m.experience_id = g.experience_id AND m.published_at >= g.asked_at) answer
         ORDER BY answer.at LIMIT 1
      ) a ON true
     WHERE g.reading IN ('visit', 'nothing', 'not-a-place', 'object')
  `);
  const questions = await pool.query<Pick<Counted, 'compared' | 'agreed'>>(`
    -- A curator agrees with a refusal suggested by refusing, and with a gone reading by saying it went.
    SELECT count(*)::int AS compared, count(*) FILTER (WHERE q.answer IN ('refused', 'gone'))::int AS agreed
      FROM experience_visit_questions q
     WHERE q.answer IS NOT NULL
  `);
  const hints = await pool.query<Counted>(`
    SELECT (SELECT count(*) FROM experience_point_hint_suggestions)::int AS calls,
           (SELECT COALESCE(sum(input_tokens), 0) FROM experience_point_hint_suggestions)::float8 AS input_tokens,
           count(*)::int AS compared,
           count(*) FILTER (WHERE (g.judgement = 'same') = ST_DWithin(g.hint_location::geography, pl.location::geography, ${HINT_TAKEN_M}))::int AS agreed
      FROM (SELECT DISTINCT ON (s.record_id, s.source, s.ref) s.record_id, s.judgement, s.hint_location
              FROM experience_point_hint_suggestions s
             -- A candidate the component-items card ever read as the component
             -- or another place, or without a reading: the *Where is it?* card
             -- showed that reading in place of its own (hintReadingShownSql in
             -- candidateReading.ts) at some time, and which one it showed beside
             -- the placement is not recorded, so the comparison is left out
             -- rather than made against the wrong reading. A pair the card only
             -- ever read as a part inside, a wider place or undecided left the
             -- Where card its own question, compared here.
             WHERE NOT (s.source = 'candidate' AND EXISTS (
                     SELECT 1 FROM experience_component_item_suggestions c
                      WHERE c.record_id = s.record_id AND c.wikidata_item = s.ref
                        AND (c.judgement IS NULL OR c.judgement IN ('same', 'other'))))
             ORDER BY s.record_id, s.source, s.ref, s.asked_at DESC, s.id DESC) g
      JOIN ${MEMBERSHIPS} rec ON rec.id = g.record_id
      JOIN experiences pl ON pl.id = rec.experience_id
     -- A curator's placement of the component's place only: until then the question is open.
     WHERE g.judgement IS NOT NULL AND ${claimedSql('pl', 'location')}
  `);
  const kinds = await pool.query<Counted>(`
    SELECT (SELECT count(*) FROM experience_kind_suggestions)::int AS calls,
           (SELECT COALESCE(sum(input_tokens), 0) FROM experience_kind_suggestions)::float8 AS input_tokens,
           count(*)::int AS compared,
           count(*) FILTER (WHERE v.agreed)::int AS agreed
      FROM (SELECT DISTINCT ON (s.experience_id) s.experience_id, s.reading, s.kind_id, s.planned_kind, s.asked_at
              FROM experience_kind_suggestions s
             WHERE s.reading IS NOT NULL
             ORDER BY s.experience_id, s.asked_at DESC, s.id DESC) g
      CROSS JOIN LATERAL (
        SELECT EXISTS (SELECT 1 FROM experience_curation_log l
                        WHERE l.experience_id = g.experience_id AND l.action IN ('arrival_refused', 'kind_added')
                          AND l.created_at >= g.asked_at)
            OR EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m
                        WHERE m.experience_id = g.experience_id AND m.published_at >= g.asked_at) AS answered
      ) a
      CROSS JOIN LATERAL (
        SELECT CASE g.reading
                 WHEN 'planned' THEN (SELECT p.belongs FROM experience_planned_kind_answers p
                                       WHERE p.experience_id = g.experience_id AND p.planned_kind = g.planned_kind
                                         AND p.answered_at >= g.asked_at)
                 WHEN 'live' THEN CASE WHEN a.answered THEN EXISTS (
                   SELECT 1 FROM ${MEMBERSHIPS} m
                    WHERE m.experience_id = g.experience_id AND m.kind_id = g.kind_id
                      AND ${membershipAdmittedSql('m')} AND m.published_at IS NOT NULL) END
                 ELSE CASE WHEN a.answered THEN
                   EXISTS (SELECT 1 FROM experience_curation_log l
                            WHERE l.experience_id = g.experience_id AND l.action = 'arrival_refused'
                              AND l.created_at >= g.asked_at)
                   AND NOT EXISTS (SELECT 1 FROM experience_curation_log l
                                    WHERE l.experience_id = g.experience_id AND l.action = 'kind_added'
                                      AND l.created_at >= g.asked_at) END
               END AS agreed
      ) v
     WHERE v.agreed IS NOT NULL
  `);
  const markers = await pool.query<Pick<Counted, 'calls' | 'input_tokens'>>(`
    SELECT count(*)::int AS calls, COALESCE(sum(input_tokens), 0)::float8 AS input_tokens FROM life_marker_readings
  `);
  const acts = await pool.query<Pick<Counted, 'calls' | 'input_tokens'>>(`
    SELECT count(*)::int AS calls, COALESCE(sum(input_tokens), 0)::float8 AS input_tokens FROM life_act_readings
  `);
  const homes = await pool.query<Pick<Counted, 'calls' | 'input_tokens'>>(`
    SELECT count(*)::int AS calls, COALESCE(sum(input_tokens), 0)::float8 AS input_tokens FROM life_home_readings
  `);
  const homeActs = await pool.query<Pick<Counted, 'calls' | 'input_tokens'>>(`
    SELECT count(*)::int AS calls, COALESCE(sum(input_tokens), 0)::float8 AS input_tokens FROM life_home_act_readings
  `);
  const biographies = await pool.query<Pick<Counted, 'calls' | 'input_tokens'>>(`
    SELECT count(*)::int AS calls, COALESCE(sum(input_tokens), 0)::float8 AS input_tokens FROM life_biography_readings
  `);
  const partYears = await pool.query<Pick<Counted, 'calls' | 'input_tokens'>>(`
    SELECT count(*)::int AS calls, COALESCE(sum(input_tokens), 0)::float8 AS input_tokens FROM part_year_readings
  `);
  const articleYears = await pool.query<Pick<Counted, 'calls' | 'input_tokens'>>(`
    SELECT count(*)::int AS calls, COALESCE(sum(input_tokens), 0)::float8 AS input_tokens FROM article_year_readings
  `);
  const visits = arrivals.rows[0];
  const asked = questions.rows[0];
  const byQuestion = [
    figures('views', views.rows[0]), figures('componentItems', items.rows[0]), figures('mergeProposals', pairs.rows[0]),
    figures('visits', { ...visits, compared: visits.compared + asked.compared, agreed: visits.agreed + asked.agreed }),
    figures('pointHints', hints.rows[0]), figures('kinds', kinds.rows[0]),
    figures('lifeMarkers', { ...markers.rows[0], compared: 0, agreed: 0 }),
    figures('lifeActs', { ...acts.rows[0], compared: 0, agreed: 0 }),
    figures('lifeHomes', { ...homes.rows[0], compared: 0, agreed: 0 }),
    figures('lifeHomeActs', { ...homeActs.rows[0], compared: 0, agreed: 0 }),
    figures('lifeBiographies', { ...biographies.rows[0], compared: 0, agreed: 0 }),
    figures('partYears', { ...partYears.rows[0], compared: 0, agreed: 0 }),
    figures('articleYears', { ...articleYears.rows[0], compared: 0, agreed: 0 }),
  ];
  const inputTokens = byQuestion.reduce((sum, q) => sum + q.inputTokens, 0);
  return {
    configured: jevConfigured(),
    calls: byQuestion.reduce((sum, q) => sum + q.calls, 0),
    inputTokens,
    usd: usd(inputTokens),
    compared: byQuestion.reduce((sum, q) => sum + q.compared, 0),
    agreed: byQuestion.reduce((sum, q) => sum + q.agreed, 0),
    byQuestion,
  };
}
