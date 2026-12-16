import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { subsetDeckParts } from './skyscrapers.js';

/**
 * The observation decks Wikidata states of a skyscraper, read off the local
 * subset (#3075), against PostgreSQL. Fixture rows on real items: Willis
 * Tower (Q29294) has its Skydeck (Q84047380) as a part (P527), and the
 * Skydeck names the tower as what it is part of (P361); sky100 (Q7537147)
 * names the International Commerce Centre (Q317034); Marina Bay Sands
 * SkyPark (Q136099151) names no building, and a deprecated part statement
 * names the Chrysler Building (Q11274). Each deck is an observation deck
 * (Q177305); the One World Trade Center's lobby (Q9470001) is none.
 */

const WILLIS = 'Q29294';
const SKYDECK = 'Q84047380';
const ICC = 'Q317034';
const SKY100 = 'Q7537147';
const SKYPARK = 'Q136099151';
const CHRYSLER = 'Q11274';
const ONE_WTC = 'Q11245';
const LOBBY = 'Q9470301';
const DECK = 'Q177305';
const HALL = 'Q9470302';

// The spec's own rows: every claim it writes has a statement id under this prefix.
const OWN = 'decks-3075-';
const wipe = () => pool.query('DELETE FROM wikidata_claims WHERE starts_with(statement_id, $1)', [OWN]);

const claim = (subject: string, property: string, item: string, statementId: string, rank = 0) => pool.query(
  'INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value) VALUES ($1, $2, $3, $4, $5, $6)',
  [subject, property, `${OWN}${statementId}`, rank, item, JSON.stringify(item)],
);

beforeAll(async () => {
  await wipe();
  await claim(WILLIS, 'P527', SKYDECK, 'W1');
  await claim(SKYDECK, 'P361', WILLIS, 'S1');
  await claim(SKYDECK, 'P31', DECK, 'S2');
  await claim(SKY100, 'P361', ICC, 'H1');
  await claim(SKY100, 'P31', DECK, 'H2');
  await claim(SKYPARK, 'P31', DECK, 'P1');
  await claim(SKYPARK, 'P361', CHRYSLER, 'P2', -1);
  await claim(ONE_WTC, 'P527', LOBBY, 'O1');
  await claim(LOBBY, 'P31', HALL, 'L1');
});

afterAll(async () => {
  await wipe();
  await pool.end();
});

describe('the decks Wikidata states of a skyscraper (#3075)', () => {
  it('reads a deck either way round, once, and only an item of the deck classes', async () => {
    const decks = await subsetDeckParts([WILLIS, ICC, ONE_WTC], new Set([DECK]));
    expect(decks).toEqual(new Map([[ICC, [SKY100]], [WILLIS, [SKYDECK]]]));
  });

  it('reads no deprecated statement, and asks nothing of no buildings or no classes', async () => {
    expect(await subsetDeckParts([CHRYSLER], new Set([DECK]))).toEqual(new Map());
    expect(await subsetDeckParts([], new Set([DECK]))).toEqual(new Map());
    expect(await subsetDeckParts([WILLIS], new Set())).toEqual(new Map());
  });
});
