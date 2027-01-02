import { Router } from 'express';
import { API_ROUTES } from '../constants/index';
import type { AppContainer } from '../container';
import { createHealthRouter } from './health.routes';

export function createApiRouter({
  healthController,
  dashboardController,
}: Pick<AppContainer, 'healthController' | 'dashboardController'>): Router {
  const router = Router();

  router.use(API_ROUTES.HEALTH, createHealthRouter(healthController));
  router.get(API_ROUTES.API_V1_PREFIX + API_ROUTES.RECRUITMENT, dashboardController.get);

  return router;
}
