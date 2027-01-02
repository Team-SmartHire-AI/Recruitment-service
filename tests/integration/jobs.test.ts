import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { MongoClient } from 'mongodb';
import { createJobDraft, jobUpdate, setupJobs } from '../../src/db/jobs';

test('jobs enforce the schema and keep applications linked across edits', async () => {
  const uri = process.env.TEST_MONGODB_URI;
  test.skip(!uri, 'Set TEST_MONGODB_URI to run MongoDB integration tests');
  const client = new MongoClient(uri!);
  const db = client.db('jobs_test_' + randomUUID());
  try {
    const jobs = await setupJobs(db);
    const recruiterId = randomUUID();
    const draft = createJobDraft(recruiterId);
    const { insertedId: jobId } = await jobs.insertOne(draft);
    await db.collection('applications').insertOne({ jobId });
    await setupJobs(db);
    expect((await jobs.indexes()).map((index) => index.key)).toEqual(
      expect.arrayContaining([
        { recruiterId: 1, createdAt: -1, _id: -1 },
        { recruiterId: 1, status: 1, createdAt: -1, _id: -1 },
        { status: 1, createdAt: -1, _id: -1 },
      ]),
    );
    expect(await db.collection('applications').indexExists('jobId_1')).toBe(true);
    const filter = { _id: jobId };
    const fields = {
      title: 'Developer',
      description: 'Build APIs',
      responsibilities: ['Write tests'],
      requiredSkills: ['TypeScript'],
      preferredSkills: ['MongoDB'],
      educationalQualifications: ['BSc'],
      minExperience: 1.5,
      maxExperience: 3,
    };
    const updated = await jobs.findOneAndUpdate(filter, jobUpdate(fields), {
      returnDocument: 'after',
    });
    expect(updated).toMatchObject({
      ...fields,
      recruiterId,
      status: 'DRAFT',
      createdAt: draft.createdAt,
    });
    expect(updated!.updatedAt.getTime()).toBeGreaterThan(draft.createdAt.getTime());
    expect(await db.collection('applications').countDocuments({ jobId })).toBe(1);
    for (const status of ['PUBLISHED', 'UNPUBLISHED', 'CLOSED'] as const) {
      await jobs.updateOne(filter, { $set: { status } });
    }
    await expect(
      db.collection('jobs').updateOne(filter, { $unset: { recruiterId: '' } }),
    ).rejects.toMatchObject({ code: 121 });
    for (const patch of [
      { minExperience: 4 },
      { maxExperience: -1 },
      { status: 'INVALID' },
      { recruiterId: '' },
      { requiredSkills: 'JS' },
    ]) {
      await expect(db.collection('jobs').updateOne(filter, { $set: patch })).rejects.toMatchObject({
        code: 121,
      });
    }
  } finally {
    try {
      await db.dropDatabase();
    } finally {
      await client.close();
    }
  }
});
