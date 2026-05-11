import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { readTopologyFile } from '../src/data/topology-reader';
import { buildCatalog } from '../src/filters/catalog';
import { fromPublicService } from '../src/filters/from-public-service';
import { toDataSink } from '../src/filters/to-data-sink';
import { throughVulnerableNode } from '../src/filters/through-vulnerable-node';
import { BadRequestError } from '../src/errors';

const SMALL = path.resolve(__dirname, 'fixtures/small-graph.json');

describe('individual predicates', () => {
  it('fromPublicService accepts only publicly-exposed start components', async () => {
    const { topology } = await readTopologyFile(SMALL);
    expect(fromPublicService.evaluate(topology, { hops: ['frontend'] })).toBe(true);
    expect(fromPublicService.evaluate(topology, { hops: ['api'] })).toBe(false);
    expect(fromPublicService.evaluate(topology, { hops: [] })).toBe(false);
  });

  it('toDataSink accepts only rds/sqs terminals', async () => {
    const { topology } = await readTopologyFile(SMALL);
    expect(toDataSink.evaluate(topology, { hops: ['x', 'db'] })).toBe(true);
    expect(toDataSink.evaluate(topology, { hops: ['x', 'queue'] })).toBe(true);
    expect(toDataSink.evaluate(topology, { hops: ['x', 'api'] })).toBe(false);
  });

  it('throughVulnerableNode matches if any hop is vulnerable', async () => {
    const { topology } = await readTopologyFile(SMALL);
    expect(throughVulnerableNode.evaluate(topology, { hops: ['frontend', 'api'] })).toBe(false);
    expect(throughVulnerableNode.evaluate(topology, { hops: ['frontend', 'api', 'auth'] })).toBe(
      true,
    );
  });
});

describe('buildCatalog', () => {
  const catalog = buildCatalog([fromPublicService, toDataSink, throughVulnerableNode]);

  it('describes registered predicates with axis and summary', () => {
    const described = catalog.describe();
    expect(described).toHaveLength(3);
    expect(described.map((d) => d.id).sort()).toEqual(
      ['from-public-service', 'through-vulnerable-node', 'to-data-sink'].sort(),
    );
  });

  it('partitions resolved ids by axis', () => {
    const buckets = catalog.resolve([
      'from-public-service',
      'to-data-sink',
      'through-vulnerable-node',
    ]);
    expect(buckets.start.map((p) => p.id)).toEqual(['from-public-service']);
    expect(buckets.end.map((p) => p.id)).toEqual(['to-data-sink']);
    expect(buckets.whole.map((p) => p.id)).toEqual(['through-vulnerable-node']);
  });

  it('de-duplicates repeated ids', () => {
    const buckets = catalog.resolve(['from-public-service', 'from-public-service']);
    expect(buckets.start).toHaveLength(1);
  });

  it('rejects unknown ids with BadRequestError carrying known and unknown lists', () => {
    try {
      catalog.resolve(['from-public-service', 'nonsense']);
      throw new Error('expected throw');
    } catch (err) {
      expect(err).toBeInstanceOf(BadRequestError);
      const e = err as BadRequestError;
      expect(e.httpStatus).toBe(400);
      expect(e.extra).toMatchObject({
        unknownFilters: ['nonsense'],
        knownFilters: expect.arrayContaining(['from-public-service']),
      });
    }
  });

  it('rejects duplicate registration at composition time', () => {
    expect(() => buildCatalog([fromPublicService, fromPublicService])).toThrow(
      /Duplicate predicate id/,
    );
  });
});
