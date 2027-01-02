import { randomUUID } from 'node:crypto';
import { UUID, type Db } from 'mongodb';
import { expect, test } from 'vitest';
import { MongoDashboardRepository } from '../../src/repositories/implementations/mongo-dashboard.repository';

test('matches string and BSON job IDs in either direction and retains missing jobs', async () => {
  const owner = randomUUID();
  const first = randomUUID();
  const second = randomUUID();
  const applications = [first, new UUID(second), randomUUID()].map((job_id) => ({
    job_id,
    id: randomUUID(),
    candidate_id: new UUID(owner),
    applied_at: new Date(),
    status: 'APPLIED',
  }));
  const titles = [
    { id: new UUID(first), title: 'First' },
    { id: second, title: 'Second' },
  ];
  const lookups: unknown[][] = [];
  const db = {
    collection(name: string) {
      return {
        find(filter: { id?: { $in: unknown[] } }) {
          const ids = filter.id?.$in;
          if (ids) lookups.push(ids);
          return {
            sort() {
              return this;
            },
            limit() {
              return this;
            },
            async toArray() {
              if (name === 'applications') return applications;
              return titles.filter((row) =>
                ids?.some((id) =>
                  typeof row.id === 'string'
                    ? id === row.id
                    : id instanceof UUID && row.id.equals(id),
                ),
              );
            },
          };
        },
      };
    },
  } as unknown as Db;
  const result = await new MongoDashboardRepository(db, 'OPEN').read(owner);
  expect(lookups).toHaveLength(1);
  expect(result.applications?.map((item) => item.job_title)).toEqual(['First', 'Second', null]);
});
