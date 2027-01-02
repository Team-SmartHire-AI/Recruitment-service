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
      .find(
        { candidate_id: { $in: [candidateId, new UUID(candidateId)] } },
        {
          maxTimeMS: 1200,
          projection: { _id: 0, id: 1, candidate_id: 1, job_id: 1, status: 1, applied_at: 1 },
        },
      )
      .sort({ applied_at: -1, id: -1 })
      .toArray();
    const items = application
      .array()
      .refine((entries) => entries.every((item) => item.candidate_id === candidateId))
      .parse(rows);
    if (!items.length) return [];

    // MongoDB 7 cannot convert BSON UUIDs to strings in a lookup. Batch both
    // representations in one indexed query, independently of the latest jobs.
    const ids = [...new Set(items.map((item) => item.job_id.toLowerCase()))];
    const keys = ids.flatMap((id) => [id, id.toUpperCase(), new UUID(id)]);
    const jobs = await db
      .collection('jobs')
      .find(
        { id: { $in: keys } },
        {
          projection: { _id: 0, id: 1, title: 1 },
          maxTimeMS: 1200,
        },
      )
      .toArray();
    const titles = new Map(
      jobs.map((row) => [uuid.parse(row.id).toLowerCase(), text.parse(row.title)]),
    );
    return items.map((item) => ({
      ...item,
      job_title: titles.get(item.job_id.toLowerCase()) ?? null,
    }));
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
