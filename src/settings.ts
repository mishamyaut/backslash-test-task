import 'dotenv/config';
import { z } from 'zod';

const SettingsSchema = z.object({
  httpPort: z.coerce.number().int().min(1).max(65535).default(3000),
  topologyFile: z.string().min(1).default('./data/graph.json'),
  logLevel: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
});

export type Settings = z.infer<typeof SettingsSchema>;

export function readSettings(env: NodeJS.ProcessEnv = process.env): Settings {
  return SettingsSchema.parse({
    httpPort: env.PORT,
    topologyFile: env.GRAPH_FILE,
    logLevel: env.LOG_LEVEL,
  });
}
