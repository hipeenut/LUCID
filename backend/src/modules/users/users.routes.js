import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles, writeRateLimiter } from '../../middlewares/auth.middleware.js';
import { bigIntIdSchema, validate } from '../../middlewares/validate.middleware.js';
import { parsePagination } from '../../utils/pagination.js';
import * as usersService from './users.service.js';

const roleEnum = z.enum(['CUSTOMER', 'ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF', 'PROMOTION_STAFF']);

const profilePatchSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  phone: z.string().trim().max(20).optional().nullable(),
});

const addressCreateSchema = z.object({
  recipientName: z.string().trim().min(2).max(150),
  phone: z.string().trim().min(8).max(20),
  province: z.string().trim().min(2).max(100),
  district: z.string().trim().min(2).max(100),
  ward: z.string().trim().min(1).max(100),
  streetAddress: z.string().trim().min(3).max(255),
  isDefault: z.boolean().optional(),
});

const addressPatchSchema = addressCreateSchema.partial();

const adminCreateUserSchema = z.object({
  email: z.string().email().max(255),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(150),
  phone: z.string().trim().max(20).optional().nullable(),
  roles: z.array(roleEnum).min(1),
});

export function createUsersRouter() {
  const router = Router();

  router.get('/users/me', authenticate, (req, res) => {
    res.status(200).json(req.user);
  });

  router.patch(
    '/users/me',
    authenticate,
    validate({ body: profilePatchSchema }),
    async (req, res) => {
      const updated = await usersService.updateMyProfile(req.user.userId, req.validatedBody);
      res.status(200).json(updated);
    }
  );

  // Customer Addresses (strict ownership)
  router.get('/addresses', authenticate, requireRoles('CUSTOMER'), async (req, res) => {
    const data = await usersService.listAddresses(req.user.userId);
    res.status(200).json({ data });
  });

  router.post(
    '/addresses',
    authenticate,
    requireRoles('CUSTOMER'),
    writeRateLimiter,
    validate({ body: addressCreateSchema }),
    async (req, res) => {
      const created = await usersService.createAddress(req.user.userId, req.validatedBody);
      res.status(201).json(created);
    }
  );

  router.patch(
    '/addresses/:addressId',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({ params: z.object({ addressId: bigIntIdSchema }), body: addressPatchSchema }),
    async (req, res) => {
      const updated = await usersService.updateAddress(
        req.user.userId,
        req.validatedParams.addressId,
        req.validatedBody
      );
      res.status(200).json(updated);
    }
  );

  router.delete(
    '/addresses/:addressId',
    authenticate,
    requireRoles('CUSTOMER'),
    validate({ params: z.object({ addressId: bigIntIdSchema }) }),
    async (req, res) => {
      await usersService.deleteAddress(req.user.userId, req.validatedParams.addressId);
      res.status(204).send();
    }
  );

  // Admin Users & Customers
  router.get(
    '/admin/users',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      query: z.object({
        role: z.union([roleEnum, z.literal('')]).optional(),
        search: z.string().max(120).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      const q = req.validatedQuery;
      const result = await usersService.listAdminUsers({
        role: q.role || undefined,
        search: q.search || undefined,
        ...pg,
      });
      res.status(200).json(result);
    }
  );

  router.post(
    '/admin/users',
    authenticate,
    requireRoles('ADMIN'),
    validate({ body: adminCreateUserSchema }),
    async (req, res) => {
      const created = await usersService.createAdminUser(req.user.userId, req.validatedBody);
      res.status(201).json(created);
    }
  );

  router.patch(
    '/admin/users/:userId/roles',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ userId: bigIntIdSchema }),
      body: z.object({ roles: z.array(roleEnum).min(1) }),
    }),
    async (req, res) => {
      const updated = await usersService.updateUserRoles(
        req.user.userId,
        req.validatedParams.userId,
        req.validatedBody.roles
      );
      res.status(200).json(updated);
    }
  );

  router.patch(
    '/admin/users/:userId/status',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      params: z.object({ userId: bigIntIdSchema }),
      body: z.object({ status: z.enum(['ACTIVE', 'LOCKED']) }),
    }),
    async (req, res) => {
      const updated = await usersService.updateUserStatus(
        req.user.userId,
        req.validatedParams.userId,
        req.validatedBody.status
      );
      res.status(200).json(updated);
    }
  );

  router.get(
    '/admin/customers',
    authenticate,
    requireRoles('ADMIN'),
    validate({
      query: z.object({
        search: z.string().max(120).optional(),
        page: z.string().optional(),
        limit: z.string().optional(),
      }),
    }),
    async (req, res) => {
      const pg = parsePagination(req.query);
      const result = await usersService.listAdminUsers({
        search: req.validatedQuery.search || undefined,
        customersOnly: true,
        ...pg,
      });
      res.status(200).json(result);
    }
  );

  return router;
}
