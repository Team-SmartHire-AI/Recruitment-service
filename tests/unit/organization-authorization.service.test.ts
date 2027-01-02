import { describe, expect, it, vi } from 'vitest';
import type {
  IOrganizationAuthorizationClient,
  OrganizationAuthorizationContext,
} from '../../src/clients/interfaces/organization-authorization.client.interface';
import { RecruitmentPermission } from '../../src/constants/index';
import { AppError } from '../../src/errors/app.error';
import { OrganizationAuthorizationService } from '../../src/services/organization-authorization.service';

const ORG_ID = '00000000-0000-4000-8000-000000000001';

function makeContext(
  permissions: readonly string[],
  overrides: Partial<OrganizationAuthorizationContext> = {},
): OrganizationAuthorizationContext {
  return {
    organizationId: ORG_ID,
    membershipId: '00000000-0000-4000-8000-000000000010',
    role: {
      id: '00000000-0000-4000-8000-000000000020',
      name: 'Talent Acquisition Executive',
      systemRoleKey: null,
      isSystem: false,
    },
    permissions,
    ...overrides,
  };
}

describe('OrganizationAuthorizationService', () => {
  it('authorizes custom roles strictly by effective permissions', async () => {
    const client: IOrganizationAuthorizationClient = {
      getMyOrganizationPermissions: vi
        .fn()
        .mockResolvedValue(
          makeContext([
            RecruitmentPermission.JOB_VIEW,
            RecruitmentPermission.JOB_CREATE,
            RecruitmentPermission.APPLICATION_VIEW,
          ]),
        ),
    };
    const service = new OrganizationAuthorizationService(client);

    const ctx = await service.requirePermission(
      { organizationId: ORG_ID, accessToken: 'tok' },
      RecruitmentPermission.JOB_CREATE,
    );
    expect(ctx.organizationId).toBe(ORG_ID);

    await expect(
      service.requirePermission(
        { organizationId: ORG_ID, accessToken: 'tok' },
        RecruitmentPermission.JOB_UPDATE,
      ),
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      service.requirePermissions({ organizationId: ORG_ID, accessToken: 'tok' }, [
        RecruitmentPermission.JOB_VIEW,
        RecruitmentPermission.APPLICATION_MANAGE,
      ]),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('reuses authorization context within the same requestCache without extra upstream calls', async () => {
    const getMyOrganizationPermissions = vi
      .fn()
      .mockResolvedValue(
        makeContext([RecruitmentPermission.JOB_VIEW, RecruitmentPermission.JOB_UPDATE]),
      );
    const service = new OrganizationAuthorizationService({ getMyOrganizationPermissions });
    const requestCache = new Map<string, OrganizationAuthorizationContext>();

    await service.requirePermission(
      { organizationId: ORG_ID, accessToken: 'tok', requestCache },
      RecruitmentPermission.JOB_VIEW,
    );
    await service.requirePermission(
      { organizationId: ORG_ID, accessToken: 'tok', requestCache },
      RecruitmentPermission.JOB_UPDATE,
    );

    expect(getMyOrganizationPermissions).toHaveBeenCalledTimes(1);
  });

  it('propagates revoked membership (403) and rejects blank access tokens (401)', async () => {
    const client: IOrganizationAuthorizationClient = {
      getMyOrganizationPermissions: vi
        .fn()
        .mockRejectedValue(AppError.forbidden('You do not have access to this organization')),
    };
    const service = new OrganizationAuthorizationService(client);

    await expect(
      service.requireMembership({ organizationId: ORG_ID, accessToken: 'tok' }),
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      service.requireMembership({ organizationId: ORG_ID, accessToken: '   ' }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
});
