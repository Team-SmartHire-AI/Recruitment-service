import { z } from 'zod';
import { logger } from '../config/logger';
import { HTTP_HEADERS, HTTP_STATUS, RESPONSE_MESSAGES } from '../constants/index';
import { AppError } from '../errors/app.error';
import type {
  FetchOrganizationPermissionsParams,
  IOrganizationAuthorizationClient,
  OrganizationAuthorizationContext,
} from './interfaces/organization-authorization.client.interface';

const identityMyPermissionsResponseSchema = z.object({
  success: z.literal(true),
  message: z.string().optional(),
  data: z.object({
    organizationId: z.string().uuid(),
    membershipId: z.string().uuid(),
    role: z.object({
      id: z.string().uuid(),
      name: z.string().min(1),
      systemRoleKey: z.enum(['OWNER', 'MANAGER', 'RECRUITER']).nullable(),
      isSystem: z.boolean(),
    }),
    permissions: z.array(z.string().min(1)),
  }),
});

export interface IdentityOrganizationAuthorizationClientOptions {
  baseUrl: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}

function isTimeoutError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const name = (error as { name?: unknown }).name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/**
 * Calls Identity Service's live member-permissions endpoint:
 *   GET /api/v1/organizations/:organizationId/me/permissions
 *
 * Uses the caller's verified Bearer access token so Identity Service validates
 * tokenVersion, active user status, active session, active organization membership,
 * and current role permissions directly against PostgreSQL.
 *
 * Note: Replace with POST /internal/v1/organizations/authorize once Identity Service
 * introduces authenticated service-to-service credentials.
 */
export class IdentityOrganizationAuthorizationClient implements IOrganizationAuthorizationClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: IdentityOrganizationAuthorizationClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public async getMyOrganizationPermissions(
    params: FetchOrganizationPermissionsParams,
  ): Promise<OrganizationAuthorizationContext> {
    const url = `${this.baseUrl}/api/v1/organizations/${encodeURIComponent(params.organizationId)}/me/permissions`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${params.accessToken}`,
    };
    if (params.requestId) {
      headers[HTTP_HEADERS.REQUEST_ID] = params.requestId;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (isTimeoutError(error)) {
        logger.warn(
          {
            requestId: params.requestId,
            organizationId: params.organizationId,
            outcome: 'timeout',
            timeoutMs: this.timeoutMs,
          },
          'Identity Service organization authorization timed out',
        );
        throw AppError.gatewayTimeout(RESPONSE_MESSAGES.AUTHORIZATION_SERVICE_TIMEOUT);
      }

      logger.warn(
        {
          requestId: params.requestId,
          organizationId: params.organizationId,
          outcome: 'unavailable',
          errorName: error instanceof Error ? error.name : 'UnknownError',
        },
        'Identity Service organization authorization request failed',
      );
      throw AppError.serviceUnavailable(RESPONSE_MESSAGES.AUTHORIZATION_SERVICE_UNAVAILABLE);
    }

    if (response.status === HTTP_STATUS.UNAUTHORIZED) {
      throw AppError.unauthorized(RESPONSE_MESSAGES.AUTHENTICATION_REQUIRED);
    }
    if (response.status === HTTP_STATUS.FORBIDDEN) {
      throw AppError.forbidden(RESPONSE_MESSAGES.ORGANIZATION_ACCESS_DENIED);
    }
    if (response.status === HTTP_STATUS.NOT_FOUND) {
      throw AppError.notFound(RESPONSE_MESSAGES.NOT_FOUND);
    }
    if (!response.ok) {
      logger.warn(
        {
          requestId: params.requestId,
          organizationId: params.organizationId,
          upstreamStatus: response.status,
          outcome: 'upstream_error',
        },
        'Identity Service returned unexpected status for organization authorization',
      );
      throw AppError.serviceUnavailable(RESPONSE_MESSAGES.AUTHORIZATION_SERVICE_UNAVAILABLE);
    }

    let rawBody: unknown;
    try {
      rawBody = await response.json();
    } catch {
      logger.warn(
        {
          requestId: params.requestId,
          organizationId: params.organizationId,
          outcome: 'malformed_json',
        },
        'Identity Service returned malformed JSON for organization authorization',
      );
      throw AppError.serviceUnavailable(RESPONSE_MESSAGES.AUTHORIZATION_SERVICE_UNAVAILABLE);
    }

    const parsed = identityMyPermissionsResponseSchema.safeParse(rawBody);
    if (!parsed.success) {
      logger.warn(
        {
          requestId: params.requestId,
          organizationId: params.organizationId,
          outcome: 'invalid_schema',
        },
        'Identity Service returned invalid organization authorization payload',
      );
      throw AppError.serviceUnavailable(RESPONSE_MESSAGES.AUTHORIZATION_SERVICE_UNAVAILABLE);
    }

    if (parsed.data.data.organizationId !== params.organizationId) {
      logger.warn(
        {
          requestId: params.requestId,
          organizationId: params.organizationId,
          outcome: 'organization_mismatch',
        },
        'Identity Service organization authorization response organizationId mismatch',
      );
      throw AppError.serviceUnavailable(RESPONSE_MESSAGES.AUTHORIZATION_SERVICE_UNAVAILABLE);
    }

    return {
      organizationId: parsed.data.data.organizationId,
      membershipId: parsed.data.data.membershipId,
      role: parsed.data.data.role,
      permissions: parsed.data.data.permissions,
    };
  }
}
