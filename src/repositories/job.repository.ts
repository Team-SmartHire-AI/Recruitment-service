import { ObjectId, type Collection, type Filter, type WithId } from 'mongodb';
import { jobUpdate, type Job, type JobFields, type JobListQuery } from '../db/jobs';

export type SavedJob = Job & { id: string };
export type JobSummary = Pick<SavedJob, 'id' | 'title' | 'status' | 'createdAt' | 'updatedAt'>;

export interface IJobRepository {
  insert(draft: Job): Promise<SavedJob>;
  findOwned(id: string, recruiterId: string): Promise<SavedJob | null>;
  listOwned(
    recruiterId: string,
    query: JobListQuery,
  ): Promise<{ jobs: JobSummary[]; total: number }>;
  update(current: SavedJob, fields: JobFields): Promise<SavedJob | null>;
  publish(current: SavedJob): Promise<SavedJob | null>;
  unpublish(current: SavedJob): Promise<SavedJob | null>;
  close(current: SavedJob): Promise<SavedJob | null>;
}

function toSavedJob(job: WithId<Job> | null): SavedJob | null {
  if (!job) return null;
  const { _id, ...fields } = job;
  return { ...fields, id: _id.toHexString() };
}

export class JobRepository implements IJobRepository {
  constructor(private readonly jobs: Collection<Job>) {}

  async insert(draft: Job): Promise<SavedJob> {
    const { insertedId } = await this.jobs.insertOne({ ...draft });
    return { ...draft, id: insertedId.toHexString() };
  }

  async findOwned(id: string, recruiterId: string): Promise<SavedJob | null> {
    return toSavedJob(await this.jobs.findOne({ _id: new ObjectId(id), recruiterId }));
  }

  async publish(current: SavedJob): Promise<SavedJob | null> {
    const missing = { $exists: false };
    // Match the validated content so a concurrent edit cannot bypass validation.
    const filter = {
      _id: new ObjectId(current.id),
      recruiterId: current.recruiterId,
      status: current.status,
      title: current.title ?? missing,
      description: current.description ?? missing,
      responsibilities: current.responsibilities ?? missing,
      requiredSkills: current.requiredSkills ?? missing,
      preferredSkills: current.preferredSkills ?? missing,
      minExperience: current.minExperience ?? missing,
      maxExperience: current.maxExperience ?? missing,
      educationalQualifications: current.educationalQualifications ?? missing,
    };
    return toSavedJob(
      await this.jobs.findOneAndUpdate(
        filter,
        { $set: { status: 'PUBLISHED' }, $currentDate: { updatedAt: true } },
        { returnDocument: 'after' },
      ),
    );
  }

  async unpublish(current: SavedJob): Promise<SavedJob | null> {
    return toSavedJob(
      await this.jobs.findOneAndUpdate(
        { _id: new ObjectId(current.id), recruiterId: current.recruiterId, status: 'PUBLISHED' },
        { $set: { status: 'UNPUBLISHED' }, $currentDate: { updatedAt: true } },
        { returnDocument: 'after' },
      ),
    );
  }

  async close(current: SavedJob): Promise<SavedJob | null> {
    return toSavedJob(
      await this.jobs.findOneAndUpdate(
        { _id: new ObjectId(current.id), recruiterId: current.recruiterId, status: current.status },
        { $set: { status: 'CLOSED' }, $currentDate: { updatedAt: true } },
        { returnDocument: 'after' },
      ),
    );
  }

  async listOwned(recruiterId: string, { status, search, page, limit }: JobListQuery) {
    const filter: Filter<Job> = { recruiterId };
    if (status) filter.status = status;
    if (search) {
      filter.title = { $regex: search.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), $options: 'i' };
    }
    const total = await this.jobs.countDocuments(filter);
    if (page > Math.ceil(total / limit)) return { jobs: [], total };

    const jobs = await this.jobs
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .project<WithId<Omit<JobSummary, 'id'>>>({
        title: 1,
        status: 1,
        createdAt: 1,
        updatedAt: 1,
      })
      .map(({ _id, ...fields }) => ({ ...fields, id: _id.toHexString() }))
      .toArray();
    return { jobs, total };
  }

  async update(current: SavedJob, fields: JobFields): Promise<SavedJob | null> {
    const missing = { $exists: false };
    // Guard the values that the service used to validate the merged job.
    const filter = {
      _id: new ObjectId(current.id),
      recruiterId: current.recruiterId,
      status: current.status,
      minExperience: current.minExperience ?? missing,
      maxExperience: current.maxExperience ?? missing,
      ...((fields.requiredSkills !== undefined || fields.preferredSkills !== undefined) && {
        requiredSkills: current.requiredSkills ?? missing,
        preferredSkills: current.preferredSkills ?? missing,
      }),
      ...(current.status === 'PUBLISHED' && {
        title: current.title ?? missing,
        description: current.description ?? missing,
        responsibilities: current.responsibilities ?? missing,
        requiredSkills: current.requiredSkills ?? missing,
      }),
    };
    return toSavedJob(
      await this.jobs.findOneAndUpdate(filter, jobUpdate(fields), { returnDocument: 'after' }),
    );
  }
}
