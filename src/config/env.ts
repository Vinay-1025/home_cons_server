import path from 'path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    API_PREFIX: z.string().min(1).default('/api/v1'),
    APP_BASE_URL: z.string().url().default('http://localhost:4000'),
    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
    JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 characters'),
    JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
    JWT_ACCESS_EXPIRY: z.string().default('15m'),
    JWT_REFRESH_EXPIRY: z.string().default('30d'),
    CORS_ORIGINS: z.string().default('http://localhost:8081,http://localhost:19006'),
    STORAGE_PROVIDER: z.enum(['cloudinary', 'local-dev']).default('cloudinary'),
    CLOUDINARY_CLOUD_NAME: z.string().default(''),
    CLOUDINARY_API_KEY: z.string().default(''),
    CLOUDINARY_API_SECRET: z.string().default(''),
    CLOUDINARY_FOLDER: z.string().default('house-construction'),
    STORAGE_SIGNED_URL_EXPIRY_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
    SMTP_HOST: z.string().optional().default(''),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_USER: z.string().optional().default(''),
    SMTP_PASSWORD: z.string().optional().default(''),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && data.STORAGE_PROVIDER === 'cloudinary') {
      if (!data.CLOUDINARY_CLOUD_NAME || !data.CLOUDINARY_API_KEY || !data.CLOUDINARY_API_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'Cloudinary credentials (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are required in production',
        });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function loadEnv(overrides?: Partial<Record<string, string>>): EnvConfig {
  const source = { ...process.env, ...overrides };
  if (!source.APP_BASE_URL && source.RENDER_EXTERNAL_URL) {
    source.APP_BASE_URL = source.RENDER_EXTERNAL_URL;
  }
  if (source.NODE_ENV === 'test') {
    source.MONGODB_URI = overrides?.MONGODB_URI || 'mongodb://127.0.0.1:27017/house_construction_test';
    source.JWT_ACCESS_SECRET = overrides?.JWT_ACCESS_SECRET || 'test-access-secret-key-min-32-chars!!';
    source.JWT_REFRESH_SECRET = overrides?.JWT_REFRESH_SECRET || 'test-refresh-secret-key-min-32-chars!!';
    source.STORAGE_PROVIDER = overrides?.STORAGE_PROVIDER || 'local-dev';
    source.LOG_LEVEL = overrides?.LOG_LEVEL || 'silent';
  }
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

export const env = loadEnv();
