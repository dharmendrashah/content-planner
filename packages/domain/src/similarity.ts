export const cosine = (a: readonly number[], b: readonly number[]): number => {
  if (a.length !== b.length) throw new Error(`Vector length mismatch: ${a.length} vs ${b.length}`);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
};

export const isTooSimilar = (
  vector: readonly number[],
  references: readonly (readonly number[])[],
  threshold: number,
): boolean => references.some((ref) => cosine(vector, ref) > threshold);

export const dedupeBySimilarity = <T>(
  items: readonly T[],
  vectorOf: (item: T) => readonly number[],
  threshold: number,
): T[] => {
  const kept: T[] = [];
  const keptVectors: (readonly number[])[] = [];
  for (const item of items) {
    const vector = vectorOf(item);
    if (isTooSimilar(vector, keptVectors, threshold)) continue;
    kept.push(item);
    keptVectors.push(vector);
  }
  return kept;
};
