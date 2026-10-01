import { pool } from "./index.js";

export async function runMigration() {
  console.log("Running migrations...");
  const client = await pool.connect();
  try {
    await client.query("BEGIN;");

    await client.query(`
      CREATE TABLE IF NOT EXISTS products (
        id uuid PRIMARY KEY,
        sku text UNIQUE NOT NULL,
        name text NOT NULL,
        price_cents integer NOT NULL CHECK (price_cents > 0),
        stock integer NOT NULL CHECK (stock >= 0),
        is_active boolean NOT NULL DEFAULT true
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS carts (
        id uuid PRIMARY KEY,
        status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'checked_out'))
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS cart_items (
        cart_id uuid REFERENCES carts(id) ON DELETE CASCADE,
        product_id uuid REFERENCES products(id),
        quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 10),
        PRIMARY KEY (cart_id, product_id)
      );
    `);

    await client.query("COMMIT;");
    console.log("Migrations applied successfully!");
  } catch (err) {
    await client.query("ROLLBACK;");
    console.error("Migration failed:", err);
    throw err;
  } finally {
    client.release();
  }
}

if (process.argv[1]?.endsWith("migrate.ts") || process.argv[1]?.endsWith("migrate.js")) {
  runMigration()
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
