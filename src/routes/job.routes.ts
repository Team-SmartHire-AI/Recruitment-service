import { Router, type Response } from 'express';
import type { VerifyRecruiter } from '../clients/identity.client';
import type { JobController } from '../controllers/job.controller';

type RecruiterResponse = Response<unknown, { recruiterId: string }>;

export function createJobRouter(
  controller: JobController,
  verifyRecruiter: VerifyRecruiter,
): Router {
  const router = Router();
  router.use(async (req, res: RecruiterResponse, next) => {
    res.locals.recruiterId = await verifyRecruiter(req.get('authorization'));
    next();
  });
  router.post('/', async (req, res: RecruiterResponse) => {
    await controller.createDraft(res.locals.recruiterId, req.body ?? null, res);
  });
  router.get('/', async (req, res: RecruiterResponse) => {
    await controller.list(res.locals.recruiterId, req.query, res);
  });
  router.get('/:jobId', async (req, res: RecruiterResponse) => {
    await controller.getDetails(res.locals.recruiterId, req.params.jobId, res);
  });
  router.patch('/:jobId', async (req, res: RecruiterResponse) => {
    await controller.update(res.locals.recruiterId, req.params.jobId, req.body ?? null, res);
  });
  router.patch('/:jobId/publish', async (req, res: RecruiterResponse) => {
    await controller.publish(res.locals.recruiterId, req.params.jobId, res);
  });
  router.patch('/:jobId/unpublish', async (req, res: RecruiterResponse) => {
    await controller.unpublish(res.locals.recruiterId, req.params.jobId, res);
  });
  router.patch('/:jobId/close', async (req, res: RecruiterResponse) => {
    await controller.close(res.locals.recruiterId, req.params.jobId, res);
  });
  return router;
}
