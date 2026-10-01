import { pool, db } from "./index.js";
import { products, carts, cartItems } from "./schema.js";

export const SEED_DATA = {
  products: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      sku: "PROD-KEYBOARD",
      name: "Bàn phím cơ Mechanical Keyboard",
      price_cents: 5000,
      stock: 10,
      is_active: true,
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      sku: "PROD-MOUSE",
      name: "Chuột không dây Wireless Mouse",
      price_cents: 2500,
      stock: 5,
      is_active: true,
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      sku: "PROD-MOUSEPAD",
      name: "Lót chuột Gaming Mousepad",
      price_cents: 1000,
      stock: 20,
      is_active: true,
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      sku: "PROD-HEADSET",
      name: "Tai nghe Gaming Headset",
      price_cents: 8000,
      stock: 0, // stock = 0
      is_active: true,
    },
    {
      id: "55555555-5555-4555-8555-555555555555",
      sku: "PROD-STAND",
      name: "Giá đỡ Laptop Laptop Stand",
      price_cents: 1500,
      stock: 15,
      is_active: false, // is_active = false
    },
  ],
  carts: [
    {
      id: "99999999-9999-4999-8999-999999999999",
      status: "checked_out",
    },
  ],
};

export async function runSeed() {
  console.log("Seeding database...");
  const client = await pool.connect();
  try {
    await client.query("BEGIN;");

    // Clean up existing data first
    await client.query("TRUNCATE TABLE cart_items, carts, products CASCADE;");

    // Insert products
    for (const p of SEED_DATA.products) {
      await client.query(
        `INSERT INTO products (id, sku, name, price_cents, stock, is_active)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING;`,
        [p.id, p.sku, p.name, p.price_cents, p.stock, p.is_active]
      );
    }

    // Insert checked_out cart
    for (const c of SEED_DATA.carts) {
      await client.query(
        `INSERT INTO carts (id, status)
         VALUES ($1, $2)
         ON CONFLICT (id) DO NOTHING;`,
        [c.id, c.status]
      );
    }

    await client.query("COMMIT;");
    console.log("Seeding completed successfully!");
  } catch (err) {
    await client.query("ROLLBACK;");
    console.error("Seeding failed:", err);
    throw err;
  } finally {
    client.release();
  }
}

if (process.argv[1]?.endsWith("seed.ts") || process.argv[1]?.endsWith("seed.js")) {
  runSeed()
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
