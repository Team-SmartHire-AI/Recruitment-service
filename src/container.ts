import { IdentityOrganizationAuthorizationClient } from './clients/identity-organization-authorization.client';
import type { IOrganizationAuthorizationClient } from './clients/interfaces/organization-authorization.client.interface';
import { env } from './config/env';
import { HealthController } from './controllers/health.controller';
import type { IHealthController } from './controllers/interfaces/health.controller.interface';
import { HealthService } from './services/health.service';
import type { IHealthService } from './services/interfaces/health.service.interface';
import type { IOrganizationAuthorizationService } from './services/interfaces/organization-authorization.service.interface';
import { OrganizationAuthorizationService } from './services/organization-authorization.service';

export interface AppContainer {
  healthService: IHealthService;
  healthController: IHealthController;
  organizationAuthorizationClient: IOrganizationAuthorizationClient;
  organizationAuthorizationService: IOrganizationAuthorizationService;
}

export interface ContainerOverrides {
  healthService?: IHealthService;
  organizationAuthorizationClient?: IOrganizationAuthorizationClient;
  organizationAuthorizationService?: IOrganizationAuthorizationService;
}

export function createContainer(overrides: ContainerOverrides = {}): AppContainer {
  const healthService = overrides.healthService ?? new HealthService(env.serviceName);
  const healthController = new HealthController(healthService);
  const organizationAuthorizationClient =
    overrides.organizationAuthorizationClient ??
    new IdentityOrganizationAuthorizationClient({
      baseUrl: env.identityServiceBaseUrl,
      timeoutMs: env.identityServiceTimeoutMs,
    });
  const organizationAuthorizationService =
    overrides.organizationAuthorizationService ??
    new OrganizationAuthorizationService(organizationAuthorizationClient);

  return {
    healthService,
    healthController,
    organizationAuthorizationClient,
    organizationAuthorizationService,
  };
}
