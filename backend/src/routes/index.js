import { Router } from 'express';
import { createHealthRouter } from './health.routes.js';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import { createUsersRouter } from '../modules/users/users.routes.js';
import { createCatalogRouter } from '../modules/catalog/catalog.routes.js';
import { createLifecycleRouter } from '../modules/catalog/lifecycle.routes.js';
import { createInventoryRouter } from '../modules/inventory/inventory.routes.js';
import { createPromotionsRouter } from '../modules/promotions/promotions.routes.js';
import { createShoppingRouter } from '../modules/shopping/shopping.routes.js';
import { createOrdersRouter } from '../modules/orders/orders.routes.js';
import { createReturnsRouter } from '../modules/returns/returns.routes.js';
import { createReviewsRouter } from '../modules/reviews/reviews.routes.js';
import { createReportsRouter } from '../modules/reports/reports.routes.js';
import { createMembershipRouter } from '../modules/membership/membership.routes.js';

export function createApiV1Router({ dbHealthCheck }) {
  const router = Router();
  router.use(createHealthRouter({ dbHealthCheck }));
  router.use('/auth', createAuthRouter());
  router.use(createUsersRouter());
  router.use(createCatalogRouter());
  router.use(createLifecycleRouter());
  router.use(createInventoryRouter());
  router.use(createPromotionsRouter());
  router.use(createShoppingRouter());
  router.use(createOrdersRouter());
  router.use(createReturnsRouter());
  router.use(createReviewsRouter());
  router.use(createReportsRouter());
  router.use(createMembershipRouter());
  return router;
}
