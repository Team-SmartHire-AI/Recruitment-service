# Recruitment Service

SmartHire's recruitment backend uses the repository pattern from [Common](https://github.com/Team-SmartHire-AI/Common/tree/21b02f8/repo-pattern).
The starter includes Express, TypeScript, dependency injection, request validation, logging and error handling.

## Run locally

Use Node.js 22 or later. The defaults work without an environment file.
Copy `.env.example` to `.env` to override them.

```sh
npm ci
npm run dev
```

Check [service health](http://localhost:3002/health).

## Development

Register dependencies in `src/container.ts` and routes in `src/routes`.
Repository interfaces and implementations live in `src/repositories`.

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Run the compiled server with `npm start`.

## Job storage

Set `MONGODB_URI` in `.env` to a MongoDB URI including the recruitment database name.
Run `npm run db:setup` before writing jobs. Repeating setup reapplies the jobs validator
and ensures indexes for recruiter listings and status filters ordered by creation time,
plus an index for application lookups.
It does not rewrite existing documents. The health endpoint runs without MongoDB.

Use `createJobDraft(recruiterId, fields)` in `src/db/jobs.ts` to set the Identity UUID,
DRAFT status and timestamps. MongoDB requires these values on insert. Draft content is
optional. Responsibilities, skills and qualifications default to empty string arrays.
Experience is measured in years and may include decimals.
Use `jobUpdate(fields)` for partial content edits with a server-generated update time.
Applications reference the job ObjectId through `applications.jobId` and remain separate
from the editable job document.

### Run job tests

Run `npm run test:unit` for the schema, validation, Identity, service, and repository
unit tests. Run `npm run test:integration` for the HTTP and MongoDB tests. Recruiter
HTTP tests use a local Identity stub.

- Set `TEST_MONGODB_URI` to a local test MongoDB server to enable the job schema and HTTP cases.
- Set `TEST_MONGODB_REPLICA_SET_URI` to a local MongoDB replica set to enable the stale-submission,
  history-preservation, and transaction race cases. Both variables can point to the same test
  replica set.

Each database-backed case creates and drops its own randomly named database. Cases
that need a missing test URI are reported as skipped.

## Create a job draft

Set `MONGODB_URI` to the recruitment database and run `npm run db:setup` before starting the API. Set `IDENTITY_SERVICE_URL` to the origin of the Identity service that provides `GET /api/v1/auth/me`. The local default is `http://localhost:3001`.

Send `POST /jobs` with an Identity access token in the `Authorization: Bearer <access-token>` header. Only active recruiters can create drafts. Identity supplies the owner ID.

Every draft field is optional. The accepted fields are `title`, `description`, `responsibilities`, `requiredSkills`, `preferredSkills`, `minExperience`, `maxExperience`, and `educationalQualifications`. For example, send `{"title":"Backend Developer"}` or `{}`. If both experience bounds are present, the minimum must be less than or equal to the maximum. Both bounds must be nonnegative.

A successful request returns `201` with the saved draft in `data`, including its ID, recruiter ID, `DRAFT` status, and timestamps. Rejected requests return `400` for invalid input, `401` for invalid credentials, `403` for an account without recruiter access, or `503` when Identity verification is unavailable.

Example draft request with `Content-Type: application/json`:

```json
{
  "title": "Backend Developer",
  "description": "Build recruitment APIs",
  "responsibilities": ["Maintain integrations"],
  "requiredSkills": ["TypeScript"],
  "minExperience": 1.5,
  "maxExperience": 4
}
```

Example `201` response:

```json
{
  "success": true,
  "message": "Job draft created successfully",
  "data": {
    "id": "507f1f77bcf86cd799439011",
    "recruiterId": "67dff73b-6695-41cd-ad99-657cb131a06c",
    "status": "DRAFT",
    "title": "Backend Developer",
    "description": "Build recruitment APIs",
    "responsibilities": ["Maintain integrations"],
    "requiredSkills": ["TypeScript"],
    "preferredSkills": [],
    "educationalQualifications": [],
    "minExperience": 1.5,
    "maxExperience": 4,
    "createdAt": "2026-12-31T09:00:00.000Z",
    "updatedAt": "2026-12-31T09:00:00.000Z"
  }
}
```

## Update a job posting

Send `PATCH /jobs/:jobId` with an Identity recruiter access token and at least one of the draft fields listed above. Only the owner can edit a posting. Omitted fields keep their values. A supplied list replaces the existing list, and an empty list clears it.

The API validates the resulting experience range, even when only one bound is supplied. A published posting must retain a nonblank title and description, at least one nonblank responsibility, and at least one nonblank required skill. Draft and unpublished postings can be incomplete.

Educational qualifications are optional. Supply an array of strings or use an empty array to clear the list. The API trims each supplied entry and rejects blank entries. Invalid job fields return `400 VALIDATION_ERROR` with a path and message for each issue in `error.details`. Array entries use paths such as `educationalQualifications.0`.

On create and when editing skills, the API trims skill names, collapses repeated whitespace, and preserves capitalization and list order. Blank names and case-insensitive duplicates within or across the two groups return `400`. To add, rename, or remove a skill, send the full desired array for that group. Send both arrays in one request to move a skill between groups, for example `{"requiredSkills":["TypeScript"],"preferredSkills":["Node.js","Docker"]}`.

A successful request returns `200` with the updated posting in `data`. Existing applications and their histories stay linked to the same job. Invalid edits return `400`, missing or inaccessible jobs return `404`, and closed jobs or concurrent changes that invalidate the edit snapshot return `409`.

For example, `{"title":"Senior Backend Developer","preferredSkills":[]}` changes the title
and clears preferred skills. The response uses the draft's job shape with the current status
and the message `Job updated successfully`.

## Get job details

Send `GET /jobs/:jobId` with an Identity recruiter access token. An active recruiter can read their own job at any status. The job ID must be a 24-character hexadecimal MongoDB ObjectId.

A successful request returns `200` with `success`, `message`, and `data`. The `data` object includes `id`, `recruiterId`, `status`, `createdAt`, and `updatedAt`. It returns `responsibilities`, `requiredSkills`, `preferredSkills`, and `educationalQualifications` as separate string arrays. Missing lists default to `[]`. The response includes `title`, `description`, `minExperience`, and `maxExperience` when set.

The API returns `400` for a malformed ID, `401` for missing or invalid credentials, `403` for accounts without active recruiter access, `404` for a missing job or a job owned by another recruiter, and `503` when Identity verification is unavailable.

## List recruiter jobs

Send `GET /jobs?status=DRAFT&search=developer&page=1&limit=10` with an Identity recruiter access token. Results and counts include only jobs owned by the authenticated recruiter.

All query parameters are optional. Filter by `DRAFT`, `PUBLISHED`, `UNPUBLISHED`, or `CLOSED`. Search matches a literal title substring, ignoring case and surrounding whitespace. A blank search applies no title filter. Pages start at 1 and the default page size is 10, with a maximum of 100. Invalid or unknown parameters return 400.

The standard success response contains `data.jobs` and `data.pagination`. Jobs are ordered by creation date, newest first, with descending ID breaking ties. Each summary contains `id`, `status`, `createdAt`, `updatedAt`, and `title` when set. Pagination contains `page`, `limit`, `total`, and `totalPages`. A page beyond the last match returns an empty array with the same filtered totals. With no matches, both totals are zero.

Example `200` response for a search with no matches:

```json
{
  "success": true,
  "message": "Jobs retrieved successfully",
  "data": {
    "jobs": [],
    "pagination": { "page": 1, "limit": 10, "total": 0, "totalPages": 0 }
  }
}
```

## Publish a draft

Send `PATCH /jobs/:jobId/publish` with an Identity recruiter access token and no request body. An active recruiter can publish a draft or republish an unpublished job they own. Both transitions validate the current stored requirements.

A draft needs a nonblank title and description, at least one nonblank responsibility, and at least one required skill. Preferred skills, experience bounds, and educational qualifications are optional. Supplied skills must be nonblank and unique across both groups. Supplied experience bounds must be nonnegative and ordered, and qualifications cannot contain blank entries.

The API returns `200` with the updated job in `data`. Its status is now `PUBLISHED`, which marks the job as eligible for candidate discovery and applications in the corresponding flows.

- `400` for an invalid job ID or stored content. Field errors appear in `error.details`, for example `[{ "path": "title", "message": "Supply a nonblank value" }]`.
- `401` for missing or invalid credentials, or `403` if the account cannot act as an active recruiter.
- `404` if the job is missing or belongs to another recruiter.
- `409` if the job is already published or closed, or changed during publication.

### Unpublish a job

Send `PATCH /jobs/:jobId/unpublish` with an Identity recruiter access token and no request body. The active recruiter who owns the published job receives `200` with the updated job in `data` and status `UNPUBLISHED`. Job requirements and existing application histories are preserved. The publish endpoint can restore the job to `PUBLISHED` after validation.

- `400` for an invalid job ID.
- `401` for missing or invalid credentials, or `403` if the account cannot act as an active recruiter.
- `404` if the job is missing or belongs to another recruiter.
- `409` if the job is outside the published state or its status changed before the update.

### Close a job

Send `PATCH /jobs/:jobId/close` with an Identity recruiter access token and no request body. An active recruiter can close a published or unpublished job they own. Success returns `200` with the updated job in `data` and status `CLOSED`. Existing applications and their histories stay linked. Closure is permanent.

- `400` for an invalid job ID.
- `401` for missing or invalid credentials, or `403` if the account cannot act as an active recruiter.
- `404` if the job is missing or belongs to another recruiter.
- `409` if the job is a draft, already closed, or its status changed before the update.

### Lifecycle matrix

| Current status | `/publish`                   | `/unpublish`  | `/close` | Public and open for applications |
| -------------- | ---------------------------- | ------------- | -------- | -------------------------------- |
| `DRAFT`        | `PUBLISHED` after validation | `409`         | `409`    | No                               |
| `PUBLISHED`    | `409`                        | `UNPUBLISHED` | `CLOSED` | Yes                              |
| `UNPUBLISHED`  | `PUBLISHED` after validation | `409`         | `CLOSED` | No                               |
| `CLOSED`       | `409`                        | `409`         | `409`    | No                               |

## Candidate job discovery

`GET /public/jobs` returns published jobs without an access token. It supports
`search` (title), `page` (default 1) and `limit` (default 10, maximum 100).
Results use the existing jobs and pagination response format, ordered newest first.
The endpoint rejects a supplied `status` filter.

`GET /public/jobs/:jobId` returns published job requirements without the recruiter ID.
Malformed IDs return `400`. Missing jobs and jobs in any other status return `404`.
The detail response uses the recruiter job detail shape with `status: "PUBLISHED"`
and omits `recruiterId`.

## Job API errors

An inverted experience range returns `400` with details keyed by field:

```json
{
  "success": false,
  "message": "Validation failed",
  "error": {
    "code": "VALIDATION_ERROR",
    "details": [
      { "path": "maxExperience", "message": "Must be greater than or equal to minExperience" }
    ]
  }
}
```

| HTTP status | `error.code`            | When it occurs                                                                                                      |
| ----------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `400`       | `INVALID_JSON`          | The body contains malformed JSON.                                                                                   |
| `400`       | `VALIDATION_ERROR`      | The body, query, job ID, or stored publication requirements are invalid. Field validation includes `error.details`. |
| `401`       | `UNAUTHORIZED`          | Recruiter credentials are missing or invalid.                                                                       |
| `403`       | `FORBIDDEN`             | The account lacks active recruiter access.                                                                          |
| `404`       | `NOT_FOUND`             | The job is missing, outside the recruiter's ownership, or unavailable on a public detail route.                     |
| `409`       | `CONFLICT`              | The transition is invalid, the job is closed for editing, or a concurrent change invalidated the write.             |
| `500`       | `INTERNAL_SERVER_ERROR` | An unexpected server error occurred.                                                                                |
| `503`       | `SERVICE_UNAVAILABLE`   | Identity verification is unavailable.                                                                               |

## Application availability

The SCRUM-35 submission workflow must pass its validated application data to
`insertApplicationForPublishedJob` in the application repository. It checks current
publication status and saves the application in one transaction. If the job is
unavailable, the repository throws `AppError` with status `409`, code `CONFLICT`,
and message “This job is no longer available for applications.” The HTTP submission
endpoint belongs to SCRUM-35.
The transaction writes an internal job revision to serialize the insert with lifecycle
changes. Submissions that commit before a lifecycle change remain linked to the job.

Before enabling submissions, rerun `npm run db:setup` to allow the internal revision.
The submission operation requires a MongoDB replica set or sharded cluster. Set
`TEST_MONGODB_REPLICA_SET_URI` to enable the transaction integration test.
