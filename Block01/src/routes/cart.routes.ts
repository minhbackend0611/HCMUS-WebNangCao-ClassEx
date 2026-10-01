import { Router } from "express";
import { cartController } from "../controllers/cart.controller.js";
import { validate } from "../middlewares/validate.js";
import {
  CartIdParamSchema,
  CartItemParamsSchema,
  AddItemRequestSchema,
  UpdateItemRequestSchema,
} from "../schemas/cart.schemas.js";

export const cartRouter = Router();

// POST /carts
cartRouter.post("/", cartController.createCart);

// GET /carts/:cartId
cartRouter.get(
  "/:cartId",
  validate(CartIdParamSchema, "params"),
  cartController.getCart
);

// POST /carts/:cartId/items
cartRouter.post(
  "/:cartId/items",
  validate(CartIdParamSchema, "params"),
  validate(AddItemRequestSchema, "body"),
  cartController.addItem
);

// PATCH /carts/:cartId/items/:productId
cartRouter.patch(
  "/:cartId/items/:productId",
  validate(CartItemParamsSchema, "params"),
  validate(UpdateItemRequestSchema, "body"),
  cartController.updateItem
);

// DELETE /carts/:cartId/items/:productId
cartRouter.delete(
  "/:cartId/items/:productId",
  validate(CartItemParamsSchema, "params"),
  cartController.removeItem
);
