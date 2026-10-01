import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

// ------------------------------------
// Request Schemas
// ------------------------------------

export const ProductQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int()
      .min(1, "limit must be at least 1")
      .max(50, "limit must not exceed 50")
      .default(20)
      .openapi({
        description: "Number of products to return (1-50, default 20)",
        example: 20,
      }),
    offset: z.coerce
      .number()
      .int()
      .min(0, "offset must be non-negative")
      .default(0)
      .openapi({
        description: "Number of products to skip",
        example: 0,
      }),
  })
  .strict();

export const CartIdParamSchema = z
  .object({
    cartId: z.string().uuid("cartId must be a valid UUID").openapi({
      description: "UUID of the cart",
      example: "99999999-9999-4999-8999-999999999999",
    }),
  })
  .strict();

export const CartItemParamsSchema = z
  .object({
    cartId: z.string().uuid("cartId must be a valid UUID").openapi({
      description: "UUID of the cart",
      example: "99999999-9999-4999-8999-999999999999",
    }),
    productId: z.string().uuid("productId must be a valid UUID").openapi({
      description: "UUID of the product",
      example: "11111111-1111-4111-8111-111111111111",
    }),
  })
  .strict();

export const AddItemRequestSchema = z
  .object({
    product_id: z.string().uuid("product_id must be a valid UUID").openapi({
      description: "UUID of the product to add",
      example: "11111111-1111-4111-8111-111111111111",
    }),
    quantity: z
      .number({
        required_error: "quantity is required",
        invalid_type_error: "quantity must be an integer number",
      })
      .int("quantity must be an integer")
      .min(1, "quantity must be at least 1")
      .max(10, "quantity must be <= 10")
      .openapi({
        description: "Quantity to add (1-10)",
        example: 2,
      }),
  })
  .strict("Unexpected field in request body (additionalProperties: false)")
  .openapi("AddItemRequest");

export const UpdateItemRequestSchema = z
  .object({
    quantity: z
      .number({
        required_error: "quantity is required",
        invalid_type_error: "quantity must be an integer number",
      })
      .int("quantity must be an integer")
      .min(1, "quantity must be at least 1")
      .max(10, "quantity must be <= 10")
      .openapi({
        description: "New quantity for the item (1-10)",
        example: 5,
      }),
  })
  .strict("Unexpected field in request body (additionalProperties: false)")
  .openapi("UpdateItemRequest");

// ------------------------------------
// Response Schemas
// ------------------------------------

export const ProductResponseSchema = z
  .object({
    id: z.string().uuid().openapi({ example: "11111111-1111-4111-8111-111111111111" }),
    sku: z.string().openapi({ example: "PROD-KEYBOARD" }),
    name: z.string().openapi({ example: "Mechanical Keyboard" }),
    price_cents: z.number().int().openapi({ example: 5000 }),
    stock: z.number().int().openapi({ example: 10 }),
    is_active: z.boolean().openapi({ example: true }),
  })
  .openapi("Product");

export const CartItemResponseSchema = z
  .object({
    product_id: z.string().uuid().openapi({ example: "11111111-1111-4111-8111-111111111111" }),
    name: z.string().openapi({ example: "Mechanical Keyboard" }),
    unit_price_cents: z.number().int().openapi({ example: 5000 }),
    quantity: z.number().int().openapi({ example: 2 }),
    line_total_cents: z.number().int().openapi({ example: 10000 }),
  })
  .openapi("CartItem");

export const CartResponseSchema = z
  .object({
    id: z.string().uuid().openapi({ example: "c1a2b3c4-d5e6-4f7a-8b9c-0d1e2f3a4b5c" }),
    status: z.enum(["open", "checked_out"]).openapi({ example: "open" }),
    items: z.array(CartItemResponseSchema),
    subtotal_cents: z.number().int().openapi({ example: 10000 }),
  })
  .openapi("Cart");

export const ErrorDetailSchema = z.object({
  field: z.string().optional().openapi({ example: "quantity" }),
  issue: z.string().openapi({ example: "must be <= 10" }),
});

export const ErrorResponseSchema = z
  .object({
    code: z.string().openapi({ example: "VALIDATION_ERROR" }),
    message: z.string().openapi({ example: "Invalid request body" }),
    details: z.array(ErrorDetailSchema).optional(),
    request_id: z.string().uuid().openapi({ example: "7f3c2a9e-1b4d-4c8a-9e21-5d6f0a3b8c10" }),
  })
  .openapi("ErrorResponse");

export type AddItemInput = z.infer<typeof AddItemRequestSchema>;
export type UpdateItemInput = z.infer<typeof UpdateItemRequestSchema>;
export type ProductQueryInput = z.infer<typeof ProductQuerySchema>;
