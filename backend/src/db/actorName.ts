/**
 * The name shown for whoever took an act: the one place that turns an act's
 * account into it (ADR-0225, #1176). An act outlives its account, whose
 * columns are then null, so an act a curator took with no account behind it is
 * worded as a deleted account's, while the catalogue's own names no one. An
 * account its owner asked to delete reads so from that moment, though its row
 * stands for 14 days more (ADR-0282).
 */

import { DELETED_ACCOUNT } from '@tyr/shared/curationLog';

/**
 * The name as SQL: the account's own, null where they gave none, or that the
 * account is deleted or waits to be. `acted` is a boolean that says a curator or an admin took
 * the act (`cl.actor = 'curator'`, `x.decided_at IS NOT NULL`), never whether
 * one is named; `user` is the alias of `users`, joined with LEFT JOIN, since an
 * inner join would drop the act with its account.
 */
export const actorNameSql = (acted: string, user = 'u'): string =>
  `CASE WHEN ${user}.id IS NOT NULL AND ${user}.deletion_requested_at IS NULL THEN ${user}.display_name WHEN ${acted} THEN '${DELETED_ACCOUNT}' END`;

/** The id beside that name: null for an account that waits to be erased, as it is once the account is gone. `column` names the account, `user` its joined row. */
export const actorIdSql = (column: string, user = 'u'): string =>
  `CASE WHEN ${user}.deletion_requested_at IS NULL THEN ${column} END`;
