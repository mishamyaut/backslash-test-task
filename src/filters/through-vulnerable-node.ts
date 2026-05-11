import type { ChainPredicate } from './predicate';

export const throughVulnerableNode: ChainPredicate = {
  id: 'through-vulnerable-node',
  summary: 'Chains that visit at least one component with a security finding.',
  axis: 'whole-chain',
  evaluate(topology, chain) {
    for (const name of chain.hops) {
      const component = topology.lookup(name);
      if (component && component.findings.length > 0) return true;
    }
    return false;
  },
};
