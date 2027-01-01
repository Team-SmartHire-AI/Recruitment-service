import type { ObjectId, Db, Document } from 'mongodb';
import { ERROR_CODES, HTTP_STATUS } from '../constants/index';
import type { Job } from '../db/jobs';
import { AppError } from '../errors/app.error';

export async function insertApplicationForPublishedJob(
  db: Db,
  jobId: ObjectId,
  application: Document,
): Promise<ObjectId> {
  const jobs = db.collection<Job & { applicationRevision?: number }>('jobs');
  const applications = db.collection('applications');

  return db.client.withSession((session) =>
    session.withTransaction(async () => {
      // A write to the same job serializes submission with recruiter lifecycle writes.
      const job = await jobs.updateOne(
        { _id: jobId, status: 'PUBLISHED' },
        { $inc: { applicationRevision: 1 } },
        { session },
      );
      if (job.matchedCount === 0) {
        throw new AppError(
          'This job is no longer available for applications.',
          HTTP_STATUS.CONFLICT,
          ERROR_CODES.CONFLICT,
        );
      }

      const result = await applications.insertOne({ ...application, jobId }, { session });
      return result.insertedId;
    }),
  );
}
