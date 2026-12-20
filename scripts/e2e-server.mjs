import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from '../backend/node_modules/pg/lib/index.js';
import { getMigrationDbConfig, runMigrations } from '../backend/src/db/migrate.js';
import { runSeed } from '../backend/src/db/seed.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config=getMigrationDbConfig('test');
if(process.env.NODE_ENV!=='test' || !/^lucid_e2e(?:_firefox|_webkit)?$/.test(config.database) || !['localhost','127.0.0.1','::1'].includes(config.host)) throw new Error('E2E only runs on isolated local lucid_e2e databases.');
const apiPort=Number(process.env.LUCID_E2E_API_PORT || '4101');
if(![4101,4102,4103].includes(apiPort)) throw new Error('Invalid E2E API port.');
const dbName=pg.escapeIdentifier(config.database);
const owner=new pg.Client({...config,database:'postgres'});await owner.connect();
try{
  await owner.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await owner.query(`CREATE DATABASE ${dbName}`);
}finally{await owner.end();}
await runMigrations({target:'test'});await runSeed({target:'test'});
execFileSync(process.execPath,[path.join(repoRoot,'backend/src/db/seedDemoOps.js')],{cwd:repoRoot,env:process.env,stdio:'pipe'});
const {createApp}=await import('../backend/src/app.js');
const {closePool}=await import('../backend/src/config/db.js');
const server=createApp().listen(apiPort,'127.0.0.1',()=>console.log(`[E2E] local ${config.database} API ready on ${apiPort}`));
const stop=()=>server.close(async()=>{await closePool();process.exit(0);});
process.on('SIGINT',stop);process.on('SIGTERM',stop);
