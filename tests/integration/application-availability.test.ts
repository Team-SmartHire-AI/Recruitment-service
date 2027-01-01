import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { MongoClient } from 'mongodb';
import { createJobDraft, setupJobs } from '../../src/db/jobs';
import { insertApplicationForPublishedJob } from '../../src/repositories/application.repository';
import { JobRepository } from '../../src/repositories/job.repository';

const unavailable = {
  statusCode: 409,
  message: 'This job is no longer available for applications.',
};

test('application inserts serialize with lifecycle changes and roll back on failure', async () => {
  const uri = process.env.TEST_MONGODB_REPLICA_SET_URI;
  test.skip(!uri, 'Set TEST_MONGODB_REPLICA_SET_URI to run transaction tests');
  const client = new MongoClient(uri!, { monitorCommands: true });
  const db = client.db('jobs_test_' + randomUUID());
  try {
    const collection = await setupJobs(db);
    const jobs = new JobRepository(collection);
    const applications = db.collection('applications');
    const recruiterId = randomUUID();
    const draft = createJobDraft(recruiterId, { title: 'Developer' });

    for (const status of ['UNPUBLISHED', 'CLOSED'] as const) {
      const { insertedId: jobId } = await collection.insertOne({ ...draft, status: 'PUBLISHED' });
      await client.withSession(async (session) => {
        session.startTransaction();
        await collection.updateOne({ _id: jobId }, { $set: { status } }, { session });
        const writeConflict = new Promise<void>((resolve) => {
          client.once('commandFailed', (event) => {
            expect(event.commandName).toBe('update');
            expect(event.failure).toMatchObject({ code: 112 });
            resolve();
          });
        });
        const rejection = expect(
          insertApplicationForPublishedJob(db, jobId, {}),
        ).rejects.toMatchObject(unavailable);
        await writeConflict;
        await session.commitTransaction();
        await rejection;
      });
      await expect(insertApplicationForPublishedJob(db, jobId, {})).rejects.toMatchObject(
        unavailable,
      );
      expect(await applications.countDocuments({ jobId })).toBe(0);
    }

    const { insertedId: jobId } = await collection.insertOne({ ...draft, status: 'PUBLISHED' });
    const submittedAt = new Date();
    const applicationId = await insertApplicationForPublishedJob(db, jobId, {
      history: [{ status: 'SUBMITTED', at: submittedAt }],
    });
    await expect(
      insertApplicationForPublishedJob(db, jobId, { _id: applicationId }),
    ).rejects.toMatchObject({ code: 11000 });
    const stored = await collection.findOne({ _id: jobId });
    expect(stored).toMatchObject({ updatedAt: draft.updatedAt, applicationRevision: 1 });
    const published = (await jobs.findOwned(jobId.toHexString(), recruiterId))!;
    expect(published).not.toHaveProperty('applicationRevision');
    await jobs.close(published);
    expect(await applications.find({ jobId }).toArray()).toEqual([
      { _id: applicationId, jobId, history: [{ status: 'SUBMITTED', at: submittedAt }] },
    ]);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});
