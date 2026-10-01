import { db } from "../db/index.js";
import { products } from "../db/schema.js";
import { eq, and } from "drizzle-orm";

export class ProductService {
  async getActiveProducts(limit = 20, offset = 0) {
    const list = await db
      .select()
      .from(products)
      .where(eq(products.is_active, true))
      .limit(limit)
      .offset(offset);

    return list;
  }

  async getProductById(id: string) {
    const [product] = await db
      .select()
      .from(products)
      .where(eq(products.id, id))
      .limit(1);

    return product || null;
  }
}

export const productService = new ProductService();
