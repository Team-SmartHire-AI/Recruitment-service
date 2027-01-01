import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { MongoClient, ObjectId } from 'mongodb';
import { createApp } from '../../src/app';
import { createIdentityClient } from '../../src/clients/identity.client';
import { createContainer } from '../../src/container';
import { createJobDraft, JOB_STATUSES, setupJobs } from '../../src/db/jobs';
import { insertApplicationForPublishedJob } from '../../src/repositories/application.repository';
import { JobRepository } from '../../src/repositories/job.repository';

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}

async function close(server: Server): Promise<void> {
  if (!server.listening) return;
  await new Promise<void>((resolve, reject) =>
    server.close((err) => (err ? reject(err) : resolve())),
  );
}

function createIdentityStub(recruiterId: string, otherRecruiterId: string): Server {
  return createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/api/v1/auth/me') {
      res.writeHead(404).end();
      return;
    }
    const token = req.headers.authorization;
    if (token === 'Bearer invalid') {
      res.writeHead(401).end();
      return;
    }
    if (token === 'Bearer suspended') {
      res.writeHead(403).end();
      return;
    }
    if (token === 'Bearer unavailable') {
      res.writeHead(500).end();
      return;
    }
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        success: true,
        data: {
          id: token === 'Bearer other-recruiter' ? otherRecruiterId : recruiterId,
          role: ['Bearer other-recruiter', 'Bearer inactive'].includes(token ?? '')
            ? 'RECRUITER'
            : token?.split(' ')[1],
          status: token === 'Bearer inactive' ? 'UNVERIFIED' : 'ACTIVE',
        },
      }),
    );
  });
}

test('creates and edits jobs through the API for authorized, valid requests', async ({
  request,
}) => {
  const uri = process.env.TEST_MONGODB_URI;
  test.skip(!uri, 'Set TEST_MONGODB_URI to run MongoDB integration tests');
  const client = new MongoClient(uri!);
  const db = client.db('jobs_test_' + randomUUID());
  const recruiterId = randomUUID();
  const otherRecruiterId = randomUUID();
  const identity = createIdentityStub(recruiterId, otherRecruiterId);
  let app: Server | undefined;
  try {
    const collection = await setupJobs(db);
    let changeBeforeUpdating: object | undefined;
    const jobs = new (class extends JobRepository {
      override async update(...args: Parameters<JobRepository['update']>) {
        if (changeBeforeUpdating) {
          await collection.updateOne(
            { _id: new ObjectId(args[0].id) },
            { $set: changeBeforeUpdating },
          );
        }
        return super.update(...args);
      }
    })(collection);
    const identityUrl = await listen(identity);
    const container = createContainer({ jobs, verifyRecruiter: createIdentityClient(identityUrl) });
    const controller = container.jobController;
    const createDraft = controller.createDraft.bind(controller);
    const update = controller.update.bind(controller);
    let controllerCalls = 0;
    controller.createDraft = (...args) => {
      controllerCalls++;
      return createDraft(...args);
    };
    controller.update = (...args) => {
      controllerCalls++;
      return update(...args);
    };
    app = createServer(createApp(container));
    const url = (await listen(app)) + '/jobs';

    for (const data of [
      {},
      { title: 'Developer' },
      {
        title: 'Developer',
        description: 'Build APIs',
        responsibilities: ['Write tests'],
        requiredSkills: ['TypeScript'],
        preferredSkills: ['MongoDB'],
        minExperience: 1,
        maxExperience: 3,
        educationalQualifications: ['BSc'],
      },
    ]) {
      const response = await request.post(url, {
        data: data.requiredSkills
          ? { ...data, requiredSkills: [' TypeScript '], preferredSkills: [' MongoDB '] }
          : data,
        headers: { authorization: 'Bearer RECRUITER' },
      });
      expect(response.status()).toBe(201);
      const { data: draft } = await response.json();
      expect(draft).toMatchObject({ ...data, recruiterId, status: 'DRAFT' });
      expect(draft).not.toHaveProperty('_id');
      for (const field of [
        'responsibilities',
        'requiredSkills',
        'preferredSkills',
        'educationalQualifications',
      ] as const) {
        expect(draft[field]).toEqual(
          (data as Partial<Record<typeof field, string[]>>)[field] ?? [],
        );
      }
      const persisted = await collection.findOne({ _id: new ObjectId(draft.id) });
      expect(persisted).toMatchObject({
        ...data,
        recruiterId,
        status: 'DRAFT',
        createdAt: new Date(draft.createdAt),
        updatedAt: new Date(draft.updatedAt),
      });
      const details = await request.get(`${url}/${draft.id}`, {
        headers: { authorization: 'Bearer RECRUITER' },
      });
      expect(details.status()).toBe(200);
      expect((await details.json()).data).toEqual(draft);
    }
    const deniedCredentials = [
      ['', 401],
      ['invalid', 401],
      ['CANDIDATE', 403],
      ['ADMIN', 403],
      ['suspended', 403],
      ['inactive', 403],
      ['unavailable', 503],
    ] as const;
    const beforeDeniedCreates = controllerCalls;
    for (const [token, status] of deniedCredentials) {
      const headers = token ? { authorization: 'Bearer ' + token } : undefined;
      expect((await request.post(url, { data: {}, headers })).status()).toBe(status);
    }
    expect(controllerCalls).toBe(beforeDeniedCreates);
    for (const data of [
      { recruiterId: randomUUID() },
      { status: 'PUBLISHED' },
      { minExperience: 3, maxExperience: 1 },
      { minExperience: -1 },
      { title: 123 },
      { requiredSkills: 'JavaScript' },
      { requiredSkills: ['TypeScript', ' typescript '] },
      { requiredSkills: ['TypeScript'], preferredSkills: [' typescript '] },
    ]) {
      expect(
        (
          await request.post(url, { data, headers: { authorization: 'Bearer RECRUITER' } })
        ).status(),
      ).toBe(400);
    }
    for (const [data, path] of [
      [{ educationalQualifications: [' '] }, 'educationalQualifications.0'],
      [{ minExperience: 3, maxExperience: 1 }, 'maxExperience'],
      [{ status: 'PUBLISHED' }, 'status'],
    ] as const) {
      const invalid = await request.post(url, {
        data,
        headers: { authorization: 'Bearer RECRUITER' },
      });
      expect(invalid.status()).toBe(400);
      expect(await invalid.json()).toMatchObject({
        error: { code: 'VALIDATION_ERROR', details: [{ path, message: expect.any(String) }] },
      });
    }
    const textResponse = await request.post(url, {
      data: 'unparsed text',
      headers: { authorization: 'Bearer RECRUITER', 'content-type': 'text/plain' },
    });
    expect(textResponse.status()).toBe(400);
    expect(await collection.countDocuments()).toBe(3);

    const original = (await collection.findOne({ minExperience: 1 }))!;
    const jobUrl = url + '/' + original._id.toHexString();
    const applications = db.collection('applications');
    const { insertedId } = await applications.insertOne({
      jobId: original._id,
      candidateId: randomUUID(),
      history: [{ status: 'SUBMITTED', at: new Date() }],
    });
    const application = await applications.findOne({ _id: insertedId });
    const patch = (data: object, token = 'RECRUITER', target = jobUrl) =>
      request.patch(target, {
        data,
        headers: token ? { authorization: 'Bearer ' + token } : undefined,
      });

    const response = await patch({ title: 'Senior Developer' });
    expect(response.status()).toBe(200);
    const { _id, ...originalFields } = original;
    const { data: updated } = await response.json();
    expect(updated).toEqual({
      ...originalFields,
      id: _id.toHexString(),
      title: 'Senior Developer',
      createdAt: original.createdAt.toISOString(),
      updatedAt: expect.any(String),
    });
    expect(await collection.findOne({ _id })).toEqual({
      ...original,
      title: 'Senior Developer',
      updatedAt: new Date(updated.updatedAt),
    });
    expect(await applications.findOne({ _id: insertedId })).toEqual(application);

    const incomplete = (await collection.findOne({ title: { $exists: false } }))!;
    expect(
      (
        await patch({ description: 'Work in progress' }, 'RECRUITER', url + '/' + incomplete._id)
      ).status(),
    ).toBe(200);

    const beforeDeniedEdits = await collection.findOne({ _id });
    const beforeDeniedCalls = controllerCalls;
    for (const [token, status] of deniedCredentials) {
      expect((await patch({ title: 'Denied' }, token)).status()).toBe(status);
    }
    expect(controllerCalls).toBe(beforeDeniedCalls);
    const foreign = await patch({ title: 'Denied' }, 'other-recruiter');
    const missing = await patch({ title: 'Missing' }, 'RECRUITER', url + '/' + new ObjectId());
    expect(foreign.status()).toBe(404);
    expect(missing.status()).toBe(404);
    expect((await foreign.json()).error).toEqual((await missing.json()).error);
    expect(await collection.findOne({ _id })).toEqual(beforeDeniedEdits);
    expect((await patch({ title: 'Invalid' }, 'RECRUITER', url + '/malformed')).status()).toBe(400);
    for (const data of [
      {},
      { status: 'PUBLISHED' },
      { recruiterId: otherRecruiterId },
      { title: null },
    ]) {
      expect((await patch(data)).status()).toBe(400);
    }
    const beforeInvalidRange = await collection.findOne({ _id });
    const invalidRange = await patch({ minExperience: 4 });
    expect(invalidRange.status()).toBe(400);
    expect(await invalidRange.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR', details: [{ path: 'maxExperience' }] },
    });
    expect(await collection.findOne({ _id })).toEqual(beforeInvalidRange);
    const invalidQualification = await patch({ educationalQualifications: [' '] });
    expect(invalidQualification.status()).toBe(400);
    expect(await invalidQualification.json()).toMatchObject({
      error: { details: [{ path: 'educationalQualifications.0' }] },
    });
    expect(await collection.findOne({ _id })).toMatchObject({
      educationalQualifications: ['BSc'],
    });

    changeBeforeUpdating = { maxExperience: 1 };
    expect((await patch({ minExperience: 2 })).status()).toBe(409);
    changeBeforeUpdating = undefined;
    expect(await collection.findOne({ _id })).toMatchObject({ minExperience: 1, maxExperience: 1 });

    changeBeforeUpdating = { preferredSkills: ['Redis', 'MongoDB'] };
    expect((await patch({ requiredSkills: ['TypeScript', 'Redis'] })).status()).toBe(409);
    changeBeforeUpdating = undefined;
    const beforeDuplicate = await collection.findOne({ _id });
    const duplicate = await patch({ requiredSkills: [' redis '] });
    expect(duplicate.status()).toBe(400);
    expect(await duplicate.json()).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        details: [{ message: expect.stringContaining('may only appear once') }],
      },
    });
    expect(await collection.findOne({ _id })).toEqual(beforeDuplicate);

    const skills = {
      requiredSkills: ['TypeScript', 'Machine Learning'],
      preferredSkills: ['Docker', 'Redis'],
    };
    const skillEdit = await patch({
      requiredSkills: [' TypeScript ', 'Machine  Learning'],
      preferredSkills: [' Docker ', 'Redis'],
    });
    expect(skillEdit.status()).toBe(200);
    expect(await skillEdit.json()).toMatchObject({ data: skills });
    expect(await collection.findOne({ _id })).toMatchObject(skills);

    const move = {
      requiredSkills: ['TypeScript'],
      preferredSkills: ['Docker', 'Machine Learning'],
    };
    expect(await (await patch(move)).json()).toMatchObject({ data: move });

    await collection.updateOne(
      { _id },
      { $set: { status: 'PUBLISHED' }, $unset: { minExperience: '', maxExperience: '' } },
    );
    for (const [field, value] of [
      ['title', ' '],
      ['description', ''],
      ['responsibilities', []],
      ['requiredSkills', [' ']],
    ] as const) {
      const invalid = await patch({ [field]: value });
      expect(invalid.status()).toBe(400);
      expect(await invalid.json()).toMatchObject({ error: { details: [{ path: field }] } });
    }
    const cleared = await patch({ preferredSkills: [], educationalQualifications: [] });
    expect(cleared.status()).toBe(200);
    expect(await cleared.json()).toMatchObject({
      data: { status: 'PUBLISHED', preferredSkills: [], educationalQualifications: [] },
    });
    await collection.updateOne({ _id }, { $set: { status: 'UNPUBLISHED' } });
    expect((await patch({ requiredSkills: [] })).status()).toBe(200);
    await collection.updateOne({ _id }, { $set: { status: 'CLOSED' } });
    expect((await patch({ title: 'Closed edit' })).status()).toBe(409);
    expect(await applications.findOne({ _id: insertedId })).toEqual(application);
  } finally {
    if (app) await close(app);
    await close(identity);
    try {
      await db.dropDatabase();
    } finally {
      await client.close();
    }
  }
});

for (const action of ['unpublish', 'close'] as const) {
  test(`rejects a stale application after recruiters ${action} the job`, async ({ request }) => {
    const uri = process.env.TEST_MONGODB_REPLICA_SET_URI;
    test.skip(!uri, 'Set TEST_MONGODB_REPLICA_SET_URI to run transaction tests');
    const client = new MongoClient(uri!);
    const db = client.db('jobs_test_' + randomUUID());
    const recruiterId = randomUUID();
    const identity = createIdentityStub(recruiterId, randomUUID());
    let app: Server | undefined;
    try {
      const collection = await setupJobs(db);
      const verifyRecruiter = createIdentityClient(await listen(identity));
      const jobs = new JobRepository(collection);
      app = createServer(createApp(createContainer({ jobs, verifyRecruiter })));
      const url = await listen(app);
      const headers = { authorization: 'Bearer RECRUITER' };
      const draft = await request.post(url + '/jobs', {
        headers,
        data: {
          title: 'Developer',
          description: 'Build APIs',
          responsibilities: ['Maintain integrations'],
          requiredSkills: ['TypeScript'],
        },
      });
      expect(draft.status()).toBe(201);
      const id: string = (await draft.json()).data.id;
      const jobUrl = url + '/jobs/' + id;
      expect((await request.patch(jobUrl + '/publish', { headers })).status()).toBe(200);

      const publicListUrl = url + '/public/jobs';
      const publicDetailUrl = publicListUrl + '/' + id;
      const page = await request.get(publicDetailUrl);
      expect(page.status()).toBe(200);
      const jobId = new ObjectId((await page.json()).data.id);
      const original = {
        candidateId: randomUUID(),
        history: [
          { status: 'SUBMITTED', at: new Date('2026-12-30T09:00:00Z') },
          { status: 'IN_REVIEW', at: new Date('2026-12-30T10:00:00Z') },
        ],
      };
      const applicationId = await insertApplicationForPublishedJob(db, jobId, original);
      const applications = db.collection('applications');
      const saved = { ...original, _id: applicationId, jobId };
      const edit = await request.patch(jobUrl, { headers, data: { title: 'Senior Developer' } });
      expect(edit.status()).toBe(200);
      expect(await applications.findOne({ _id: applicationId })).toEqual(saved);

      const transition = await request.patch(jobUrl + '/' + action, { headers });
      expect(transition.status()).toBe(200);
      expect(await transition.json()).toMatchObject({
        data: { status: action === 'close' ? 'CLOSED' : 'UNPUBLISHED' },
      });
      expect((await request.get(publicDetailUrl)).status()).toBe(404);
      const publicList = await request.get(publicListUrl);
      expect(publicList.status()).toBe(200);
      expect(await publicList.json()).toMatchObject({
        data: { jobs: [], pagination: { total: 0 } },
      });

      const stale = { candidateId: randomUUID(), history: [original.history[0]] };
      await expect(insertApplicationForPublishedJob(db, jobId, stale)).rejects.toMatchObject({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'This job is no longer available for applications.',
      });
      expect(await applications.find({ jobId }).toArray()).toEqual([saved]);

      if (action === 'unpublish') {
        expect((await request.patch(jobUrl + '/publish', { headers })).status()).toBe(200);
        expect((await request.get(publicDetailUrl)).status()).toBe(200);
        const restoredList = await request.get(publicListUrl);
        expect(restoredList.status()).toBe(200);
        expect(await restoredList.json()).toMatchObject({
          data: { jobs: [{ id: jobId.toHexString() }], pagination: { total: 1 } },
        });
        const acceptedId = await insertApplicationForPublishedJob(db, jobId, stale);
        expect(await applications.findOne({ _id: acceptedId })).toEqual({
          ...stale,
          _id: acceptedId,
          jobId,
        });
        expect(await applications.findOne({ _id: applicationId })).toEqual(saved);
      }
    } finally {
      if (app) await close(app);
      await close(identity);
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    }
  });
}

test('returns structured job details only to the owning recruiter', async ({ request }) => {
  const recruiterId = randomUUID();
  const otherRecruiterId = randomUUID();
  const now = new Date();
  const requirements = {
    title: 'Developer',
    description: 'Build APIs',
    responsibilities: ['Write tests'],
    requiredSkills: ['TypeScript'],
    preferredSkills: ['MongoDB'],
    minExperience: 0,
    maxExperience: 2.5,
    educationalQualifications: ['BSc'],
  };
  const jobs = JOB_STATUSES.map((status) => ({
    ...(status === 'DRAFT' ? {} : requirements),
    id: new ObjectId().toHexString(),
    recruiterId,
    status,
    createdAt: now,
    updatedAt: now,
  }));
  const identity = createIdentityStub(recruiterId, otherRecruiterId);
  let app: Server | undefined;
  try {
    let lookups = 0;
    const identityUrl = await listen(identity);
    app = createServer(
      createApp(
        createContainer({
          verifyRecruiter: createIdentityClient(identityUrl),
          jobs: {
            insert: async () => {
              throw new Error('Unexpected insert');
            },
            listOwned: async () => ({ jobs: [], total: 0 }),
            listPublished: async () => ({ jobs: [], total: 0 }),
            findPublished: async () => null,
            findOwned: async (id, owner) => {
              lookups++;
              return jobs.find((job) => job.id === id && job.recruiterId === owner) ?? null;
            },
            update: async () => {
              throw new Error('Unexpected update');
            },
            publish: async () => {
              throw new Error('Unexpected publish');
            },
            close: async () => {
              throw new Error('Unexpected close');
            },
            unpublish: async () => {
              throw new Error('Unexpected unpublish');
            },
          },
        }),
      ),
    );
    const url = `${await listen(app)}/jobs`;
    const owner = { authorization: 'Bearer RECRUITER' };
    for (const job of jobs) {
      const response = await request.get(`${url}/${job.id}`, {
        headers: { authorization: 'Bearer CANDIDATE' },
      });
      expect(response.status()).toBe(403);
    }
    const draftId = jobs[0].id;
    for (const [token, status] of [
      ['invalid', 401],
      ['inactive', 403],
      ['unavailable', 503],
    ] as const) {
      const response = await request.get(`${url}/${draftId}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.status()).toBe(status);
    }
    expect((await request.get(`${url}/${draftId}`)).status()).toBe(401);
    expect((await request.get(`${url}/invalid-id`, { headers: owner })).status()).toBe(400);
    expect(lookups).toBe(0);

    for (const job of jobs) {
      const response = await request.get(`${url}/${job.id}`, { headers: owner });
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({
        success: true,
        message: 'Job details retrieved successfully',
        data: {
          responsibilities: [],
          requiredSkills: [],
          preferredSkills: [],
          educationalQualifications: [],
          ...job,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      });
    }

    const missing = await request.get(`${url}/${new ObjectId().toHexString()}`, { headers: owner });
    const unowned = await request.get(`${url}/${draftId}`, {
      headers: { authorization: 'Bearer other-recruiter' },
    });
    expect(missing.status()).toBe(404);
    expect(unowned.status()).toBe(404);
    expect(await unowned.json()).toEqual(await missing.json());
  } finally {
    if (app) await close(app);
    await close(identity);
  }
});

test('lists and counts only owned jobs with stable pagination', async ({ request }) => {
  const uri = process.env.TEST_MONGODB_URI;
  test.skip(!uri, 'Set TEST_MONGODB_URI to run MongoDB integration tests');
  const client = new MongoClient(uri!);
  const db = client.db('jobs_test_' + randomUUID());
  const recruiterId = randomUUID();
  const otherRecruiterId = randomUUID();
  const identity = createIdentityStub(recruiterId, otherRecruiterId);
  let app: Server | undefined;
  try {
    const collection = await setupJobs(db);
    const createdAt = new Date('2026-01-01T00:00:00Z');
    const first = new ObjectId();
    const second = new ObjectId();
    const published = new ObjectId();
    const untitled = new ObjectId();
    const base = { recruiterId, status: 'DRAFT', createdAt, updatedAt: createdAt } as const;
    await collection.insertMany([
      { ...base, _id: first, title: 'Backend Developer (API)', description: 'Build APIs' },
      { ...base, _id: second, title: 'Senior Developer (API)' },
      { ...base, _id: published, title: 'Developer (API)', status: 'PUBLISHED' },
      { ...base, _id: untitled, createdAt: new Date('2026-01-02T00:00:00Z') },
      { ...base, recruiterId: otherRecruiterId, title: 'Developer (API)' },
      { ...base, recruiterId: otherRecruiterId, title: 'Developer', status: 'PUBLISHED' },
    ]);
    const verifyRecruiter = createIdentityClient(await listen(identity));
    app = createServer(
      createApp(createContainer({ verifyRecruiter, jobs: new JobRepository(collection) })),
    );
    const url = (await listen(app)) + '/jobs';
    const headers = { Authorization: 'Bearer RECRUITER' };
    const all = await request.get(url, { headers });
    expect(all.status()).toBe(200);
    const { data } = await all.json();
    expect(data.jobs.map((job: { id: string }) => job.id)).toEqual(
      [untitled, published, second, first].map((id) => id.toHexString()),
    );
    expect(data.jobs[0]).not.toHaveProperty('title');
    expect(data.pagination).toEqual({ page: 1, limit: 10, total: 4, totalPages: 1 });

    const filtered = url + '?status=DRAFT&search=developer%20%28api%29&limit=1';
    for (const [page, id, title] of [
      [1, second, 'Senior Developer (API)'],
      [2, first, 'Backend Developer (API)'],
    ] as const) {
      const response = await request.get(filtered + '&page=' + page, { headers });
      expect(response.status()).toBe(200);
      expect((await response.json()).data).toEqual({
        jobs: [
          {
            id: id.toHexString(),
            title,
            status: 'DRAFT',
            createdAt: createdAt.toISOString(),
            updatedAt: createdAt.toISOString(),
          },
        ],
        pagination: { page, limit: 1, total: 2, totalPages: 2 },
      });
    }
    for (const [query, page, limit, total, totalPages] of [
      [filtered + '&page=3', 3, 1, 2, 2],
      [url + '?search=missing', 1, 10, 0, 0],
    ] as const) {
      const response = await request.get(query, { headers });
      expect(response.status()).toBe(200);
      expect((await response.json()).data).toEqual({
        jobs: [],
        pagination: { page, limit, total, totalPages },
      });
    }
    for (const query of [
      'status=UNKNOWN',
      'page=0',
      'limit=101',
      'page=1&page=2',
      'recruiterId=' + otherRecruiterId,
    ]) {
      expect((await request.get(url + '?' + query, { headers })).status()).toBe(400);
    }
    expect((await request.get(url)).status()).toBe(401);
    for (const [token, status] of [
      ['invalid', 401],
      ['CANDIDATE', 403],
      ['inactive', 403],
      ['unavailable', 503],
    ] as const) {
      const response = await request.get(url, { headers: { Authorization: 'Bearer ' + token } });
      expect(response.status()).toBe(status);
    }
  } finally {
    if (app) await close(app);
    await close(identity);
    await db.dropDatabase();
    await client.close();
  }
});

test('returns 500 when job persistence fails', async ({ request }) => {
  const app = createServer(
    createApp(
      createContainer({
        verifyRecruiter: async () => randomUUID(),
        jobs: {
          insert: async () => {
            throw new Error('Persistence failed');
          },
          listPublished: async () => ({ jobs: [], total: 0 }),
          findPublished: async () => null,
          findOwned: async () => null,
          publish: async () => null,
          unpublish: async () => null,
          close: async () => null,
          listOwned: async () => {
            throw new Error('Database unavailable');
          },
          update: async () => null,
        },
      }),
    ),
  );
  try {
    const url = await listen(app);
    expect((await request.post(url + '/jobs', { data: {} })).status()).toBe(500);
    expect((await request.get(url + '/jobs')).status()).toBe(500);
  } finally {
    await close(app);
  }
});

test('publishes, unpublishes and republishes owned jobs with lifecycle guards', async ({
  request,
}) => {
  const uri = process.env.TEST_MONGODB_URI;
  test.skip(!uri, 'Set TEST_MONGODB_URI to run MongoDB integration tests');
  const client = new MongoClient(uri!);
  const db = client.db('jobs_test_' + randomUUID());
  const recruiterId = randomUUID();
  const identity = createIdentityStub(recruiterId, randomUUID());
  let app: Server | undefined;
  try {
    const collection = await setupJobs(db);
    const createdAt = new Date('2026-01-01T00:00:00Z');
    const base = { recruiterId, createdAt, updatedAt: createdAt, status: 'DRAFT' } as const;
    const fields = {
      title: 'Developer',
      description: 'Build APIs',
      responsibilities: ['Maintain integrations'],
      requiredSkills: ['TypeScript'],
    };
    const { insertedIds } = await collection.insertMany([
      { ...base, ...fields },
      base,
      { ...base, ...fields, status: 'UNPUBLISHED' },
      { ...base, ...fields, status: 'CLOSED' },
      { ...base, ...fields, educationalQualifications: [] },
      { ...base, ...fields, educationalQualifications: [] },
    ]);
    const jobs = new (class extends JobRepository {
      override async publish(current: Parameters<JobRepository['publish']>[0]) {
        if (
          current.id === insertedIds[2].toHexString() ||
          current.id === insertedIds[4].toHexString()
        ) {
          await this.update(current, { title: '' });
        }
        return super.publish(current);
      }
    })(collection);
    const verifyRecruiter = createIdentityClient(await listen(identity));
    app = createServer(createApp(createContainer({ jobs, verifyRecruiter })));
    const url = (await listen(app)) + '/jobs';
    const transition = (
      action: 'publish' | 'unpublish' | 'close',
      id: ObjectId | string,
      token = 'RECRUITER',
    ) =>
      request.patch(`${url}/${id}/${action}`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
    const publish = (id: ObjectId | string, token?: string) => transition('publish', id, token);
    const unpublish = (id: ObjectId | string, token?: string) => transition('unpublish', id, token);
    const closeJob = (id: ObjectId | string, token?: string) => transition('close', id, token);

    for (const [token, status] of [
      ['', 401],
      ['invalid', 401],
      ['CANDIDATE', 403],
      ['inactive', 403],
      ['other-recruiter', 404],
    ] as const) {
      expect((await publish(insertedIds[0], token)).status()).toBe(status);
      expect((await unpublish(insertedIds[0], token)).status()).toBe(status);
      expect((await closeJob(insertedIds[0], token)).status()).toBe(status);
    }
    expect((await publish('bad-id')).status()).toBe(400);
    expect((await publish(new ObjectId())).status()).toBe(404);
    const incomplete = await publish(insertedIds[1]);
    expect(incomplete.status()).toBe(400);
    expect(await incomplete.json()).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
        details: ['title', 'description', 'responsibilities', 'requiredSkills'].map((path) => ({
          path,
          message: expect.any(String),
        })),
      },
    });
    expect(await collection.findOne({ _id: insertedIds[1] })).toMatchObject(base);

    for (const index of [2, 3, 4]) {
      expect((await publish(insertedIds[index])).status()).toBe(409);
    }
    expect(await collection.findOne({ _id: insertedIds[2] })).toMatchObject({
      status: 'UNPUBLISHED',
      title: '',
    });
    expect(await collection.findOne({ _id: insertedIds[4] })).toMatchObject({
      status: 'DRAFT',
      title: '',
    });

    const application = { jobId: insertedIds[0], history: [{ status: 'SUBMITTED', createdAt }] };
    const applications = db.collection('applications');
    const { insertedId } = await applications.insertOne(application);
    const responses = await Promise.all([publish(insertedIds[0]), publish(insertedIds[0])]);
    expect(responses.map((response) => response.status()).sort()).toEqual([200, 409]);
    const { data } = await responses.find((response) => response.ok())!.json();
    expect(data).toMatchObject({
      ...fields,
      id: insertedIds[0].toHexString(),
      recruiterId,
      status: 'PUBLISHED',
      createdAt: createdAt.toISOString(),
    });
    expect(Date.parse(data.updatedAt)).toBeGreaterThan(createdAt.getTime());

    expect((await publish(insertedIds[0])).status()).toBe(409);
    expect((await closeJob('bad-id')).status()).toBe(400);
    expect((await closeJob(new ObjectId())).status()).toBe(404);
    expect((await closeJob(insertedIds[1])).status()).toBe(409);
    expect((await unpublish('bad-id')).status()).toBe(400);
    expect((await unpublish(new ObjectId())).status()).toBe(404);
    for (const index of [1, 2, 3]) {
      expect((await unpublish(insertedIds[index])).status()).toBe(409);
    }

    const unpublishResponses = await Promise.all([
      unpublish(insertedIds[0]),
      unpublish(insertedIds[0]),
    ]);
    expect(unpublishResponses.map((response) => response.status()).sort()).toEqual([200, 409]);
    const unpublished = await unpublishResponses.find((response) => response.ok())!.json();
    expect(unpublished.data).toMatchObject({
      ...data,
      status: 'UNPUBLISHED',
      updatedAt: expect.any(String),
    });
    const headers = { authorization: 'Bearer RECRUITER' };
    const unpublishedList = await request.get(`${url}?status=UNPUBLISHED`, { headers });
    expect(unpublishedList.status()).toBe(200);
    expect(await unpublishedList.json()).toMatchObject({
      data: { jobs: expect.arrayContaining([expect.objectContaining({ id: data.id })]) },
    });
    const publishedList = await request.get(`${url}?status=PUBLISHED`, { headers });
    expect(publishedList.status()).toBe(200);
    expect(await publishedList.json()).toMatchObject({ data: { jobs: [] } });

    const editTitle = (title: string) =>
      request.patch(`${url}/${data.id}`, { headers, data: { title } });
    expect((await editTitle('')).status()).toBe(200);
    const invalidRepublish = await publish(insertedIds[0]);
    expect(invalidRepublish.status()).toBe(400);
    expect(await invalidRepublish.json()).toMatchObject({
      error: { code: 'VALIDATION_ERROR', details: [expect.objectContaining({ path: 'title' })] },
    });
    expect(await collection.findOne({ _id: insertedIds[0] })).toMatchObject({
      status: 'UNPUBLISHED',
    });
    expect((await editTitle(fields.title)).status()).toBe(200);
    const republished = await publish(insertedIds[0]);
    expect(republished.status()).toBe(200);
    expect(await republished.json()).toMatchObject({
      data: { id: data.id, status: 'PUBLISHED', ...fields },
    });
    expect(await applications.findOne({ _id: insertedId })).toEqual({
      ...application,
      _id: insertedId,
    });
    expect((await publish(insertedIds[5])).status()).toBe(200);

    const list = await request.get(`${url}?status=PUBLISHED`, {
      headers: { authorization: 'Bearer RECRUITER' },
    });
    expect(list.status()).toBe(200);
    expect(await list.json()).toMatchObject({
      data: {
        pagination: { total: 2 },
        jobs: expect.arrayContaining([expect.objectContaining({ id: data.id })]),
      },
    });

    const closeResponses = await Promise.all([closeJob(data.id), closeJob(data.id)]);
    expect(closeResponses.map((response) => response.status()).sort()).toEqual([200, 409]);
    const closed = await closeResponses.find((response) => response.ok())!.json();
    expect(closed.data).toMatchObject({ id: data.id, status: 'CLOSED', ...fields });
    expect(Date.parse(closed.data.updatedAt)).toBeGreaterThan(createdAt.getTime());
    expect((await closeJob(data.id)).status()).toBe(409);
    expect((await publish(data.id)).status()).toBe(409);
    expect((await unpublish(data.id)).status()).toBe(409);
    expect((await editTitle('New title')).status()).toBe(409);
    const closedUnpublished = await closeJob(insertedIds[2]);
    expect(closedUnpublished.status()).toBe(200);
    expect(await closedUnpublished.json()).toMatchObject({ data: { status: 'CLOSED' } });

    const remainingPublished = await request.get(`${url}?status=PUBLISHED`, { headers });
    expect(
      (await remainingPublished.json()).data.jobs.map((job: { id: string }) => job.id),
    ).toEqual([insertedIds[5].toHexString()]);
    const closedList = await request.get(`${url}?status=CLOSED`, { headers });
    expect(await closedList.json()).toMatchObject({
      data: { jobs: expect.arrayContaining([expect.objectContaining({ id: data.id })]) },
    });
    expect(await applications.findOne({ _id: insertedId })).toEqual({
      ...application,
      _id: insertedId,
    });
  } finally {
    if (app) await close(app);
    await close(identity);
    try {
      await db.dropDatabase();
    } finally {
      await client.close();
    }
  }
});

test('public discovery exposes only published jobs and candidate fields', async ({ request }) => {
  const uri = process.env.TEST_MONGODB_URI;
  test.skip(!uri, 'Set TEST_MONGODB_URI to run MongoDB integration tests');
  const client = new MongoClient(uri!);
  const db = client.db('jobs_test_' + randomUUID());
  let app: Server | undefined;
  try {
    const collection = await setupJobs(db);
    const jobs = new JobRepository(collection);
    const recruiterId = randomUUID();
    const fields = {
      title: 'Platform Developer',
      description: 'Build infrastructure',
      responsibilities: ['Maintain services'],
      requiredSkills: ['TypeScript'],
      preferredSkills: ['MongoDB'],
      minExperience: 1,
      maxExperience: 4,
      educationalQualifications: ['Degree or equivalent experience'],
    };
    const seed = await collection.insertMany(
      JOB_STATUSES.map((status) => ({
        ...createJobDraft(recruiterId, fields),
        status,
        ...(status === 'PUBLISHED' && { applicationRevision: 1 }),
      })),
    );
    const publishedId = seed.insertedIds[1]!.toHexString();
    app = createServer(
      createApp(
        createContainer({
          jobs,
          verifyRecruiter: async () => {
            throw new Error('Public routes must not verify recruiter identity');
          },
        }),
      ),
    );
    const url = await listen(app);
    const list = await request.get(url + '/public/jobs?search=developer&limit=1');
    expect(list.status()).toBe(200);
    expect((await list.json()).data).toMatchObject({
      jobs: [{ id: publishedId, status: 'PUBLISHED', title: fields.title }],
      pagination: { page: 1, limit: 1, total: 1, totalPages: 1 },
    });
    expect((await list.json()).data.jobs[0]).not.toHaveProperty('recruiterId');
    const nextPage = await request.get(url + '/public/jobs?page=2&limit=1');
    expect((await nextPage.json()).data).toMatchObject({ jobs: [], pagination: { total: 1 } });
    expect((await request.get(url + '/public/jobs?status=DRAFT')).status()).toBe(400);
    expect((await request.get(url + '/public/jobs/bad-id')).status()).toBe(400);

    const detailUrl = url + '/public/jobs/' + publishedId;
    const detail = await request.get(detailUrl);
    expect(detail.status()).toBe(200);
    const { data } = await detail.json();
    expect(data).toMatchObject({ id: publishedId, ...fields });
    expect(data).not.toHaveProperty('recruiterId');
    expect(data).not.toHaveProperty('applicationRevision');

    for (const id of [
      seed.insertedIds[0],
      seed.insertedIds[2],
      seed.insertedIds[3],
      new ObjectId(),
    ]) {
      expect((await request.get(url + '/public/jobs/' + id!.toHexString())).status()).toBe(404);
    }
    const published = (await jobs.findOwned(publishedId, recruiterId))!;
    const unpublished = (await jobs.unpublish(published))!;
    expect((await request.get(detailUrl)).status()).toBe(404);
    await jobs.publish(unpublished);
    expect((await request.get(detailUrl)).status()).toBe(200);
    await jobs.close(published);
    expect((await request.get(detailUrl)).status()).toBe(404);
  } finally {
    if (app) await close(app);
    await db.dropDatabase();
    await client.close();
  }
});
