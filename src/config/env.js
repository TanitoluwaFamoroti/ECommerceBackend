// server/src/config/env.js
import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),

  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),

  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),

  // Origin of the React app, used for CORS
  CLIENT_URL: z.string().url().default('http://localhost:5173'),

  // Store currency (ISO code). Must match your Flutterwave account's supported currencies.
  CURRENCY: z.string().length(3).default('NGN'),

  // Optional until you add payments
  FLW_SECRET_KEY: z.string().optional(),
  FLW_SECRET_HASH: z.string().optional(), // the "secret hash" you set in the Flutterwave dashboard
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error('Invalid environment configuration:');
  for (const issue of result.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = result.data;

// Other modules read process.env directly (auth, errorHandler, rateLimit),
// so make sure the defaults are applied there too.
process.env.NODE_ENV = env.NODE_ENV;