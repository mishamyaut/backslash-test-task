import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import { LoadError } from '../errors';
import { assembleTopology, type Topology } from '../domain/topology';
import type { ComponentNode, Connection } from '../domain/model';

const FindingSchema = z.object({
  file: z.string(),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  message: z.string(),
  metadata: z.record(z.string()).optional(),
});

const ComponentSchema = z.object({
  name: z.string().min(1),
  kind: z.enum(['service', 'rds', 'sqs']),
  language: z.string().optional(),
  path: z.string().optional(),
  publicExposed: z.boolean().optional().default(false),
  vulnerabilities: z.array(FindingSchema).optional().default([]),
  metadata: z.record(z.string()).optional(),
});

const ConnectionRawSchema = z.object({
  from: z.string().min(1),
  to: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
});

const TopologyFileSchema = z.object({
  nodes: z.array(ComponentSchema).min(1),
  edges: z.array(ConnectionRawSchema),
});

export interface TopologyLoadOutcome {
  topology: Topology;
  danglingTargets: ReadonlyArray<Connection>;
}

export async function readTopologyFile(filePath: string): Promise<TopologyLoadOutcome> {
  const absolute = path.resolve(filePath);

  let raw: unknown;
  try {
    const buffer = await readFile(absolute, 'utf-8');
    raw = JSON.parse(buffer);
  } catch (cause) {
    throw new LoadError(`Could not read topology file at ${absolute}.`, {
      cause: cause instanceof Error ? cause.message : String(cause),
    });
  }

  const validated = TopologyFileSchema.safeParse(raw);
  if (!validated.success) {
    throw new LoadError('Topology file failed schema validation.', {
      issues: validated.error.issues,
    });
  }

  const components: ComponentNode[] = validated.data.nodes.map((n) => ({
    name: n.name,
    category: n.kind,
    exposedPublicly: n.publicExposed,
    findings: n.vulnerabilities,
    ...(n.language !== undefined ? { language: n.language } : {}),
    ...(n.path !== undefined ? { sourcePath: n.path } : {}),
  }));

  const declared = new Set(components.map((c) => c.name));
  const connections: Connection[] = [];
  const dangling: Connection[] = [];

  for (const raw of validated.data.edges) {
    const callees = Array.isArray(raw.to) ? raw.to : [raw.to];
    for (const callee of callees) {
      if (!declared.has(raw.from) || !declared.has(callee)) {
        dangling.push({ caller: raw.from, callee });
        continue;
      }
      connections.push({ caller: raw.from, callee });
    }
  }

  return {
    topology: assembleTopology(components, connections),
    danglingTargets: dangling,
  };
}
