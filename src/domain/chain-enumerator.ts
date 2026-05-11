import type { Topology } from './topology';
import type { CallChain } from './model';
import type { ChainPredicate, PredicateBuckets } from '../filters/predicate';

export function enumerateCallChains(
  topology: Topology,
  predicates: PredicateBuckets,
): CallChain[] {
  const out: CallChain[] = [];

  for (const root of topology.components) {
    const seed: CallChain = { hops: [root.name] };
    if (!matchesAll(predicates.start, topology, seed)) continue;

    descend(topology, root.name, [root.name], new Set([root.name]), predicates, out);
  }

  return out;
}

function descend(
  topology: Topology,
  cursor: string,
  trail: string[],
  seen: Set<string>,
  predicates: PredicateBuckets,
  sink: CallChain[],
): void {
  const successors = topology.successorsOf(cursor);

  if (successors.length === 0) {
    if (trail.length < 2) return;
    const candidate: CallChain = { hops: [...trail] };
    if (
      matchesAll(predicates.end, topology, candidate) &&
      matchesAll(predicates.whole, topology, candidate)
    ) {
      sink.push(candidate);
    }
    return;
  }

  for (const next of successors) {
    if (seen.has(next)) continue;
    seen.add(next);
    trail.push(next);
    descend(topology, next, trail, seen, predicates, sink);
    trail.pop();
    seen.delete(next);
  }
}

function matchesAll(
  predicates: ReadonlyArray<ChainPredicate>,
  topology: Topology,
  chain: CallChain,
): boolean {
  for (const p of predicates) {
    if (!p.evaluate(topology, chain)) return false;
  }
  return true;
}
