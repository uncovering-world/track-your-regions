/**
 * The field registry a gold file is written against (#3176), read from the JSON
 * `scripts/gold-registry.mjs` writes out of the target model's snapshot. The
 * backend compiles only its own `src/`, so it reads that file, never the
 * snapshot itself.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const domainSchema = z.object({
  codes: z.array(z.string()).optional(),
  min: z.number().optional(),
  integer: z.literal(true).optional(),
  geometry: z.array(z.string()).optional(),
  pattern: z.string().optional(),
  kindTypes: z.literal(true).optional(),
  kindKey: z.number().optional(),
  trimmed: z.literal(true).optional(),
  textMatches: z.array(z.string()).optional(),
  textRefuses: z.array(z.string()).optional(),
  freeRole: z.number().optional(),
  rolePattern: z.string().optional(),
  roles: z.array(z.string().nullable()).optional(),
  ordinalRoles: z.array(z.string()).optional(),
  monthsRoles: z.array(z.string().nullable()).optional(),
  reasons: z.array(z.string()).optional(),
  readings: z.string().optional(),
  unnamedEnd: z.literal(true).optional(),
});

const fieldSchema = z.object({
  datatype: z.enum(['text', 'code', 'number', 'place', 'work', 'item', 'geometry', 'picture', 'url', 'country', 'region', 'concept', 'none']),
  scope: z.enum(['place', 'work', 'any', 'membership', 'place_or_kind', 'any_or_kind', 'work_in_kind']),
  many: z.boolean(),
  timed: z.boolean(),
  roleIsKey: z.literal(true).optional(),
  domain: domainSchema.optional(),
  goldClass: z.enum(['strict', 'acceptable', 'machinery']),
});

const registrySchema = z.object({
  source: z.string(),
  seasonWindow: z.string(),
  fields: z.record(z.string(), fieldSchema),
});

export type GoldField = z.infer<typeof fieldSchema>;
export type GoldRegistry = z.infer<typeof registrySchema>;

/** The registry JSON beside the gold files, held to the shape this module reads. */
export function readGoldRegistry(goldDir: string): GoldRegistry {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the gold folder of the repository, a name this module spells
  return registrySchema.parse(JSON.parse(readFileSync(join(goldDir, 'registry.generated.json'), 'utf8')));
}
