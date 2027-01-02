import type { OrganizationAuthorizationContext } from '../../clients/interfaces/organization-authorization.client.interface';
import type { RecruitmentPermissionCode } from '../../constants/recruitment-permissions.constants';

export interface OrganizationAuthorizationRequest {
  organizationId: string;
  accessToken: string;
  requestId?: string;
  /**
   * Request-scoped cache ONLY (e.g., stored on Express `res.locals`).
   * Never share this Map across requests.
   */
  requestCache?: Map<string, OrganizationAuthorizationContext>;
}

export interface IOrganizationAuthorizationService {
  resolveAuthorizationContext(
    request: OrganizationAuthorizationRequest,
  ): Promise<OrganizationAuthorizationContext>;
  requireMembership(
    request: OrganizationAuthorizationRequest,
  ): Promise<OrganizationAuthorizationContext>;
  requirePermission(
    request: OrganizationAuthorizationRequest,
    permission: RecruitmentPermissionCode,
  ): Promise<OrganizationAuthorizationContext>;
  requirePermissions(
    request: OrganizationAuthorizationRequest,
    permissions: readonly RecruitmentPermissionCode[],
  ): Promise<OrganizationAuthorizationContext>;
}
