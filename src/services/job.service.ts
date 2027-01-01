import { ERROR_CODES, HTTP_STATUS } from '../constants/index';
import {
  createJobDraft,
  jobListQuery,
  jobPatch,
  publicJobListQuery,
  validateJobEdit,
  validateJobForPublication,
} from '../db/jobs';
import { AppError } from '../errors/app.error';
import type {
  IJobRepository,
  JobSummary,
  PublicJob,
  SavedJob,
} from '../repositories/job.repository';

interface JobPage {
  jobs: JobSummary[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

function validateJobId(id: string): void {
  if (!/^[a-f\d]{24}$/i.test(id)) {
    throw AppError.badRequest('Invalid job ID', ERROR_CODES.VALIDATION_ERROR);
  }
}

export interface IJobService {
  listPublishedJobs(query: unknown): Promise<JobPage>;
  getPublishedJob(id: string): Promise<PublicJob>;
  createDraft(recruiterId: string, fields: unknown): Promise<SavedJob>;
  getOwnedJob(recruiterId: string, id: string): Promise<SavedJob>;
  listOwnedJobs(recruiterId: string, query: unknown): Promise<JobPage>;
  update(recruiterId: string, id: string, fields: unknown): Promise<SavedJob>;
  publish(recruiterId: string, id: string): Promise<SavedJob>;
  unpublish(recruiterId: string, id: string): Promise<SavedJob>;
  close(recruiterId: string, id: string): Promise<SavedJob>;
}

export class JobService implements IJobService {
  constructor(private readonly jobs: IJobRepository) {}

  async listPublishedJobs(query: unknown): Promise<JobPage> {
    const filters = publicJobListQuery.parse(query);
    const { page, limit } = filters;
    const { jobs, total } = await this.jobs.listPublished(filters);
    return { jobs, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async getPublishedJob(id: string): Promise<PublicJob> {
    validateJobId(id);
    const job = await this.jobs.findPublished(id);
    if (!job) throw AppError.notFound('Job not found');
    return job;
  }

  async createDraft(recruiterId: string, fields: unknown): Promise<SavedJob> {
    return this.jobs.insert(createJobDraft(recruiterId, fields));
  }

  async getOwnedJob(recruiterId: string, id: string): Promise<SavedJob> {
    validateJobId(id);
    const current = await this.jobs.findOwned(id, recruiterId);
    if (!current) throw AppError.notFound('Job not found');
    return current;
  }

  async listOwnedJobs(recruiterId: string, query: unknown): Promise<JobPage> {
    const filters = jobListQuery.parse(query);
    const { page, limit } = filters;
    const { jobs, total } = await this.jobs.listOwned(recruiterId, filters);
    return { jobs, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async update(recruiterId: string, id: string, fields: unknown): Promise<SavedJob> {
    const current = await this.getOwnedJob(recruiterId, id);
    const patch = jobPatch.parse(fields);
    if (current.status === 'CLOSED') {
      throw new AppError(
        'Closed jobs cannot be edited',
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
      );
    }
    validateJobEdit(current, patch);
    const updated = await this.jobs.update(current, patch);
    if (!updated) {
      throw new AppError(
        'Job changed. Retry the update.',
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
      );
    }
    return updated;
  }

  async publish(recruiterId: string, id: string): Promise<SavedJob> {
    const current = await this.getOwnedJob(recruiterId, id);
    if (current.status !== 'DRAFT' && current.status !== 'UNPUBLISHED') {
      throw new AppError(
        'Only draft or unpublished jobs can be published',
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
      );
    }
    validateJobForPublication(current);
    const published = await this.jobs.publish(current);
    if (!published) {
      throw new AppError(
        'Job changed. Retry publication.',
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
      );
    }
    return published;
  }

  async unpublish(recruiterId: string, id: string): Promise<SavedJob> {
    const current = await this.getOwnedJob(recruiterId, id);
    if (current.status !== 'PUBLISHED') {
      throw new AppError(
        'Only published jobs can be unpublished',
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
      );
    }
    const unpublished = await this.jobs.unpublish(current);
    if (!unpublished) {
      throw new AppError(
        'Job changed. Retry unpublishing.',
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
      );
    }
    return unpublished;
  }

  async close(recruiterId: string, id: string): Promise<SavedJob> {
    const current = await this.getOwnedJob(recruiterId, id);
    if (current.status !== 'PUBLISHED' && current.status !== 'UNPUBLISHED') {
      throw new AppError(
        'Only published or unpublished jobs can be closed',
        HTTP_STATUS.CONFLICT,
        ERROR_CODES.CONFLICT,
      );
    }
    const closed = await this.jobs.close(current);
    if (!closed) {
      throw new AppError('Job changed. Retry closing.', HTTP_STATUS.CONFLICT, ERROR_CODES.CONFLICT);
    }
    return closed;
  }
}
