import { BadRequestError } from '../errors';
import type { ChainPredicate, PredicateBuckets } from './predicate';

export interface PredicateCatalog {
  describe(): ReadonlyArray<{ id: string; summary: string; axis: string }>;
  resolve(requestedIds: ReadonlyArray<string>): PredicateBuckets;
}

export function buildCatalog(predicates: ReadonlyArray<ChainPredicate>): PredicateCatalog {
  const index = new Map<string, ChainPredicate>();
  for (const p of predicates) {
    if (index.has(p.id)) throw new Error(`Duplicate predicate id: ${p.id}`);
    index.set(p.id, p);
  }

  return {
    describe() {
      return [...index.values()].map((p) => ({
        id: p.id,
        summary: p.summary,
        axis: p.axis,
      }));
    },
    resolve(requestedIds) {
      const unknown: string[] = [];
      const buckets: PredicateBuckets = { start: [], end: [], whole: [] };
      const seen = new Set<string>();

      for (const id of requestedIds) {
        if (seen.has(id)) continue;
        seen.add(id);

        const predicate = index.get(id);
        if (!predicate) {
          unknown.push(id);
          continue;
        }
        if (predicate.axis === 'whole-chain') buckets.whole.push(predicate);
        else buckets[predicate.axis].push(predicate);
      }

      if (unknown.length > 0) {
        throw new BadRequestError('Unknown filter id(s) supplied.', {
          unknownFilters: unknown,
          knownFilters: [...index.keys()],
        });
      }
      return buckets;
    },
  };
}
