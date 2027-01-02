import { ERROR_CODES } from '../constants/error-codes.constants';
import { DashboardMessage } from '../messages/dashboard.messages';
import { createPublicKey } from 'node:crypto';
import { jwtVerify } from 'jose';
import { z } from 'zod';
import { HTTP_STATUS } from '../constants';
import { AppError } from '../errors/app.error';

export interface CandidateIdentity {
  verify(authorization: string): Promise<string>;
}

export class DashboardIdentity implements CandidateIdentity {
  private readonly key;
  constructor(
    encoded: string | undefined,
    private readonly maxAge: number,
    private readonly tolerance: number,
  ) {
    if (encoded)
      this.key = createPublicKey({
        key: Buffer.from(encoded, 'base64'),
        format: 'der',
        type: 'spki',
      });
  }

  async verify(authorization: string): Promise<string> {
    const token = /^Bearer (\S+)$/i.exec(authorization)?.[1];
    const unauthorized = new AppError(
      DashboardMessage.UNAUTHORIZED,
      HTTP_STATUS.UNAUTHORIZED,
      ERROR_CODES.UNAUTHORIZED,
    );
    if (!token) throw unauthorized;
    if (!this.key)
      throw new AppError(
        DashboardMessage.VERIFICATION_UNAVAILABLE,
        HTTP_STATUS.SERVICE_UNAVAILABLE,
        ERROR_CODES.IDENTITY_UNAVAILABLE,
      );
    const { payload } = await jwtVerify(token, this.key, {
      algorithms: ['EdDSA'],
      typ: 'dashboard+jwt',
      issuer: 'smarthire-dashboard-service',
      audience: 'recruitment-service',
      maxTokenAge: this.maxAge,
      clockTolerance: this.tolerance,
      requiredClaims: ['exp', 'sub', 'iat', 'jti'],
    }).catch(() => {
      throw unauthorized;
    });
    const id = z.uuid().safeParse(payload.sub);
    if (!id.success) throw unauthorized;
    if (
      payload.scope !== 'dashboard:read' ||
      payload.role !== 'CANDIDATE' ||
      payload.status !== 'ACTIVE'
    ) {
      throw new AppError(DashboardMessage.FORBIDDEN, HTTP_STATUS.FORBIDDEN, ERROR_CODES.FORBIDDEN);
    }
    return id.data;
  }
}
