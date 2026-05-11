import type { Topology } from '../domain/topology';
import type { CallChain } from '../domain/model';

export type PredicateAxis = 'start' | 'end' | 'whole-chain';

export interface ChainPredicate {
  readonly id: string;
  readonly summary: string;
  readonly axis: PredicateAxis;
  evaluate(topology: Topology, chain: CallChain): boolean;
}

export interface PredicateBuckets {
  start: ChainPredicate[];
  end: ChainPredicate[];
  whole: ChainPredicate[];
}
