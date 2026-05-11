# Graph Query API

A small TypeScript / Express service that loads the supplied microservice
call-graph JSON file and exposes a RESTful query API on top of it.

## Run

```bash
npm install
npm run dev          # http://localhost:3000
npm test             # 31 unit + integration tests
```

Defaults are fine; override with env vars if needed:

| Variable     | Default              | Purpose                          |
| ------------ | -------------------- | -------------------------------- |
| `PORT`       | `3000`               | HTTP port                        |
| `GRAPH_FILE` | `./data/graph.json`  | Path to the topology JSON file   |

Production build: `npm run build && npm start`.

## Endpoints

| Method | Path            | Description                                                  |
| ------ | --------------- | ------------------------------------------------------------ |
| GET    | `/api/graph`    | Full topology (`nodes`, `links`, counts) — D3-shaped         |
| GET    | `/api/filters`  | Self-describing list of available filters                    |
| GET    | `/api/routes`   | Call chains matching the requested filters + their subgraph  |

Filters are passed by id, AND-combined, in either form:

```
/api/routes?filter=from-public-service&filter=to-data-sink
/api/routes?filter=from-public-service,to-data-sink
```

Three built-in filters (also listed by `GET /api/filters`):

- `from-public-service` — chain starts at a publicly-exposed component
- `to-data-sink` — chain ends at a sink (`rds` or `sqs`)
- `through-vulnerable-node` — chain visits at least one component with a security finding

## Planned solution

The service is a three-layer pipeline:

```
HTTP layer  →  Filter catalog  →  Domain (topology + chain enumerator)
                                      ▲
                                      │
                                 Data loader (one-shot at boot)
```

The data loader reads and validates the JSON file once at startup with a
`zod` schema, normalises the edge `to` field (string *or* array), drops
edges whose target is not declared in `nodes`, and builds an immutable
`Topology` value. The HTTP layer reads from that value for every request.

A **call chain** is defined precisely: a simple path (no repeated
component) ending at a component with out-degree zero — i.e. a true
terminal in the call graph. Length ≥ 2.

Filters are modelled as `ChainPredicate`s with an `axis` field
(`start` / `end` / `whole-chain`). The enumerator uses the axis to push
cheap predicates into the DFS:

- `start` predicates prune DFS roots (`from-public-service` cuts 46 roots
  to 2).
- `end` predicates gate emission at a terminal.
- `whole-chain` predicates run as a post-filter on the materialised chain.

Adding a new filter is one module that exports a `ChainPredicate` plus one
line in `src/server.ts`. The interface is small enough to fit inline:

```ts
// src/filters/<my-filter>.ts
import type { ChainPredicate } from './predicate';

export const myFilter: ChainPredicate = {
  id: 'my-filter',                          // appears in ?filter=<id>
  summary: 'What this filter selects.',
  axis: 'start' | 'end' | 'whole-chain',    // chosen for pushdown
  evaluate(topology, chain) { /* ... */ },
};
```

Register it in `DEFAULT_PREDICATES` in `src/server.ts` and it is
immediately discoverable via `GET /api/filters`, so a UI client can
render the new control without redeploying.

## Frontend rendering

The client renders the graph with [**D3.js**](https://d3js.org/)
(`d3-force`). The API returns nodes and links in the exact shape
`d3-force` consumes, so `forceSimulation` / `forceLink` accept the
payload directly — no client-side adapter:

```jsonc
{
  "nodes": [
    {
      "id": "auth-service",            // forceLink().id reads this
      "category": "service",           // "service" | "rds" | "sqs"
      "language": "java",              // optional
      "sourcePath": "...",             // optional
      "exposedPublicly": false,
      "severity": "medium",            // max of findings[*].severity, or "none"
      "findings": [ /* full SecurityFinding[] for tooltips */ ]
    }
  ],
  "links": [{ "source": "auth-service", "target": "user-service" }],
  // /api/routes only:
  "routes": [{ "path": ["frontend", "auth-service", "user-service"] }],
  "meta": { "totalNodes": 0, "totalLinks": 0, "totalRoutes": 0, "filtersApplied": [] }
}
```

`severity` is precomputed server-side (`'none' | 'low' | 'medium' |
'high' | 'critical'`) so the client can drive node fill directly from
that field without iterating `findings`. The full `findings` array is
kept for tooltips / drill-down.

**One D3 gotcha to be aware of:** `forceLink` mutates the `links` array
in place, replacing the string `source` / `target` with node-object
references after the first tick. If the client caches or re-serialises
the response, pass a clone to the simulation:
`forceLink(structuredClone(res.links))`.

## Decisions, and why

1. **Define "call chain" up front.** Without a precise definition,
   "filter the routes" is hand-waving. Ending at out-degree-zero rules
   out "stuck in a cycle wall" pseudo-routes and keeps the result set
   finite and meaningful.
2. **Split filters by axis (`start` / `end` / `whole-chain`).** Lets the
   engine push the cheap predicates down and keeps the post-filter
   honest about what it actually needs (the whole chain).
3. **Composition root in `assembleServer()`, no singletons.** The
   topology and catalog are constructed once and injected; tests can
   compose alternative filter sets without monkey-patching globals.
4. **No "service" wrapper around the topology and no repository
   abstraction.** One in-memory data source, one immutable value — both
   abstractions would be ceremony with a single implementation.
5. **Zod for input validation.** Parsed once at load; the rest of the
   code can trust its types. The same schema also normalises the
   string-vs-array `to` form.
6. **Drop and report dangling edge targets at load.** Surfaces data
   typos on startup instead of producing chains naming components that
   are not in the response.
7. **Subgraph projection in `/api/routes`.** Clients get a self-contained
   `{nodes, links, routes}` payload they can drop straight into
   `d3-force` (see "Frontend rendering" above).
8. **Typed errors with HTTP translation in one middleware.** Domain code
   never imports Express; the middleware is the single place that maps
   `ApiError` subclasses to HTTP status + JSON body.
9. **Minimum viable dependencies.** Runtime: `express`, `zod`, `dotenv`.
   Dev: `vitest`, `supertest`, `tsx`, `typescript`. Nothing else.

## Assumptions

- **The graph fits in memory** and the data file is static; reload-on-
  change is out of scope.
- **Filters AND-combine** when multiple are passed — the natural reading
  of "routes that A and end in B".
- **`sqs` is also a sink.** The assignment says "Sink (rds/sql)"; the
  dataset uses kinds `rds` and `sqs`. Both are external persistence
  boundaries, so both are treated as sinks.
- **A chain is at least 2 components long.** Length-1 paths from an
  isolated node (e.g. `gateway-service`) carry no information.
- **Cycles can exist** and the engine must be safe against them (the
  supplied data is DAG-shaped, but the engine doesn't rely on it).
- **`vulnerabilities` is treated as an unweighted any-finding flag.**
  The filter `through-vulnerable-node` doesn't reason about severity;
  ranking by CVSS or CWE family would be a follow-up.

## Notes on the supplied dataset

Two observations worth flagging — they affect what queries return but
are properties of the input, not bugs:

- **`frontend` is isolated from the sinks.** Its outgoing path never
  transitively reaches `prod-postgresdb` or `prod-sqs`, so
  `?filter=from-public-service&filter=to-data-sink` correctly returns
  zero routes. The assignment's architecture diagram shows the gateway
  connected to many services; the JSON file omits those edges.
- **`assurance-service`** appears as an edge target but is not declared
  as a node. The loader logs the dangling reference and drops the edge.

Both are pinned by integration tests so they can't silently break later.

## Limitations

- Path enumeration is exponential in the worst case; for the supplied
  data this is sub-5 ms, but a denser cyclic graph would need a length
  cap and `?limit=`.
- No pagination, no auth, no rate limiting.
- Filters take no parameters; the id *is* the filter. Parameterised
  filters (`?filter=has-kind:rds`) are a small extension to the query
  parser and the `ChainPredicate` interface.
