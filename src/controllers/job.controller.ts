import type { Response } from 'express';
import { HTTP_STATUS } from '../constants/index';
import type { IJobService } from '../services/job.service';
import { sendSuccess } from '../utils/api-response';

export class JobController {
  constructor(private readonly service: IJobService) {}

  async listPublished(query: unknown, res: Response): Promise<void> {
    const result = await this.service.listPublishedJobs(query);
    sendSuccess(res, HTTP_STATUS.OK, 'Jobs retrieved successfully', result);
  }

  async getPublishedDetails(id: string, res: Response): Promise<void> {
    const job = await this.service.getPublishedJob(id);
    sendSuccess(res, HTTP_STATUS.OK, 'Job details retrieved successfully', {
      ...job,
      responsibilities: job.responsibilities ?? [],
      requiredSkills: job.requiredSkills ?? [],
      preferredSkills: job.preferredSkills ?? [],
      educationalQualifications: job.educationalQualifications ?? [],
    });
  }

  async createDraft(recruiterId: string, fields: unknown, res: Response): Promise<void> {
    const job = await this.service.createDraft(recruiterId, fields);
    sendSuccess(res, HTTP_STATUS.CREATED, 'Job draft created successfully', job);
  }

  async getDetails(recruiterId: string, id: string, res: Response): Promise<void> {
    const job = await this.service.getOwnedJob(recruiterId, id);
    sendSuccess(res, HTTP_STATUS.OK, 'Job details retrieved successfully', {
      ...job,
      responsibilities: job.responsibilities ?? [],
      requiredSkills: job.requiredSkills ?? [],
      preferredSkills: job.preferredSkills ?? [],
      educationalQualifications: job.educationalQualifications ?? [],
    });
  }

  async list(recruiterId: string, query: unknown, res: Response): Promise<void> {
    const result = await this.service.listOwnedJobs(recruiterId, query);
    sendSuccess(res, HTTP_STATUS.OK, 'Jobs retrieved successfully', result);
  }

  async update(recruiterId: string, id: string, fields: unknown, res: Response): Promise<void> {
    const job = await this.service.update(recruiterId, id, fields);
    sendSuccess(res, HTTP_STATUS.OK, 'Job updated successfully', job);
  }

  async publish(recruiterId: string, id: string, res: Response): Promise<void> {
    const job = await this.service.publish(recruiterId, id);
    sendSuccess(res, HTTP_STATUS.OK, 'Job published successfully', job);
  }

  async unpublish(recruiterId: string, id: string, res: Response): Promise<void> {
    const job = await this.service.unpublish(recruiterId, id);
    sendSuccess(res, HTTP_STATUS.OK, 'Job unpublished successfully', job);
  }

  async close(recruiterId: string, id: string, res: Response): Promise<void> {
    const job = await this.service.close(recruiterId, id);
    sendSuccess(res, HTTP_STATUS.OK, 'Job closed successfully', job);
  }
}
