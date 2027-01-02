export interface OrganizationMemberRoleSummary {
  id: string;
  name: string;
  systemRoleKey: 'OWNER' | 'MANAGER' | 'RECRUITER' | null;
  isSystem: boolean;
}

export interface OrganizationAuthorizationContext {
  organizationId: string;
  membershipId: string;
  role: OrganizationMemberRoleSummary;
  permissions: readonly string[];
}

export interface FetchOrganizationPermissionsParams {
  organizationId: string;
  accessToken: string;
  requestId?: string;
}

export interface IOrganizationAuthorizationClient {
  /**
   * Fetches the authenticated member's live organization membership, role, and
   * effective permissions from Identity Service. Must fail closed on all errors.
   */
  getMyOrganizationPermissions(
    params: FetchOrganizationPermissionsParams,
  ): Promise<OrganizationAuthorizationContext>;
}
