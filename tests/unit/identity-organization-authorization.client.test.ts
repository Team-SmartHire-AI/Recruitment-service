import { describe, expect, it, vi } from 'vitest';
import { IdentityOrganizationAuthorizationClient } from '../../src/clients/identity-organization-authorization.client';
import { RecruitmentPermission } from '../../src/constants/index';

const ORG_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_ORG_ID = '00000000-0000-4000-8000-000000000002';
const MEMBERSHIP_ID = '00000000-0000-4000-8000-000000000010';
const ROLE_ID = '00000000-0000-4000-8000-000000000020';

function makeOkResponse(overrideData: Record<string, unknown> = {}) {
  return new Response(
    JSON.stringify({
      success: true,
      message: 'Organization permissions retrieved successfully',
      data: {
        organizationId: ORG_ID,
        membershipId: MEMBERSHIP_ID,
        role: {
          id: ROLE_ID,
          name: 'Talent Acquisition Executive',
          systemRoleKey: null,
          isSystem: false,
        },
        permissions: [RecruitmentPermission.JOB_VIEW, RecruitmentPermission.JOB_CREATE],
        ...overrideData,
      },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('IdentityOrganizationAuthorizationClient', () => {
  it('calls GET /api/v1/organizations/:id/me/permissions with Bearer token and correlation ID', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(makeOkResponse());
    const client = new IdentityOrganizationAuthorizationClient({
      baseUrl: 'http://identity.local:3001/',
      timeoutMs: 2000,
      fetchImpl: fetchMock,
    });

    const result = await client.getMyOrganizationPermissions({
      organizationId: ORG_ID,
      accessToken: 'secret-token',
      requestId: 'req-123',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`http://identity.local:3001/api/v1/organizations/${ORG_ID}/me/permissions`);
    expect(init?.method).toBe('GET');
    expect(init?.headers).toMatchObject({
      Authorization: 'Bearer secret-token',
      'X-Request-Id': 'req-123',
    });
    expect(result.organizationId).toBe(ORG_ID);
    expect(result.permissions).toEqual([
      RecruitmentPermission.JOB_VIEW,
      RecruitmentPermission.JOB_CREATE,
    ]);
  });

  it('maps 401, 403, 404, and 500 responses fail-closed', async () => {
    const cases: Array<[number, number]> = [
      [401, 401],
      [403, 403],
      [404, 404],
      [500, 503],
      [502, 503],
    ];

    for (const [upstreamStatus, expectedStatus] of cases) {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response('{}', { status: upstreamStatus }));
      const client = new IdentityOrganizationAuthorizationClient({
        baseUrl: 'http://identity.local:3001',
        timeoutMs: 2000,
        fetchImpl: fetchMock,
      });

      await expect(
        client.getMyOrganizationPermissions({
          organizationId: ORG_ID,
          accessToken: 'tok',
        }),
      ).rejects.toMatchObject({ statusCode: expectedStatus });
    }
  });

  it('maps timeouts to 504 and network errors to 503 without leaking secrets', async () => {
    const timeoutErr = new Error('The operation was aborted due to timeout');
    timeoutErr.name = 'TimeoutError';
    const timeoutClient = new IdentityOrganizationAuthorizationClient({
      baseUrl: 'http://secret-internal-host:3001',
      timeoutMs: 100,
      fetchImpl: vi.fn<typeof fetch>().mockRejectedValueOnce(timeoutErr),
    });
    await expect(
      timeoutClient.getMyOrganizationPermissions({
        organizationId: ORG_ID,
        accessToken: 'super-secret-jwt',
      }),
    ).rejects.toMatchObject({ statusCode: 504 });

    const netClient = new IdentityOrganizationAuthorizationClient({
      baseUrl: 'http://secret-internal-host:3001',
      timeoutMs: 100,
      fetchImpl: vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('fetch failed')),
    });
    await expect(
      netClient.getMyOrganizationPermissions({
        organizationId: ORG_ID,
        accessToken: 'super-secret-jwt',
      }),
    ).rejects.toSatisfy((err: { statusCode?: number; message?: string }) => {
      return (
        err.statusCode === 503 &&
        !String(err.message).includes('secret-internal-host') &&
        !String(err.message).includes('super-secret-jwt')
      );
    });
  });

  it('fails closed with 503 on malformed JSON, invalid schema, or organizationId mismatch', async () => {
    const badJsonClient = new IdentityOrganizationAuthorizationClient({
      baseUrl: 'http://identity.local:3001',
      timeoutMs: 2000,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response('not-json', { status: 200 })),
    });
    await expect(
      badJsonClient.getMyOrganizationPermissions({ organizationId: ORG_ID, accessToken: 'tok' }),
    ).rejects.toMatchObject({ statusCode: 503 });

    const badSchemaClient = new IdentityOrganizationAuthorizationClient({
      baseUrl: 'http://identity.local:3001',
      timeoutMs: 2000,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 })),
    });
    await expect(
      badSchemaClient.getMyOrganizationPermissions({ organizationId: ORG_ID, accessToken: 'tok' }),
    ).rejects.toMatchObject({ statusCode: 503 });

    const mismatchClient = new IdentityOrganizationAuthorizationClient({
      baseUrl: 'http://identity.local:3001',
      timeoutMs: 2000,
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(makeOkResponse({ organizationId: OTHER_ORG_ID })),
    });
    await expect(
      mismatchClient.getMyOrganizationPermissions({ organizationId: ORG_ID, accessToken: 'tok' }),
    ).rejects.toMatchObject({ statusCode: 503 });
  });
});
