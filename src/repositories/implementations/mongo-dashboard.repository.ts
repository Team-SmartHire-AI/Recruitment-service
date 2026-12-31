import { ERROR_CODES } from '../../constants/error-codes.constants';
import { DashboardMessage } from '../../messages/dashboard.messages';
import { Binary, Decimal128, UUID, type Db } from 'mongodb';
import { z } from 'zod';
import { HTTP_STATUS } from '../../constants';
import { logger } from '../../config/logger';
import { AppError } from '../../errors/app.error';
import type { DashboardRepository } from '../interfaces/dashboard.repository.interface';

const uuid = z.preprocess(
  (value) => (value instanceof Binary ? value.toUUID().toHexString() : value),
  z.uuid(),
);
const salary = z.preprocess(
  (value) => (value instanceof Decimal128 || typeof value === 'number' ? value.toString() : value),
  z
    .string()
    .regex(/^-?\d+(\.\d+)?$/)
    .nullish()
    .transform((value) => value ?? null),
);
const text = z.string().trim().min(1);
const job = z.object({
  id: uuid,
  title: text,
  location: text.nullish().transform((value) => value ?? null),
  work_mode: text,
  employment_type: text,
  salary_min: salary,
  salary_max: salary,
  status: text,
  created_at: z.date(),
});
const application = z.object({
  id: uuid,
  candidate_id: uuid,
  job_id: uuid,
  job_title: text.nullable(),
  status: text,
  applied_at: z.date(),
});

export class MongoDashboardRepository implements DashboardRepository {
  constructor(
    private readonly db: Db | undefined,
    private readonly visibleStatus: string,
  ) {}

  private async latestJobs(db: Db) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const rows = await db
      .collection('jobs')
      .find(
        { status: this.visibleStatus, $or: [{ deadline: null }, { deadline: { $gte: today } }] },
        {
          maxTimeMS: 1200,
          projection: {
            _id: 0,
            id: 1,
            title: 1,
            location: 1,
            work_mode: 1,
            employment_type: 1,
            salary_min: 1,
            salary_max: 1,
            status: 1,
            created_at: 1,
          },
        },
      )
      .sort({ created_at: -1, id: -1 })
      .limit(3)
      .toArray();
    return job.array().parse(rows);
  }

  private async applications(db: Db, candidateId: string) {
    const rows = await db
      .collection('applications')
      .aggregate(
        [
          { $match: { candidate_id: { $in: [candidateId, new UUID(candidateId)] } } },
          { $sort: { applied_at: -1, id: -1 } },
          // Resolve titles independently of the three latest visible jobs.
          {
            $lookup: {
              from: 'jobs',
              localField: 'job_id',
              foreignField: 'id',
              pipeline: [{ $project: { _id: 0, title: 1 } }, { $limit: 1 }],
              as: 'job',
            },
          },
          {
            $project: {
              _id: 0,
              id: 1,
              candidate_id: 1,
              job_id: 1,
              status: 1,
              applied_at: 1,
              job_title: { $ifNull: [{ $first: '$job.title' }, null] },
            },
          },
        ],
        { maxTimeMS: 1200 },
      )
      .toArray();
    return application
      .array()
      .refine((items) => items.every((item) => item.candidate_id === candidateId))
      .parse(rows);
  }

  async read(candidateId: string) {
    const unavailable = new AppError(
      DashboardMessage.UNAVAILABLE,
      HTTP_STATUS.SERVICE_UNAVAILABLE,
      ERROR_CODES.RECRUITMENT_UNAVAILABLE,
    );
    if (!this.db) throw unavailable;
    const [jobs, applications] = await Promise.allSettled([
      this.latestJobs(this.db),
      this.applications(this.db, candidateId),
    ]);
    if (jobs.status === 'rejected' && applications.status === 'rejected') throw unavailable;
    if (jobs.status === 'rejected' || applications.status === 'rejected') {
      logger.warn(
        { jobs: jobs.status, applications: applications.status },
        DashboardMessage.PARTIAL,
      );
    }
    return {
      candidate_id: candidateId,
      jobs: jobs.status === 'fulfilled' ? jobs.value : null,
      applications: applications.status === 'fulfilled' ? applications.value : null,
    };
  }
}
