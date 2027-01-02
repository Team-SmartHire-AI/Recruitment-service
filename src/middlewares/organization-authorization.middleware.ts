import type { Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import type { OrganizationAuthorizationContext } from '../clients/interfaces/organization-authorization.client.interface';
import {
  HTTP_HEADERS,
  RESPONSE_MESSAGES,
  type RecruitmentPermissionCode,
} from '../constants/index';
import { AppError } from '../errors/app.error';
import type { IOrganizationAuthorizationService } from '../services/interfaces/organization-authorization.service.interface';

export type OrganizationIdResolver = (req: Request, res: Response) => string | undefined;

const BEARER_RE = /^Bearer ([^\s]+)$/i;
const uuidSchema = z.string().uuid();

const defaultOrganizationIdResolver: OrganizationIdResolver = (req) => {
  const value = req.params['organizationId'];
  return typeof value === 'string' ? value : undefined;
};

function getRequestCache(res: Response): Map<string, OrganizationAuthorizationContext> {
  const existing = res.locals['organizationAuthCache'];
  if (existing instanceof Map) {
    return existing as Map<string, OrganizationAuthorizationContext>;
  }
  const cache = new Map<string, OrganizationAuthorizationContext>();
  res.locals['organizationAuthCache'] = cache;
  return cache;
}

function getAccessToken(req: Request, res: Response): string {
  const localToken = res.locals['accessToken'];
  if (typeof localToken === 'string' && localToken.length > 0) {
    return localToken;
  }
  const match = BEARER_RE.exec(req.get('authorization') ?? '');
  if (!match) {
    throw AppError.unauthorized(RESPONSE_MESSAGES.AUTHENTICATION_REQUIRED);
  }
  res.locals['accessToken'] = match[1];
  return match[1];
}

function resolveValidatedOrganizationId(
  req: Request,
  res: Response,
  resolver: OrganizationIdResolver,
): string {
  const raw = resolver(req, res);
  const parsed = uuidSchema.safeParse(raw);
  if (!parsed.success) {
    throw AppError.badRequest(RESPONSE_MESSAGES.ORGANIZATION_ID_INVALID);
  }
  return parsed.data;
}

function getRequestId(req: Request): string | undefined {
  return req.get(HTTP_HEADERS.REQUEST_ID) ?? undefined;
}

export const requireBearerToken: RequestHandler = (req, res, next) => {
  getAccessToken(req, res);
  next();
};

export function requireOrganizationMembership(
  authorizationService: IOrganizationAuthorizationService,
  resolveOrganizationId: OrganizationIdResolver = defaultOrganizationIdResolver,
): RequestHandler {
  return async (req, res, next) => {
    const accessToken = getAccessToken(req, res);
    const organizationId = resolveValidatedOrganizationId(req, res, resolveOrganizationId);
    const context = await authorizationService.requireMembership({
      organizationId,
      accessToken,
      requestId: getRequestId(req),
      requestCache: getRequestCache(res),
    });
    res.locals['organizationAuth'] = context;
    next();
  };
}

export function requireOrganizationPermission(
  authorizationService: IOrganizationAuthorizationService,
  permission: RecruitmentPermissionCode,
  resolveOrganizationId: OrganizationIdResolver = defaultOrganizationIdResolver,
): RequestHandler {
  return requireOrganizationPermissions(authorizationService, [permission], resolveOrganizationId);
}

export function requireOrganizationPermissions(
  authorizationService: IOrganizationAuthorizationService,
  permissions: readonly RecruitmentPermissionCode[],
  resolveOrganizationId: OrganizationIdResolver = defaultOrganizationIdResolver,
): RequestHandler {
  return async (req, res, next) => {
    const accessToken = getAccessToken(req, res);
    const organizationId = resolveValidatedOrganizationId(req, res, resolveOrganizationId);
    const context = await authorizationService.requirePermissions(
      {
        organizationId,
        accessToken,
        requestId: getRequestId(req),
        requestCache: getRequestCache(res),
      },
      permissions,
    );
    res.locals['organizationAuth'] = context;
    next();
  };
}
