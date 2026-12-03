/**
 * Of the parts named on one point of an edition, the one the cast is called
 * by: the lowest-numbered item (#880, ADR-0145). An order the data carries, so
 * the live reader (`castsOf`, `queries.ts`) and the subset reader (`poolEntity`,
 * `subset/publicArt.ts`) — and two answers of the endpoint — name it alike. Its
 * own module, because each of those readers imports the other.
 */
export function namingPart(parts: readonly string[]): string {
  const number = (qid: string) => Number.parseInt(qid.slice(1), 10);
  return parts.reduce((kept, part) => (
    Number.isFinite(number(part)) && (!Number.isFinite(number(kept)) || number(part) < number(kept)) ? part : kept
  ));
}

/**
 * The key a cast is known by (ADR-0232 decision 4): the id of the coordinate
 * statement it is read from, `Q180887$7aa67150-…` for *Maman*'s cast in Bilbao.
 * Both shapes of a cast stand on one: an edition's coordinate statement
 * qualified with the place it applies to (P625 with P518), and a cast item's
 * own coordinate statement, whose id begins with the cast's item. Not the
 * location statement (P276): it carries no coordinate, and pairs with *Maman*'s
 * coordinates by item for three of four (Roppongi Hills beside Minato). A
 * point stated twice is the lowest of its statements' ids, an order the data
 * carries, so the live and the subset reader key a cast alike.
 */
export function castKey(statements: readonly string[]): string | null {
  return [...statements].sort()[0] ?? null;
}
