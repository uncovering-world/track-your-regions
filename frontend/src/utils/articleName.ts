/**
 * The title of a place's English article as one more name to choose, or null
 * where it is one of the names already before the curator: "Sagrada Família"
 * beside "Basilica and Expiatory Church of the Holy Family". Case, accents and
 * punctuation make no other name.
 */
export function offeredArticleName(articleName: string | null | undefined, others: readonly unknown[]): string | null {
  if (!articleName) return null;
  const folded = fold(articleName);
  return others.some(other => typeof other === 'string' && fold(other) === folded) ? null : articleName;
}

// An apostrophe goes without a space in its place: "St Peter's" and "St Peters" are one name.
function fold(name: string): string {
  return name.replace(/['’‘ʼʻ`´]/gu, '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
