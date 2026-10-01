import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
} from "@asteasolutions/zod-to-openapi";
import {
  ProductQuerySchema,
  CartIdParamSchema,
  CartItemParamsSchema,
  AddItemRequestSchema,
  UpdateItemRequestSchema,
  ProductResponseSchema,
  CartResponseSchema,
  ErrorResponseSchema,
} from "../schemas/cart.schemas.js";
import { z } from "zod";

export const registry = new OpenAPIRegistry();

// Register Component Schemas
registry.register("Product", ProductResponseSchema);
registry.register("Cart", CartResponseSchema);
registry.register("ErrorResponse", ErrorResponseSchema);
registry.register("AddItemRequest", AddItemRequestSchema);
registry.register("UpdateItemRequest", UpdateItemRequestSchema);

// Helper for error responses
const errorResponses = {
  400: {
    description: "400 VALIDATION_ERROR - Invalid request schema or URL parameters",
    content: {
      "application/json": {
        schema: ErrorResponseSchema,
        example: {
          code: "VALIDATION_ERROR",
          message: "Invalid request body",
          details: [{ field: "quantity", issue: "must be <= 10" }],
          request_id: "7f3c2a9e-1b4d-4c8a-9e21-5d6f0a3b8c10",
        },
      },
    },
  },
  404: {
    description: "404 NOT_FOUND - Resource specified in URL path does not exist",
    content: {
      "application/json": {
        schema: ErrorResponseSchema,
        example: {
          code: "CART_NOT_FOUND",
          message: "Cart not found",
          request_id: "7f3c2a9e-1b4d-4c8a-9e21-5d6f0a3b8c10",
        },
      },
    },
  },
  409: {
    description: "409 CONFLICT - State conflict (out of stock, cart closed, or item already in cart)",
    content: {
      "application/json": {
        schema: ErrorResponseSchema,
        example: {
          code: "INSUFFICIENT_STOCK",
          message: "Requested quantity exceeds available stock",
          request_id: "7f3c2a9e-1b4d-4c8a-9e21-5d6f0a3b8c10",
        },
      },
    },
  },
  422: {
    description: "422 UNPROCESSABLE_ENTITY - Syntactically valid body references unavailable or inactive resource",
    content: {
      "application/json": {
        schema: ErrorResponseSchema,
        example: {
          code: "PRODUCT_UNAVAILABLE",
          message: "Product does not exist or is inactive",
          request_id: "7f3c2a9e-1b4d-4c8a-9e21-5d6f0a3b8c10",
        },
      },
    },
  },
  500: {
    description: "500 INTERNAL_ERROR - Internal server error, stack trace omitted",
    content: {
      "application/json": {
        schema: ErrorResponseSchema,
        example: {
          code: "INTERNAL_ERROR",
          message: "Internal server error, please try again later",
          request_id: "7f3c2a9e-1b4d-4c8a-9e21-5d6f0a3b8c10",
        },
      },
    },
  },
};

// 1. GET /products
registry.registerPath({
  method: "get",
  path: "/products",
  summary: "Get active products",
  description: "Returns a list of products where is_active is true. Supports limit (1-50, default 20) and offset pagination.",
  request: {
    query: ProductQuerySchema,
  },
  responses: {
    200: {
      description: "List of active products",
      content: {
        "application/json": {
          schema: z.array(ProductResponseSchema),
        },
      },
    },
    400: errorResponses[400],
    500: errorResponses[500],
  },
});

// 2. POST /carts
registry.registerPath({
  method: "post",
  path: "/carts",
  summary: "Create an empty cart",
  description: "Creates a new cart with open status. Returns 201 Created and Location header: /carts/{cartId}.",
  responses: {
    201: {
      description: "Cart created successfully",
      headers: {
        Location: {
          description: "Path to the newly created cart resource",
          schema: { type: "string", example: "/carts/c1a2b3c4-d5e6-4f7a-8b9c-0d1e2f3a4b5c" },
        },
      },
      content: {
        "application/json": {
          schema: CartResponseSchema,
        },
      },
    },
    500: errorResponses[500],
  },
});

// 3. GET /carts/{cartId}
registry.registerPath({
  method: "get",
  path: "/carts/{cartId}",
  summary: "Get cart details",
  description: "Returns cart status, list of items with unit and line totals, and calculated subtotal_cents.",
  request: {
    params: CartIdParamSchema,
  },
  responses: {
    200: {
      description: "Cart details",
      content: {
        "application/json": {
          schema: CartResponseSchema,
        },
      },
    },
    400: errorResponses[400],
    404: errorResponses[404],
    500: errorResponses[500],
  },
});

// 4. POST /carts/{cartId}/items
registry.registerPath({
  method: "post",
  path: "/carts/{cartId}/items",
  summary: "Add an item to cart",
  description: "Adds an item with quantity (1-10). Client does not submit price; server reads price from DB. Returns complete cart with updated subtotal_cents.",
  request: {
    params: CartIdParamSchema,
    body: {
      content: {
        "application/json": {
          schema: AddItemRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "Item added successfully",
      content: {
        "application/json": {
          schema: CartResponseSchema,
        },
      },
    },
    400: errorResponses[400],
    404: errorResponses[404],
    409: errorResponses[409],
    422: errorResponses[422],
    500: errorResponses[500],
  },
});

// 5. PATCH /carts/{cartId}/items/{productId}
registry.registerPath({
  method: "patch",
  path: "/carts/{cartId}/items/{productId}",
  summary: "Update item quantity in cart",
  description: "Updates quantity (1-10) for an existing item in the cart. Returns complete cart with updated subtotal_cents.",
  request: {
    params: CartItemParamsSchema,
    body: {
      content: {
        "application/json": {
          schema: UpdateItemRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Quantity updated successfully",
      content: {
        "application/json": {
          schema: CartResponseSchema,
        },
      },
    },
    400: errorResponses[400],
    404: errorResponses[404],
    409: errorResponses[409],
    500: errorResponses[500],
  },
});

// 6. DELETE /carts/{cartId}/items/{productId}
registry.registerPath({
  method: "delete",
  path: "/carts/{cartId}/items/{productId}",
  summary: "Remove an item from cart",
  description: "Removes an item from the cart. Returns 204 No Content with empty body.",
  request: {
    params: CartItemParamsSchema,
  },
  responses: {
    204: {
      description: "Item removed successfully",
    },
    400: errorResponses[400],
    404: errorResponses[404],
    409: errorResponses[409],
    500: errorResponses[500],
  },
});

export function generateOpenApiDocument() {
  const generator = new OpenApiGeneratorV31(registry.definitions);

  return generator.generateDocument({
    openapi: "3.1.0",
    info: {
      title: "Cart API - Block 01 Advanced Web Development",
      version: "1.0.0",
      description:
        "Contract-driven RESTful Cart API with OpenAPI 3.1, strict boundary validation, and structured logging.",
    },
    servers: [
      {
        url: "http://localhost:3000",
        description: "Local development server",
      },
    ],
  });
}
