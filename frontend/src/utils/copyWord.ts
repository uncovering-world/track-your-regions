/** What a copy of a work made from one matrix is called (#1733): a print's impression, a bronze's cast. */
export const copyWord = (type: string | null | undefined): string => {
  if (/cast|bronze|sculpt|statue/i.test(type ?? '')) return 'cast';
  return /print|engraving|etching|woodcut|lithograph|mezzotint|aquatint|drypoint/i.test(type ?? '') ? 'impression' : 'copy';
};
