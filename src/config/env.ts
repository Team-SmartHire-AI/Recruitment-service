import { ConfigMessage, invalidOrigin, invalidConfig } from '../messages/config.messages';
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
  { message: ConfigMessage.ORIGIN },
);

const envSchema = z.object({
  VISIBLE_JOB_STATUS: z.string().trim().min(1).default('PUBLISHED'),
  DASHBOARD_OUTBOX_URL: z
    .string()
    .regex(/^mongodb(\+srv)?:\/\//)
    .optional(),
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }).optional(),
  MONGODB_URI: z
    .string()
    .regex(/^mongodb(\+srv)?:\/\/[^/]+\/[^/?]+/)
    .optional(),
  DASHBOARD_TOKEN_TTL_SECONDS: z.coerce.number().int().min(1).max(60).default(30),
  DASHBOARD_CLOCK_TOLERANCE_SECONDS: z.coerce.number().int().min(0).max(5).default(3),
  DASHBOARD_PUBLIC_KEY: z.string().trim().min(1).optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3002),
  SERVICE_NAME: z.string().trim().min(1).default('recruitment-service'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:5173'),
});

function parseCorsOrigins(rawCorsOrigin: string): string[] {
  const origins = rawCorsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (origins.length === 0) {
    throw new Error(ConfigMessage.MISSING);
  }

  for (const origin of origins) {
    const result = originItemSchema.safeParse(origin);
    if (!result.success) {
      throw new Error(invalidOrigin(origin, result.error.issues[0]?.message));
    }
  }

  return origins;
}

export interface EnvConfig {
  visibleJobStatus: string;
  outboxUri: string | undefined;
  brokerUrl: string | undefined;
  mongodbUri: string | undefined;
  dashboardTokenTtlSeconds: number;
  dashboardClockToleranceSeconds: number;
  dashboardPublicKey: string | undefined;
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  serviceName: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  corsOrigins: string[];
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
    throw new Error(invalidConfig(formattedIssues));
  }

  const corsOrigins = parseCorsOrigins(parsed.data.CORS_ORIGIN);

  return {
    visibleJobStatus: parsed.data.VISIBLE_JOB_STATUS,
    outboxUri: parsed.data.DASHBOARD_OUTBOX_URL,
    brokerUrl: parsed.data.RABBITMQ_URL,
    mongodbUri: parsed.data.MONGODB_URI,
    dashboardTokenTtlSeconds: parsed.data.DASHBOARD_TOKEN_TTL_SECONDS,
    dashboardClockToleranceSeconds: parsed.data.DASHBOARD_CLOCK_TOLERANCE_SECONDS,
    dashboardPublicKey: parsed.data.DASHBOARD_PUBLIC_KEY,
    nodeEnv: parsed.data.NODE_ENV,
    port: parsed.data.PORT,
    serviceName: parsed.data.SERVICE_NAME,
    logLevel: parsed.data.LOG_LEVEL,
    corsOrigins,
    isDevelopment: parsed.data.NODE_ENV === 'development',
    isTest: parsed.data.NODE_ENV === 'test',
    isProduction: parsed.data.NODE_ENV === 'production',
  };
}

export const env: EnvConfig = parseEnv();
