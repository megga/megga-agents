import { applyD1Migrations, env } from "cloudflare:test";

await applyD1Migrations(env.ANNUAIRE, env.TEST_MIGRATIONS);
await applyD1Migrations(env.ROUTAGE_ESSAI, env.TEST_MIGRATIONS_ENTREPRISES);
