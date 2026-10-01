import { pool } from "./index.js";
import { runMigration } from "./migrate.js";
import { runSeed } from "./seed.js";

export async function runReset() {
  console.log("Resetting database...");
  await runMigration();
  await runSeed();
  console.log("Database reset completed successfully!");
}

if (process.argv[1]?.endsWith("reset.ts") || process.argv[1]?.endsWith("reset.js")) {
  runReset()
    .then(async () => {
      await pool.end();
      process.exit(0);
    })
    .catch(async (e) => {
      console.error(e);
      await pool.end();
      process.exit(1);
    });
}
