import { createIdentityClient, type VerifyRecruiter } from './clients/identity.client';
import type { IJobRepository } from './repositories/job.repository';
import { JobService, type IJobService } from './services/job.service';
import { JobController } from './controllers/job.controller';
import { AppError } from './errors/app.error';
import { env } from './config/env';
import { HealthController } from './controllers/health.controller';
import type { IHealthController } from './controllers/interfaces/health.controller.interface';
import { HealthService } from './services/health.service';
import type { IHealthService } from './services/interfaces/health.service.interface';

export interface AppContainer {
  healthService: IHealthService;
  verifyRecruiter: VerifyRecruiter;
  jobController: JobController;
  healthController: IHealthController;
}

export interface ContainerOverrides {
  healthService?: IHealthService;
  verifyRecruiter?: VerifyRecruiter;
  jobs?: IJobRepository;
}

export function createContainer(overrides: ContainerOverrides = {}): AppContainer {
  const healthService = overrides.healthService ?? new HealthService(env.serviceName);
  const healthController = new HealthController(healthService);

  const jobService: IJobService = new JobService(
    overrides.jobs ?? {
      async listPublished() {
        throw AppError.internal('Job storage is unconfigured');
      },
      async findPublished() {
        throw AppError.internal('Job storage is unconfigured');
      },
      async insert() {
        throw AppError.internal('Job storage is unconfigured');
      },
      async findOwned() {
        throw AppError.internal('Job storage is unconfigured');
      },
      async listOwned() {
        throw AppError.internal('Job storage is unconfigured');
      },
      async update() {
        throw AppError.internal('Job storage is unconfigured');
      },
      async publish() {
        throw AppError.internal('Job storage is unconfigured');
      },
      async close() {
        throw AppError.internal('Job storage is unconfigured');
      },
      async unpublish() {
        throw AppError.internal('Job storage is unconfigured');
      },
    },
  );

  return {
    verifyRecruiter: overrides.verifyRecruiter ?? createIdentityClient(env.identityServiceUrl),
    jobController: new JobController(jobService),
    healthService,
    healthController,
  };
}
