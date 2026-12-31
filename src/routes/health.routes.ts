import { API_ROUTES } from '../constants/routes.constants';
import { Router } from 'express';
import type { HealthController } from '../controllers/health.controller';

export function createHealthRouter(healthController: HealthController): Router {
  const router = Router();

  router.get(API_ROUTES.ROOT, healthController.getHealth);

  return router;
}
