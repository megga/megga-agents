import { applyD1Migrations, env } from "cloudflare:test";

await applyD1Migrations(env.ANNUAIRE, env.TEST_MIGRATIONS);
