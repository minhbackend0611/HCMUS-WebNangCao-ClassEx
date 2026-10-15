import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SqliteDbWrapper } from '../../shared/db-helper.js';
import { ALL_PRODUCTS } from '../../shared/mock-data.js';
import type { Product } from '../../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.resolve(__dirname, '../../../data/product.db');

export const productDb = new SqliteDbWrapper(dbPath, 'productDb');

export function initProductDb() {
  productDb.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price REAL NOT NULL,
      thumbnailUrl TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      inStock INTEGER NOT NULL
    );
  `);

  const countRow = productDb.prepare('SELECT count(*) as cnt FROM products').get() as { cnt: number };
  if (countRow.cnt === 0) {
    seedProducts();
  }
}

export function seedProducts() {
  productDb.exec('DELETE FROM products;');
  const insert = productDb.prepare(`
    INSERT INTO products (id, name, price, thumbnailUrl, category, description, inStock)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const p of ALL_PRODUCTS) {
    insert.run(p.id, p.name, p.price, p.thumbnailUrl, p.category, p.description, p.inStock ? 1 : 0);
  }
}

export function getProductById(id: string, traceId?: string): Product | null {
  const row = productDb.prepare('SELECT * FROM products WHERE id = ?', traceId).get(id) as any;
  if (!row) return null;
  return {
    ...row,
    inStock: Boolean(row.inStock),
  };
}

export function getProductsByIds(ids: string[], traceId?: string): Product[] {
  if (!ids || ids.length === 0) return [];

  const uniqueIds = Array.from(new Set(ids));
  const placeholders = uniqueIds.map(() => '?').join(',');
  const sql = `SELECT * FROM products WHERE id IN (${placeholders})`;

  const rows = productDb.prepare(sql, traceId).all(...uniqueIds) as any[];
  return rows.map(r => ({
    ...r,
    inStock: Boolean(r.inStock),
  }));
}

export function getAllProducts(traceId?: string): Product[] {
  const rows = productDb.prepare('SELECT * FROM products', traceId).all() as any[];
  return rows.map(r => ({
    ...r,
    inStock: Boolean(r.inStock),
  }));
}
