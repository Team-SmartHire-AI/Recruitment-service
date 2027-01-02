import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_RECRUITMENT_PERMISSIONS } from '../../src/constants/recruitment-permissions.constants';

describe('RecruitmentPermission contract compatibility with Identity Service', () => {
  it('uses only permission codes defined in Identity Service ORGANIZATION_PERMISSION_CODES', () => {
    const identityConstantsPath = path.resolve(
      process.cwd(),
      '../../Identity-Service/Identity-service/src/constants/organization-rbac.constants.ts',
    );
    if (!fs.existsSync(identityConstantsPath)) {
      return;
    }

    const source = fs.readFileSync(identityConstantsPath, 'utf8');
    for (const code of ALL_RECRUITMENT_PERMISSIONS) {
      expect(source).toContain(`'${code}'`);
    }
  });
});
