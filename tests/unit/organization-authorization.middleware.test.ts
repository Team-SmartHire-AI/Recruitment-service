import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { OrganizationAuthorizationContext } from '../../src/clients/interfaces/organization-authorization.client.interface';
import { RecruitmentPermission } from '../../src/constants/index';
import { requireOrganizationPermission } from '../../src/middlewares/organization-authorization.middleware';
import { OrganizationAuthorizationService } from '../../src/services/organization-authorization.service';

const ORG_ID = '00000000-0000-4000-8000-000000000001';

function makeReq(params: Record<string, string>, headers: Record<string, string> = {}): Request {
  const lowered = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    params,
    get: (name: string) => lowered.get(name.toLowerCase()),
  } as unknown as Request;
}

function makeRes(): Response {
  return { locals: {} } as Response;
}

describe('requireOrganizationPermission middleware', () => {
  it('rejects missing Bearer token with 401 and invalid organizationId UUID with 400', async () => {
    const service = new OrganizationAuthorizationService({
      getMyOrganizationPermissions: vi.fn(),
    });
    const middleware = requireOrganizationPermission(service, RecruitmentPermission.JOB_CREATE);

    await expect(
      middleware(makeReq({ organizationId: ORG_ID }), makeRes(), vi.fn()),
    ).rejects.toMatchObject({
      statusCode: 401,
    });

    await expect(
      middleware(
        makeReq({ organizationId: 'not-a-uuid' }, { Authorization: 'Bearer tok' }),
        makeRes(),
        vi.fn(),
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('attaches trusted organizationAuth context and deduplicates calls across chained middlewares', async () => {
    const ctx: OrganizationAuthorizationContext = {
      organizationId: ORG_ID,
      membershipId: '00000000-0000-4000-8000-000000000010',
      role: {
        id: '00000000-0000-4000-8000-000000000020',
        name: 'Recruiter',
        systemRoleKey: 'RECRUITER',
        isSystem: true,
      },
      permissions: [RecruitmentPermission.JOB_VIEW, RecruitmentPermission.JOB_UPDATE],
    };
    const getMyOrganizationPermissions = vi.fn().mockResolvedValue(ctx);
    const service = new OrganizationAuthorizationService({ getMyOrganizationPermissions });

    const req = makeReq({ organizationId: ORG_ID }, { Authorization: 'Bearer tok' });
    const res = makeRes();
    const next = vi.fn();

    await requireOrganizationPermission(service, RecruitmentPermission.JOB_VIEW)(req, res, next);
    await requireOrganizationPermission(service, RecruitmentPermission.JOB_UPDATE)(req, res, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(res.locals['organizationAuth']).toEqual(ctx);
    expect(getMyOrganizationPermissions).toHaveBeenCalledTimes(1);
  });
});
