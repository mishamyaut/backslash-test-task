import path from 'node:path';
import request from 'supertest';
import { describe, expect, it, beforeAll } from 'vitest';

import { assembleServer } from '../src/server';
import { readTopologyFile } from '../src/data/topology-reader';

const DATASET = path.resolve(__dirname, '../data/graph.json');

describe('HTTP layer (integration, real dataset)', () => {
  let app: ReturnType<typeof assembleServer>;

  beforeAll(async () => {
    const { topology } = await readTopologyFile(DATASET);
    app = assembleServer({ topology, logger: { error: () => {} } });
  });

  it('GET /api/graph returns the full topology', async () => {
    const res = await request(app).get('/api/graph');
    expect(res.status).toBe(200);
    expect(res.body.meta.totalNodes).toBeGreaterThan(40);
    expect(res.body.meta.totalLinks).toBeGreaterThan(80);
    expect(res.body.nodes[0]).toHaveProperty('id');
    expect(res.body.nodes[0]).toHaveProperty('severity');
    expect(res.body.links[0]).toEqual(expect.objectContaining({ source: expect.any(String), target: expect.any(String) }));
  });

  it('GET /api/graph exposes a precomputed max-severity per node', async () => {
    const res = await request(app).get('/api/graph');
    const nodesById = new Map(
      (res.body.nodes as Array<{ id: string; severity: string }>).map((n) => [n.id, n]),
    );
    expect(nodesById.get('auth-service')?.severity).toBe('medium'); // single medium finding in dataset
    expect(nodesById.get('frontend')?.severity).toBe('none');       // no findings
    for (const n of res.body.nodes as Array<{ severity: string }>) {
      expect(['none', 'low', 'medium', 'high', 'critical']).toContain(n.severity);
    }
  });

  it('GET /api/filters lists every default predicate with axis and summary', async () => {
    const res = await request(app).get('/api/filters');
    expect(res.status).toBe(200);
    const ids = res.body.filters.map((f: { id: string }) => f.id).sort();
    expect(ids).toEqual(['from-public-service', 'through-vulnerable-node', 'to-data-sink']);
    expect(res.body.usage.repeatedForm).toMatch(/\?filter=/);
  });

  it('GET /api/routes (no filters) returns chains that terminate at both data sinks', async () => {
    const res = await request(app).get('/api/routes');
    expect(res.status).toBe(200);
    expect(res.body.routes.length).toBeGreaterThan(0);
    const tails = new Set((res.body.routes as { path: string[] }[]).map((c) => c.path[c.path.length - 1]));
    expect(tails.has('prod-postgresdb')).toBe(true);
    expect(tails.has('prod-sqs')).toBe(true);
  });

  it('from-public-service narrows starts to {frontend, gateway-service}', async () => {
    const res = await request(app).get('/api/routes?filter=from-public-service');
    expect(res.status).toBe(200);
    const heads = new Set((res.body.routes as { path: string[] }[]).map((c) => c.path[0]));
    for (const head of heads) {
      expect(['frontend', 'gateway-service']).toContain(head);
    }
  });

  it('to-data-sink narrows ends to rds/sqs components only', async () => {
    const res = await request(app).get('/api/routes?filter=to-data-sink');
    expect(res.status).toBe(200);
    const tails = new Set(
      (res.body.routes as { path: string[] }[]).map((c) => c.path[c.path.length - 1]),
    );
    for (const tail of tails) {
      expect(['prod-postgresdb', 'prod-sqs']).toContain(tail);
    }
  });

  it('to-data-sink + through-vulnerable-node returns attack-vector chains', async () => {
    // Note about the dataset: combining all three filters
    // (from-public-service + to-data-sink + through-vulnerable-node) yields
    // an empty result — `frontend` has no transitive path to any sink. That
    // is a property of the supplied JSON, not a bug. See README.
    const res = await request(app)
      .get('/api/routes')
      .query({ filter: ['to-data-sink', 'through-vulnerable-node'] });
    expect(res.status).toBe(200);
    expect(res.body.routes.length).toBeGreaterThan(0);
    for (const chain of res.body.routes as { path: string[] }[]) {
      expect(['prod-postgresdb', 'prod-sqs']).toContain(chain.path[chain.path.length - 1]);
      expect(chain.path.some((n) => n === 'auth-service' || n === 'order-service')).toBe(true);
    }
  });

  it('from-public-service + to-data-sink yields zero routes (data isolation)', async () => {
    const res = await request(app)
      .get('/api/routes')
      .query({ filter: ['from-public-service', 'to-data-sink'] });
    expect(res.status).toBe(200);
    expect(res.body.routes).toEqual([]);
    expect(res.body.meta.totalRoutes).toBe(0);
    expect(res.body.meta.filtersApplied).toEqual(['from-public-service', 'to-data-sink']);
  });

  it('accepts comma-separated filter form', async () => {
    const res = await request(app).get('/api/routes?filter=from-public-service,to-data-sink');
    expect(res.status).toBe(200);
    expect(res.body.meta.filtersApplied).toEqual(['from-public-service', 'to-data-sink']);
  });

  it('rejects unknown filter ids with a 400 and a helpful body', async () => {
    const res = await request(app).get('/api/routes?filter=no-such-thing');
    expect(res.status).toBe(400);
    expect(res.body.error.errorCode).toBe('BAD_REQUEST');
    expect(res.body.error.details.unknownFilters).toEqual(['no-such-thing']);
    expect(res.body.error.details.knownFilters).toEqual(
      expect.arrayContaining(['from-public-service', 'to-data-sink', 'through-vulnerable-node']),
    );
  });

  it('returns 404 for unknown endpoints', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.errorCode).toBe('NO_SUCH_ROUTE');
  });

  it('the response subgraph mirrors exactly the components and links used by chains', async () => {
    const res = await request(app).get('/api/routes?filter=from-public-service');
    const usedNodes = new Set<string>();
    const usedLinks = new Set<string>();
    for (const c of res.body.routes as { path: string[] }[]) {
      for (let i = 0; i < c.path.length; i++) {
        const a = c.path[i] as string;
        usedNodes.add(a);
        if (i < c.path.length - 1) usedLinks.add(JSON.stringify([a, c.path[i + 1]]));
      }
    }
    const respNodeIds = new Set((res.body.nodes as { id: string }[]).map((n) => n.id));
    expect(respNodeIds).toEqual(usedNodes);
    expect(res.body.links).toHaveLength(usedLinks.size);
  });
});
