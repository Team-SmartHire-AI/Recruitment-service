import type { Db } from 'mongodb';
import { z } from 'zod';

export const JOB_STATUSES = ['DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'CLOSED'] as const;

const positiveIntegerQuery = z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(1));

export const jobListQuery = z.strictObject({
  status: z.enum(JOB_STATUSES).optional(),
  search: z.string().trim().optional(),
  page: positiveIntegerQuery.default(1),
  limit: positiveIntegerQuery.pipe(z.int().max(100)).default(10),
});

export const publicJobListQuery = jobListQuery.omit({ status: true });

export type JobListQuery = z.infer<typeof jobListQuery>;

const list = z.array(z.string()).optional();
const skills = z
  .array(z.string().transform((skill) => skill.trim().replace(/\s+/g, ' ')))
  .optional();
const years = z.number().nonnegative().optional();
const jobFields = z.strictObject({
  title: z.string().optional(),
  description: z.string().optional(),
  responsibilities: list,
  requiredSkills: skills,
  preferredSkills: skills,
  minExperience: years,
  maxExperience: years,
  educationalQualifications: z
    .array(z.string().trim().min(1, 'Educational qualification cannot be blank'))
    .optional(),
});

export type JobFields = z.infer<typeof jobFields>;

const skillGroups = jobFields
  .pick({ requiredSkills: true, preferredSkills: true })
  .strip()
  .superRefine((fields, ctx) => {
    const seen = new Set<string>();
    for (const group of ['requiredSkills', 'preferredSkills'] as const) {
      for (const skill of fields[group] ?? []) {
        const key = skill.toLowerCase();
        if (!key || seen.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: [group],
            message: key
              ? `Skill "${skill}" may only appear once across both skill groups`
              : 'Skill names cannot be blank',
          });
        }
        seen.add(key);
      }
    }
  });

export interface Job extends JobFields {
  recruiterId: string;
  status: (typeof JOB_STATUSES)[number];
  createdAt: Date;
  updatedAt: Date;
}

const draftFields = jobFields.refine(
  ({ minExperience, maxExperience }) =>
    minExperience === undefined || maxExperience === undefined || minExperience <= maxExperience,
  { path: ['maxExperience'], message: 'Must be greater than or equal to minExperience' },
);

export function createJobDraft(recruiterId: string, fields: unknown = {}): Job {
  const content = draftFields.parse(fields);
  skillGroups.parse(content);
  const now = new Date();
  return {
    ...content,
    responsibilities: content.responsibilities ?? [],
    requiredSkills: content.requiredSkills ?? [],
    preferredSkills: content.preferredSkills ?? [],
    educationalQualifications: content.educationalQualifications ?? [],
    recruiterId,
    status: 'DRAFT',
    createdAt: now,
    updatedAt: now,
  };
}

export function jobUpdate(fields: JobFields) {
  return { $set: jobFields.parse(fields), $currentDate: { updatedAt: true } } as const;
}

export const jobPatch = jobFields.refine((fields) => Object.keys(fields).length > 0, {
  message: 'Supply at least one job field to update',
});

const nonblank = z
  .string({ error: 'Supply a nonblank value' })
  .trim()
  .min(1, 'Supply a nonblank value');
const substantiveList = z.array(z.string()).refine((items) => items.some((item) => item.trim()), {
  message: 'Supply at least one nonblank entry',
});
const publishedFields = z.object({
  title: nonblank,
  description: nonblank,
  responsibilities: substantiveList,
  requiredSkills: substantiveList,
});

export function validateJobForPublication(job: JobFields): void {
  const issues: z.ZodIssue[] = [];
  for (const schema of [draftFields.strip(), skillGroups, publishedFields]) {
    const result = schema.safeParse(job);
    if (result.success) continue;
    const reportedFields = new Set(issues.map((issue) => issue.path[0]));
    issues.push(...result.error.issues.filter((issue) => !reportedFields.has(issue.path[0])));
  }
  if (issues.length) throw new z.ZodError(issues);
}

export function validateJobEdit(job: Job, fields: JobFields): void {
  const merged = {
    ...job,
    ...fields,
    // Allow unrelated edits to jobs saved before blank qualifications were rejected.
    educationalQualifications: fields.educationalQualifications,
  };
  if (job.status === 'PUBLISHED') {
    validateJobForPublication(merged);
    return;
  }
  const content = draftFields.strip().parse(merged);
  if (fields.requiredSkills !== undefined || fields.preferredSkills !== undefined) {
    skillGroups.parse(content);
  }
}

const stringList = { bsonType: 'array', items: { bsonType: 'string' } };
const experience = { bsonType: 'number', minimum: 0, maximum: Number.MAX_VALUE };

const validator = {
  $jsonSchema: {
    bsonType: 'object',
    additionalProperties: false,
    required: ['recruiterId', 'status', 'createdAt', 'updatedAt'],
    properties: {
      _id: { bsonType: 'objectId' },
      recruiterId: {
        bsonType: 'string',
        pattern: '^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$',
      },
      status: { enum: JOB_STATUSES },
      title: { bsonType: 'string' },
      description: { bsonType: 'string' },
      responsibilities: stringList,
      requiredSkills: stringList,
      preferredSkills: stringList,
      minExperience: experience,
      maxExperience: experience,
      educationalQualifications: stringList,
      applicationRevision: { bsonType: 'number', minimum: 0 },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
  $or: [
    { minExperience: { $exists: false } },
    { maxExperience: { $exists: false } },
    { $expr: { $lte: ['$minExperience', '$maxExperience'] } },
  ],
};

export async function setupJobs(db: Db) {
  const options = { validator, validationLevel: 'strict', validationAction: 'error' } as const;
  if (await db.listCollections({ name: 'jobs' }).hasNext()) {
    await db.command({ collMod: 'jobs', ...options });
  } else {
    await db.createCollection('jobs', options);
  }

  const jobs = db.collection<Job>('jobs');
  await jobs.createIndexes([
    { key: { recruiterId: 1, createdAt: -1, _id: -1 } },
    { key: { recruiterId: 1, status: 1, createdAt: -1, _id: -1 } },
    { key: { status: 1, createdAt: -1, _id: -1 } },
  ]);
  await db.collection('applications').createIndex({ jobId: 1 });
  return jobs;
}
