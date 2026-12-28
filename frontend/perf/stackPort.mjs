import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));

/** The dev stack's port as compose reads it from the root `.env`, which may map it anywhere. */
export function stackPort() {
  const file = path.resolve(here, '..', '..', '.env');
  const port = fs.existsSync(file) ? parseEnv(fs.readFileSync(file, 'utf8')).FRONTEND_PORT : undefined;
  return port ? { FRONTEND_PORT: port } : {};
}
