import type {
  IOrganizationAuthorizationClient,
  OrganizationAuthorizationContext,
} from '../clients/interfaces/organization-authorization.client.interface';
import { logger } from '../config/logger';
import { RESPONSE_MESSAGES, type RecruitmentPermissionCode } from '../constants/index';
import { AppError } from '../errors/app.error';
import type {
  IOrganizationAuthorizationService,
  OrganizationAuthorizationRequest,
} from './interfaces/organization-authorization.service.interface';

export class OrganizationAuthorizationService implements IOrganizationAuthorizationService {
  constructor(private readonly client: IOrganizationAuthorizationClient) {}

  public async resolveAuthorizationContext(
    request: OrganizationAuthorizationRequest,
  ): Promise<OrganizationAuthorizationContext> {
    if (!request.accessToken.trim()) {
      throw AppError.unauthorized(RESPONSE_MESSAGES.AUTHENTICATION_REQUIRED);
    }

    const cached = request.requestCache?.get(request.organizationId);
    if (cached) {
      return cached;
    }

    const context = await this.client.getMyOrganizationPermissions({
      organizationId: request.organizationId,
      accessToken: request.accessToken,
      requestId: request.requestId,
    });

    request.requestCache?.set(request.organizationId, context);
    return context;
  }

  public async requireMembership(
    request: OrganizationAuthorizationRequest,
  ): Promise<OrganizationAuthorizationContext> {
    return this.resolveAuthorizationContext(request);
  }

  public async requirePermission(
    request: OrganizationAuthorizationRequest,
    permission: RecruitmentPermissionCode,
  ): Promise<OrganizationAuthorizationContext> {
    return this.requirePermissions(request, [permission]);
  }

  public async requirePermissions(
    request: OrganizationAuthorizationRequest,
    permissions: readonly RecruitmentPermissionCode[],
  ): Promise<OrganizationAuthorizationContext> {
    const context = await this.resolveAuthorizationContext(request);
    const granted = new Set(context.permissions);

    for (const required of permissions) {
      if (!granted.has(required)) {
        logger.warn(
          {
            requestId: request.requestId,
            organizationId: request.organizationId,
            membershipId: context.membershipId,
            requiredPermission: required,
            outcome: 'denied',
          },
          'Organization permission denied',
        );
        throw AppError.forbidden(RESPONSE_MESSAGES.ORGANIZATION_PERMISSION_DENIED);
      }
    }

    return context;
  }
}
