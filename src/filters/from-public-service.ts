import type { ChainPredicate } from './predicate';

export const fromPublicService: ChainPredicate = {
  id: 'from-public-service',
  summary: 'Chains that begin at a publicly exposed component.',
  axis: 'start',
  evaluate(topology, chain) {
    const head = chain.hops[0];
    if (!head) return false;
    return topology.lookup(head)?.exposedPublicly === true;
  },
};
