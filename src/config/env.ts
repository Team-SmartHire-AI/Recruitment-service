import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const originItemSchema = z.string().refine(
  (value) => {
    if (value === '*') {
      return true;
    }
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  },
  { message: 'Each CORS origin must be "*" or a valid http/https URL' },
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3002),
  SERVICE_NAME: z.string().trim().min(1).default('recruitment-service'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  IDENTITY_SERVICE_URL: z.url({ protocol: /^https?$/ }).default('http://localhost:3001'),
  MONGODB_URI: z
    .string()
    .trim()
    .min(1, 'MONGODB_URI is required')
    .regex(/^mongodb(?:\+srv)?:\/\/[^/]+\/[^/?]+/, {
      message: 'Must be a MongoDB URI with an explicit database name',
    }),
  CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:5173'),
});

function parseCorsOrigins(rawCorsOrigin: string): string[] {
  const origins = rawCorsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (origins.length === 0) {
    throw new Error(
      'Invalid environment configuration:\n- CORS_ORIGIN: At least one origin is required',
    );
  }

  for (const origin of origins) {
    const result = originItemSchema.safeParse(origin);
    if (!result.success) {
      throw new Error(
        `Invalid environment configuration:\n- CORS_ORIGIN: ${result.error.issues[0]?.message ?? 'Invalid origin'} (${origin})`,
      );
    }
  }

  return origins;
}

export interface EnvConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  serviceName: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  corsOrigins: string[];
  identityServiceUrl: string;
  mongodbUri: string;
  isDevelopment: boolean;
  isTest: boolean;
  isProduction: boolean;
}

export function parseEnv(rawEnv: NodeJS.ProcessEnv = process.env): EnvConfig {
  const parsed = envSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const formattedIssues = parsed.error.issues
      .map((issue) => `- ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${formattedIssues}`);
  }

  const corsOrigins = parseCorsOrigins(parsed.data.CORS_ORIGIN);

  return {
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.PORT,
    serviceName: parsed.data.SERVICE_NAME,
    logLevel: parsed.data.LOG_LEVEL,
    corsOrigins,
    identityServiceUrl: parsed.data.IDENTITY_SERVICE_URL,
    mongodbUri: parsed.data.MONGODB_URI,
    isDevelopment: parsed.data.NODE_ENV === 'development',
    isTest: parsed.data.NODE_ENV === 'test',
    isProduction: parsed.data.NODE_ENV === 'production',
  };
}

export const env: EnvConfig = parseEnv();
