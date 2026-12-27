import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles } from '../../middlewares/auth.middleware.js';
import { bigIntIdSchema, validate } from '../../middlewares/validate.middleware.js';
import { parsePagination } from '../../utils/pagination.js';
import * as memberships from './membership.service.js';

const tierCode = z.enum(['MEMBER', 'SILVER', 'GOLD', 'DIAMOND']);
const money = z.string().regex(/^(0|[1-9][0-9]{0,12})(\.[0-9]{1,2})?$/);
const paginationQuery = z.object({ page: z.string().optional(), limit: z.string().optional() });

export function createMembershipRouter() {
  const router = Router();
  const customer = requireRoles('CUSTOMER');
  const admin = requireRoles('ADMIN');

  router.get('/membership/me', authenticate, customer, async (req, res) => {
    res.json(await memberships.getMembership(req.user.userId));
  });
  router.get(
    '/membership/me/history',
    authenticate,
    customer,
    validate({ query: paginationQuery }),
    async (req, res) => {
      res.json(
        await memberships.getMembershipHistory(req.user.userId, parsePagination(req.validatedQuery))
      );
    }
  );

  router.get('/admin/membership/tiers', authenticate, admin, async (_req, res) => {
    res.json({ data: await memberships.listTiers() });
  });
  router.patch(
    '/admin/membership/tiers/:code',
    authenticate,
    admin,
    validate({
      params: z.object({ code: tierCode }),
      body: z.strictObject({
        minimumSpend: money,
        cartSkuLimit: z.number().int().optional(), // Deprecated compatibility input; ignored.
        orderValueLimit: money,
      }),
    }),
    async (req, res) => {
      await memberships.updateTier(req.user.userId, req.validatedParams.code, req.validatedBody);
      res.status(204).end();
    }
  );
  router.get(
    '/admin/membership/customers',
    authenticate,
    admin,
    validate({
      query: paginationQuery.extend({
        search: z.string().trim().max(120).optional(),
        tier: z
          .union([tierCode, z.literal('')])
          .optional()
          .transform((v) => (v ? v : undefined)),
      }),
    }),
    async (req, res) => {
      const query = req.validatedQuery;
      res.json(await memberships.listCustomers({ ...query, ...parsePagination(query) }));
    }
  );
  router.get(
    '/admin/membership/customers/:userId/history',
    authenticate,
    admin,
    validate({
      params: z.object({ userId: bigIntIdSchema }),
      query: paginationQuery,
    }),
    async (req, res) => {
      res.json(
        await memberships.getCustomerMembershipHistory(
          req.validatedParams.userId,
          parsePagination(req.validatedQuery)
        )
      );
    }
  );

  return router;
}
