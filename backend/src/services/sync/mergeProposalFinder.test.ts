/**
 * The rule that proposes two near places with similar names as one place
 * (#1249, ADR-0046 decisions 2 to 4), pinned clause by clause against the
 * fragments it composes rather than against a second spelling of them.
 */
import { describe, it, expect } from 'vitest';
import { inscribedAreaSql } from '../../db/inscription.js';
import { hasPinSql, placeOrPartOfferedSql } from '../../db/readerPredicates.js';
import { TODAY, placeStandsSql } from '../../db/readDays.js';
import { madeOfLivesSql } from '../../db/lifePlaceNames.js';
import { BASE_REACH_M, EXACT_DISTANCE_M, MIN_SIMILARITY, WIDEST_REACH_M, candidatePairsSql, foldedNamesSql, reachSql, GENERIC_NAME_WORDS, MIN_WORD_LENGTH, pairingSentence } from './mergeProposalFinder.js';

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

describe('the pairs the rule finds', () => {
  const sql = collapse(candidatePairsSql());

  it('is made of places readers see, a part through its site, not folded and no serial object (#1250, ADR-0218 decision 13)', () => {
    expect(sql).toContain('e.merged_into_id IS NULL');
    expect(sql).toContain(collapse(placeOrPartOfferedSql('e')));
    expect(sql).toContain('NOT place_is_whole(e.id)');
    // An area or a line with parts pairs as any place: nothing asks whether a place has a part.
    expect(sql).not.toContain('prt.whole_id = e.id');
    expect(sql).not.toContain('prt.part_id = e.id');
  });

  it('measures between the places\' pins, a place standing on both sides of a pair (#2652)', () => {
    expect(sql).toContain(`${hasPinSql('e')} ), near_points AS (`);
    expect(sql).toContain(`WHERE pb.id <> pa.place_id AND ${hasPinSql('pb')}`);
    expect(sql).toContain(`${collapse(placeOrPartOfferedSql('e'))} AND ${placeStandsSql('e', TODAY)}`);
    expect(sql).toContain('min(round(ST_Distance(n.due_location::geography, n.other_location::geography)))::int AS distance_m');
  });

  it('prefilters in degrees for the index, widening with the latitude, over the world by a pole and across the antimeridian, then tests the geography at the pair\'s reach', () => {
    // Both arms read the near place's own pin, so its spatial index answers either.
    expect(sql).toContain('(ST_DWithin(pb.pin, pa.location, pa.degrees) OR ST_DWithin(pb.pin, pa.twin, pa.degrees))');
    expect(sql).toContain('ST_Translate(e.pin, CASE WHEN ST_X(e.pin) >= 0 THEN -360 ELSE 360 END, 0) AS twin');
    expect(sql).toContain('cos(radians(ST_Y(e.pin)))');
    expect(sql).toContain('>= 84 THEN 360');
    expect(sql).toContain('ST_DWithin(n.due_location::geography, n.other_location::geography, GREATEST(pd.reach_m, po.reach_m))');
  });

  it('reads what the rule reads only of the places the near pins stand for (#2719)', () => {
    expect(sql).toContain('WHERE e.id IN (SELECT n.due_id FROM near_points n UNION SELECT n.other_id FROM near_points n)');
  });

  it('keeps a pair in id order, once', () => {
    expect(sql).toContain('LEAST(n.due_id, n.other_id) AS place_a, GREATEST(n.due_id, n.other_id) AS place_b');
    expect(sql).toContain('GROUP BY LEAST(n.due_id, n.other_id), GREATEST(n.due_id, n.other_id)');
    // The whole pass reads each pair from its lower id.
    expect(sql).toContain('AND pa.place_id < pb.id');
  });

  it('pairs again only the places named, reading a pair of two named places once (#2719)', () => {
    const scoped = collapse(candidatePairsSql('$1::int[]'));
    expect(scoped).toContain('WHERE e.id = ANY($1::int[]) AND e.merged_into_id IS NULL');
    expect(scoped).toContain('AND (pa.place_id < pb.id OR pb.id <> ALL($1::int[]))');
    expect(sql).not.toContain('$1');
  });

  it('asks the best similarity over every folded name of each, at the threshold ADR-0046 fixes', () => {
    expect(MIN_SIMILARITY).toBe(0.5);
    expect(sql).toContain('COALESCE((SELECT max(similarity(an, bn)) FROM unnest(a.names) AS an, unnest(b.names) AS bn), 0)::real AS name_similarity');
    expect(sql).toContain(`WHERE (m.name_similarity >= ${MIN_SIMILARITY} OR EXISTS`);
    expect(sql).toContain(`CASE WHEN m.name_similarity >= ${MIN_SIMILARITY} THEN 'similar' ELSE 'words' END AS found_by`);
  });

  it('records the words a containment stands on, the fewest, and none for a pair found by similarity (#2194)', () => {
    expect(sql).toContain(`CASE WHEN m.name_similarity >= ${MIN_SIMILARITY} THEN NULL ELSE (SELECT CASE WHEN words.wa <@ words.wb THEN words.wa ELSE words.wb END`);
    expect(sql).toContain('ORDER BY cardinality(CASE WHEN words.wa <@ words.wb THEN words.wa ELSE words.wb END), 1');
    expect(sql).toContain('LIMIT 1) END AS matched_words');
  });

  it('never proposes two places a curator separated (ADR-0144), whichever rule found them', () => {
    expect(sql).toContain('WHERE NOT EXISTS (SELECT 1 FROM experience_separations sep');
    expect(sql).toContain('WHERE sep.undone_at IS NULL');
    expect(sql).toContain('(sep.original_id = f.place_a AND sep.separated_id = f.place_b)');
    expect(sql).toContain('(sep.original_id = f.place_b AND sep.separated_id = f.place_a)');
  });

  it('finds a pair too where every word of one name stands in the other, its generic words left out (#1652)', () => {
    expect(sql).toContain('(words.wa <@ words.wb OR words.wb <@ words.wa)');
    expect(sql).toContain('cardinality(words.wa) > 0 AND cardinality(words.wb) > 0');
    expect(sql).toContain(`length(t.w) >= ${MIN_WORD_LENGTH}`);
    // In the order the name says them, each once, so the card prints "westminster", "abbey" and never the reverse (#2194).
    expect(sql).toContain("WITH ORDINALITY AS t(w, n)");
    expect(sql).toContain("GROUP BY t.w ORDER BY min(t.n))");
    for (const word of ['monastery', 'historic', 'centre', 'saint', 'and']) expect(GENERIC_NAME_WORDS).toContain(word);
    // A word list is fixed literals: none carries a quote that would end the SQL string.
    expect(GENERIC_NAME_WORDS.every(word => /^[a-z]+$/.test(word))).toBe(true);
  });

  it('calls a pair exact only on one and the same folded name within fifty metres', () => {
    expect(EXACT_DISTANCE_M).toBe(50);
    expect(sql).toContain(`n.distance_m <= ${EXACT_DISTANCE_M} AND EXISTS (SELECT 1 FROM unnest(a.names) AS an JOIN unnest(b.names) AS bn ON an = bn)`);
  });

  it('says whether the two share a kind, over every membership, so the pass can leave such a pair apart', () => {
    expect(sql).toContain('a.kind_ids && b.kind_ids AS shared_kind');
    expect(sql).toContain('ARRAY(SELECT DISTINCT km.kind_id FROM source_records km WHERE km.experience_id = e.id) AS kind_ids');
  });
});

describe('a place\'s reach', () => {
  it('is 300 m, or the radius of a property\'s inscribed area up to 3 km', () => {
    expect(BASE_REACH_M).toBe(300);
    expect(WIDEST_REACH_M).toBe(3000);
    const sql = collapse(reachSql('e'));
    // The area is the World Heritage membership's (#2068), read in any state.
    expect(sql).toContain(`GREATEST(${BASE_REACH_M}, LEAST(${WIDEST_REACH_M}, sqrt(COALESCE(${collapse(inscribedAreaSql('e'))}, 0) * 10000 / pi())))::int`);
  });
});

describe('a place\'s folded names', () => {
  const sql = collapse(foldedNamesSql('e'));

  it('are its own name, each source\'s view of it and its names in other languages, unaccented and lower-cased', () => {
    expect(sql).toContain('unaccent(lower(btrim(named.n)))');
    expect(sql).toContain('SELECT nm.name AS n');
    expect(sql).toContain('SELECT rn.reported_name FROM source_records rn WHERE rn.experience_id = nm.id');
    expect(sql).toContain("jsonb_typeof(nm.name_local) = 'object'");
  });

  it('are a cast\'s work\'s, not the name of where the cast stands (#2940)', () => {
    expect(sql).toContain(
      "WHERE nm.id IN (SELECT cw.whole_id FROM experience_parts cw WHERE cw.part_id = e.id AND cw.reason = 'copy' UNION ALL "
      + "SELECT e.id WHERE NOT EXISTS (SELECT 1 FROM experience_parts cc WHERE cc.part_id = e.id AND cc.reason = 'copy'))",
    );
  });

  it('leave out a name made of the lives a place was part of, which says who and not what it is called (#3349)', () => {
    expect(sql).toContain(`AND NOT ${collapse(madeOfLivesSql('named.n', 'nm.id'))}`);
  });

  it('leave out a missing or blank name rather than matching on it', () => {
    expect(sql).toContain("named.n IS NOT NULL AND btrim(named.n) <> ''");
  });
});

describe('a drain in words', () => {
  it('says how many pairs Wikidata answered part of, and nothing of it where none (#1991)', () => {
    expect(pairingSentence({ places: 3, wholeCatalogue: false, open: 2, fromWikidata: 1, fromList: 0 }))
      .toBe('3 changed places paired again with near places, 2 near pairs open, 1 answered part of from Wikidata among them');
    expect(pairingSentence({ places: 0, wholeCatalogue: true, open: 26, fromWikidata: 13, fromList: 0 }))
      .toBe("the whole catalogue paired again under the pairing rule's new version, 26 near pairs open, 13 answered part of from Wikidata");
    expect(pairingSentence({ places: 1, wholeCatalogue: false, open: 1, fromWikidata: 0, fromList: 0 }))
      .toBe('1 changed place paired again with near places, 1 near pair open among them');
  });

  it('says how many pairs the World Heritage list answered two places, after Wikidata\'s (ADR-0272)', () => {
    expect(pairingSentence({ places: 0, wholeCatalogue: true, open: 486, fromWikidata: 0, fromList: 897 }))
      .toBe("the whole catalogue paired again under the pairing rule's new version, 486 near pairs open, "
        + '897 answered two places from the World Heritage list');
    expect(pairingSentence({ places: 16, wholeCatalogue: false, open: 0, fromWikidata: 2, fromList: 120 }))
      .toBe('16 changed places paired again with near places, 0 near pairs open, 2 answered part of from Wikidata, '
        + '120 answered two places from the World Heritage list among them');
  });
});
