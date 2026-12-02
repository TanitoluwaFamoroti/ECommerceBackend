// server/src/utils/ApiError.js

/**
 * An error that carries an HTTP status code.
 * Services throw it; the central error handler turns it into a response.
 *
 *   throw new ApiError(404, 'Product not found');
 *   throw new ApiError(400, 'Validation failed', [{ field: 'price', message: 'Required' }]);
 */
export class ApiError extends Error {
  constructor(statusCode, message, details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.details = details; // optional: field-level errors, etc.
    this.isOperational = true; // expected error, safe to show the message to the client

    Error.captureStackTrace?.(this, this.constructor);
  }

  static badRequest(message = 'Bad request', details) {
    return new ApiError(400, message, details);
  }

  static unauthorized(message = 'Authentication required') {
    return new ApiError(401, message);
  }

  static forbidden(message = 'You do not have permission to do that') {
    return new ApiError(403, message);
  }

  static notFound(message = 'Resource not found') {
    return new ApiError(404, message);
  }

  static conflict(message = 'Conflict') {
    return new ApiError(409, message);
  }
}