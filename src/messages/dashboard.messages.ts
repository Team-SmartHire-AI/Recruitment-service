export enum DashboardMessage {
  BROKER_TIMEOUT = 'Broker timeout',
  NOT_CONFIRMED = 'Publish not confirmed',
  RETRY = 'Dashboard relay unavailable. Pending changes will be retried.',
  UNAVAILABLE = 'Recruitment data unavailable',
  PARTIAL = 'Partial recruitment dashboard',
  UNAUTHORIZED = 'Authentication required',
  VERIFICATION_UNAVAILABLE = 'Dashboard verification unavailable',
  FORBIDDEN = 'Active candidate required',
  SUCCESS = 'Recruitment dashboard retrieved',
  DB_CLOSE_FAILED = 'Database shutdown failed',
}
