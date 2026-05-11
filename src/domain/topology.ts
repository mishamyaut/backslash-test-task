import type { ComponentNode, Connection } from './model';

export interface Topology {
  readonly components: ReadonlyArray<ComponentNode>;
  readonly connections: ReadonlyArray<Connection>;
  lookup(name: string): ComponentNode | undefined;
  contains(name: string): boolean;
  successorsOf(name: string): ReadonlyArray<string>;
}

export function assembleTopology(
  components: ReadonlyArray<ComponentNode>,
  connections: ReadonlyArray<Connection>,
): Topology {
  const byName = new Map<string, ComponentNode>();
  for (const c of components) byName.set(c.name, c);

  const fanout = new Map<string, string[]>();
  for (const c of components) fanout.set(c.name, []);
  for (const link of connections) {
    const bucket = fanout.get(link.caller);
    if (bucket) bucket.push(link.callee);
  }

  return {
    components,
    connections,
    lookup: (name) => byName.get(name),
    contains: (name) => byName.has(name),
    successorsOf: (name) => fanout.get(name) ?? [],
  };
}
