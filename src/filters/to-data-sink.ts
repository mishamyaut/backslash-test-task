import type { ComponentType } from '../domain/model';
import type { ChainPredicate } from './predicate';

const TERMINAL_CATEGORIES: ReadonlyArray<ComponentType> = ['rds', 'sqs'];

export const toDataSink: ChainPredicate = {
  id: 'to-data-sink',
  summary: 'Chains that terminate at a data sink (rds or sqs).',
  axis: 'end',
  evaluate(topology, chain) {
    const tail = chain.hops[chain.hops.length - 1];
    if (!tail) return false;
    const component = topology.lookup(tail);
    if (!component) return false;
    return TERMINAL_CATEGORIES.includes(component.category);
  },
};
