import { Router } from 'express';
import { z } from 'zod';

import type { Topology } from '../domain/topology';
import { enumerateCallChains } from '../domain/chain-enumerator';
import type { Connection, ComponentNode } from '../domain/model';
import type { PredicateCatalog } from '../filters/catalog';

type NodeSeverity = 'none' | 'low' | 'medium' | 'high' | 'critical';

const SEVERITY_RANK: Record<NodeSeverity, number> = {
  none: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

interface D3Node {
  id: string;
  category: ComponentNode['category'];
  language?: string;
  sourcePath?: string;
  exposedPublicly: boolean;
  severity: NodeSeverity;
  findings: ComponentNode['findings'];
}

interface D3Link {
  source: string;
  target: string;
}

function maxSeverity(findings: ComponentNode['findings']): NodeSeverity {
  let worst: NodeSeverity = 'none';
  for (const f of findings) {
    if (SEVERITY_RANK[f.severity] > SEVERITY_RANK[worst]) worst = f.severity;
  }
  return worst;
}

function toD3Node(c: ComponentNode): D3Node {
  return {
    id: c.name,
    category: c.category,
    ...(c.language !== undefined ? { language: c.language } : {}),
    ...(c.sourcePath !== undefined ? { sourcePath: c.sourcePath } : {}),
    exposedPublicly: c.exposedPublicly,
    severity: maxSeverity(c.findings),
    findings: c.findings,
  };
}

const FilterQuerySchema = z.object({
  filter: z.union([z.string(), z.array(z.string())]).optional(),
});

function extractFilterIds(rawValue: unknown): string[] {
  const parsed = FilterQuerySchema.parse({ filter: rawValue });
  if (parsed.filter === undefined) return [];
  const raw = Array.isArray(parsed.filter) ? parsed.filter : [parsed.filter];
  return raw
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function assembleRoutes(topology: Topology, catalog: PredicateCatalog): Router {
  const router = Router();

  router.get('/api/filters', (_req, res) => {
    res.json({
      filters: catalog.describe(),
      usage: {
        repeatedForm: '/api/routes?filter=<id>&filter=<id>',
        commaForm: '/api/routes?filter=<id>,<id>',
        combination: 'Multiple filters are combined with logical AND.',
      },
    });
  });

  router.get('/api/graph', (_req, res) => {
    res.json({
      nodes: topology.components.map(toD3Node),
      links: topology.connections.map((c) => ({ source: c.caller, target: c.callee })),
      meta: {
        totalNodes: topology.components.length,
        totalLinks: topology.connections.length,
      },
    });
  });

  router.get('/api/routes', (req, res, next) => {
    try {
      const ids = extractFilterIds(req.query.filter);
      const buckets = catalog.resolve(ids);
      const chains = enumerateCallChains(topology, buckets);
      const sub = projectSubgraph(topology, chains.map((c) => c.hops));

      res.json({
        nodes: sub.nodes,
        links: sub.links,
        routes: chains.map((c) => ({ path: c.hops })),
        meta: {
          totalNodes: sub.nodes.length,
          totalLinks: sub.links.length,
          totalRoutes: chains.length,
          filtersApplied: ids,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

interface SubgraphProjection {
  nodes: D3Node[];
  links: D3Link[];
}

function projectSubgraph(
  topology: Topology,
  trails: ReadonlyArray<ReadonlyArray<string>>,
): SubgraphProjection {
  const usedNodeNames = new Set<string>();
  const usedLinks = new Map<string, D3Link>();

  for (const trail of trails) {
    for (let i = 0; i < trail.length; i++) {
      const name = trail[i];
      if (name !== undefined) usedNodeNames.add(name);
      if (i < trail.length - 1) {
        const source = trail[i];
        const target = trail[i + 1];
        if (source && target) {
          const key = JSON.stringify([source, target]);
          if (!usedLinks.has(key)) usedLinks.set(key, { source, target });
        }
      }
    }
  }

  const nodes: D3Node[] = [];
  for (const name of usedNodeNames) {
    const c = topology.lookup(name);
    if (c) nodes.push(toD3Node(c));
  }

  return { nodes, links: [...usedLinks.values()] };
}

export { Connection };
