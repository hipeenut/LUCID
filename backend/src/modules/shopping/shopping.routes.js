import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles, writeRateLimiter } from '../../middlewares/auth.middleware.js';
import {
  bigIntIdSchema,
  cartSelectionSchema,
  validate,
} from '../../middlewares/validate.middleware.js';
import * as shoppingService from './shopping.service.js';

export function createShoppingRouter() {
  const router = Router();

  // Wishlists
  router.get('/wishlists', authenticate, requireRoles('CUSTOMER'), async (req, res) => {
    res.status(200).json({ data: await shoppingService.listWishlist(req.user.userId) });
  });

  router.post(
    '/wishlists',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({ body: z.object({ productId: bigIntIdSchema }) }),
    async (req, res) => {
      res
        .status(201)
        .json(await shoppingService.addWishlist(req.user.userId, req.validatedBody.productId));
    }
  );

  router.delete(
    '/wishlists/:productId',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({ params: z.object({ productId: bigIntIdSchema }) }),
    async (req, res) => {
      await shoppingService.removeWishlist(req.user.userId, req.validatedParams.productId);
      res.status(204).send();
    }
  );

  // Active Cart
  router.get('/cart', authenticate, requireRoles('CUSTOMER'), async (req, res) => {
    res.status(200).json(await shoppingService.getCart(req.user.userId));
  });

  router.delete('/cart', authenticate, requireRoles('CUSTOMER'), async (req, res) => {
    await shoppingService.clearCart(req.user.userId);
    res.status(204).send();
  });

  router.post(
    '/cart/items',
    authenticate,
    requireRoles('CUSTOMER'),
    writeRateLimiter,
    validate({
      body: z.object({
        variantId: bigIntIdSchema,
        quantity: z.number().int().min(1).max(2147483647),
      }),
    }),
    async (req, res) => {
      res.status(200).json(await shoppingService.addCartItem(req.user.userId, req.validatedBody));
    }
  );

  router.patch(
    '/cart/items/:cartItemId',
    authenticate,
    requireRoles('CUSTOMER'),
    writeRateLimiter,
    validate({
      params: z.object({ cartItemId: bigIntIdSchema }),
      body: z.object({ quantity: z.number().int().min(1).max(2147483647) }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(
          await shoppingService.updateCartItem(
            req.user.userId,
            req.validatedParams.cartItemId,
            req.validatedBody
          )
        );
    }
  );

  router.delete(
    '/cart/items/:cartItemId',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({ params: z.object({ cartItemId: bigIntIdSchema }) }),
    async (req, res) => {
      await shoppingService.deleteCartItem(req.user.userId, req.validatedParams.cartItemId);
      res.status(204).send();
    }
  );

  router.post(
    '/cart/items/remove-selected',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({ body: z.object({ selectedCartItemIds: cartSelectionSchema }) }),
    async (req, res) => {
      res.json(
        await shoppingService.deleteSelectedCartItems(
          req.user.userId,
          req.validatedBody.selectedCartItemIds
        )
      );
    }
  );

  // Checkout Preview (read-only, never reserves stock/quota)
  router.post(
    '/checkout/preview',
    authenticate,
    requireRoles('CUSTOMER'),
    writeRateLimiter,
    validate({
      body: z.object({
        addressId: bigIntIdSchema.optional(),
        selectedCartItemIds: cartSelectionSchema,
        voucherCode: z.string().trim().max(50).nullable().optional(),
      }),
    }),
    async (req, res) => {
      res
        .status(200)
        .json(await shoppingService.previewCheckout(req.user.userId, req.validatedBody));
    }
  );

  return router;
}
