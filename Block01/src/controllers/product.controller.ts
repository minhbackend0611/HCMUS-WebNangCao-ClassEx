import { Request, Response, NextFunction } from "express";
import { productService } from "../services/product.service.js";

export class ProductController {
  async getProducts(req: Request, res: Response, next: NextFunction) {
    try {
      const { limit, offset } = req.query as any;
      const list = await productService.getActiveProducts(
        Number(limit ?? 20),
        Number(offset ?? 0)
      );
      res.status(200).json(list);
    } catch (err) {
      next(err);
    }
  }
}

export const productController = new ProductController();
