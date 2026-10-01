import { pgTable, uuid, text, integer, boolean, primaryKey, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey(),
    sku: text("sku").unique().notNull(),
    name: text("name").notNull(),
    price_cents: integer("price_cents").notNull(),
    stock: integer("stock").notNull(),
    is_active: boolean("is_active").default(true).notNull(),
  },
  (table) => [
    check("price_cents_positive", sql`${table.price_cents} > 0`),
    check("stock_non_negative", sql`${table.stock} >= 0`),
  ]
);

export const carts = pgTable(
  "carts",
  {
    id: uuid("id").primaryKey(),
    status: text("status").default("open").notNull(),
  },
  (table) => [
    check("status_valid", sql`${table.status} IN ('open', 'checked_out')`),
  ]
);

export const cartItems = pgTable(
  "cart_items",
  {
    cart_id: uuid("cart_id")
      .references(() => carts.id, { onDelete: "cascade" })
      .notNull(),
    product_id: uuid("product_id")
      .references(() => products.id)
      .notNull(),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.cart_id, table.product_id] }),
    check("quantity_range", sql`${table.quantity} BETWEEN 1 AND 10`),
  ]
);

export type Product = typeof products.$inferSelect;
export type Cart = typeof carts.$inferSelect;
export type CartItem = typeof cartItems.$inferSelect;
