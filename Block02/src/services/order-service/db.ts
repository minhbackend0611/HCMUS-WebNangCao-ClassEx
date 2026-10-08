import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SqliteDbWrapper } from '../../shared/db-helper.js';
import { generateSmallOrders, generateLargeOrders } from '../../shared/mock-data.js';
import type { Order } from '../../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.resolve(__dirname, '../../../data/order.db');

export const orderDb = new SqliteDbWrapper(dbPath, 'orderDb');

export function initOrderDb() {
  orderDb.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      status TEXT NOT NULL,
      totalAmount REAL NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      orderId TEXT NOT NULL,
      productId TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      price REAL NOT NULL,
      FOREIGN KEY (orderId) REFERENCES orders(id)
    );
  `);

  const countRow = orderDb.prepare('SELECT count(*) as cnt FROM orders').get() as { cnt: number };
  if (countRow.cnt === 0) {
    seedOrders();
  }
}

export function seedOrders() {
  orderDb.exec('DELETE FROM order_items;');
  orderDb.exec('DELETE FROM orders;');

  const insertOrder = orderDb.prepare('INSERT INTO orders (id, userId, status, totalAmount, createdAt) VALUES (?, ?, ?, ?, ?)');
  const insertItem = orderDb.prepare('INSERT INTO order_items (orderId, productId, quantity, price) VALUES (?, ?, ?, ?)');

  const smallOrders = generateSmallOrders('usr_1');
  for (const o of smallOrders) {
    insertOrder.run(o.id, o.userId, o.status, o.totalAmount, o.createdAt);
    for (const item of o.items) {
      insertItem.run(o.id, item.productId, item.quantity, item.price);
    }
  }

  const largeOrders = generateLargeOrders('usr_2');
  for (const o of largeOrders) {
    insertOrder.run(o.id, o.userId, o.status, o.totalAmount, o.createdAt);
    for (const item of o.items) {
      insertItem.run(o.id, item.productId, item.quantity, item.price);
    }
  }
}

export function getOrdersByUserId(userId: string, traceId?: string): Order[] {
  const sql = `
    SELECT 
      o.id as orderId, o.userId, o.status, o.totalAmount, o.createdAt,
      oi.productId, oi.quantity, oi.price
    FROM orders o
    LEFT JOIN order_items oi ON o.id = oi.orderId
    WHERE o.userId = ?
    ORDER BY o.createdAt DESC
  `;
  const rows = orderDb.prepare(sql, traceId).all(userId) as any[];

  const orderMap = new Map<string, Order>();
  for (const r of rows) {
    if (!orderMap.has(r.orderId)) {
      orderMap.set(r.orderId, {
        id: r.orderId,
        userId: r.userId,
        status: r.status,
        totalAmount: r.totalAmount,
        createdAt: r.createdAt,
        items: [],
      });
    }
    if (r.productId) {
      orderMap.get(r.orderId)!.items.push({
        productId: r.productId,
        quantity: r.quantity,
        price: r.price,
      });
    }
  }

  return Array.from(orderMap.values());
}

export function getOrderById(orderId: string, traceId?: string): Order | null {
  const sql = `
    SELECT 
      o.id as orderId, o.userId, o.status, o.totalAmount, o.createdAt,
      oi.productId, oi.quantity, oi.price
    FROM orders o
    LEFT JOIN order_items oi ON o.id = oi.orderId
    WHERE o.id = ?
  `;
  const rows = orderDb.prepare(sql, traceId).all(orderId) as any[];
  if (!rows || rows.length === 0) return null;

  const first = rows[0];
  const order: Order = {
    id: first.orderId,
    userId: first.userId,
    status: first.status,
    totalAmount: first.totalAmount,
    createdAt: first.createdAt,
    items: [],
  };

  for (const r of rows) {
    if (r.productId) {
      order.items.push({
        productId: r.productId,
        quantity: r.quantity,
        price: r.price,
      });
    }
  }

  return order;
}
