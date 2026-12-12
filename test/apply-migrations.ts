import { applyD1Migrations } from 'cloudflare:test';
import { env } from 'cloudflare:workers';

// Every test file starts from the schema in migrations/ and migrations-planner/ (and empty databases).
await applyD1Migrations(env.RPZ_DB, env.TEST_MIGRATIONS);
await applyD1Migrations(env.PLANNER_DB, env.TEST_PLANNER_MIGRATIONS);
