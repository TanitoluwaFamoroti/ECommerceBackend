// server/src/middleware/rateLimit.js
import rateLimit from 'express-rate-limit';
import { ApiError } from '../utils/ApiError.js';

const tooManyRequests = (message) => (req, res, next) =>
  next(new ApiError(429, message));

// Strict limiter for login and registration: slows down password guessing
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: process.env.NODE_ENV === 'test' ? 1000 : 20, // per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  handler: tooManyRequests('Too many attempts, please try again later'),
});

// Looser limiter for the rest of the API
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === 'test' ? 10000 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  handler: tooManyRequests('Too many requests, please slow down'),
});