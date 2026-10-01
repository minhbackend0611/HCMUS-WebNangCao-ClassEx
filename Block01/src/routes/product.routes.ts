import { Router } from "express";
import { productController } from "../controllers/product.controller.js";
import { validate } from "../middlewares/validate.js";
import { ProductQuerySchema } from "../schemas/cart.schemas.js";

export const productRouter = Router();

productRouter.get(
  "/",
  validate(ProductQuerySchema, "query"),
  productController.getProducts
);
