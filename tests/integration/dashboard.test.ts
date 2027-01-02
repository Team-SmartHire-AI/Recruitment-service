import { SignJWT } from 'jose';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { expect, test } from '@playwright/test';
import { createApp } from '../../src/app';
import { createContainer } from '../../src/container';
import { API_ROUTES, HTTP_STATUS } from '../../src/constants';
import { DashboardIdentity } from '../../src/services/candidate-identity.service';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const identity = new DashboardIdentity(
  publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
  30,
  3,
);
async function bearer(
  id: string,
  role = 'CANDIDATE',
  status = 'ACTIVE',
  audience = 'recruitment-service',
  ttl = '30s',
  age = 0,
) {
  return (
    'Bearer ' +
    (await new SignJWT({ role, status, scope: 'dashboard:read' })
      .setIssuer('smarthire-dashboard-service')
      .setAudience(audience)
      .setSubject(id)
      .setJti(randomUUID())
      .setIssuedAt(Math.floor(Date.now() / 1000) - age)
      .setExpirationTime(ttl)
      .setProtectedHeader({ alg: 'EdDSA', typ: 'dashboard+jwt' })
      .sign(privateKey))
  );
}
async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing test port');
  return 'http://127.0.0.1:' + address.port;
}

test('only the active Identity account can scope dashboard reads', async ({ request }) => {
  const id = randomUUID();
  const reads: string[] = [];
  const server = createServer(
    createApp(
      createContainer({
        identity,
        dashboard: {
          async read(candidateId) {
            reads.push(candidateId);
            return { candidate_id: candidateId, applications: [], jobs: [] };
          },
        },
      }),
    ),
  );
  try {
    const url = (await listen(server)) + API_ROUTES.API_V1_PREFIX + API_ROUTES.RECRUITMENT;
    expect((await request.get(url)).status()).toBe(HTTP_STATUS.UNAUTHORIZED);
    expect(
      (await request.get(url, { headers: { authorization: 'Bearer expired' } })).status(),
    ).toBe(HTTP_STATUS.UNAUTHORIZED);
    for (const [authorization, code] of [
      [await bearer(id, 'ADMIN'), 403],
      [await bearer(id, 'CANDIDATE', 'SUSPENDED'), 403],
      [await bearer(id, undefined, undefined, 'interview-service'), 401],
      [await bearer(id, undefined, undefined, undefined, '-10s'), 401],
    ] as const)
      expect((await request.get(url, { headers: { authorization } })).status()).toBe(code);
    const headers = { authorization: await bearer(id) };
    const response = await request.get(url, { headers, params: { candidate_id: randomUUID() } });
    expect(response.status()).toBe(HTTP_STATUS.OK);
    expect(response.headers()['cache-control']).toContain('no-store');
    expect((await response.json()).data).toEqual({ candidate_id: id, jobs: [], applications: [] });
    expect(reads).toEqual([id]);
  } finally {
    server.close();
  }
});

test('accepts delayed tokens and small clock skew but rejects excessive age or skew', async () => {
  const subject = randomUUID();
  const token = (age: number) => bearer(subject, undefined, undefined, undefined, '60s', age);
  for (const age of [10, -2]) expect(await identity.verify(await token(age))).toBe(subject);
  for (const age of [40, -15]) await expect(identity.verify(await token(age))).rejects.toThrow();
});
