import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

export const LOCAL_DB_PORT = 27027;
const LOCAL_MONGO_URI = `mongodb://127.0.0.1:${LOCAL_DB_PORT}/pulsewatch`;
const DEV_JWT_SECRET = 'pulsewatch-development-secret-do-not-use-in-production';

// An empty line in .env ("MONGO_URI=") means "not set".
const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || undefined);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  MONGO_URI: optionalText,
  JWT_SECRET: optionalText,
  BLOCK_PRIVATE_TARGETS: z.enum(['true', 'false', '']).default('false'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});

/** Turns raw environment variables into typed settings, or throws a readable error. */
export function parseEnv(source) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid configuration. ${problems.join('; ')}`);
  }

  const values = parsed.data;
  const isProduction = values.NODE_ENV === 'production';

  if (isProduction && !values.MONGO_URI) {
    throw new Error('MONGO_URI is required in production.');
  }
  if (isProduction && (values.JWT_SECRET ?? '').length < 32) {
    throw new Error('JWT_SECRET is required in production and must be at least 32 characters.');
  }

  return {
    nodeEnv: values.NODE_ENV,
    isProduction,
    isTest: values.NODE_ENV === 'test',
    port: values.PORT,
    mongoUri: values.MONGO_URI ?? LOCAL_MONGO_URI,
    usesLocalDb: !values.MONGO_URI,
    jwtSecret: values.JWT_SECRET ?? DEV_JWT_SECRET,
    blockPrivateTargets: values.BLOCK_PRIVATE_TARGETS === 'true',
    trustProxy: values.TRUST_PROXY,
  };
}

export const env = parseEnv(process.env);
