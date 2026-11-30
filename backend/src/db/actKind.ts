/**
 * The kind an act of the curation log was about (#956, #863). An act about a
 * place's membership in a kind logs the kind itself (`kind_id`), so the kind
 * stays named after a merge or a separation moved or removed the membership.
 * Null where the act names none.
 */
export function actKindNameSql(log: string): string {
  return `(SELECT k.name FROM experience_kinds k WHERE k.id = ${log}.kind_id)`;
}
