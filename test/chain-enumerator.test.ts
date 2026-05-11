import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { enumerateCallChains } from '../src/domain/chain-enumerator';
import { readTopologyFile } from '../src/data/topology-reader';
import { fromPublicService } from '../src/filters/from-public-service';
import { toDataSink } from '../src/filters/to-data-sink';
import { throughVulnerableNode } from '../src/filters/through-vulnerable-node';

const SMALL = path.resolve(__dirname, 'fixtures/small-graph.json');
const NO_PREDICATES = { start: [], end: [], whole: [] };

function asLines(chains: { hops: string[] }[]): string[] {
  return chains.map((c) => c.hops.join(' -> ')).sort();
}

describe('enumerateCallChains', () => {
  it('emits every simple chain ending at a terminal, length >= 2', async () => {
    const { topology } = await readTopologyFile(SMALL);
    const chains = enumerateCallChains(topology, NO_PREDICATES);

    expect(asLines(chains)).toEqual([
      'api -> auth -> db',
      'api -> users -> db',
      'auth -> db',
      'frontend -> api -> auth -> db',
      'frontend -> api -> users -> db',
      'queue -> users -> db',
      'users -> db',
    ]);
  });

  it('never emits a chain that ended only because cycle-avoidance blocked it', async () => {
    const { topology } = await readTopologyFile(SMALL);
    const chains = enumerateCallChains(topology, NO_PREDICATES);
    expect(chains.every((c) => c.hops[c.hops.length - 1] !== 'queue')).toBe(true);
  });

  it('start-axis predicate prunes DFS roots', async () => {
    const { topology } = await readTopologyFile(SMALL);
    const chains = enumerateCallChains(topology, {
      start: [fromPublicService],
      end: [],
      whole: [],
    });
    expect(chains.every((c) => c.hops[0] === 'frontend')).toBe(true);
    expect(chains).toHaveLength(2);
  });

  it('end-axis predicate gates emission at the terminal', async () => {
    const { topology } = await readTopologyFile(SMALL);
    const chains = enumerateCallChains(topology, {
      start: [],
      end: [toDataSink],
      whole: [],
    });
    expect(chains).toHaveLength(7);
    expect(chains.every((c) => c.hops[c.hops.length - 1] === 'db')).toBe(true);
  });

  it('whole-chain predicate rejects chains with no vulnerable component', async () => {
    const { topology } = await readTopologyFile(SMALL);
    const chains = enumerateCallChains(topology, {
      start: [],
      end: [],
      whole: [throughVulnerableNode],
    });
    expect(chains.every((c) => c.hops.includes('auth'))).toBe(true);
    expect(asLines(chains)).toEqual([
      'api -> auth -> db',
      'auth -> db',
      'frontend -> api -> auth -> db',
    ]);
  });

  it('AND-combines predicates across all three axes', async () => {
    const { topology } = await readTopologyFile(SMALL);
    const chains = enumerateCallChains(topology, {
      start: [fromPublicService],
      end: [toDataSink],
      whole: [throughVulnerableNode],
    });
    expect(asLines(chains)).toEqual(['frontend -> api -> auth -> db']);
  });
});
