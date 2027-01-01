import { Router } from 'express';
import { API_ROUTES } from '../constants/index';
import type { AppContainer } from '../container';
import { createJobRouter } from './job.routes';
import { createHealthRouter } from './health.routes';

export function createApiRouter(container: AppContainer): Router {
  const router = Router();

  router.use(API_ROUTES.HEALTH, createHealthRouter(container.healthController));
  router.use(API_ROUTES.JOBS, createJobRouter(container.jobController, container.verifyRecruiter));

  router.get(API_ROUTES.PUBLIC_JOBS, async (req, res) => {
    await container.jobController.listPublished(req.query, res);
  });
  router.get(`${API_ROUTES.PUBLIC_JOBS}/:jobId`, async (req, res) => {
    await container.jobController.getPublishedDetails(req.params.jobId, res);
  });

  return router;
}
