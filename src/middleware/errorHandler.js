// server/src/middleware/errorHandler.js
import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';

const isProduction = process.env.NODE_ENV === 'production';

/**
 * Catch-all for requests that matched no route.
 * Mount AFTER all routes and BEFORE errorHandler.
 */
export const notFoundHandler = (req, res, next) => {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
};

/**
 * Converts known library errors (Mongoose, JWT, body parsing, Zod/Joi)
 * into ApiErrors so the client gets a consistent response shape.
 * Anything unrecognized is returned unchanged and treated as a 500.
 */
const normalizeError = (err) => {
  if (err instanceof ApiError) return err;

  // Mongoose: schema validation failed
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }));
    return new ApiError(400, 'Validation failed', details);
  }

  // Mongoose: bad value for a field type, e.g. an invalid ObjectId in a query
  if (err instanceof mongoose.Error.CastError) {
    return new ApiError(400, `Invalid value for "${err.path}"`);
  }

  // MongoDB: duplicate key (unique index violation)
  if (err.code === 11000) {
    const fields = Object.keys(err.keyPattern || err.keyValue || {});
    const label = fields.length ? fields.join(', ') : 'value';
    return new ApiError(409, `Duplicate ${label}`, fields.map((field) => ({
      field,
      message: 'Already in use',
    })));
  }

  // JWT
  if (err.name === 'TokenExpiredError') {
    return new ApiError(401, 'Session expired, please log in again');
  }
  if (err.name === 'JsonWebTokenError' || err.name === 'NotBeforeError') {
    return new ApiError(401, 'Invalid authentication token');
  }

  // Zod
  if (err.name === 'ZodError' && Array.isArray(err.issues)) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    return new ApiError(400, 'Validation failed', details);
  }

  // Joi
  if (err.isJoi && Array.isArray(err.details)) {
    const details = err.details.map((d) => ({
      field: d.path.join('.'),
      message: d.message,
    }));
    return new ApiError(400, 'Validation failed', details);
  }

  // express.json(): malformed JSON body
  if (err.type === 'entity.parse.failed') {
    return new ApiError(400, 'Malformed JSON in request body');
  }

  // express.json(): body too large
  if (err.type === 'entity.too.large') {
    return new ApiError(413, 'Request body too large');
  }

  // CORS (if your cors origin callback rejects with this message)
  if (err.message === 'Not allowed by CORS') {
    return new ApiError(403, 'Origin not allowed');
  }

  return err;
};

/**
 * Central error handler. Must be the LAST middleware registered
 * and must keep all four parameters so Express recognizes it as an error handler.
 */
// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
  // If headers already went out (e.g. mid-stream), delegate to Express's default handler
  if (res.headersSent) return next(err);

  const normalized = normalizeError(err);
  const isOperational = normalized instanceof ApiError;

  const statusCode = isOperational ? normalized.statusCode : 500;

  // Log: unexpected errors loudly, expected ones quietly.
  // Swap console for your logger (pino/winston) and Sentry here.
  if (!isOperational || statusCode >= 500) {
    console.error(`[${req.method}] ${req.originalUrl} ->`, err);
  } else if (!isProduction) {
    console.warn(`[${req.method}] ${req.originalUrl} -> ${statusCode} ${normalized.message}`);
  }

  // Never leak internals for unexpected errors
  const message = isOperational ? normalized.message : 'Internal server error';

  const body = {
    status: 'error',
    statusCode,
    message,
  };

  if (isOperational && normalized.details) {
    body.details = normalized.details;
  }

  // Stack traces only in development
  if (!isProduction) {
    body.stack = err.stack;
  }

  res.status(statusCode).json(body);
};