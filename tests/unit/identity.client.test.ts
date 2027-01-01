import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { createIdentityClient } from '../../src/clients/identity.client';

const verifyRecruiter = createIdentityClient('http://identity.test');

it('uses the active recruiter identity returned by Identity', async () => {
  const id = randomUUID();
  const fetchIdentity = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(
      Response.json({ success: true, data: { id, role: 'RECRUITER', status: 'ACTIVE' } }),
    );
  await expect(verifyRecruiter('Bearer test')).resolves.toBe(id);
  expect(fetchIdentity).toHaveBeenCalledWith(
    new URL('http://identity.test/api/v1/auth/me'),
    expect.objectContaining({ headers: { authorization: 'Bearer test' } }),
  );
});

it('rejects a missing or malformed bearer token before contacting Identity', async () => {
  const fetchIdentity = vi.spyOn(globalThis, 'fetch');
  for (const header of [undefined, 'Basic test', 'Bearer two tokens']) {
    await expect(verifyRecruiter(header)).rejects.toMatchObject({ statusCode: 401 });
  }
  expect(fetchIdentity).not.toHaveBeenCalled();
});

it.each([
  { role: 'CANDIDATE', status: 'ACTIVE' },
  { role: 'RECRUITER', status: 'SUSPENDED' },
])('rejects Identity claims %j without active recruiter access', async (claims) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ success: true, data: { id: randomUUID(), ...claims } }),
  );
  await expect(verifyRecruiter('Bearer test')).rejects.toMatchObject({ statusCode: 403 });
});

it('reports an unreachable Identity service as unavailable', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
  await expect(verifyRecruiter('Bearer test')).rejects.toMatchObject({
    statusCode: 503,
    code: 'SERVICE_UNAVAILABLE',
  });
});
