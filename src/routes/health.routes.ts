import { API_ROUTES } from '../constants/routes.constants';
import { Router } from 'express';
import type { IHealthController } from '../controllers/interfaces/health.controller.interface';

export function createHealthRouter(healthController: IHealthController): Router {
  const router = Router();

  router.get(API_ROUTES.ROOT, healthController.getHealth);

  return router;
}
