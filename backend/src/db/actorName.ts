/**
 * The name shown for whoever took an act: the one place that turns an act's
 * account into it (ADR-0225, #1176). An act outlives its account, whose
 * columns are then null, so an act a curator took with no account behind it is
 * worded as a deleted account's, while the catalogue's own names no one.
 */

import { DELETED_ACCOUNT } from '@tyr/shared/curationLog';

/**
 * The name as SQL: the account's own, null where they gave none, or that the
 * account is deleted. `acted` is a boolean that says a curator or an admin took
 * the act (`cl.actor = 'curator'`, `x.decided_at IS NOT NULL`), never whether
 * one is named; `user` is the alias of `users`, joined with LEFT JOIN, since an
 * inner join would drop the act with its account.
 */
export const actorNameSql = (acted: string, user = 'u'): string =>
  `CASE WHEN ${user}.id IS NOT NULL THEN ${user}.display_name WHEN ${acted} THEN '${DELETED_ACCOUNT}' END`;
