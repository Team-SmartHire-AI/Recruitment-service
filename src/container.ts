import { createMongoClient } from './config/mongodb';
import { CandidateDashboardService } from './services/candidate-dashboard.service';
import { CandidateDashboardController } from './controllers/candidate-dashboard.controller';
import { DashboardIdentity, type CandidateIdentity } from './services/candidate-identity.service';
import type { DashboardRepository } from './repositories/interfaces/dashboard.repository.interface';
import { MongoDashboardRepository } from './repositories/implementations/mongo-dashboard.repository';
import { env } from './config/env';
import { HealthController } from './controllers/health.controller';
import type { IHealthController } from './controllers/interfaces/health.controller.interface';
import { HealthService } from './services/health.service';
import type { IHealthService } from './services/interfaces/health.service.interface';

export interface AppContainer {
  close: () => Promise<void>;
  dashboardController: CandidateDashboardController;
  healthService: IHealthService;
  healthController: IHealthController;
}

export interface ContainerOverrides {
  identity?: CandidateIdentity;
  dashboard?: DashboardRepository;
  healthService?: IHealthService;
}

export function createContainer(overrides: ContainerOverrides = {}): AppContainer {
  const healthService = overrides.healthService ?? new HealthService(env.serviceName);
  const healthController = new HealthController(healthService);

  const client =
    env.mongodbUri && !overrides.dashboard ? createMongoClient(env.mongodbUri) : undefined;
  return {
    close: async () => {
      await client?.close();
    },
    dashboardController: new CandidateDashboardController(
      new CandidateDashboardService(
        overrides.identity ??
          new DashboardIdentity(
            env.dashboardPublicKey,
            env.dashboardTokenTtlSeconds,
            env.dashboardClockToleranceSeconds,
          ),
        overrides.dashboard ?? new MongoDashboardRepository(client?.db(), env.visibleJobStatus),
      ),
    ),
    healthService,
    healthController,
  };
}
