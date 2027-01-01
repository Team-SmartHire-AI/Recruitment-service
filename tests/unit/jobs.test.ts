import { randomUUID } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { expect, it, vi } from 'vitest';
import {
  createJobDraft,
  jobUpdate,
  validateJobEdit,
  validateJobForPublication,
} from '../../src/db/jobs';
import { JobService } from '../../src/services/job.service';

it('validates list queries before fetching and uses the repository total', async () => {
  const recruiterId = randomUUID();
  const listOwned = vi.fn(async () => ({ jobs: [], total: 11 }));
  const service = new JobService({
    insert: vi.fn(),
    listPublished: vi.fn(),
    findPublished: vi.fn(),
    findOwned: vi.fn(),
    publish: vi.fn(),
    unpublish: vi.fn(),
    close: vi.fn(),
    listOwned,
    update: vi.fn(),
  });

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
  const findOwned = vi.fn(async (jobId: string, owner: string) =>
    jobId === id && owner === recruiterId ? job : null,
  );
  const update = vi.fn();
  const service = new JobService({
    insert: vi.fn(),
    listPublished: vi.fn(),
    findPublished: vi.fn(),
    findOwned,
    listOwned: vi.fn(),
    update,
    publish: vi.fn(),
    unpublish: vi.fn(),
    close: vi.fn(),
  });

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
  expect(update).not.toHaveBeenCalled();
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
