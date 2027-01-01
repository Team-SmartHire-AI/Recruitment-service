import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { expect, it, vi } from 'vitest';
import {
  createJobDraft,
  JOB_STATUSES,
  jobUpdate,
  type Job,
  validateJobEdit,
  validateJobForPublication,
} from '../../src/db/jobs';
import type { IJobRepository } from '../../src/repositories/job.repository';
import { JobService } from '../../src/services/job.service';

function mockJobs() {
  return {
    insert: vi.fn<IJobRepository['insert']>(),
    listPublished: vi.fn<IJobRepository['listPublished']>(),
    findPublished: vi.fn<IJobRepository['findPublished']>(),
    findOwned: vi.fn<IJobRepository['findOwned']>(),
    publish: vi.fn<IJobRepository['publish']>(),
    unpublish: vi.fn<IJobRepository['unpublish']>(),
    close: vi.fn<IJobRepository['close']>(),
    listOwned: vi.fn<IJobRepository['listOwned']>(),
    update: vi.fn<IJobRepository['update']>(),
  };
}

it('validates list queries before fetching and uses the repository total', async () => {
  const recruiterId = randomUUID();
  const jobs = mockJobs();
  const listOwned = jobs.listOwned.mockResolvedValue({ jobs: [], total: 11 });
  const service = new JobService(jobs);

  for (const query of [{ page: '1.5' }, { limit: '101' }, { status: ['DRAFT'] }, { recruiterId }]) {
    await expect(service.listOwnedJobs(recruiterId, query)).rejects.toMatchObject({
      name: 'ZodError',
    });
  }
  expect(listOwned).not.toHaveBeenCalled();
  await expect(service.listOwnedJobs(recruiterId, { search: ' Developer ' })).resolves.toEqual({
    jobs: [],
    pagination: { page: 1, limit: 10, total: 11, totalPages: 2 },
  });
  expect(listOwned).toHaveBeenCalledWith(recruiterId, { search: 'Developer', page: 1, limit: 10 });
});

it('loads jobs only within the authenticated recruiter scope', async () => {
  const recruiterId = randomUUID();
  const id = new ObjectId().toHexString();
  const job = { ...createJobDraft(recruiterId), id };
  const jobs = mockJobs();
  const findOwned = jobs.findOwned.mockImplementation(async (jobId, owner) =>
    jobId === id && owner === recruiterId ? job : null,
  );
  const service = new JobService(jobs);

  await expect(service.getOwnedJob(recruiterId, 'malformed')).rejects.toMatchObject({
    statusCode: 400,
  });
  expect(findOwned).not.toHaveBeenCalled();
  await expect(service.getOwnedJob(recruiterId, id)).resolves.toEqual(job);
  const notFound = { statusCode: 404, message: 'Job not found' };
  await expect(
    service.getOwnedJob(recruiterId, new ObjectId().toHexString()),
  ).rejects.toMatchObject(notFound);
  await expect(service.getOwnedJob(randomUUID(), id)).rejects.toMatchObject(notFound);
  await expect(service.update(randomUUID(), id, { status: 'PUBLISHED' })).rejects.toMatchObject(
    notFound,
  );
  expect(jobs.update).not.toHaveBeenCalled();
});

it('passes a verified recruiter draft and validated edits to persistence', async () => {
  const recruiterId = randomUUID();
  const id = new ObjectId().toHexString();
  const draft = { ...createJobDraft(recruiterId, { maxExperience: 3 }), id };
  const edited = { ...draft, requiredSkills: ['TypeScript'] };
  const jobs = mockJobs();
  jobs.insert.mockResolvedValue(draft);
  jobs.findOwned.mockResolvedValue(draft);
  jobs.update.mockResolvedValueOnce(edited).mockResolvedValueOnce(null);
  const service = new JobService(jobs);

  await expect(service.createDraft(recruiterId, { maxExperience: 3 })).resolves.toEqual(draft);
  expect(jobs.insert).toHaveBeenCalledWith(
    expect.objectContaining({ recruiterId, status: 'DRAFT', maxExperience: 3 }),
  );
  await expect(service.update(recruiterId, id, { minExperience: 4 })).rejects.toMatchObject({
    name: 'ZodError',
  });
  expect(jobs.update).not.toHaveBeenCalled();
  await expect(
    service.update(recruiterId, id, { requiredSkills: [' TypeScript '] }),
  ).resolves.toEqual(edited);
  expect(jobs.update).toHaveBeenLastCalledWith(draft, { requiredSkills: ['TypeScript'] });
  await expect(service.update(recruiterId, id, { title: 'Developer' })).rejects.toMatchObject({
    statusCode: 409,
    code: 'CONFLICT',
  });
});

const lifecycle: Record<
  Job['status'],
  Partial<Record<'publish' | 'unpublish' | 'close', Job['status']>>
> = {
  DRAFT: { publish: 'PUBLISHED' },
  PUBLISHED: { unpublish: 'UNPUBLISHED', close: 'CLOSED' },
  UNPUBLISHED: { publish: 'PUBLISHED', close: 'CLOSED' },
  CLOSED: {},
};

it.each(JOB_STATUSES)('enforces lifecycle actions from %s', async (status) => {
  const recruiterId = randomUUID();
  const id = new ObjectId().toHexString();
  const current = {
    ...createJobDraft(recruiterId, {
      title: 'Developer',
      description: 'Build APIs',
      responsibilities: ['Maintain integrations'],
      requiredSkills: ['TypeScript'],
    }),
    id,
    status,
  };
  const jobs = mockJobs();
  jobs.findOwned.mockResolvedValue(current);
  const service = new JobService(jobs);

  for (const action of ['publish', 'unpublish', 'close'] as const) {
    const nextStatus = lifecycle[status][action];
    if (nextStatus) {
      const updated = { ...current, status: nextStatus };
      jobs[action].mockResolvedValueOnce(updated).mockResolvedValueOnce(null);
      await expect(service[action](recruiterId, id)).resolves.toEqual(updated);
      expect(jobs[action]).toHaveBeenCalledWith(current);
      await expect(service[action](recruiterId, id)).rejects.toMatchObject({ statusCode: 409 });
    } else {
      await expect(service[action](recruiterId, id)).rejects.toMatchObject({ statusCode: 409 });
      expect(jobs[action]).not.toHaveBeenCalled();
    }
  }
});

it('uses the public job lookups and rejects recruiter filters', async () => {
  const id = new ObjectId().toHexString();
  const jobs = mockJobs();
  jobs.findPublished.mockResolvedValue(null);
  jobs.listPublished.mockResolvedValue({ jobs: [], total: 0 });
  const service = new JobService(jobs);

  await expect(service.listPublishedJobs({ status: 'DRAFT' })).rejects.toMatchObject({
    name: 'ZodError',
  });
  expect(jobs.listPublished).not.toHaveBeenCalled();
  await expect(service.listPublishedJobs({ search: ' Developer ' })).resolves.toEqual({
    jobs: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
  });
  expect(jobs.listPublished).toHaveBeenCalledWith({ page: 1, limit: 10, search: 'Developer' });
  await expect(service.getPublishedJob(id)).rejects.toMatchObject({ statusCode: 404 });
  expect(jobs.findPublished).toHaveBeenCalledWith(id);
});

it('normalizes skill names and checks edits against the other stored group', () => {
  const draft = createJobDraft(randomUUID(), {
    requiredSkills: ['  Machine\t Learning ', 'Java'],
    preferredSkills: [' JavaScript '],
  });
  expect(draft.requiredSkills).toEqual(['Machine Learning', 'Java']);
  expect(draft.preferredSkills).toEqual(['JavaScript']);
  expect(() => validateJobEdit(draft, { preferredSkills: [' machine  learning '] })).toThrow(
    'may only appear once',
  );
  expect(() =>
    validateJobEdit(draft, {
      requiredSkills: ['Java'],
      preferredSkills: ['Machine Learning', 'JavaScript'],
    }),
  ).not.toThrow();
});

it.each([
  { requiredSkills: ['Java', ' java '] },
  { preferredSkills: ['Machine Learning', 'MACHINE  LEARNING'] },
  { requiredSkills: ['Java'], preferredSkills: [' JAVA '] },
  { requiredSkills: ['  '] },
])('rejects invalid skill groups on create (%j)', (fields) => {
  expect(() => createJobDraft(randomUUID(), fields)).toThrow();
});

it('defaults an incomplete job to a timestamped draft', () => {
  const recruiterId = randomUUID();
  const job = createJobDraft(recruiterId);
  expect(job).toEqual({
    recruiterId,
    status: 'DRAFT',
    responsibilities: [],
    requiredSkills: [],
    preferredSkills: [],
    educationalQualifications: [],
    createdAt: expect.any(Date),
    updatedAt: job.createdAt,
  });
});

it('rejects ownership and lifecycle fields in job content', () => {
  const fields = { title: 'Developer', recruiterId: randomUUID(), status: 'PUBLISHED' };
  expect(() => createJobDraft(randomUUID(), fields)).toThrow();
  expect(() => jobUpdate(fields)).toThrow();
});

it.each([
  [{ title: 42 }, ['title']],
  [{ responsibilities: 'Build APIs' }, ['responsibilities']],
  [{ minExperience: '2' }, ['minExperience']],
  [{ minExperience: -1 }, ['minExperience']],
  [{ maxExperience: -1 }, ['maxExperience']],
  [{ minExperience: 3, maxExperience: 2 }, ['maxExperience']],
  [{ educationalQualifications: 'BSc' }, ['educationalQualifications']],
  [{ educationalQualifications: ['  '] }, ['educationalQualifications', 0]],
  [{ educationalQualifications: [42] }, ['educationalQualifications', 0]],
] as const)('rejects invalid draft content %j with a field path', (fields, path) => {
  expect(() => createJobDraft(randomUUID(), fields)).toThrow(
    expect.objectContaining({ issues: [expect.objectContaining({ path })] }),
  );
});

it.each([{ minExperience: 0 }, { maxExperience: 1.5 }, { minExperience: 1.5, maxExperience: 1.5 }])(
  'accepts valid experience bounds %j',
  (fields) => {
    expect(createJobDraft(randomUUID(), fields)).toMatchObject(fields);
  },
);

it('trims submitted qualifications and allows clearing them', () => {
  expect(createJobDraft(randomUUID(), { educationalQualifications: ['  BSc  '] })).toMatchObject({
    educationalQualifications: ['BSc'],
  });
  expect(jobUpdate({ educationalQualifications: [] }).$set).toEqual({
    educationalQualifications: [],
  });
});

it('requires complete content only for publication and published edits', () => {
  const draft = createJobDraft(randomUUID());
  expect(() => validateJobEdit(draft, { title: 'Developer' })).not.toThrow();
  expect(() => validateJobForPublication(draft)).toThrow(
    expect.objectContaining({
      issues: ['title', 'description', 'responsibilities', 'requiredSkills'].map((field) =>
        expect.objectContaining({ path: [field] }),
      ),
    }),
  );
  const complete = {
    ...draft,
    title: 'Developer',
    description: 'Build APIs',
    responsibilities: ['Maintain integrations'],
    requiredSkills: ['TypeScript'],
  };
  expect(() => validateJobForPublication(complete)).not.toThrow();
  expect(() => validateJobEdit({ ...complete, status: 'PUBLISHED' }, { title: ' ' })).toThrow();
});

it('allows unrelated edits to legacy qualifications and validates them before publication', () => {
  const draft = { ...createJobDraft(randomUUID()), educationalQualifications: [' '] };
  expect(() => validateJobEdit(draft, { title: 'Developer' })).not.toThrow();
  expect(() => validateJobForPublication(draft)).toThrow(
    expect.objectContaining({
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ['educationalQualifications', 0] }),
      ]),
    }),
  );
});

it('reports missing publication fields alongside invalid stored requirements', () => {
  const draft = {
    ...createJobDraft(randomUUID()),
    requiredSkills: ['TypeScript'],
    preferredSkills: ['typescript'],
    minExperience: 3,
    maxExperience: 1,
    educationalQualifications: [' '],
  };
  expect(() => validateJobForPublication(draft)).toThrow(
    expect.objectContaining({
      issues: expect.arrayContaining(
        [
          ['title'],
          ['description'],
          ['responsibilities'],
          ['preferredSkills'],
          ['maxExperience'],
          ['educationalQualifications', 0],
        ].map((path) => expect.objectContaining({ path })),
      ),
    }),
  );
});
