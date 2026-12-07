import MiniSearch from "minisearch";
import type { SearchRecord } from "../shared/types.ts";
import { indexOptions } from "../shared/search.ts";

// MiniSearch scans sibling edges when rebuilding its radix tree. Thousands of
// distinct Chinese initials make the root expensive to scan. Bucket non-ASCII
// terms by their first UTF-16 high byte to bound that fan-out. These terms use
// exact matching in queryOptions. Leave ASCII initials unchanged so English and
// numeric prefixes (including "c" matching "café") retain their original scores.
// This only changes the in-memory tree; stored snapshots remain compatible.
function bucketTerm(term: string) {
  return !term || term.charCodeAt(0) < 128
    ? term
    : "~" + (term.charCodeAt(0) >>> 8).toString(16).padStart(2, "0") + term;
}

export function loadSearchIndex(
  serialized: ReturnType<MiniSearch<SearchRecord>["toJSON"]>,
) {
  return MiniSearch.loadJS<SearchRecord>(
    {
      ...serialized,
      index: serialized.index.map(([term, fields]) => [
        bucketTerm(term),
        fields,
      ]),
    },
    { ...indexOptions, processTerm: bucketTerm },
  );
}
