// server/src/validators/auth.validators.js
import { z } from 'zod';

const email = z.string().trim().toLowerCase().email('Please provide a valid email address');

// Unknown keys (such as "role") are stripped by default, so a client can't
// smuggle in extra fields.
export const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Name is required').max(100),
    email,
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(72, 'Password must be at most 72 characters'), // bcrypt ignores bytes beyond 72
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email,
    // No length rules on login: just require something to compare
    password: z.string().min(1, 'Password is required'),
  }),
});