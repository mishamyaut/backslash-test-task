import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { assembleTopology } from '../src/domain/topology';
import { readTopologyFile } from '../src/data/topology-reader';
import { LoadError } from '../src/errors';

const SMALL = path.resolve(__dirname, 'fixtures/small-graph.json');
const WITH_TYPO = path.resolve(__dirname, 'fixtures/with-typo.json');
const INVALID = path.resolve(__dirname, 'fixtures/invalid.json');

describe('assembleTopology', () => {
  it('indexes components and successors', () => {
    const t = assembleTopology(
      [
        { name: 'a', category: 'service', exposedPublicly: false, findings: [] },
        { name: 'b', category: 'service', exposedPublicly: false, findings: [] },
      ],
      [{ caller: 'a', callee: 'b' }],
    );

    expect(t.contains('a')).toBe(true);
    expect(t.successorsOf('a')).toEqual(['b']);
    expect(t.successorsOf('b')).toEqual([]);
    expect(t.successorsOf('missing')).toEqual([]);
  });
});

describe('readTopologyFile', () => {
  it('parses both string and array `to` forms and indexes successors', async () => {
    const { topology, danglingTargets } = await readTopologyFile(SMALL);

    expect(topology.components).toHaveLength(7);
    expect(topology.successorsOf('auth')).toEqual(['db']);
    expect([...topology.successorsOf('users')].sort()).toEqual(['db', 'queue']);
    expect(danglingTargets).toEqual([]);
  });

  it('reports edges whose target is not declared in nodes', async () => {
    const { topology, danglingTargets } = await readTopologyFile(WITH_TYPO);
    expect(danglingTargets).toEqual([{ caller: 'a', callee: 'ghost' }]);
    expect(topology.successorsOf('a')).toEqual(['b']);
  });

  it('throws LoadError when the file is missing', async () => {
    await expect(readTopologyFile('./does/not/exist.json')).rejects.toBeInstanceOf(LoadError);
  });

  it('throws LoadError on schema violation', async () => {
    await expect(readTopologyFile(INVALID)).rejects.toBeInstanceOf(LoadError);
  });
});
