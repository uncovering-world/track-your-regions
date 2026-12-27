/**
 * Finds where each name lies on what it names, as the backend finds it for a region.
 *
 *   tsx martin/names/spots.mts <lands.json> <spots.json>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { nameSpots } from '../../backend/src/services/regions/nameSpot.js';

interface Land { name: string; kind: string; rank: number; land: string }

const [from, to] = process.argv.slice(2);
const lands = JSON.parse(readFileSync(from, 'utf8')) as Land[];
// The names give way to the regions' one by one, and half a name says nothing: each is kept in one row,
// by a space and a hyphen no row breaks at.
const spots = await nameSpots(lands.map(({ name, land }) => ({ name: name.replace(/[ -]/g, '\u00a0'), land })));
writeFileSync(to, JSON.stringify(lands.map(({ name, kind, rank }, i) => ({ name, kind, rank, spot: spots[i] }))));
