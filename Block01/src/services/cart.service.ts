import { db } from "../db/index.js";
import { carts, cartItems, products } from "../db/schema.js";
import { eq, and } from "drizzle-orm";
import { v4 as uuidv4 } from "uuid";
import {
  NotFoundError,
  ConflictError,
  UnprocessableEntityError,
} from "../errors/AppError.js";

export class CartService {
  async createCart() {
    const cartId = uuidv4();
    await db.insert(carts).values({
      id: cartId,
      status: "open",
    });

    return {
      id: cartId,
      status: "open" as const,
      items: [],
      subtotal_cents: 0,
    };
  }

  async getCartById(cartId: string) {
    const [cart] = await db
      .select()
      .from(carts)
      .where(eq(carts.id, cartId))
      .limit(1);

    if (!cart) {
      throw new NotFoundError("CART_NOT_FOUND", "Cart not found");
    }

    // Join cartItems with products
    const itemsWithProduct = await db
      .select({
        product_id: cartItems.product_id,
        quantity: cartItems.quantity,
        name: products.name,
        price_cents: products.price_cents,
      })
      .from(cartItems)
      .innerJoin(products, eq(cartItems.product_id, products.id))
      .where(eq(cartItems.cart_id, cartId));

    let subtotal_cents = 0;
    const items = itemsWithProduct.map((item) => {
      const line_total_cents = item.quantity * item.price_cents;
      subtotal_cents += line_total_cents;
      return {
        product_id: item.product_id,
        name: item.name,
        unit_price_cents: item.price_cents,
        quantity: item.quantity,
        line_total_cents,
      };
    });

    return {
      id: cart.id,
      status: cart.status as "open" | "checked_out",
      items,
      subtotal_cents,
    };
  }

  async addItemToCart(cartId: string, productId: string, quantity: number) {
    // 1. Check cart exists
    const [cart] = await db
      .select()
      .from(carts)
      .where(eq(carts.id, cartId))
      .limit(1);

    if (!cart) {
      throw new NotFoundError("CART_NOT_FOUND", "Cart not found");
    }

    // 2. Check cart is open
    if (cart.status !== "open") {
      throw new ConflictError(
        "CART_CLOSED",
        "Cart is closed (checked out), cannot add items"
      );
    }

    // 3. Check product exists and is active (422)
    const [product] = await db
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    if (!product || !product.is_active) {
      throw new UnprocessableEntityError(
        "PRODUCT_UNAVAILABLE",
        "Product does not exist or is inactive"
      );
    }

    // 4. Check if item already in cart (409)
    const [existingItem] = await db
      .select()
      .from(cartItems)
      .where(
        and(eq(cartItems.cart_id, cartId), eq(cartItems.product_id, productId))
      )
      .limit(1);

    if (existingItem) {
      throw new ConflictError(
        "ITEM_ALREADY_IN_CART",
        "Product is already in cart, please use PATCH to update quantity"
      );
    }

    // 5. Check stock (409)
    if (quantity > product.stock) {
      throw new ConflictError(
        "INSUFFICIENT_STOCK",
        `Requested quantity (${quantity}) exceeds available stock (${product.stock})`
      );
    }

    // 6. Insert item
    await db.insert(cartItems).values({
      cart_id: cartId,
      product_id: productId,
      quantity,
    });

    // 7. Return refreshed cart
    return this.getCartById(cartId);
  }

  async updateItemQuantity(cartId: string, productId: string, quantity: number) {
    // 1. Check cart exists
    const [cart] = await db
      .select()
      .from(carts)
      .where(eq(carts.id, cartId))
      .limit(1);

    if (!cart) {
      throw new NotFoundError("CART_NOT_FOUND", "Cart not found");
    }

    // 2. Check cart is open
    if (cart.status !== "open") {
      throw new ConflictError(
        "CART_CLOSED",
        "Cart is closed (checked out), cannot update items"
      );
    }

    // 3. Check item exists in cart
    const [existingItem] = await db
      .select()
      .from(cartItems)
      .where(
        and(eq(cartItems.cart_id, cartId), eq(cartItems.product_id, productId))
      )
      .limit(1);

    if (!existingItem) {
      throw new NotFoundError(
        "ITEM_NOT_FOUND",
        "Item not found in cart"
      );
    }

    // 4. Check stock
    const [product] = await db
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .limit(1);

    if (!product || quantity > product.stock) {
      throw new ConflictError(
        "INSUFFICIENT_STOCK",
        `Requested quantity (${quantity}) exceeds available stock (${product?.stock ?? 0})`
      );
    }

    // 5. Update quantity
    await db
      .update(cartItems)
      .set({ quantity })
      .where(
        and(eq(cartItems.cart_id, cartId), eq(cartItems.product_id, productId))
      );

    return this.getCartById(cartId);
  }

  async removeItemFromCart(cartId: string, productId: string) {
    // 1. Check cart exists
    const [cart] = await db
      .select()
      .from(carts)
      .where(eq(carts.id, cartId))
      .limit(1);

    if (!cart) {
      throw new NotFoundError("CART_NOT_FOUND", "Cart not found");
    }

    // 2. Check cart is open
    if (cart.status !== "open") {
      throw new ConflictError(
        "CART_CLOSED",
        "Cart is closed (checked out), cannot delete items"
      );
    }

    // 3. Check item exists in cart
    const [existingItem] = await db
      .select()
      .from(cartItems)
      .where(
        and(eq(cartItems.cart_id, cartId), eq(cartItems.product_id, productId))
      )
      .limit(1);

    if (!existingItem) {
      throw new NotFoundError(
        "ITEM_NOT_FOUND",
        "Item not found in cart"
      );
    }

    // 4. Delete item
    await db
      .delete(cartItems)
      .where(
        and(eq(cartItems.cart_id, cartId), eq(cartItems.product_id, productId))
      );
  }
}

export const cartService = new CartService();
