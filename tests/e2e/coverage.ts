export const coverageSuite = "全部词条、全部标签正文与基础渲染覆盖";
export const coverageAttachment = "render-coverage";

// Assign expensive entries first, then always fill the lightest batch.
export function balanceCoverage<T>(
  entries: { item: T; weight: number }[],
  limit = 16,
): T[][] {
  const batches = Array.from(
    { length: Math.min(limit, entries.length) },
    () => ({ items: [] as T[], weight: 0 }),
  );
  for (const { item, weight } of [...entries].sort(
    (a, b) => b.weight - a.weight,
  )) {
    const batch = batches.reduce((a, b) => (a.weight <= b.weight ? a : b));
    batch.items.push(item);
    batch.weight += weight;
  }
  return batches.map((batch) => batch.items);
}

export interface CoverageBatch {
  snapshotId: string;
  batchIndex: number;
  batchCount: number;
  entries: number;
  tabs: number;
  textFragments: number;
  errors: string[];
  missing: string[];
}

// A filtered run, failed batch, or mixed snapshot must never claim full coverage.
export function mergeCoverage(batches: CoverageBatch[]) {
  const first = batches[0];
  if (
    !first ||
    batches.length !== first.batchCount ||
    new Set(batches.map((batch) => batch.batchIndex)).size !==
      first.batchCount ||
    batches.some(
      (batch) =>
        batch.snapshotId !== first.snapshotId ||
        batch.batchCount !== first.batchCount ||
        !Number.isInteger(batch.batchIndex) ||
        batch.batchIndex < 0 ||
        batch.batchIndex >= first.batchCount ||
        batch.errors.length > 0 ||
        batch.missing.length > 0,
    )
  )
    return undefined;
  return {
    snapshotId: first.snapshotId,
    entries: batches.reduce((sum, batch) => sum + batch.entries, 0),
    tabs: batches.reduce((sum, batch) => sum + batch.tabs, 0),
    textFragments: batches.reduce((sum, batch) => sum + batch.textFragments, 0),
    errors: [],
    missing: [],
  };
}
