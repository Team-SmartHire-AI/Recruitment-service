import { ObjectId, type Db } from 'mongodb';
import { expect, it, vi } from 'vitest';
import { insertApplicationForPublishedJob } from '../../src/repositories/application.repository';

it('rejects an unavailable job before inserting an application', async () => {
  const jobId = new ObjectId();
  const updateOne = vi.fn().mockResolvedValue({ matchedCount: 0 });
  const insertOne = vi.fn();
  const session = { withTransaction: (run: () => Promise<unknown>) => run() };
  const db = {
    client: {
      withSession: (run: (activeSession: typeof session) => Promise<unknown>) => run(session),
    },
    collection: (name: string) => (name === 'jobs' ? { updateOne } : { insertOne }),
  } as unknown as Db;

  await expect(insertApplicationForPublishedJob(db, jobId, {})).rejects.toMatchObject({
    statusCode: 409,
    code: 'CONFLICT',
    message: 'This job is no longer available for applications.',
  });
  expect(updateOne).toHaveBeenCalledWith(
    { _id: jobId, status: 'PUBLISHED' },
    { $inc: { applicationRevision: 1 } },
    { session },
  );
  expect(insertOne).not.toHaveBeenCalled();
});
