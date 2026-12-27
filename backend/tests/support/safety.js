import { env } from '../../src/config/env.js';
import { getMigrationDbConfig } from '../../src/db/migrate.js';

const migration = getMigrationDbConfig('test');
for (const config of [env.db, migration]) {
  if (
    !env.isTest ||
    !/^lucid_(test|e2e|fresh|restore)(_|$)/.test(config.database) ||
    !['localhost', '127.0.0.1', '::1'].includes(config.host)
  ) {
    throw new Error('Refusing test writes outside explicitly named local test databases.');
  }
}
if (env.db.database !== migration.database)
  throw new Error('API and migration test databases must match.');
