import { readSettings } from './settings';
import { readTopologyFile } from './data/topology-reader';
import { assembleServer } from './server';

async function bootstrap(): Promise<void> {
  const settings = readSettings();
  const { topology, danglingTargets } = await readTopologyFile(settings.topologyFile);

  if (danglingTargets.length > 0) {
    console.warn(
      `Topology loaded with ${danglingTargets.length} dangling edge target(s); dropped:`,
      danglingTargets,
    );
  }

  const server = assembleServer({ topology });
  server.listen(settings.httpPort, () => {
    console.log(`graph-query-api listening on http://localhost:${settings.httpPort}`);
    console.log(
      `  components: ${topology.components.length}, connections: ${topology.connections.length}`,
    );
    console.log('  endpoints:  GET /api/graph   GET /api/filters   GET /api/routes');
  });
}

bootstrap().catch((err) => {
  console.error('Bootstrap failed:', err);
  process.exit(1);
});
