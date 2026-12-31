export enum ConfigMessage {
  ORIGIN = 'Each CORS origin must be "*" or a valid http/https URL',
  MISSING = 'Invalid environment configuration:\n- CORS_ORIGIN: At least one origin is required',
  INVALID = 'Invalid environment configuration:',
}
export const invalidConfig = (issues: string) => `${ConfigMessage.INVALID}\n${issues}`;
export const invalidOrigin = (origin: string, message = 'Invalid origin') =>
  invalidConfig(`- CORS_ORIGIN: ${message} (${origin})`);
