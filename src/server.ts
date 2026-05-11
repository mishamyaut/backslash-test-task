import express, { type Express } from 'express';

import type { Topology } from './domain/topology';
import { makeErrorMiddleware, type ErrorLogger } from './http/error-middleware';
import { assembleRoutes } from './http/routes';
import { buildCatalog } from './filters/catalog';
import { fromPublicService } from './filters/from-public-service';
import { toDataSink } from './filters/to-data-sink';
import { throughVulnerableNode } from './filters/through-vulnerable-node';
import type { ChainPredicate } from './filters/predicate';

export interface ServerOptions {
  topology: Topology;
  predicates?: ReadonlyArray<ChainPredicate>;
  logger?: ErrorLogger;
}

export const DEFAULT_PREDICATES: ReadonlyArray<ChainPredicate> = [
  fromPublicService,
  toDataSink,
  throughVulnerableNode,
];

export function assembleServer(options: ServerOptions): Express {
  const logger = options.logger ?? console;
  const catalog = buildCatalog(options.predicates ?? DEFAULT_PREDICATES);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use(assembleRoutes(options.topology, catalog));

  app.use((_req, res) => {
    res
      .status(404)
      .json({ error: { errorCode: 'NO_SUCH_ROUTE', message: 'Endpoint not found.' } });
  });

  app.use(makeErrorMiddleware(logger));

  return app;
}
