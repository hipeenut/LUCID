import pg from 'pg';
import { getMigrationDbConfig } from '../../src/db/migrate.js';

export function testOwnerClient() {
  const config = getMigrationDbConfig('test');
  if (
    process.env.NODE_ENV !== 'test' ||
    !/^lucid_(test|e2e|fresh|restore)(_|$)/.test(config.database) ||
    !['localhost', '127.0.0.1', '::1'].includes(config.host)
  ) {
    throw new Error('Test owner connection requires an explicitly named local test database.');
  }
  return new pg.Client(config);
}
