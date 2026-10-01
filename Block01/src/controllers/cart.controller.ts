import { Request, Response, NextFunction } from "express";
import { cartService } from "../services/cart.service.js";

export class CartController {
  async createCart(_req: Request, res: Response, next: NextFunction) {
    try {
      const cart = await cartService.createCart();
      res.setHeader("Location", `/carts/${cart.id}`);
      res.status(201).json(cart);
    } catch (err) {
      next(err);
    }
  }

  async getCart(req: Request, res: Response, next: NextFunction) {
    try {
      const cartId = String(req.params.cartId);
      const cart = await cartService.getCartById(cartId);
      res.status(200).json(cart);
    } catch (err) {
      next(err);
    }
  }

  async addItem(req: Request, res: Response, next: NextFunction) {
    try {
      const cartId = String(req.params.cartId);
      const { product_id, quantity } = req.body;
      const updatedCart = await cartService.addItemToCart(
        cartId,
        product_id,
        quantity
      );
      res.status(201).json(updatedCart);
    } catch (err) {
      next(err);
    }
  }

  async updateItem(req: Request, res: Response, next: NextFunction) {
    try {
      const cartId = String(req.params.cartId);
      const productId = String(req.params.productId);
      const { quantity } = req.body;
      const updatedCart = await cartService.updateItemQuantity(
        cartId,
        productId,
        quantity
      );
      res.status(200).json(updatedCart);
    } catch (err) {
      next(err);
    }
  }

  async removeItem(req: Request, res: Response, next: NextFunction) {
    try {
      const cartId = String(req.params.cartId);
      const productId = String(req.params.productId);
      await cartService.removeItemFromCart(cartId, productId);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }
}

export const cartController = new CartController();
