import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as dotenv from "dotenv";
import * as schema from "./schema.js";

dotenv.config();

const connectionString =
  process.env.DATABASE_URL || "postgres://postgres@127.0.0.1:5432/cart_db";

export const pool = new pg.Pool({
  connectionString,
  connectionTimeoutMillis: 3000,
  max: 10,
});

export const db = drizzle(pool, { schema });
