import { Router } from 'express';
import { API_ROUTES } from '../constants/index';
import type { AppContainer } from '../container';
import { createJobRouter } from './job.routes';
import { createHealthRouter } from './health.routes';

export function createApiRouter(container: AppContainer): Router {
  const router = Router();

  router.use(API_ROUTES.HEALTH, createHealthRouter(container.healthController));
  router.use(API_ROUTES.JOBS, createJobRouter(container.jobController, container.verifyRecruiter));

  return router;
}
