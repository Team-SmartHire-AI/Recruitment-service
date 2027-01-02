/**
 * Exact subset of Identity Service organization permission codes used by Recruitment Service.
 * Source of truth: Identity-Service/src/constants/organization-rbac.constants.ts
 * Do NOT duplicate OWNER/MANAGER/RECRUITER permission matrices here.
 */
export const RecruitmentPermission = {
  JOB_VIEW: 'job:view',
  JOB_CREATE: 'job:create',
  JOB_UPDATE: 'job:update',
  JOB_CLOSE: 'job:close',
  APPLICATION_VIEW: 'application:view',
  APPLICATION_MANAGE: 'application:manage',
} as const;

export type RecruitmentPermissionCode =
  (typeof RecruitmentPermission)[keyof typeof RecruitmentPermission];

export const ALL_RECRUITMENT_PERMISSIONS: readonly RecruitmentPermissionCode[] =
  Object.values(RecruitmentPermission);
