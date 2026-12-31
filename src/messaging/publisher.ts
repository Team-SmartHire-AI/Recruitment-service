import { DashboardEvent } from '../constants/events.constants';
import { createHash, randomUUID } from 'node:crypto';
import { Binary, BSON } from 'mongodb';
import { z } from 'zod';
import { createMongoClient } from '../config/mongodb';
import { relay } from './relay';

type Pending = {
  _id: string;
  fingerprint: string;
  version: number;
  eventId: string;
  pending: boolean;
};
// Standalone MongoDB has no change streams. Compare the dashboard fields only,
// including removed applications, and persist a pending revision before publishing.
export function startPublisher(uri: string, url: string) {
  const client = createMongoClient(uri);
  const db = client.db();
  const state = db.collection<Pending>('dashboard_outbox');
  const stop = relay(url, DashboardEvent.EXCHANGE, async (publish) => {
    const groups = new Map<string, ReturnType<typeof createHash>>();
    groups.set('jobs', createHash('sha256'));
    for await (const job of db
      .collection('jobs')
      .find(
        {},
        {
          projection: {
            id: 1,
            title: 1,
            location: 1,
            work_mode: 1,
            employment_type: 1,
            salary_min: 1,
            salary_max: 1,
            status: 1,
            created_at: 1,
            deadline: 1,
          },
        },
      )
      .sort({ _id: 1 })) {
      groups.get('jobs')!.update(BSON.serialize(job));
    }
    for await (const app of db
      .collection('applications')
      .find({}, { projection: { id: 1, job_id: 1, candidate_id: 1, status: 1, applied_at: 1 } })
      .sort({ _id: 1 })) {
      const owner = z
        .uuid()
        .safeParse(
          app.candidate_id instanceof Binary && app.candidate_id.sub_type === 4
            ? app.candidate_id.toUUID().toHexString()
            : app.candidate_id,
        );
      if (!owner.success) continue;
      const hash = groups.get(owner.data) ?? createHash('sha256');
      groups.set(owner.data, hash.update(BSON.serialize(app)));
    }
    const previous = new Map<string, string>();
    for await (const row of state.find({})) {
      previous.set(row._id, row.fingerprint);
      if (!groups.has(row._id)) groups.set(row._id, createHash('sha256'));
    }
    for (const [id, hash] of groups) {
      const fingerprint = hash.digest('hex');
      if (previous.get(id) === fingerprint) continue;
      await state.updateOne(
        { _id: id },
        { $set: { fingerprint, eventId: randomUUID(), pending: true }, $inc: { version: 1 } },
        { upsert: true },
      );
    }
    for await (const row of state.find({ pending: true }).sort({ version: 1 }).limit(100)) {
      const jobs = row._id === 'jobs';
      await publish(jobs ? DashboardEvent.JOB_CHANGED : DashboardEvent.APPLICATION_CHANGED, {
        eventId: row.eventId,
        version: row.version,
        data: jobs ? {} : { candidateId: row._id },
      });
      await state.updateOne({ _id: row._id, eventId: row.eventId }, { $set: { pending: false } });
    }
  });
  return async () => {
    await stop();
    await client.close();
  };
}
