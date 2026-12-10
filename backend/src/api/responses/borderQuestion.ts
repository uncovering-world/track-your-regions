/**
 * A border place's country question as the review queue's card reads it, and
 * a curator's answer and its take-back (#2135, ADR-0251 decision 6):
 * `controllers/experience/borderCountries.ts` reads the card and
 * `borderAnswers.ts` answers it.
 */

import { z } from 'zod/v4';
import { CHECK_VALUES } from '../../db/schema.generated.js';
import { placementTogether } from '../placementTogether.js';
import { placement } from './curation.js';

const Country = z.strictObject({ id: z.number().int(), name: z.string() }).describe('A country of the registry.');
const Leaf = z.strictObject({ id: z.number().int(), name: z.string(), country: Country.nullable() })
  .describe('A leaf region of the world view asked in, with its country, or null where it is in none (the Caspian Sea).');

export const BorderQuestion = z.strictObject({
  reason: z.enum(['named'])
    .describe('named: a source names a country its pin is not in.'),
  askedAt: z.iso.datetime({ offset: true }).describe('When placement first asked it as it stands.'),
  worldViewId: z.number().int().describe('The world view whose leaves the card names.'),
  sources: z.array(z.strictObject({
    scheme: z.enum(CHECK_VALUES.experience_sources.id_scheme),
    externalId: z.string().describe('The id the source knows the place by: "1090", "Q1346856".'),
    countries: z.array(Country),
  })).describe('Each source record that names countries, once per record read.'),
  pin: Leaf.nullable().describe('The leaf its pin is in.'),
  now: z.array(Leaf).describe('The leaves it counts in now, until a curator answers.'),
  choices: z.array(z.strictObject({
    country: Country,
    pinned: z.boolean().describe("Its pin's own leaf is in this country, and keeps it there."),
    leaves: z.array(z.strictObject({ id: z.number().int(), name: z.string(), metres: z.number() }))
      .describe('The leaves it would stand in, nearest first: those within 25 km of its pin, else the nearest.'),
  })).describe('The countries a curator may answer, in the order the card offers them.'),
}).describe('A place whose country placement leaves to a curator (#2135).');
export type BorderQuestion = z.infer<typeof BorderQuestion>;

export const BorderCountriesAnswered = z.strictObject({
  experienceId: z.number().int(),
  countryIds: z.array(z.number().int()),
  regionIds: z.array(z.number().int()).describe('The leaves chosen among a country\'s several.'),
  ...placement.shape,
}).superRefine(placementTogether).describe("A border place's countries stated by a curator.");
export type BorderCountriesAnswered = z.infer<typeof BorderCountriesAnswered>;

export const BorderCountriesTakenBack = z.strictObject({
  experienceId: z.number().int(),
  ...placement.shape,
}).superRefine(placementTogether).describe("A curator's countries taken back: placement asks again.");
export type BorderCountriesTakenBack = z.infer<typeof BorderCountriesTakenBack>;
