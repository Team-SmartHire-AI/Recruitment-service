import { z } from 'zod';
import { ERROR_CODES, HTTP_STATUS } from '../constants/index';
import { AppError } from '../errors/app.error';

export type VerifyRecruiter = (authorization: string | undefined) => Promise<string>;

const userResponse = z.object({
  success: z.literal(true),
  data: z.object({
    id: z.uuid(),
    role: z.enum(['CANDIDATE', 'RECRUITER', 'ADMIN']),
    status: z.enum(['ACTIVE', 'UNVERIFIED', 'SUSPENDED', 'INVITED']),
  }),
});

export function createIdentityClient(baseUrl: string): VerifyRecruiter {
  const url = new URL('/api/v1/auth/me', baseUrl);
  const unauthorized = () =>
    new AppError('Valid access token required', HTTP_STATUS.UNAUTHORIZED, ERROR_CODES.UNAUTHORIZED);
  const forbidden = () =>
    new AppError('Active recruiter account required', HTTP_STATUS.FORBIDDEN, ERROR_CODES.FORBIDDEN);
  const unavailable = () =>
    new AppError(
      'Identity service unavailable',
      HTTP_STATUS.SERVICE_UNAVAILABLE,
      ERROR_CODES.SERVICE_UNAVAILABLE,
    );

  return async (authorization) => {
    if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) throw unauthorized();

    const response = await fetch(url, {
      headers: { authorization },
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    }).catch(() => {
      throw unavailable();
    });

    if (response.status === HTTP_STATUS.UNAUTHORIZED) throw unauthorized();
    if (response.status === HTTP_STATUS.FORBIDDEN) throw forbidden();
    if (response.status !== HTTP_STATUS.OK) throw unavailable();

    const result = userResponse.safeParse(await response.json().catch(() => null));
    if (!result.success) throw unavailable();
    const { id, role, status } = result.data.data;
    if (role !== 'RECRUITER' || status !== 'ACTIVE') throw forbidden();
    return id;
  };
}
