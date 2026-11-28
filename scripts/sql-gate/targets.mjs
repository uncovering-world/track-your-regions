import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What the SQL gates read (#2654, ADR-0226 decision 5): the schema an area slice writes, and
 * nothing older.
 *
 * A slice writes its area's schema as a domain file of its own in db/init/, which initdb,
 * `npm run db:create` and the migration gate load after the legacy file, by name. The legacy
 * file, 01-schema.sql, is what the slices delete area by area; measured on 2026-11-23 it held
 * 125 functions, ten of them over a limit, and gating it would need the allowlist the rules
 * refuse, so the gates leave it out by name. The migrations written against the domain files
 * are numbered from FIRST_TARGET_MIGRATION on; every older one was written against the legacy
 * file and is left out with it.
 */
export const LEGACY_SCHEMA = '01-schema.sql';
export const FIRST_TARGET_MIGRATION = 269;

const sqlFiles = (root, dir) => readdirSync(join(root, dir)).filter((name) => name.endsWith('.sql')).sort();

/** The domain files of db/init/, in the order initdb applies them: every .sql file but the legacy one. */
export function domainFiles(root, dir = 'db/init') {
  return sqlFiles(root, dir).filter((name) => name !== LEGACY_SCHEMA).map((name) => join(dir, name));
}

/** The migrations written against the domain files: NNN-slug.sql with NNN at FIRST_TARGET_MIGRATION or above. */
export function targetMigrations(root, dir = 'db/migrations') {
  return sqlFiles(root, dir)
    .filter((name) => Number(/^(\d+)-/.exec(name)?.[1] ?? -1) >= FIRST_TARGET_MIGRATION)
    .map((name) => join(dir, name));
}

/** Every file the gates read, repository-relative. */
export const targetFiles = (root) => [...domainFiles(root), ...targetMigrations(root)];
